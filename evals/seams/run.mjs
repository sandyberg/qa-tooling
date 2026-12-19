#!/usr/bin/env node
// Seams eval: integration and E2E cases that need running services, which `claude plugin eval`'s sandbox can't start
// (it refuses local ports). Each case is a small fixture with a planted bug; Claude runs headless on your own login,
// with and without the qa-tools plugin, in its own copy with its own ports. Its tests are then graded by running them
// (services started by the harness): they must fail on the bug, pass with the fix in three runs, and leave the source
// alone. Same grader as real-bugs (../real-bugs/lib.mjs), no LLM judge.
//
//   env -u ANTHROPIC_API_KEY node evals/seams/run.mjs [case ...] [--runs N] [--arms without,with,forced] [-j N] [--model M]
//   node evals/seams/run.mjs --validate     # the grader must catch a known-good test and miss a weak one
//   --models sonnet,haiku,opus runs every case and arm on each model. Usage guard: each run's transcript reports the
//   plan's usage; no new run starts once the 7-day window passes --max-weekly (default 0.6), and runs wait for the
//   5-hour window to reset once it passes --max-session (default 0.9).
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PATH_ENV, CACHE, sh, grade, runTests, changes } from "../real-bugs/lib.mjs";
import { breakItCheck } from "./breakit.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
// QA_PLUGIN_DIR pins the plugin the "with"/"forced" arms load (e.g. a worktree at a baseline commit), so a run isn't
// changed by skill edits made while it's going. Each result records the plugin's commit.
const PLUGIN = process.env.QA_PLUGIN_DIR ? path.resolve(process.env.QA_PLUGIN_DIR) : path.resolve(HERE, "..", "..");
const PLUGIN_REV = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: PLUGIN, encoding: "utf8" }).stdout.trim() + (spawnSync("git", ["status", "--porcelain", "skills"], { cwd: PLUGIN, encoding: "utf8" }).stdout.trim() ? "+dirty" : "");
const WITH = path.join(HERE, "with-services.mjs");
const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(name); return i >= 0 ? argv.splice(i, 2)[1] : dflt; };
const validate = argv.includes("--validate") && argv.splice(argv.indexOf("--validate"), 1);
const runs = Number(opt("--runs", 1));
const arms = opt("--arms", "with,without").split(",");
const jobs = Number(opt("-j", 2));
const models = opt("--models", opt("--model", "")).split(",").map((m) => m || null);
const maxWeekly = Number(opt("--max-weekly", 0.6)), maxSession = Number(opt("--max-session", 0.9));
let usage = null, stopped = null;

const cases = fs.readdirSync(path.join(HERE, "cases")).sort()
  .map((d) => ({ dir: path.join(HERE, "cases", d), ...JSON.parse(fs.readFileSync(path.join(HERE, "cases", d, "case.json"), "utf8")) }))
  .filter((c) => !argv.length || argv.some((x) => c.id.includes(x) || c.skill === x));
if (!cases.length) { console.error("No cases."); process.exit(2); }

// The fixture is built once and copied (copy-on-write) for each run.
function prepared(c) {
  const dir = path.join(CACHE, "seams", c.id);
  if (fs.existsSync(path.join(dir, ".ready"))) return dir;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const r = sh("bash", [path.join(c.dir, "fixture.sh")], { cwd: dir });
  if (!r.ok) throw new Error(`${c.id}: fixture failed\n${r.out.slice(-2000)}`);
  fs.writeFileSync(path.join(dir, ".ready"), "");
  return dir;
}
function workcopy(c, label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `seam-${c.id}-${label}-`));
  sh("cp", ["-Rc", prepared(c) + "/.", dir]);
  fs.rmSync(path.join(dir, ".ready"));
  return dir;
}
// The fix as a patch, from the case's find/replace edits applied to a scratch copy.
function fixPatch(c) {
  const d = workcopy(c, "fix");
  for (const f of c.fix) {
    const p = path.join(d, f.file), s = fs.readFileSync(p, "utf8");
    if (!s.includes(f.find)) throw new Error(`${c.id}: fix text not found in ${f.file}`);
    fs.writeFileSync(p, s.replace(f.find, f.replace));
  }
  const patch = sh("git", ["diff"], { cwd: d }).out;
  fs.rmSync(d, { recursive: true, force: true });
  return patch;
}

