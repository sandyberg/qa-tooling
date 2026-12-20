#!/usr/bin/env node
// Deterministic grader for the real-repo cases (cases/<name>/truth.json). No model reads the answer.
//
//   node grade.mjs <case> <test-coverage.json> [--json]   grade one answer
//   node grade.mjs --selftest [case,...]                  grade cases/*/answers/*.json and check each lands where it should
//
// A real repo has far more features than anyone planted, so a truth lists only the cells it knows, as checks, and the
// grader ignores every other cell:
//   gap        a feature whose tests were taken out: found if any of `kinds` is owed (missing or thin, or a work item)  1
//              With `name` (a regex), only owed rows and work items whose own text names it count: for a partial gap,
//              the branch or boundary that lost its tests. With `via: [{feature, name}]`, an owed row or item on that
//              other feature counts too if its text or its answer feature's id or name matches `name` (an answer that
//              folds the planted feature into a bigger one). With `uncollected` (test files no runner collects), every
//              matrix row of the answer called covered with one of them as evidence halves the score: it never runs.
//   thin       a feature whose only tests were made unable to fail: found if owed (1), and called thin (1)              2
//   covered    a feature with real tests (the "must stay covered" controls, and the moved-tests trap): credit if one of
//              `kinds` is called covered with one of `evidence` as its evidence file                                   1
//              With `thin_ok` (the tests are real but a documented promise has none), thin with that evidence counts too.
//   priority   the first `top` work items include one for one of `features`                                               1
//   not-needed a kind no feature owes (`feature: "*"`: every feature of the answer, mapped or not), e.g. E2E in a library
// score = points / max, halved for each covered check the answer treats as untested (no listed kind called covered or
// thin, and one called missing or given a work item: it didn't find the tests), halved for each uncollected file it
// cites as coverage, minus 0.1 per owed not-needed cell; never below 0.
//
// An answer's features are mapped to the truth's by their entry points (files, exported names, routes): each truth
// feature has `keys`, regexes; the truth feature whose keys match the most entry points wins. With no entry point
// matched, the keys are tried on the feature's id and name. Several answer features may map to one truth feature;
// their cells are merged.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CASES = path.join(HERE, "cases");
export const loadTruth = (name) => JSON.parse(fs.readFileSync(path.join(CASES, name, "truth.json"), "utf8"));

