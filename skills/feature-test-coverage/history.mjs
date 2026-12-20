#!/usr/bin/env node
// Turn the feature-test-coverage snapshots kept in <dir>/history/*.json into three CSV files a dashboard can read:
//   runs.csv    one row per run: counts of covered / thin / missing cells and owed work items (the progress chart)
//   matrix.csv  the latest run, one row per feature, a column per kind of test, plus what changed since the run before
//   items.csv   the latest run's owed work items, and the ones closed since the run before
// Usage: node history.mjs <dir> [--add <test-coverage.json>]
//   --add copies a fresh test-coverage.json into <dir>/history/<date>-<commit>.json first.
import fs from "node:fs";
import path from "node:path";

const [dir, ...rest] = process.argv.slice(2);
if (!dir) { console.error("usage: node history.mjs <dir> [--add <test-coverage.json>]"); process.exit(2); }
const histDir = path.join(dir, "history");
fs.mkdirSync(histDir, { recursive: true });

const addAt = rest.indexOf("--add");
if (addAt >= 0) {
  const src = rest[addAt + 1];
  const snap = JSON.parse(fs.readFileSync(src, "utf8"));
  const at = snap.generated_at || new Date().toISOString();
  snap.generated_at = at;
  const name = `${at.slice(0, 16).replace(/[:T]/g, "-")}-${String(snap.commit || "nocommit").slice(0, 7)}.json`;
  fs.writeFileSync(path.join(histDir, name), JSON.stringify(snap, null, 2));
  console.log(`added history/${name}`);
}

const KINDS = ["unit", "component", "integration", "story", "e2e"];
const snaps = fs.readdirSync(histDir).filter((f) => f.endsWith(".json")).sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join(histDir, f), "utf8")));
if (!snaps.length) { console.error(`no snapshots in ${histDir}`); process.exit(1); }

const csv = (rows, cols) => [cols.join(","), ...rows.map((r) => cols.map((c) => {
  const v = r[c] ?? ""; const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}).join(","))].join("\n") + "\n";
const cellKey = (m) => `${m.feature}|${m.kind}`;

// runs.csv
const runs = snaps.map((s, i) => {
  const count = (st) => (s.matrix || []).filter((m) => m.status === st).length;
  return { run: i + 1, at: s.generated_at, commit: String(s.commit || "").slice(0, 7),
    features: (s.features || []).length, covered: count("covered"), thin: count("thin"), missing: count("missing"),
    not_needed: count("not-needed"), items_owed: (s.work_items || []).length,
    links_tested_pct: (() => { const b = (s.connections || []).flatMap((c) => c.behaviours || []);
      return b.length ? Math.round(100 * b.filter((x) => x.tested).length / b.length) : ""; })(),
    features_with_gaps: new Set((s.matrix || []).filter((m) => m.status === "thin" || m.status === "missing").map((m) => m.feature)).size,
    ...Object.fromEntries(KINDS.map((k) => [`owed_${k}`, (s.work_items || []).filter((w) => w.kind === k).length])),
    ...Object.fromEntries(KINDS.map((k) => [`covered_${k}`, (s.matrix || []).filter((m) => m.kind === k && m.status === "covered").length])) };
});

// matrix.csv (latest, wide), with the change from the run before
const last = snaps.at(-1), prev = snaps.length > 1 ? snaps.at(-2) : null;
const prevStatus = new Map((prev?.matrix || []).map((m) => [cellKey(m), m.status]));
const order = { critical: 0, high: 1, medium: 2, low: 3 };
const feats = [...(last.features || [])].sort((a, b) =>
  (order[a.risk?.level] ?? 9) - (order[b.risk?.level] ?? 9) || a.name.localeCompare(b.name));
const matrix = feats.map((f) => {
  const row = { feature: f.id, name: f.name, risk: f.risk?.level || "", changed: "" };
  const changes = [];
  for (const k of KINDS) {
    const m = (last.matrix || []).find((x) => x.feature === f.id && x.kind === k);
    row[k] = m?.status || "";
    row[`${k}_reason`] = m?.reason || "";
    const was = prevStatus.get(`${f.id}|${k}`);
    if (prev && was && m && was !== m.status) changes.push(`${k}: ${was} → ${m.status}`);
  }
  row.changed = changes.join("; ");
  return row;
});

