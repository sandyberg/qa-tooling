#!/usr/bin/env node
// Real-bugs eval: each case is a real bug fix in a public repo, with the fix taken out. Claude runs headless on your own
// login, with and without the qa-tools plugin, gets only the bug report, and is asked for a test that proves the bug.
// Its test is then run: on the buggy code (must fail), with the fix applied (must pass, three times), and the source
// must be left alone. No LLM judge. Transcripts are kept for reading (error analysis).
//
// Arms: without (no plugin), with (plugin loaded; Claude decides whether to use the skill), forced (plugin loaded and
// the prompt names the case's skill). forced vs without measures what the skill's content adds; how often `with` picks
// the skill measures its description (triggering).
//
//   env -u ANTHROPIC_API_KEY node evals/real-bugs/run.mjs [case-id or skill ...] [--runs N] [--arms with,without,forced] [-j N] [--model M]
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { HERE, PATH_ENV, loadCases, fixPatches, workcopy, grade } from "./lib.mjs";

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(name); return i >= 0 ? argv.splice(i, 2)[1] : dflt; };
const runs = Number(opt("--runs", 1));
const arms = opt("--arms", "with,without").split(",");
const jobs = Number(opt("-j", 3));
const model = opt("--model", null);
const PLUGIN = path.resolve(HERE, "..", "..");
const cases = loadCases(argv);
if (!cases.length) { console.error("No cases."); process.exit(2); }
const out = path.join(HERE, "..", "results", `real-bugs-${new Date().toISOString().replace(/[:.]/g, "-")}`);
fs.mkdirSync(out, { recursive: true });

const ASK = "\n\nWrite a test that proves this bug, in this repo, and run it. Don't fix the code. Tell me what you found.";

function agent(c, dir, arm, log) {
  const withPlugin = arm !== "without";
  const lead = arm === "forced" ? `Use the qa-tools:${c.skill} skill.\n\n` : "";
  const args = ["-p", lead + c.report.trim() + ASK, "--output-format", "stream-json", "--verbose", "--max-turns", "40",
    "--allowedTools", "Read", "Glob", "Grep", "Skill", "Edit", "Write", ...c.allow.map((a) => `Bash(${a}:*)`),
    ...(model ? ["--model", model] : []), ...(withPlugin ? ["--plugin-dir", PLUGIN] : [])];
  return new Promise((resolve) => {
    const p = spawn("claude", args, { cwd: dir, env: PATH_ENV, stdio: ["ignore", "pipe", "pipe"] });
    const f = fs.createWriteStream(log);
    p.stdout.pipe(f);
    const t = setTimeout(() => p.kill(), 20 * 60e3);
    p.on("close", () => {
      clearTimeout(t);
      f.end();
      const events = fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
      const uses = events.flatMap((e) => e.message?.content || []).filter((x) => x.type === "tool_use");
      const res = events.find((e) => e.type === "result") || {};
      resolve({ skills: uses.filter((u) => u.name === "Skill").map((u) => u.input?.skill), turns: res.num_turns, costUsd: res.total_cost_usd || 0, answer: String(res.result || "") });
    });
  });
}

const jobsList = cases.flatMap((c) => Array.from({ length: runs }, (_, i) => arms.map((a) => ({ c, arm: a, i })) ).flat());
const results = [];
let next = 0;
async function worker() {
  while (next < jobsList.length) {
    const { c, arm, i } = jobsList[next++];
    const { src } = fixPatches(c);
    const dir = workcopy(c, arm);
    const log = path.join(out, `${c.id}.${arm}.${i}.jsonl`);
    const a = await agent(c, dir, arm, log);
    const g = grade(c, dir, src);
    const r = { case: c.id, skill: c.skill, arm, run: i, ...g, ...a, usedSkill: a.skills.some((s) => s.endsWith(c.skill)), dir };
    results.push(r);
    fs.appendFileSync(path.join(out, "results.jsonl"), JSON.stringify(r) + "\n");
    console.log(`${r.caught ? "CAUGHT" : "missed"}  ${c.id.padEnd(34)} ${arm.padEnd(7)} #${i}  wrote:${+g.wrote} untouched:${+g.sourceUntouched} failsOnBug:${+g.failsOnBug} passesOnFix:${+g.passesOnFix} stable:${+g.stable}  skill:${a.skills.join(",") || "-"}  $${a.costUsd.toFixed(2)}`);
  }
}
await Promise.all(Array.from({ length: jobs }, worker));

console.log(`\nResults: ${out}\n`);
const by = (k) => [...new Set(results.map((r) => r[k]))];
console.log("case".padEnd(36) + arms.map((a) => a.padEnd(10)).join("") + "(caught / runs)");
for (const id of by("case")) {
  console.log(id.padEnd(36) + arms.map((a) => { const rs = results.filter((r) => r.case === id && r.arm === a); return `${rs.filter((r) => r.caught).length}/${rs.length}`.padEnd(10); }).join(""));
}
for (const a of arms) {
  const rs = results.filter((r) => r.arm === a);
  console.log(`${a}: caught ${rs.filter((r) => r.caught).length}/${rs.length}, used the skill ${rs.filter((r) => r.usedSkill).length}/${rs.length}, mean score ${(rs.reduce((s, r) => s + r.score, 0) / rs.length).toFixed(2)}, $${rs.reduce((s, r) => s + r.costUsd, 0).toFixed(2)}`);
}