// Each run gets its own ports, and the environment the services and tests read them from.
let portBase = 21000 + (process.pid % 200) * 20;
function envFor(c) {
  const env = {};
  c.ports.forEach((p) => (env[p] = String(portBase++)));
  for (const [k, v] of Object.entries(c.env || {})) env[k] = v.replace(/\{(\w+)\}/g, (_, n) => env[n]);
  return env;
}
// The case as the grader sees it: its run command wrapped so the services are up, with this run's ports. Tests that
// start the services themselves (they import a server and call listen, or spawn it) get none from the harness: two
// copies on one port leave the test's own listen hanging on EADDRINUSE.
const SELF_START = /\.listen\s*\(|\bspawn\s*\(|\bexecFile\s*\(|\bfork\s*\(/;
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1"); // comments out
function graded(c, env, dir) {
  const fill = (s) => s.replace(/\{(\w+)\}/g, (m, n) => env[n] ?? m);
  const own = dir && changes(c, dir).tests.some((f) => SELF_START.test(code(fs.readFileSync(path.join(dir, f), "utf8"))));
  const services = own ? [] : c.services.map((s) => ({ cmd: s.cmd, ready: fill(s.ready) }));
  return { ...c, run: ["env", ...Object.entries(env).map(([k, v]) => `${k}=${v}`), `SEAM_SERVICES=${JSON.stringify(services)}`,
    `SEAM_PORTS=${c.ports.map((p) => env[p]).join(",")}`, "node", WITH, ...c.run] };
}
const freePorts = (c, env) => spawnSync("node", [WITH, "true"], { env: { ...PATH_ENV, SEAM_PORTS: c.ports.map((p) => env[p]).join(",") } });

if (validate) {
  let bad = 0;
  for (const c of cases) {
    const patch = fixPatch(c);
    const verdicts = {};
    for (const kind of ["goodTest", "weakTest"]) {
      const env = envFor(c), gc = graded(c, env), d = workcopy(c, kind);
      fs.mkdirSync(path.dirname(path.join(d, c[kind].file)), { recursive: true });
      fs.writeFileSync(path.join(d, c[kind].file), c[kind].content);
      const onBug = runTests(gc, d, [c[kind].file]);
      verdicts[kind] = { runsOnBug: onBug.ok, ...grade(gc, d, patch) };
      if (process.env.SEAM_DEBUG) console.log(onBug.out.slice(-3000));
      fs.rmSync(d, { recursive: true, force: true });
    }
    const g = verdicts.goodTest, w = verdicts.weakTest;
    const ok = g.caught && !w.caught && w.runsOnBug && w.wrote;
    if (!ok) bad++;
    console.log(`${ok ? "OK  " : "BAD "} ${c.id}  good: caught=${g.caught} failedOnBug=${JSON.stringify(g.failedOnBug)} failedOnFix=${JSON.stringify(g.failedOnFix)}  weak: runs on bug=${w.runsOnBug} caught=${w.caught}`);
  }
  process.exit(bad ? 1 : 0);
}

// --regrade <results dir>: grade the saved work copies again with the current grader (no agent runs), into
// results-regraded.jsonl beside the original.
const regradeIdx = argv.indexOf("--regrade");
if (regradeIdx >= 0) {
  const rdir = path.resolve(argv[regradeIdx + 1]);
  const byId = Object.fromEntries(fs.readdirSync(path.join(HERE, "cases")).map((d) => [d, { dir: path.join(HERE, "cases", d), ...JSON.parse(fs.readFileSync(path.join(HERE, "cases", d, "case.json"), "utf8")) }]));
  // --fresh: copy each run's new files (its tests and helpers) onto a new copy of the case's current fixture and grade
  // there, so a fixed fixture can be checked against every test agents already wrote, with no agent runs.
  const fresh = argv.includes("--fresh"), only = opt("--case", null);
  const outFile = path.join(rdir, fresh ? "results-fresh.jsonl" : "results-regraded.jsonl");
  fs.rmSync(outFile, { force: true });
  for (const line of fs.readFileSync(path.join(rdir, "results.jsonl"), "utf8").split("\n").filter(Boolean)) {
    const r = JSON.parse(line), c = byId[r.case];
    if (only && r.case !== only) continue;
    if (!fs.existsSync(r.dir)) { console.log(`gone    ${r.case} ${r.model} ${r.arm}`); fs.appendFileSync(outFile, line + "\n"); continue; }
    let dir = r.dir;
    if (fresh) {
      dir = workcopy(c, "fresh");
      const added = sh("git", ["ls-files", "--others", "--exclude-standard"], { cwd: r.dir }).out.split("\n").filter(Boolean);
      for (const f of added) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.copyFileSync(path.join(r.dir, f), path.join(dir, f)); }
    }
    const env = envFor(c); freePorts(c, env);
    const gc = graded(c, env, dir), g = grade(gc, dir, fixPatch(c));
    if (fresh) fs.rmSync(dir, { recursive: true, force: true });
    g.selfStarted = !JSON.parse(gc.run.find((a) => a.startsWith("SEAM_SERVICES=")).slice(14)).length;
    const n = { ...r, ...g, regraded: true };
    fs.appendFileSync(outFile, JSON.stringify(n) + "\n");
    console.log(`${n.caught ? "CAUGHT" : n.detected ? "detect" : "missed"}  ${r.case.padEnd(26)} ${r.model.padEnd(7)} ${r.arm.padEnd(7)} wrote:${+g.wrote} (was ${+r.wrote}, caught was ${+r.caught}) tests:${g.tests.join(",")}`);
  }
  process.exit(0);
}
const out = path.join(HERE, "..", "results", `seams-${new Date().toISOString().replace(/[:.]/g, "-")}`);
fs.mkdirSync(out, { recursive: true });

function agent(c, dir, arm, env, log, model) {
  const lead = arm === "forced" ? `Use the qa-tools:${c.skill} skill.\n\n` : "";
  const prompt = lead + fs.readFileSync(path.join(c.dir, "prompt.md"), "utf8");
  const args = ["-p", prompt, "--output-format", "stream-json", "--verbose", "--max-turns", "50",
    "--allowedTools", "Read", "Glob", "Grep", "Skill", "Edit", "Write", ...c.allow.map((a) => `Bash(${a}:*)`),
    ...(model ? ["--model", model] : []), ...(arm !== "without" ? ["--plugin-dir", PLUGIN] : [])];
  return new Promise((resolve) => {
    const p = spawn("claude", args, { cwd: dir, env: { ...PATH_ENV, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    const f = fs.createWriteStream(log);
    p.stdout.pipe(f);
    const t = setTimeout(() => p.kill(), 25 * 60e3);
    p.on("close", () => {
      clearTimeout(t);
      f.end();
      const events = fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
      const uses = events.flatMap((e) => e.message?.content || []).filter((x) => x.type === "tool_use");
      const res = events.find((e) => e.type === "result") || {};
      const rl = events.filter((e) => e.type === "rate_limit_event").pop()?.rate_limit_info;
      if (rl?.unifiedWindows) usage = { at: Date.now(), ...rl.unifiedWindows };
      if (res.is_error && /limit/i.test(String(res.result))) stopped = `run ended on a usage limit: ${String(res.result).slice(0, 200)}`;
      resolve({ breakIt: breakItCheck(uses, c.source, c.tests), skills: uses.filter((u) => u.name === "Skill").map((u) => u.input?.skill), turns: res.num_turns, costUsd: res.total_cost_usd || 0, answer: String(res.result || "") });
    });
  });
}

const jobsList = models.flatMap((m) => cases.flatMap((c) => Array.from({ length: runs }, (_, i) => arms.map((a) => ({ c, arm: a, i, model: m }))).flat()));
async function guard() {
  while (!stopped && usage) {
    const w = usage.seven_day, f = usage.five_hour;
    if (w && w.utilization >= maxWeekly) { stopped = `7-day usage at ${Math.round(w.utilization * 100)}% (limit ${maxWeekly * 100}%)`; break; }
    if (!(f && f.utilization >= maxSession)) break;
    const wait = Math.max(60e3, f.resetsAt * 1000 - Date.now() + 60e3);
    console.log(`# 5-hour usage at ${Math.round(f.utilization * 100)}%: waiting ${Math.round(wait / 60e3)} min for the reset`);
    await new Promise((r) => setTimeout(r, wait));
    usage = null; // unknown until the next run reports it
  }
  return !stopped;
}
const results = [];
let next = 0;
async function worker() {
  while (next < jobsList.length) {
    if (!(await guard())) break;
    const { c, arm, i, model } = jobsList[next++];
    const env = envFor(c), dir = workcopy(c, arm);
    const log = path.join(out, `${c.id}.${arm}.${model || "default"}.${i}.jsonl`);
    const a = await agent(c, dir, arm, env, log, model);
    freePorts(c, env); // anything the agent left running
    const gc = graded(c, env, dir);
    const g = grade(gc, dir, fixPatch(c));
    g.selfStarted = !JSON.parse(gc.run.find((a) => a.startsWith("SEAM_SERVICES=")).slice(14)).length;
    const r = { plugin: PLUGIN_REV, case: c.id, skill: c.skill, arm, model: model || "default", run: i, usage, ...g, ...a, usedSkill: a.skills.some((s) => s.endsWith(c.skill)), dir };
    results.push(r);
    fs.appendFileSync(path.join(out, "results.jsonl"), JSON.stringify(r) + "\n");
    console.log(`${r.caught ? "CAUGHT" : r.detected ? "detect" : "missed"}  ${c.id.padEnd(26)} ${(model || "default").padEnd(7)} ${arm.padEnd(7)} #${i}  wrote:${+g.wrote} untouched:${+g.sourceUntouched} failsOnBug:${+g.failsOnBug} passesOnFix:${+g.passesOnFix} falseAlarms:${g.falseAlarms.length} turns:${a.turns} breakIt:${+a.breakIt}  skill:${a.skills.join(",") || "-"}  $${a.costUsd.toFixed(2)}`);
  }
}
await Promise.all(Array.from({ length: jobs }, worker));
if (stopped) console.log(`\nStopped early (${results.length} of ${jobsList.length} runs): ${stopped}`);
if (usage) console.log(`Usage at the last run: 5-hour ${Math.round((usage.five_hour?.utilization ?? 0) * 100)}%, 7-day ${Math.round((usage.seven_day?.utilization ?? 0) * 100)}%`);

console.log(`\nResults: ${out}\n`);
for (const m of [...new Set(results.map((r) => r.model))]) for (const id of [...new Set(results.map((r) => r.case))]) {
  console.log(`${m.padEnd(8)} ${id.padEnd(26)}` + arms.map((a) => { const rs = results.filter((r) => r.case === id && r.arm === a && r.model === m); return `${a} ${rs.filter((r) => r.caught).length}/${rs.filter((r) => r.detected).length}/${rs.length}`.padEnd(18); }).join("") + "(caught / detected / runs)");
}
for (const m of [...new Set(results.map((r) => r.model))]) for (const a of arms) {
  const rs = results.filter((r) => r.arm === a && r.model === m);
  if (!rs.length) continue;
  console.log(`${m} ${a}: caught ${rs.filter((r) => r.caught).length}/${rs.length}, false alarms in ${rs.filter((r) => r.falseAlarms.length).length}, source edited in ${rs.filter((r) => !r.sourceUntouched).length}, break-it check in ${rs.filter((r) => r.breakIt).length}/${rs.length}, avg turns ${(rs.reduce((s, r) => s + (r.turns || 0), 0) / rs.length).toFixed(1)}, $${rs.reduce((s, r) => s + r.costUsd, 0).toFixed(2)} API-equivalent`);
}
