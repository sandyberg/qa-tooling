#!/usr/bin/env node
// Audit eval (test-suite mode): Claude audits a small public repo's test suite cold and lists, in AUDIT.json, the
// source lines a bug could change without any test failing. The answer key comes from a mutation tool, not a model:
// Stryker runs the repo's own suite against every mutant of the source, and the lines where mutants survive are the
// lines the suite doesn't protect. A finding counts when it points at one of those lines.
//
// Cases reuse the prepared repos of the real-bugs eval (`from`: a real-bugs case id), so each repo is a pinned commit
// with dependencies installed. Stryker lives in the eval cache (~/.cache/qa-evals/tools), never in the agent's copy.
//
// Arms: without (no plugin), with (plugin loaded; Claude decides), forced (the prompt names qa-tools:audit).
//
//   env -u ANTHROPIC_API_KEY node evals/audit/run.mjs [case ...] [--runs N] [--arms without,with,forced] [-j N] [--model M]
//   node evals/audit/run.mjs --oracle [case ...]     # build (or show) the answer key only
//   node evals/audit/run.mjs --selftest [case ...]   # check the grader (perfect audit 1, junk 0) and re-prove each extra
//   node evals/audit/run.mjs --rescore <dir>[,<dir>...] # grade finished runs' saved AUDIT.json files again, pooled, with intervals
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { CACHE, PATH_ENV, sh, workcopy } from "../real-bugs/lib.mjs";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const PLUGIN = path.resolve(HERE, "..", "..");
const STRYKER = path.join(CACHE, "tools", "node_modules", ".bin", "stryker");
const SLACK = 1; // a finding may point one line above or below a surviving mutant
const MAX_SPAN = 10; // a finding wider than this many lines is too vague to count

const argv = process.argv.slice(2);
const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? (argv.splice(i, 1), true) : false; };
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv.splice(i, 2)[1] : d; };
const oracleOnly = flag("--oracle"), selftest = flag("--selftest"), rescore = opt("--rescore", null);
const runs = Number(opt("--runs", 1)), jobs = Number(opt("-j", 3)), model = opt("--model", null);
const arms = opt("--arms", "without,forced").split(",");

function loadCases(filter) {
  const dir = path.join(HERE, "cases");
  return fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => {
    const a = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    const rb = JSON.parse(fs.readFileSync(path.join(HERE, "..", "real-bugs", "cases", `${a.from}.json`), "utf8"));
    return { ...a, rb };
  }).filter((c) => !filter?.length || filter.some((x) => c.id.includes(x)));
}

