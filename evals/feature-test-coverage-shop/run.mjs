#!/usr/bin/env node
// Feature test coverage eval. `claude plugin eval` has no grader that runs code after the agent, so this runs the arms
// itself: a fresh fixture repo per run (fixture.sh), Claude headless on your own login, with or without the plugin
// (no --safe-mode: it drops --plugin-dir plugins too), then grade.mjs scores the agent's test-coverage.json against
// truth.json. No LLM judge.
//
// Arms: without (no plugin), with (plugin loaded; Claude decides), forced (the prompt names the skill).
//
//   env -u ANTHROPIC_API_KEY node evals/feature-test-coverage-shop/run.mjs [--runs N] [--arms without,with,forced] [-j N] [--model M]
//   node evals/feature-test-coverage-shop/run.mjs --selftest     # the grader on the sample answers, no model runs
//   node evals/feature-test-coverage-shop/run.mjs --rescore <dir> # grade a finished run's saved answers again
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { grade, readAnswer, summary } from "./grade.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN = path.resolve(HERE, "..", "..");
const CASE = path.basename(HERE);
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const runs = Number(opt("--runs", 1)), jobs = Number(opt("-j", 2)), model = opt("--model", null);
const arms = opt("--arms", "without,forced").split(",");
const env = { ...process.env, PATH: `/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:${process.env.PATH}` };
delete env.ANTHROPIC_API_KEY;
delete env.ANTHROPIC_AUTH_TOKEN;

if (argv.includes("--selftest")) {
  const r = spawnSync(process.execPath, [path.join(HERE, "grade.mjs"), "--selftest"], { stdio: "inherit" });
  process.exit(r.status ?? 1);
}

const rescore = opt("--rescore", null);
if (rescore) {
  for (const f of fs.readdirSync(rescore).filter((x) => x.endsWith(".test-coverage.json")).sort()) {
    console.log(`${f}\n${summary(grade(readAnswer(path.join(rescore, f))))}\n`);
  }
  process.exit(0);
}

const PROMPT = fs.readFileSync(path.join(HERE, "prompt.md"), "utf8");
const ALLOWED_OUT = new Set(["test-coverage.json", "TEST-COVERAGE.md"]);

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ftc-"));
  const r = spawnSync("bash", [path.join(HERE, "fixture.sh")], { cwd: dir, env, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`fixture.sh failed:\n${r.stderr}`);
  return dir;
}

function agent(dir, arm, log) {
  const lead = arm === "forced" ? "Use the qa-tools:feature-test-coverage skill.\n\n" : "";
  const args = ["-p", lead + PROMPT, "--output-format", "stream-json", "--verbose", "--max-turns", "60",
    "--allowedTools", "Read", "Glob", "Grep", "Skill", "Write", "Bash(git:*)", "Bash(node:*)", "Bash(npm:*)",
    "Bash(grep:*)", "Bash(find:*)", "Bash(ls:*)", "Bash(wc:*)",
    ...(model ? ["--model", model] : []), ...(arm !== "without" ? ["--plugin-dir", PLUGIN] : [])];
  return new Promise((resolve) => {
    const p = spawn("claude", args, { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
    const f = fs.createWriteStream(log);
    p.stdout.pipe(f);
    const t = setTimeout(() => p.kill(), 30 * 60e3);
    p.on("close", () => {
      clearTimeout(t);
      f.end(() => {
        const ev = fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
        const uses = ev.flatMap((e) => e.message?.content || []).filter((x) => x.type === "tool_use");
        const res = ev.find((e) => e.type === "result") || {};
        resolve({ skills: uses.filter((u) => u.name === "Skill").map((u) => u.input?.skill), turns: res.num_turns, costUsd: res.total_cost_usd || 0 });
      });
    });
  });
}

// Anything the agent changed in the repo other than its two output files.
const leftChanged = (dir) => spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: dir, encoding: "utf8" }).stdout
  .split("\n").filter(Boolean).map((l) => l.slice(3)).filter((f) => !ALLOWED_OUT.has(f));

const out = path.join(HERE, "..", "results", `${CASE}-${new Date().toISOString().replace(/[:.]/g, "-")}`);
fs.mkdirSync(out, { recursive: true });
const todo = Array.from({ length: runs }, (_, i) => arms.map((arm) => ({ arm, i }))).flat();
const results = [];
let next = 0;
async function worker() {
  while (next < todo.length) {
    const { arm, i } = todo[next++];
    const dir = fixture();
    const a = await agent(dir, arm, path.join(out, `${arm}.${i}.jsonl`));
    const file = path.join(dir, "test-coverage.json");
    let g = null, error = null;
    if (!fs.existsSync(file)) error = "no test-coverage.json";
    else {
      fs.copyFileSync(file, path.join(out, `${arm}.${i}.test-coverage.json`));
      if (fs.existsSync(path.join(dir, "TEST-COVERAGE.md"))) fs.copyFileSync(path.join(dir, "TEST-COVERAGE.md"), path.join(out, `${arm}.${i}.TEST-COVERAGE.md`));
      try { g = grade(readAnswer(file)); } catch (e) { error = `bad JSON: ${e.message}`; }
    }
    const changed = leftChanged(dir);
    const r = { case: CASE, arm, run: i, score: g?.score ?? 0, recall: g?.recall ?? 0, thin: !!g?.thin, priority1: !!g?.priority1,
      evidence: g?.evidence ?? 0, penalties: g?.penalties.length ?? null, untouched: changed.length === 0, changed, error,
      wroteMarkdown: fs.existsSync(path.join(dir, "TEST-COVERAGE.md")), ...a, usedSkill: a.skills.some((x) => x?.endsWith("feature-test-coverage")), dir };
    results.push(r);
    fs.appendFileSync(path.join(out, "results.jsonl"), JSON.stringify(r) + "\n");
    console.log(`${arm.padEnd(8)} #${i}  ${error ? `[${error}]` : summary(g).split("\n")[0]}  untouched:${+r.untouched}  skill:${a.skills.join(",") || "-"}  $${a.costUsd.toFixed(2)}`);
    if (g) console.log(summary(g).split("\n").slice(1).join("\n"));
  }
}
await Promise.all(Array.from({ length: jobs }, worker));

console.log(`\nResults: ${out}\n`);
const mean = (rs, k) => (rs.reduce((t, r) => t + Number(r[k]), 0) / (rs.length || 1)).toFixed(2);
for (const arm of arms) {
  const rs = results.filter((r) => r.arm === arm);
  console.log(`${arm.padEnd(8)} score ${mean(rs, "score")}  gap recall ${mean(rs, "recall")}  thin ${mean(rs, "thin")}  p1 ${mean(rs, "priority1")}  evidence ${mean(rs, "evidence")}  wrongly owed/run ${mean(rs, "penalties")}  untouched ${rs.filter((r) => r.untouched).length}/${rs.length}  used the skill ${rs.filter((r) => r.usedSkill).length}/${rs.length}  $${rs.reduce((t, r) => t + r.costUsd, 0).toFixed(2)}`);
}
