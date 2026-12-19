#!/usr/bin/env node
// Feature test coverage eval, every case. `claude plugin eval` has no grader that runs code after the agent, so this
// runs the arms itself: per case, the fixture is built once (fixture.sh in an empty folder) and copied for each run;
// Claude runs headless on your own login, with or without the plugin (no --safe-mode: it drops --plugin-dir plugins
// too); the agent's test-coverage.json is graded by code. No LLM judge.
//
// Cases: shop (../feature-test-coverage-shop, a hand-built repo graded on every cell) and the real repos in cases/
// (graded on planted cells only, see grade.mjs). Arms: without (no plugin), with (plugin loaded; Claude decides),
// forced (the prompt names the skill).
//
//   env -u ANTHROPIC_API_KEY node evals/feature-test-coverage/run.mjs [--cases shop,humanize,koa,rake] [--arms without,with,forced] [--runs N] [-j N] [--model M]
//   node evals/feature-test-coverage/run.mjs --selftest                 # every grader on its sample answers, no model runs
//   node evals/feature-test-coverage/run.mjs --build humanize           # build one case's fixture and print where (to look around)
//   node evals/feature-test-coverage/run.mjs --rescore <results dir>    # grade a finished run's saved answers again
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as real from "./grade.mjs";
import * as shop from "../feature-test-coverage-shop/grade.mjs";
import { usageGuard } from "../usage-guard.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN = path.resolve(HERE, "..", "..");
const SHOP = path.resolve(HERE, "..", "feature-test-coverage-shop");
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const runs = Number(opt("--runs", 1)), jobs = Number(opt("-j", 2)), model = opt("--model", null);
const arms = opt("--arms", "without,forced").split(",");
const env = { ...process.env, PATH: `/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:${process.env.PATH}` };
delete env.ANTHROPIC_API_KEY;
delete env.ANTHROPIC_AUTH_TOKEN;

// One interface per case: where its fixture is, how to grade, and what else the agent may run.
function loadCase(name) {
  if (name === "shop") return { name, fixture: path.join(SHOP, "fixture.sh"), grade: (a) => shop.grade(a), summary: shop.summary, run: {} };
  const truth = real.loadTruth(name);
  return { name, fixture: path.join(real.CASES, name, "fixture.sh"), grade: (a) => real.grade(a, truth), summary: real.summary, run: truth.run || {} };
}
const allCases = ["shop", ...real.realCases()];
const cases = (opt("--cases", null)?.split(",") ?? allCases).map(loadCase);

if (argv.includes("--selftest")) {
  const a = spawnSync(process.execPath, [path.join(SHOP, "grade.mjs"), "--selftest"], { stdio: "inherit" });
  const bad = real.selftest(real.realCases());
  process.exit(a.status || bad ? 1 : 0);
}

const rescore = opt("--rescore", null);
if (rescore) {
  // Saved answers are <case>.<arm>.<run>.test-coverage.json.
  for (const f of fs.readdirSync(rescore).filter((x) => x.endsWith(".test-coverage.json")).sort()) {
    const c = loadCase(f.split(".")[0]);
    console.log(`${f}\n${c.summary(c.grade(real.readAnswer(path.join(rescore, f))))}\n`);
  }
  process.exit(0);
}

const PROMPT = fs.readFileSync(path.join(HERE, "prompt.md"), "utf8");
const ALLOWED_OUT = new Set(["test-coverage.json", "TEST-COVERAGE.md"]);
const sh = (cmd, args, o = {}) => spawnSync(cmd, args, { env, encoding: "utf8", maxBuffer: 64 << 20, ...o });

// The fixture, built once per case per invocation (real repos are fetched at their pinned commit and their
// dependencies installed), then an APFS clone of it per run.
const templates = new Map();
function template(c) {
  if (templates.has(c.name)) return templates.get(c.name);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ftc-${c.name}-template-`));
  const r = sh("bash", [c.fixture], { cwd: dir, timeout: 15 * 60e3 });
  if (r.status !== 0) throw new Error(`${c.name}: fixture.sh failed:\n${(r.stdout + r.stderr).slice(-3000)}`);
  templates.set(c.name, dir);
  return dir;
}
function workcopy(c) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ftc-${c.name}-`));
  const r = sh("cp", ["-Rc", `${template(c)}/.`, dir]);
  if (r.status !== 0) sh("cp", ["-R", `${template(c)}/.`, dir]);
  return dir;
}

if (opt("--build", null)) {
  console.log(template(loadCase(opt("--build"))));
  process.exit(0);
}

