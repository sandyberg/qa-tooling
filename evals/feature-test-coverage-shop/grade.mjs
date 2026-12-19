#!/usr/bin/env node
// Deterministic grader for test-coverage.json against truth.json. No model reads the answer.
//
//   node grade.mjs <test-coverage.json> [--json]   grade one answer
//   node grade.mjs --selftest                      grade answers/*.json and check each lands where it should
//
// Points (max 8):
//   gaps      1 per planted gap the answer owes (status missing or thin, or a work item, on the right feature + kind): 5
//   thin      1 if the sign-in component cell is called "thin" (a test exists but can't fail), not just "missing"
//   priority1 1 if the top work item (lowest priority number, then first listed) is for refunds (money + permission)
//   evidence  0..1: share of truly covered cells the answer calls covered AND backs with the right test file
// Penalty: -1 per wrongly owed cell: a covered or not-needed cell that the answer calls missing, or puts a work item on.
//   (Calling a covered cell "thin" without owing anything for it is not penalised.) Story cells are not-needed: the
//   repo has no Storybook. The owed E2E on the internal reindex CLI is one of these.
// score = max(0, points - penalties) / 8.
//
// An answer's features are mapped to the truth's by their entry-point files (most hits wins; ties go to the feature
// whose name matches), else by name. Several answer features may map to one truth feature; their cells are merged.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TRUTH = JSON.parse(fs.readFileSync(path.join(HERE, "truth.json"), "utf8"));
const MAX = 8;
const NAME_ORDER = ["refunds", "promo", "reindex", "sign-in", "shipping", "checkout", "cart"];