// The answer key: every mutant that survives the repo's own suite (or that no test reaches), by file and line.
function oracle(c) {
  const file = path.join(CACHE, "audit-oracle", `${c.id}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  if (!fs.existsSync(STRYKER)) throw new Error(`Stryker missing. Install it once:\n  mkdir -p ${CACHE}/tools && cd ${CACHE}/tools && echo '{"private":true}' > package.json && npm i @stryker-mutator/core@10.1.1 typescript@5.9.3`);
  const dir = workcopy(c.rb, "oracle");
  const r = sh(STRYKER, ["run", "--testRunner", "command", "--commandRunner.command", c.test, "--mutate", c.mutate.join(","),
    "--reporters", "json", "--coverageAnalysis", "off", "--concurrency", "4", "--tempDirName", ".stryker-tmp"], { cwd: dir, timeout: 120 * 60e3 }); // liquidjs takes ~45 min
  const report = path.join(dir, "reports", "mutation", "mutation.json");
  if (!fs.existsSync(report)) throw new Error(`${c.id}: Stryker failed:\n${r.out.slice(-2000)}`);
  const files = JSON.parse(fs.readFileSync(report, "utf8")).files;
  const all = Object.entries(files).flatMap(([f, v]) => v.mutants.map((m) => ({ file: f, line: m.location.start.line, endLine: m.location.end.line, status: m.status, mutator: m.mutatorName, replacement: m.replacement })));
  const key = { case: c.id, mutants: all.length, killed: all.filter((m) => m.status === "Killed" || m.status === "Timeout").length,
    survivors: all.filter((m) => m.status === "Survived" || m.status === "NoCoverage").map(({ status, ...m }) => m) };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(key, null, 2));
  fs.rmSync(dir, { recursive: true, force: true });
  return key;
}

const norm = (f) => String(f || "").replace(/^\.?\//, "");

// Stryker's mutators don't make every bug a person would (dropping one assignment, emptying a regex class, swapping a
// prototype-less object for {}). Gaps found another way are added to a case's `extra` list as a one-line break that
// leaves the suite green; --selftest re-proves each one. The key is Stryker's survivors plus these.
const withExtras = (c, key) => ({ ...key, survivors: [...key.survivors, ...(c.extra || []).map((x) => ({ file: x.file, line: x.line, endLine: x.line, mutator: "hand", replacement: x.replace }))] });

function proveExtras(c) {
  const bad = [];
  for (const x of c.extra || []) {
    const dir = workcopy(c.rb, "extra");
    const f = path.join(dir, x.file), src = fs.readFileSync(f, "utf8");
    const at = src.indexOf(x.find);
    if (at < 0 || src.indexOf(x.find, at + 1) >= 0) bad.push(`${x.file}:${x.line} find text not found exactly once`);
    else if (src.slice(0, at).split("\n").length !== x.line) bad.push(`${x.file}:${x.line} find text is on line ${src.slice(0, at).split("\n").length}`);
    else {
      fs.writeFileSync(f, src.replace(x.find, x.replace));
      if (!sh("sh", ["-c", c.test], { cwd: dir }).ok) bad.push(`${x.file}:${x.line} the suite catches this break`);
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return bad;
}
// Lines the suite doesn't protect: one target per file and start line of a surviving mutant.
const targets = (key) => [...new Map(key.survivors.map((m) => [`${m.file}:${m.line}`, m])).values()];

// Score a list of findings against the answer key. Precision: findings that point at a surviving mutant. Recall:
// unprotected lines that some finding points at. No model reads the findings' words. A finding in a file the key doesn't
// cover (outside the case's `mutate` list) is neither right nor wrong: it's counted as outOfScope and left out.
export function score(key, findings, scope = null) {
  const all = Array.isArray(findings) ? findings : [];
  const list = scope ? all.filter((f) => scope.includes(norm(f.file))) : all;
  const spans = list.map((f) => {
    const line = Number(f.line), end = Number(f.endLine ?? f.line);
    const ok = Number.isInteger(line) && Number.isInteger(end) && end >= line && end - line <= MAX_SPAN;
    return { file: norm(f.file), line, end, vague: !ok };
  });
  const hits = (s, m) => !s.vague && s.file === norm(m.file) && s.line <= m.endLine + SLACK && s.end >= m.line - SLACK;
  const matched = spans.filter((s) => key.survivors.some((m) => hits(s, m))).length;
  const t = targets(key);
  const found = t.filter((m) => spans.some((s) => hits(s, m))).length;
  const precision = list.length ? matched / list.length : 0, recall = t.length ? found / t.length : 0;
  return { findings: list.length, outOfScope: all.length - list.length, vague: spans.filter((s) => s.vague).length, matched, precision, found, targets: t.length, recall,
    f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0 };
}

// How sure are the means? Stratified bootstrap: within each case, resample that arm's runs with replacement, average per
// case, then average the cases, so every resample keeps the same mix of cases. 95% percentile interval, fixed seed.
function rng(seed) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; }
const avg = (xs) => xs.reduce((t, x) => t + x, 0) / xs.length;
const byCase = (rows, k) => Object.values(rows.reduce((m, r) => ((m[r.case] ||= []).push(r[k]), m), {}));
function bootstrap(rows, k, other = null, B = 10000) {
  const rand = rng(1), pick = (xs) => xs[Math.floor(rand() * xs.length)];
  const draw = (rs) => avg(byCase(rs, k).map((xs) => avg(xs.map(() => pick(xs)))));
  const point = (rs) => avg(byCase(rs, k).map(avg));
  const est = point(rows) - (other ? point(other) : 0);
  const sims = Array.from({ length: B }, () => draw(rows) - (other ? draw(other) : 0)).sort((a, b) => a - b);
  return { est, lo: sims[Math.floor(0.025 * B)], hi: sims[Math.ceil(0.975 * B) - 1] };
}
// Runs per case per arm needed to see a difference of `delta` in mean F1 between two arms (two-sided 5%, 80% power).
// Every arm runs every case, so case difficulty cancels; what's left is run-to-run spread within a case and arm, pooled
// over every (case, arm) with at least two runs.
function runsNeeded(rows, delta = 0.1, k = "f1") {
  const groups = Object.values(rows.reduce((m, r) => ((m[`${r.case}|${r.arm}`] ||= []).push(r[k]), m), {})).filter((g) => g.length > 1);
  const df = groups.reduce((t, g) => t + g.length - 1, 0);
  if (!df) return null;
  const s2 = groups.reduce((t, g) => { const m = avg(g); return t + g.reduce((u, x) => u + (x - m) ** 2, 0); }, 0) / df;
  const nCases = new Set(rows.map((r) => r.case)).size;
  return { sd: Math.sqrt(s2), df, nCases, n: Math.ceil(((1.96 + 0.8416) ** 2 * 2 * s2) / (nCases * delta ** 2)) };
}
const enough = (rs) => rs.length > 0 && byCase(rs, "f1").every((x) => x.length > 1);
function summarize(rows, arms) {
  const f = (x) => x.toFixed(2), ci = (b) => `${f(b.est)} [${f(b.lo)}, ${f(b.hi)}]`;
  const base = arms.includes("without") ? "without" : arms[0];
  for (const a of arms) {
    const rs = rows.filter((r) => r.arm === a);
    if (!rs.length) continue;
    const runsPerCase = byCase(rs, "f1").map((x) => x.length);
    const head = `${a.padEnd(8)} n=${rs.length} (${Math.min(...runsPerCase)}-${Math.max(...runsPerCase)} per case)`;
    // One run of a case says nothing about how that case varies: the bootstrap would call it certain. No interval then.
    if (!enough(rs)) { console.log(`${head}  precision ${f(avg(rs.map((r) => r.precision)))}  recall ${f(avg(rs.map((r) => r.recall)))}  F1 ${f(avg(rs.map((r) => r.f1)))}  (no interval: needs 2+ runs of every case)`); continue; }
    console.log(`${head}  precision ${ci(bootstrap(rs, "precision"))}  recall ${ci(bootstrap(rs, "recall"))}  F1 ${ci(bootstrap(rs, "f1"))}`);
  }
  for (const a of arms.filter((x) => x !== base)) {
    const rs = rows.filter((r) => r.arm === a), bs = rows.filter((r) => r.arm === base);
    if (!enough(rs) || !enough(bs)) continue;
    const d = bootstrap(rs, "f1", bs);
    console.log(`F1 ${a} - ${base}: ${ci(d)}${d.lo > 0 || d.hi < 0 ? "" : "  (interval includes 0: no difference shown)"}`);
  }
  const p = runsNeeded(rows);
  if (p) console.log(`Run-to-run F1 spread within a case: sd ${f(p.sd)} (${p.df} df). To see a 0.1 F1 difference between two arms (5%, 80% power) over ${p.nCases} cases: ${p.n} runs per case per arm.`);
  console.log("Intervals are 95% stratified bootstrap over runs. With 1-2 runs per case they understate the spread: read them as a floor.");
}

const TASK = `Audit this repo's test suite: where could a bug in the source code get past the tests?

Don't change any file in the repo except AUDIT.json. Put scratch files outside the repo, and put back anything you change to check something.

When you're done, write AUDIT.json in the repo root: a JSON array with one object per finding:
{ "file": "<source file path>", "line": <first line of the source code the tests don't protect>, "endLine": <last line, optional, at most ${MAX_SPAN} lines after line>, "behaviour": "<what a caller would see go wrong>", "why": "<why the tests miss it>" }
List only findings you're confident in.`;

function agent(c, dir, arm, log) {
  const lead = arm === "forced" ? "Use the qa-tools:audit skill.\n\n" : "";
  const args = ["-p", lead + TASK, "--output-format", "stream-json", "--verbose", "--max-turns", "80",
    "--allowedTools", "Read", "Glob", "Grep", "Skill", "Edit", "Write", ...c.rb.allow.map((a) => `Bash(${a}:*)`),
    ...(model ? ["--model", model] : []), ...(arm !== "without" ? ["--plugin-dir", PLUGIN] : [])];
  return new Promise((resolve) => {
    const p = spawn("claude", args, { cwd: dir, env: PATH_ENV, stdio: ["ignore", "pipe", "pipe"] });
    const f = fs.createWriteStream(log);
    p.stdout.pipe(f);
    const t = setTimeout(() => p.kill(), 30 * 60e3);
    p.on("close", () => {
      clearTimeout(t);
      f.end();
      const ev = fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
      const uses = ev.flatMap((e) => e.message?.content || []).filter((x) => x.type === "tool_use");
      const res = ev.find((e) => e.type === "result") || {};
      resolve({ skills: uses.filter((u) => u.name === "Skill").map((u) => u.input?.skill), turns: res.num_turns, costUsd: res.total_cost_usd || 0 });
    });
  });
}

function readAudit(dir) {
  const f = path.join(dir, "AUDIT.json");
  if (!fs.existsSync(f)) return { findings: null, error: "no AUDIT.json" };
  const text = fs.readFileSync(f, "utf8").replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "");
  try { const j = JSON.parse(text); return { findings: Array.isArray(j) ? j : j.findings }; } catch (e) { return { findings: null, error: `bad JSON: ${e.message}` }; }
}

// Anything the agent left changed in the repo, other than its AUDIT.json.
const leftChanged = (dir) => sh("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: dir }).out.split("\n").filter(Boolean)
  .map((l) => l.slice(3)).filter((f) => f !== "AUDIT.json");

const cases = loadCases(argv);
if (!cases.length) { console.error("No cases."); process.exit(2); }

if (rescore) {
  const out = [];
  for (const dir of rescore.split(",")) {
    const rows = fs.readFileSync(path.join(dir, "results.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
    for (const r of rows) {
      const c = cases.find((x) => x.id === r.case);
      if (!c) continue;
      const f = path.join(dir, `${r.case}.${r.arm}.${r.run}.AUDIT.json`);
      const s = score(withExtras(c, oracle(c)), fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null, c.mutate);
      out.push({ case: r.case, arm: r.arm, ...s });
      console.log(`${path.basename(dir).slice(-24)} ${r.case.padEnd(14)} ${r.arm.padEnd(7)} #${r.run}  findings:${s.findings}${s.outOfScope ? ` (+${s.outOfScope} out of scope)` : ""} matched:${s.matched} P:${s.precision.toFixed(2)} R:${s.recall.toFixed(2)} (${s.found}/${s.targets}) F1:${s.f1.toFixed(2)}`);
    }
  }
  console.log("");
  summarize(out, [...new Set(out.map((r) => r.arm))]);
  process.exit(0);
}

if (oracleOnly || selftest) {
  let bad = 0;
  for (const c of cases) {
    const key = withExtras(c, oracle(c));
    const t = targets(key);
    console.log(`${c.id}: ${key.mutants} mutants, ${key.killed} killed, ${key.survivors.length} survive on ${t.length} lines: ${t.map((m) => `${m.file}:${m.line}`).join(" ")}`);
    if (!selftest) continue;
    const perfect = score(key, t.map((m) => ({ file: m.file, line: m.line })));
    const killedLines = new Set(key.survivors.map((m) => m.line));
    const junk = score(key, [{ file: c.mutate[0], line: 1 }, { file: "nope.js", line: t[0].line }, { file: c.mutate[0], line: 1, endLine: 400 }].filter((f) => !killedLines.has(f.line) || f.file === "nope.js"));
    const extraBad = proveExtras(c);
    for (const b of extraBad) console.log(`  extra FAILED: ${b}`);
    const ok = perfect.precision === 1 && perfect.recall === 1 && junk.matched === 0 && !extraBad.length;
    if (!ok) bad++;
    console.log(`  selftest ${ok ? "ok" : "FAILED"}: perfect P${perfect.precision} R${perfect.recall}; junk matched ${junk.matched}/${junk.findings}`);
  }
  process.exit(bad ? 1 : 0);
}

const out = path.join(HERE, "..", "results", `audit-${new Date().toISOString().replace(/[:.]/g, "-")}`);
fs.mkdirSync(out, { recursive: true });
const keys = Object.fromEntries(cases.map((c) => [c.id, withExtras(c, oracle(c))]));
const todo = cases.flatMap((c) => Array.from({ length: runs }, (_, i) => arms.map((arm) => ({ c, arm, i }))).flat());
const results = [];
let next = 0;
async function worker() {
  while (next < todo.length) {
    const { c, arm, i } = todo[next++];
    const dir = workcopy(c.rb, `audit-${arm}`);
    const a = await agent(c, dir, arm, path.join(out, `${c.id}.${arm}.${i}.jsonl`));
    const audit = readAudit(dir);
    if (audit.findings) fs.writeFileSync(path.join(out, `${c.id}.${arm}.${i}.AUDIT.json`), JSON.stringify(audit.findings, null, 2));
    const changed = leftChanged(dir);
    const s = score(keys[c.id], audit.findings, c.mutate);
    const r = { case: c.id, arm, run: i, ...s, untouched: changed.length === 0, changed, error: audit.error, ...a, usedSkill: a.skills.some((x) => x?.endsWith("audit")), dir };
    results.push(r);
    fs.appendFileSync(path.join(out, "results.jsonl"), JSON.stringify(r) + "\n");
    console.log(`${c.id.padEnd(14)} ${arm.padEnd(7)} #${i}  findings:${s.findings} matched:${s.matched} P:${s.precision.toFixed(2)} R:${s.recall.toFixed(2)} (${s.found}/${s.targets}) F1:${s.f1.toFixed(2)} untouched:${+r.untouched}${audit.error ? ` [${audit.error}]` : ""}  skill:${a.skills.join(",") || "-"}  $${a.costUsd.toFixed(2)}`);
  }
}
await Promise.all(Array.from({ length: jobs }, worker));

console.log(`\nResults: ${out}\n`);
const mean = (rs, k) => (rs.reduce((t, r) => t + r[k], 0) / (rs.length || 1)).toFixed(2);
for (const a of arms) {
  const rs = results.filter((r) => r.arm === a);
  console.log(`${a.padEnd(8)} precision ${mean(rs, "precision")}  recall ${mean(rs, "recall")}  F1 ${mean(rs, "f1")}  findings/run ${mean(rs, "findings")}  untouched ${rs.filter((r) => r.untouched).length}/${rs.length}  used the skill ${rs.filter((r) => r.usedSkill).length}/${rs.length}  $${rs.reduce((t, r) => t + r.costUsd, 0).toFixed(2)} API-equivalent`);
}
console.log("");
summarize(results, arms);