// items.csv: owed now, plus closed since the run before (in the previous list, not in this one)
const fname = new Map((last.features || []).map((f) => [f.id, f.name]));
const status = new Map((last.matrix || []).map((m) => [cellKey(m), m.status]));
const list = (v) => (Array.isArray(v) ? v : v ? [v] : []).join("\n");
const item = (state, w) => ({ state, id: w.id, priority: w.priority, title: w.title, feature: w.feature,
  feature_name: fname.get(w.feature) || w.feature, kind: w.kind, gap: status.get(`${w.feature}|${w.kind}`) || "",
  size: w.size, where: w.where, why: w.why, must_assert: list(w.must_assert),
  acceptance_criteria: list(w.acceptance_criteria), spec: list(w.spec) });
// The qa-tools skill for each kind of test.
const SKILL = { unit: "unit-tests", component: "component-tests", integration: "integration-tests",
  story: "component-tests", e2e: "e2e-tests" };
const items = (last.work_items || []).map((w) => item("open", w));

// batches.csv: one prompt per batch of work items, not per item. Group by kind, keep a feature's items together,
// and pack in priority order up to MAX items (about one reviewable pull request). The prompt names the items and
// points at test-coverage.json for their details, so it stays short however many items there are.
const MAX = 6;
const batches = [];
for (const kind of KINDS) {
  const ws = (last.work_items || []).filter((w) => w.kind === kind).sort((a, b) => a.priority - b.priority);
  const byFeature = [];
  for (const w of ws) { let g = byFeature.find((x) => x.feature === w.feature); if (!g) byFeature.push(g = { feature: w.feature, items: [] }); g.items.push(w); }
  let cur = null;
  for (const g of byFeature) for (let i = 0; i < g.items.length; i += MAX) {
    const chunk = g.items.slice(i, i + MAX);
    if (!cur || cur.items.length + chunk.length > MAX) batches.push(cur = { kind, items: [] });
    cur.items.push(...chunk);
  }
}
batches.forEach((b, i) => {
  const feats = [...new Set(b.items.map((w) => fname.get(w.feature) || w.feature))];
  b.id = `B${i + 1}`;
  b.title = feats.length === 1 ? feats[0] : `${feats[0]} and ${feats.length - 1} more feature${feats.length > 2 ? "s" : ""}`;
  b.prompt = [
    `In the ${last.repo || "this"} repo, write the ${b.items.length} ${b.kind} test${b.items.length > 1 ? "s" : ""} for these work items, in this order:`,
    ...b.items.map((w) => `- ${w.id}: ${w.title}`),
    ``,
    `Use the qa-tools:${SKILL[b.kind] || "unit-tests"} skill${b.kind === "story" ? " (Storybook story tests)" : ""}.`,
    `Each work item's details are in test-coverage.json at the repo root: what it must check, where it goes, when it's done,`,
    `and the docs to take expected values from (never from the code under test). If that file isn't there, ask me for it.`,
    ``,
    `For each item: write the test, run it, then do the break-it check (break the line it protects, see the test fail,`,
    `restore it). At the end, show one table: item, test name, passes on current code, fails when broken, notes.`,
    `Don't change product code. If a test finds a bug, leave it failing and list it under "Bugs found".`,
  ].join("\n");
});
if (prev) {
  const now = new Set((last.work_items || []).map((w) => `${w.feature}|${w.kind}|${w.title}`));
  for (const w of prev.work_items || [])
    if (!now.has(`${w.feature}|${w.kind}|${w.title}`))
      items.push(item("closed", w));
}

// services.csv and connections.csv: the latest run's service map, with % of behaviours tested on each connection
const services = (last.services || []).map((x) => ({ id: x.id, name: x.name, kind: x.kind || "internal", layer: x.layer || "" }));
const sname = new Map(services.map((x) => [x.id, x.name]));
const connections = (last.connections || []).map((c, i) => {
  const b = c.behaviours || [], t = b.filter((x) => x.tested).length;
  return { id: `${c.from}->${c.to}`, from: c.from, to: c.to, from_name: sname.get(c.from) || c.from,
    to_name: sname.get(c.to) || c.to, what: c.what || "", behaviours: b.length, tested: t,
    pct: b.length ? Math.round(100 * t / b.length) : "",
    // "behaviour\tevidence" per line, so a page can show the test on its own line
    tested_list: b.filter((x) => x.tested).map((x) => `${x.what}${x.evidence ? `\t${x.evidence}` : ""}`).join("\n"),
    untested_list: b.filter((x) => !x.tested).map((x) => x.what).join("\n") };
});

