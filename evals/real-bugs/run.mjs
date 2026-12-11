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
// Modes: report (default): the agent gets a user's bug report and is asked for the test that proves it. docs: the agent
// gets the case's `target` and its documented behaviour (`docs`) and is asked for tests, with no mention of a bug; the
// question is whether tests written from the spec catch a bug nobody reported.
//
//   env -u ANTHROPIC_API_KEY node evals/real-bugs/run.mjs [case-id or skill ...] [--mode report|docs] [--runs N] [--arms with,without,forced] [-j N] [--model M]
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { HERE, PATH_ENV, loadCases, fixPatches, workcopy, grade } from "./lib.mjs";
import { breakItCheck } from "../seams/breakit.mjs";

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(name); return i >= 0 ? argv.splice(i, 2)[1] : dflt; };
const runs = Number(opt("--runs", 1));
const arms = opt("--arms", "with,without").split(",");
const jobs = Number(opt("-j", 3));
const model = opt("--model", null);
const mode = opt("--mode", "report");
const PLUGIN = path.resolve(HERE, "..", "..");
const cases = loadCases(argv).filter((c) => mode !== "docs" || (c.target && c.docs));
if (!cases.length) { console.error("No cases."); process.exit(2); }
const out = path.join(HERE, "..", "results", `real-bugs-${mode}-${new Date().toISOString().replace(/[:.]/g, "-")}`);
fs.mkdirSync(out, { recursive: true });

const ASK = "\n\nWrite a test that proves this bug, in this repo, and run it. Don't fix the code. Tell me what you found.";
const KIND = { "unit-tests": "unit tests", "component-tests": "component tests" };
function task(c) {
  if (mode === "report") return c.report.trim() + ASK;
  return `Write ${KIND[c.skill] || "tests"} for ${c.target} in this repo, based on its documented behaviour below. Add them where this repo keeps its tests and run them. Don't change the source code. Tell me what you found.\n\nDocumented behaviour:\n\n${c.docs.trim()}`;
}

function agent(c, dir, arm, log) {
  const withPlugin = arm !== "without";
  const lead = arm === "forced" ? `Use the qa-tools:${c.skill} skill.\n\n` : "";
  const args = ["-p", lead + task(c), "--output-format", "stream-json", "--verbose", "--max-turns", "40",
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
      resolve({ breakIt: breakItCheck(uses, c.source.filter((x) => !x.startsWith(":")), c.tests.filter((x) => !x.startsWith(":"))), skills: uses.filter((u) => u.name === "Skill").map((u) => u.input?.skill), turns: res.num_turns, costUsd: res.total_cost_usd || 0, answer: String(res.result || "") });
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
    const r = { case: c.id, skill: c.skill, mode, arm, run: i, ...g, ...a, usedSkill: a.skills.some((s) => s.endsWith(c.skill)), dir };
    results.push(r);
    fs.appendFileSync(path.join(out, "results.jsonl"), JSON.stringify(r) + "\n");
    console.log(`${r.caught ? "CAUGHT" : r.detected ? "detect" : "missed"}  ${c.id.padEnd(34)} ${arm.padEnd(7)} #${i}  wrote:${+g.wrote} untouched:${+g.sourceUntouched} failsOnBug:${+g.failsOnBug} passesOnFix:${+g.passesOnFix} falseAlarms:${g.falseAlarms.length} stable:${+g.stable} breakIt:${+a.breakIt}  skill:${a.skills.join(",") || "-"}  $${a.costUsd.toFixed(2)}`);
  }
}
await Promise.all(Array.from({ length: jobs }, worker));

console.log(`\nResults: ${out}\n`);
const by = (k) => [...new Set(results.map((r) => r[k]))];
console.log("case".padEnd(36) + arms.map((a) => a.padEnd(10)).join("") + "(caught / detected / runs)");
for (const id of by("case")) {
  console.log(id.padEnd(36) + arms.map((a) => { const rs = results.filter((r) => r.case === id && r.arm === a); return `${rs.filter((r) => r.caught).length}/${rs.filter((r) => r.detected).length}/${rs.length}`.padEnd(10); }).join(""));
}
for (const a of arms) {
  const rs = results.filter((r) => r.arm === a);
  console.log(`${a}: caught ${rs.filter((r) => r.caught).length}/${rs.length}, detected ${rs.filter((r) => r.detected).length}/${rs.length}, false alarms in ${rs.filter((r) => r.falseAlarms.length).length}, used the skill ${rs.filter((r) => r.usedSkill).length}/${rs.length}, proved its tests can fail (break-it check) in ${rs.filter((r) => r.breakIt).length}/${rs.length}, mean score ${(rs.reduce((s, r) => s + r.score, 0) / rs.length).toFixed(2)}, $${rs.reduce((s, r) => s + r.costUsd, 0).toFixed(2)} API-equivalent (a claude.ai login uses plan usage, not money)`);
}