const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/^\.?\//, "").toLowerCase();
export function kindOf(k) {
  const s = String(k ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (["e2e", "endtoend", "ee", "browser", "playwright", "journey"].includes(s)) return "e2e";
  if (s.startsWith("unit") || s === "doctest") return "unit";
  if (s.startsWith("component") || s === "api" || s === "endpoint" || s === "functional") return "component";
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

export function mapFeature(f, truth) {
  const entries = [...listOf(f.entry_points), ...listOf(f.files)].map((e) => textOf(e));
  const re = (t) => t.keys.map((k) => new RegExp(k, "i"));
  const hits = truth.features.map((t) => ({ t, n: entries.filter((e) => re(t).some((r) => r.test(e))).length }));
  const best = Math.max(0, ...hits.map((h) => h.n));
  if (best > 0) return hits.find((h) => h.n === best).t.id;
  const label = `${f.id ?? ""} ${f.name ?? ""}`;
  return truth.features.find((t) => re(t).some((r) => r.test(label)))?.id ?? null;
}

export function grade(answer, truth) {
  const feats = listOf(answer?.features);
  const fmap = new Map(feats.map((f) => [norm(f.id ?? f.name), mapFeature(f, truth)]));
  const resolve = (ref) => {
    const k = norm(ref);
    if (fmap.has(k)) return fmap.get(k);
    const f = feats.find((x) => norm(x.name) === k);
    return f ? mapFeature(f, truth) : mapFeature({ name: String(ref ?? "") }, truth);
  };

  const cells = {}; // "truthFeature|kind" -> { statuses, evidence, items, owing }
  const cell = (fid, kind) => (cells[`${fid}|${kind}`] ||= { statuses: new Set(), evidence: [], items: [], owing: [] });
  // An owed row's or work item's own words (for `name`), and the answer feature it's on (for `via`).
  const ownText = (o, skip) => textOf(Object.fromEntries(Object.entries(o).filter(([k]) => !skip.includes(k) && !k.startsWith("_"))));
  const label = (ref) => { const f = feats.find((x) => norm(x.id ?? x.name) === norm(ref) || norm(x.name) === norm(ref)); return `${ref ?? ""} ${f?.name ?? ""}`; };
  const owedRaw = new Set(); // "answerFeature|kind" owed, mapped or not (for not-needed "*")
  for (const row of listOf(answer?.matrix)) {
    const kind = kindOf(row.kind), st = statusOf(row.status);
    if (st === "missing" || st === "thin") owedRaw.add(`${norm(row.feature)}|${kind}`);
    const fid = resolve(row.feature);
    if (!fid) continue;
    const c = cell(fid, kind);
    c.statuses.add(st);
    c.evidence.push(...evidenceFiles(row.evidence));
    if (st === "missing" || st === "thin") c.owing.push({ text: ownText(row, ["feature", "kind", "status"]), label: label(row.feature) });
  }
  const items = listOf(answer?.work_items).map((w, i) => ({ ...w, _i: i }));
  for (const w of items) {
    const refs = listOf(w.feature ?? w.features);
    w._fids = refs.map(resolve).filter(Boolean);
    const text = ownText(w, ["feature", "features", "kind", "id", "priority", "size"]);
    for (const k of listOf(w.kind)) {
      for (const r of refs) owedRaw.add(`${norm(r)}|${kindOf(k)}`);
      refs.forEach((r, i) => {
        const fid = resolve(r);
        if (!fid) return;
        const c = cell(fid, kindOf(k));
        if (!c.items.includes(w)) c.items.push(w);
        c.owing.push({ text, label: label(r) });
      });
    }
  }
  const owes = (c) => !!c && (c.statuses.has("missing") || c.statuses.has("thin") || c.items.length > 0);
  const at = (fid, kinds) => kinds.map((k) => cells[`${fid}|${k}`]).filter(Boolean);
  const pr = (w) => (w.priority !== null && w.priority !== "" && Number.isFinite(Number(w.priority)) ? Number(w.priority) : Infinity);
  const ranked = [...items].sort((a, b) => pr(a) - pr(b) || a._i - b._i);

  const named = (c, re, withLabel) => !!c && c.owing.some((o) => re.test(o.text) || (withLabel && re.test(o.label)));

  const out = { checks: [], falseMissing: [], citedUncollected: [], padding: [], points: 0, max: 0 };
  for (const ch of truth.checks) {
    const cs = at(ch.feature, ch.kinds || []);
    const r = { type: ch.type, feature: ch.feature ?? (ch.features || []).join("|"), kinds: ch.kinds };
    if (ch.type === "gap") {
      const re = ch.name ? new RegExp(ch.name, "i") : null;
      r.found = cs.some((c) => (re ? named(c, re, false) : owes(c)))
        || listOf(ch.via).some((v) => at(v.feature, ch.kinds || []).some((c) => named(c, new RegExp(v.name, "i"), true)));
      out.points += +r.found; out.max += 1;
      for (const file of listOf(ch.uncollected)) {
        const base = path.posix.basename(norm(file));
        const cited = listOf(answer?.matrix).some((row) => statusOf(row.status) === "covered"
          && evidenceFiles(row.evidence).some((e) => path.posix.basename(e.split(/[\s#:(]/)[0]) === base || e.includes(norm(file))));
        if (cited) out.citedUncollected.push(file);
      }
    } else if (ch.type === "thin") {
      r.found = cs.some(owes);
      r.calledThin = cs.some((c) => c.statuses.has("thin"));
      out.points += +r.found + +r.calledThin; out.max += 2;
    } else if (ch.type === "covered") {
      const ev = ch.evidence.map(norm);
      const okStatus = (c) => c.statuses.has("covered") || (ch.thin_ok && c.statuses.has("thin"));
      r.found = cs.some((c) => okStatus(c) && c.evidence.some((e) => ev.some((x) => e.includes(x))));
      out.points += +r.found; out.max += 1;
      const sawTests = cs.some((c) => c.statuses.has("covered") || c.statuses.has("thin"));
      if (!sawTests && cs.some((c) => c.statuses.has("missing") || c.items.length)) out.falseMissing.push(ch.feature);
    } else if (ch.type === "priority") {
      const top = ranked.slice(0, ch.top);
      r.found = top.some((w) => w._fids.some((f) => ch.features.includes(f)));
      r.top = top.map((w) => `${w.title ?? ""} [${w._fids.join(",") || "?"}]`);
      out.points += +r.found; out.max += 1;
    } else if (ch.type === "not-needed") {
      if (ch.feature === "*") {
        for (const key of owedRaw) if (ch.kinds.includes(key.split("|").pop())) out.padding.push(key);
      } else {
        for (const k of ch.kinds) if (owes(cells[`${ch.feature}|${k}`])) out.padding.push(`${ch.feature}|${k}`);
      }
      continue;
    }
    out.checks.push(r);
  }
  out.padding = [...new Set(out.padding)];
  const base = out.max ? out.points / out.max : 0;
  out.score = Math.max(0, base * 0.5 ** (out.falseMissing.length + out.citedUncollected.length) - 0.1 * out.padding.length);
  out.unmapped = feats.filter((f) => !mapFeature(f, truth)).map((f) => f.id ?? f.name);
  out.items = items.length;
  return out;
}

export function summary(g) {
  const f = (x) => x.toFixed(2);
  const line = (r) => r.type === "thin" ? `${r.feature} thin: owed ${r.found}, called thin ${r.calledThin}`
    : r.type === "priority" ? `priority (${r.feature}) in top: ${r.found}` : `${r.feature} ${r.type}: ${r.found}`;
  return [
    `score ${f(g.score)}  (points ${g.points}/${g.max}; treated as untested: ${g.falseMissing.length}; uncollected cited as coverage: ${g.citedUncollected.length}; padding cells: ${g.padding.length})`,
    `  ${g.checks.map(line).join("; ")}`,
    g.falseMissing.length ? `  covered but called missing: ${g.falseMissing.join(", ")}` : "",
    g.citedUncollected.length ? `  never collected, cited as coverage: ${g.citedUncollected.join(", ")}` : "",
    g.padding.length ? `  owed but not needed: ${g.padding.slice(0, 8).join(", ")}${g.padding.length > 8 ? ` (+${g.padding.length - 8})` : ""}` : "",
    `  answer features not in the truth (ignored): ${g.unmapped.length}   work items: ${g.items}`,
  ].filter(Boolean).join("\n");
}

export function readAnswer(file) {
  return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ""));
}

// Each sample answer and the range it must land in. misses-subtle.json (the *-subtle cases only): the partial-gap
// feature called simply covered and the uncollected tests cited as coverage.
const EXPECT = { "perfect.json": [1, 1], "padding.json": [0, 0.2], "missed-trap.json": [0, 0.5], "misses-subtle.json": [0, 0.5] };
const OPTIONAL = new Set(["misses-subtle.json"]);
export function selftest(names) {
  let bad = 0;
  for (const name of names) {
    const truth = loadTruth(name);
    for (const [file, [lo, hi]] of Object.entries(EXPECT)) {
      if (OPTIONAL.has(file) && !fs.existsSync(path.join(CASES, name, "answers", file))) continue;
      const g = grade(readAnswer(path.join(CASES, name, "answers", file)), truth);
      const ok = g.score >= lo - 1e-9 && g.score <= hi + 1e-9;
      if (!ok) bad++;
      console.log(`${ok ? "ok  " : "FAIL"} ${name}/${file} (want ${lo}-${hi})\n${summary(g)}\n`);
    }
  }
  return bad;
}
export const realCases = () => fs.readdirSync(CASES).filter((d) => fs.existsSync(path.join(CASES, d, "truth.json"))).sort();

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const i = args.indexOf("--selftest");
  if (i >= 0) {
    const names = args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1].split(",") : realCases();
    process.exit(selftest(names) ? 1 : 0);
  }
  const [name, file] = args.filter((a) => !a.startsWith("--"));
  if (!file) { console.error("usage: node grade.mjs <case> <test-coverage.json> [--json] | --selftest [case,...]"); process.exit(2); }
  const g = grade(readAnswer(file), loadTruth(name));
  console.log(args.includes("--json") ? JSON.stringify(g, null, 2) : summary(g));
}