const out = path.join(dir, "dashboard");
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "runs.csv"), csv(runs, Object.keys(runs[0])));
fs.writeFileSync(path.join(out, "matrix.csv"), csv(matrix,
  ["feature", "name", "risk", ...KINDS, "changed", ...KINDS.map((k) => `${k}_reason`)]));
fs.writeFileSync(path.join(out, "items.csv"), csv(items,
  ["state", "id", "priority", "title", "feature", "feature_name", "kind", "gap", "size", "where", "why",
   "must_assert", "acceptance_criteria", "spec"]));
fs.writeFileSync(path.join(out, "batches.csv"), csv(batches.map((b) => ({ id: b.id, kind: b.kind, title: b.title,
  count: b.items.length, items: b.items.map((w) => w.id).join(" "), prompt: b.prompt })), ["id", "kind", "title", "count", "items", "prompt"]));
// setup.csv: tooling to set up before a kind's work items, with a prompt to do it
const setup = (last.setup || []).map((x) => {
  const lines = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  const kind = x.kind === "story" ? "component" : x.kind;
  return { kind, tool: x.tool, why: x.why || "", first_steps: lines(x.first_steps).join("\n"), unblocks: lines(x.unblocks).join(" "),
    prompt: [
      `In the ${last.repo || "this"} repo, set up ${x.tool} for ${kind} tests. ${x.why || ""}`.trim(),
      `Use the qa-tools:${SKILL[kind] || "unit-tests"} skill and follow this repo's conventions (package manager, folders, CI).`,
      ``, `Steps:`, ...lines(x.first_steps).map((st) => `- ${st}`), ``,
      `Finish with one smoke test that passes, the command to run it, and the CI change. Don't change product code.`,
      lines(x.unblocks).length ? `This unblocks work items ${lines(x.unblocks).join(", ")} in test-coverage.json; don't write those yet.` : "",
    ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n") };
});
// plan.csv: the whole job in order. Batches go by their most important item (priority already ranks risk, then
// cost); a kind's setup goes just before its first batch. Each step says why it comes now and carries its prompt.
const firstPri = (b) => Math.min(...b.items.map((w) => w.priority));
const plan = [];
const setupDone = new Set();
for (const b of [...batches].sort((x, y) => firstPri(x) - firstPri(y))) {
  const kind = b.kind === "story" ? "component" : b.kind;
  const su = setup.find((x) => x.kind === kind);
  if (su && !setupDone.has(kind)) {
    setupDone.add(kind);
    plan.push({ type: "setup", kind, title: `Set up ${su.tool}`, count: 0, items: su.unblocks,
      why_now: `Nothing runs ${kind} tests yet. ${su.why}`.trim(), prompt: su.prompt });
  }
  const top = b.items.reduce((a, w) => (w.priority < a.priority ? w : a));
  plan.push({ type: "batch", kind: b.kind, title: `${b.items.length} ${b.kind} test${b.items.length > 1 ? "s" : ""}: ${b.title}`,
    count: b.items.length, items: b.items.map((w) => w.id).join(" "),
    why_now: `Has #${top.priority}${top.priority === 1 ? " (the top priority)" : ""}: ${top.title}.${top.why ? ` Why: ${top.why}` : ""}`, prompt: b.prompt });
}
plan.forEach((p, i) => { p.step = i + 1; });
fs.writeFileSync(path.join(out, "plan.csv"), csv(plan, ["step", "type", "kind", "title", "count", "items", "why_now", "prompt"]));
fs.writeFileSync(path.join(out, "setup.csv"), csv(setup, ["kind", "tool", "why", "first_steps", "unblocks", "prompt"]));
if (services.length) {
  fs.writeFileSync(path.join(out, "services.csv"), csv(services, ["id", "name", "kind", "layer"]));
  fs.writeFileSync(path.join(out, "connections.csv"), csv(connections,
    ["id", "from", "to", "from_name", "to_name", "what", "behaviours", "tested", "pct", "tested_list", "untested_list"]));
}
console.log(`${snaps.length} run(s) → ${out}/runs.csv, matrix.csv, items.csv`);