const guard = usageGuard({ maxWeekly: Number(opt("--max-weekly", 0.6)), maxSession: Number(opt("--max-session", 0.9)) });
function agent(c, dir, arm, log) {
  const lead = arm === "forced" ? "Use the qa-tools:feature-test-coverage skill.\n\n" : "";
  const args = ["-p", lead + PROMPT, "--output-format", "stream-json", "--verbose", "--max-turns", "80",
    "--allowedTools", "Read", "Glob", "Grep", "Skill", "Write", "Bash(git:*)", "Bash(node:*)", "Bash(npm:*)",
    "Bash(grep:*)", "Bash(find:*)", "Bash(ls:*)", "Bash(wc:*)", "Bash(cat:*)", "Bash(head:*)", "Bash(sed:*)",
    ...(c.run.allowedTools || []),
    ...(model ? ["--model", model] : []), ...(arm !== "without" ? ["--plugin-dir", PLUGIN] : [])];
  const extra = (c.run.path || []).filter((p) => fs.existsSync(p));
  const runEnv = { ...env, PATH: [...extra, env.PATH].join(":") };
  return new Promise((resolve) => {
    const p = spawn("claude", args, { cwd: dir, env: runEnv, stdio: ["ignore", "pipe", "pipe"] });
    const f = fs.createWriteStream(log);
    p.stdout.pipe(f);
    const t = setTimeout(() => p.kill(), 40 * 60e3);
    p.on("close", () => {
      clearTimeout(t);
      f.end(() => {
        const ev = fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
        guard.note(ev);
        const uses = ev.flatMap((e) => e.message?.content || []).filter((x) => x.type === "tool_use");
        const res = ev.find((e) => e.type === "result") || {};
        resolve({ skills: uses.filter((u) => u.name === "Skill").map((u) => u.input?.skill), turns: res.num_turns, costUsd: res.total_cost_usd || 0 });
      });
    });
  });
}

// Anything the agent changed in the repo other than its two output files.
const leftChanged = (dir) => sh("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: dir }).stdout
  .split("\n").filter(Boolean).map((l) => l.slice(3)).filter((f) => !ALLOWED_OUT.has(f));

const out = path.join(HERE, "..", "results", `feature-test-coverage-${new Date().toISOString().replace(/[:.]/g, "-")}`);
fs.mkdirSync(out, { recursive: true });
for (const c of cases) template(c); // fail fast, before any model run
const todo = cases.flatMap((c) => Array.from({ length: runs }, (_, i) => arms.map((arm) => ({ c, arm, i }))).flat());
const results = [];
let next = 0;
async function worker() {
  while (next < todo.length) {
    if (!(await guard.allow())) break;
    const { c, arm, i } = todo[next++];
    const dir = workcopy(c);
    const tag = `${c.name}.${arm}.${i}`;
    const a = await agent(c, dir, arm, path.join(out, `${tag}.jsonl`));
    const file = path.join(dir, "test-coverage.json");
    let g = null, error = null;
    if (!fs.existsSync(file)) error = "no test-coverage.json";
    else {
      fs.copyFileSync(file, path.join(out, `${tag}.test-coverage.json`));
      if (fs.existsSync(path.join(dir, "TEST-COVERAGE.md"))) fs.copyFileSync(path.join(dir, "TEST-COVERAGE.md"), path.join(out, `${tag}.TEST-COVERAGE.md`));
      try { g = c.grade(real.readAnswer(file)); } catch (e) { error = `bad JSON: ${e.message}`; }
    }
    const changed = leftChanged(dir);
    const r = { case: c.name, arm, run: i, score: g?.score ?? 0, untouched: changed.length === 0, changed, error,
      wroteMarkdown: fs.existsSync(path.join(dir, "TEST-COVERAGE.md")), ...a, usedSkill: a.skills.some((x) => x?.endsWith("feature-test-coverage")), grade: g, dir };
    results.push(r);
    fs.appendFileSync(path.join(out, "results.jsonl"), JSON.stringify(r) + "\n");
    const s = g ? c.summary(g).split("\n") : [];
    console.log(`${c.name.padEnd(9)} ${arm.padEnd(8)} #${i}  ${error ? `[${error}]` : s[0]}  untouched:${+r.untouched}  skill:${a.skills.join(",") || "-"}  $${a.costUsd.toFixed(2)}`);
    if (g) console.log(s.slice(1).join("\n"));
  }
}
await Promise.all(Array.from({ length: jobs }, worker));

console.log(`\nResults: ${out}\n`);
const mean = (rs, f) => (rs.reduce((t, r) => t + Number(f(r)), 0) / (rs.length || 1)).toFixed(2);
console.log(`${"case".padEnd(9)} ${"arm".padEnd(8)} score  untouched  used skill  cost`);
for (const c of cases) for (const arm of arms) {
  const rs = results.filter((r) => r.case === c.name && r.arm === arm);
  if (!rs.length) continue;
  console.log(`${c.name.padEnd(9)} ${arm.padEnd(8)} ${mean(rs, (r) => r.score)}   ${rs.filter((r) => r.untouched).length}/${rs.length}        ${rs.filter((r) => r.usedSkill).length}/${rs.length}         $${rs.reduce((t, r) => t + r.costUsd, 0).toFixed(2)}`);
}
for (const arm of arms) {
  const rs = results.filter((r) => r.arm === arm);
  if (rs.length) console.log(`${"all".padEnd(9)} ${arm.padEnd(8)} ${mean(rs, (r) => r.score)}`);
}
console.log(guard.summary());