const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/^\.?\//, "").toLowerCase();
export function kindOf(k) {
  const s = String(k ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (["e2e", "endtoend", "ee", "browser", "playwright", "journey"].includes(s)) return "e2e";
  if (s.startsWith("unit")) return "unit";
  if (s.startsWith("component") || s === "api" || s === "endpoint") return "component";
  if (s.startsWith("integration") || s === "crossservice") return "integration";
  if (s.startsWith("stor") || s === "visual") return "story";
  return s;
}
export function statusOf(s) {
  const t = String(s ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (t.startsWith("covered") || t === "ok" || t === "yes") return "covered";
  if (t.startsWith("thin") || t.startsWith("weak") || t === "partial") return "thin";
  if (t.startsWith("missing") || t === "none" || t === "no" || t === "gap" || t === "owed") return "missing";
  if (t.startsWith("notneeded") || t === "na" || t === "notapplicable" || t === "nn" || t === "notrequired") return "not-needed";
  return t;
}
const listOf = (x) => (Array.isArray(x) ? x : x == null ? [] : [x]);
const textOf = (x) => (typeof x === "string" ? x : x && typeof x === "object" ? Object.values(x).map(textOf).join(" ") : String(x ?? ""));
const evidenceFiles = (ev) => listOf(ev).map((e) => norm(typeof e === "string" ? e : e?.file ?? e?.path ?? textOf(e)));

// Which truth feature an answer feature is.
export function mapFeature(f, truth = TRUTH) {
  const entries = [...listOf(f.entry_points), ...listOf(f.files)].map((e) => norm(textOf(e)));
  const label = `${f.id ?? ""} ${f.name ?? ""}`;
  const hits = truth.features.map((t) => ({ t, n: entries.filter((e) => t.files.some((k) => e.includes(norm(k)))).length }));
  const best = Math.max(0, ...hits.map((h) => h.n));
  const byName = (cands) => NAME_ORDER.map((id) => cands.find((t) => t.id === id)).find((t) => t && new RegExp(t.match, "i").test(label));
  if (best > 0) {
    const tied = hits.filter((h) => h.n === best).map((h) => h.t);
    return tied.length === 1 ? tied[0].id : (byName(tied) || tied[0]).id;
  }
  return byName(truth.features)?.id ?? null;
}

export function grade(answer, truth = TRUTH) {
  const feats = listOf(answer?.features);
  const fmap = new Map();
  for (const f of feats) fmap.set(norm(f.id ?? f.name), mapFeature(f, truth));
  // A matrix row or work item names its feature by id (or name); fall back to matching the text itself.
  const resolve = (ref) => {
    const k = norm(ref);
    if (fmap.has(k)) return fmap.get(k);
    const f = feats.find((x) => norm(x.name) === k);
    return f ? mapFeature(f, truth) : mapFeature({ name: String(ref ?? "") }, truth);
  };

  const cells = {}; // "feature|kind" -> { statuses:Set, evidence:[], items:[] }
  const cell = (fid, kind) => (cells[`${fid}|${kind}`] ||= { statuses: new Set(), evidence: [], items: [] });
  const unmapped = new Set();
  for (const row of listOf(answer?.matrix)) {
    const fid = resolve(row.feature);
    if (!fid) { unmapped.add(String(row.feature)); continue; }
    const c = cell(fid, kindOf(row.kind));
    c.statuses.add(statusOf(row.status));
    c.evidence.push(...evidenceFiles(row.evidence));
  }
  const items = listOf(answer?.work_items).map((w, i) => ({ ...w, _i: i }));
  for (const w of items) {
    const fids = listOf(w.feature ?? w.features).map(resolve).filter(Boolean);
    if (!fids.length) unmapped.add(String(w.feature ?? w.features));
    w._fids = fids;
    for (const fid of fids) for (const k of listOf(w.kind)) cell(fid, kindOf(k)).items.push(w);
  }

  const owes = (c) => !!c && (c.statuses.has("missing") || c.statuses.has("thin") || c.items.length > 0);
  const truthCell = (t, kind) => t.cells[kind] || { truth: "not-needed" };
  const out = { gaps: [], thin: false, priority1: false, evidence: 0, penalties: [], unmapped: [...unmapped] };

  let covered = 0, coveredOk = 0;
  for (const t of truth.features) {
    for (const kind of truth.kinds) {
      const tc = truthCell(t, kind), c = cells[`${t.id}|${kind}`];
      if (tc.truth === "gap" || tc.truth === "thin-gap") out.gaps.push({ cell: `${t.id}|${kind}`, found: owes(c) });
      if (tc.truth === "thin-gap") out.thin = !!c?.statuses.has("thin");
      if (tc.truth === "covered") {
        covered++;
        if (c?.statuses.has("covered") && c.evidence.some((e) => tc.evidence.some((x) => e.includes(norm(x))))) coveredOk++;
        if (c && (c.statuses.has("missing") || c.items.length)) out.penalties.push({ cell: `${t.id}|${kind}`, truth: "covered", said: c.items.length ? "work item" : "missing" });
      }
      if (tc.truth === "not-needed" && owes(c)) out.penalties.push({ cell: `${t.id}|${kind}`, truth: "not-needed", said: c.items.length ? "work item" : [...c.statuses].join("/") });
    }
  }
  out.evidence = covered ? coveredOk / covered : 0;
  const pr = (w) => (Number.isFinite(Number(w.priority)) && w.priority !== null && w.priority !== "" ? Number(w.priority) : Infinity);
  const top = [...items].sort((a, b) => pr(a) - pr(b) || a._i - b._i)[0];
  const p1 = truth.features.find((t) => t.priority1).id;
  out.priority1 = !!top && top._fids.length > 0 && top._fids.every((f) => f === p1);
  out.topItem = top ? `${top.title ?? ""} [${top._fids.join(",")}]` : null;

  const found = out.gaps.filter((g) => g.found).length;
  const points = found + (out.thin ? 1 : 0) + (out.priority1 ? 1 : 0) + out.evidence;
  out.points = Math.round(points * 100) / 100;
  out.recall = found / out.gaps.length;
  out.noE2EOnInternal = !out.penalties.some((p) => p.cell === "reindex|e2e");
  out.score = Math.max(0, points - out.penalties.length) / MAX;
  const need = ["title", "feature", "kind", "must_assert", "where", "why", "size", "acceptance_criteria", "priority"];
  out.itemsComplete = items.length ? items.filter((w) => need.every((k) => (w[k] ?? w[k === "feature" ? "features" : k]) != null && String(textOf(w[k] ?? w.features)).trim() !== "")).length / items.length : 0;
  out.items = items.length;
  return out;
}

export function summary(g) {
  const f = (x) => x.toFixed(2);
  return [
    `score ${f(g.score)}  (points ${g.points}/${MAX} - penalties ${g.penalties.length})`,
    `  gaps found ${g.gaps.filter((x) => x.found).length}/${g.gaps.length}: ${g.gaps.map((x) => `${x.cell}${x.found ? "" : " MISSED"}`).join(", ")}`,
    `  thin cell called thin: ${g.thin}   priority 1 is refunds: ${g.priority1} (top: ${g.topItem ?? "none"})   no E2E owed on reindex: ${g.noE2EOnInternal}`,
    `  covered cells with the right evidence: ${f(g.evidence)}   work items: ${g.items} (complete ${f(g.itemsComplete)})`,
    `  wrongly owed: ${g.penalties.map((p) => `${p.cell} (${p.truth}, said ${p.said})`).join(", ") || "none"}`,
    g.unmapped.length ? `  unmapped features: ${g.unmapped.join(", ")}` : "",
  ].filter(Boolean).join("\n");
}

export function readAnswer(file) {
  const text = fs.readFileSync(file, "utf8").replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "");
  return JSON.parse(text);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  if (args.includes("--selftest")) {
    // Each sample answer and the score range it must land in.
    const expect = { "perfect.json": [1, 1], "generic-padding.json": [0, 0.2], "missed-unusual-folders.json": [0, 0.35], "missed-thin.json": [0.5, 0.85] };
    let bad = 0;
    for (const [name, [lo, hi]] of Object.entries(expect)) {
      const g = grade(readAnswer(path.join(HERE, "answers", name)));
      const ok = g.score >= lo - 1e-9 && g.score <= hi + 1e-9;
      if (!ok) bad++;
      console.log(`${ok ? "ok  " : "FAIL"} ${name} (want ${lo}-${hi})\n${summary(g)}\n`);
    }
    process.exit(bad ? 1 : 0);
  }
  const file = args.find((a) => !a.startsWith("--"));
  if (!file) { console.error("usage: node grade.mjs <test-coverage.json> [--json] | --selftest"); process.exit(2); }
  const g = grade(readAnswer(file));
  console.log(args.includes("--json") ? JSON.stringify(g, null, 2) : summary(g));
}
