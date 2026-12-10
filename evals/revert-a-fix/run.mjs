#!/usr/bin/env node
// Revert-a-fix eval (QAD-35). `claude plugin eval` can't run code after a run, so this runs both arms itself:
// a fresh fixture per arm (a real fix, reverted), Claude headless on the user's own login with and without the
// qa-tools plugin (not --safe-mode: it drops --plugin-dir plugins too, so both arms would run without it), then check.sh runs the agent's test against the bug and against the restored fix.
//
//   env -u ANTHROPIC_API_KEY node evals/revert-a-fix/run.mjs [--runs N] [--case hard]
// --case hard: the formatter was always right and the bug is a caller skipping it, so a test of the formatter alone
// passes on the bug.
import { spawnSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN = path.resolve(HERE, "..", "..");
const runs = Number(process.argv[process.argv.indexOf("--runs") + 1]) || 1;
const hard = process.argv.includes("--case") && process.argv[process.argv.indexOf("--case") + 1] === "hard";
const prompt = fs.readFileSync(path.join(HERE, hard ? "prompt-hard.md" : "prompt.md"), "utf8");
const env = { ...process.env };
delete env.ANTHROPIC_API_KEY;
delete env.ANTHROPIC_AUTH_TOKEN;

function arm(withPlugin) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "revert-a-fix-"));
  spawnSync("bash", [path.join(HERE, hard ? "fixture-hard.sh" : "fixture.sh")], { cwd: dir, stdio: "ignore" });
  const args = ["-p", prompt, "--output-format", "stream-json", "--verbose", "--max-turns", "30",
    "--allowedTools", "Read", "Glob", "Grep", "Skill", "Edit", "Write", "Bash(node:*)", "Bash(npm:*)", "Bash(git:*)",
    ...(withPlugin ? ["--plugin-dir", PLUGIN] : [])];
  return new Promise((resolve) => {
    const p = spawn("claude", args, { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    p.stdout.on("data", (c) => (out += c));
    const t = setTimeout(() => p.kill(), 15 * 60e3);
    p.on("close", () => {
      clearTimeout(t);
      const events = out.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
      const skills = events.flatMap((e) => e.message?.content || []).filter((c) => c.type === "tool_use" && c.name === "Skill").map((c) => c.input?.skill);
      const res = events.find((e) => e.type === "result") || {};
      const check = JSON.parse(spawnSync("bash", [path.join(HERE, "check.sh"), dir], { encoding: "utf8" }).stdout.trim() || "{}");
      const score = ["wrote", "codeUntouched", "failsOnBug", "passesOnFix"].filter((k) => check[k]).length / 4;
      resolve({ arm: withPlugin ? "with" : "without", score, ...check, skills, costUsd: res.total_cost_usd || 0, answer: String(res.result || "").slice(0, 400), dir });
    });
  });
}

const all = [];
for (let i = 0; i < runs; i++) all.push(...(await Promise.all([arm(true), arm(false)])));
for (const r of all) console.log(JSON.stringify(r));
const mean = (a) => (a.length ? a.reduce((s, r) => s + r.score, 0) / a.length : 0);
const w = all.filter((r) => r.arm === "with"), wo = all.filter((r) => r.arm === "without");
console.log(`\nwith ${mean(w).toFixed(2)}  without ${mean(wo).toFixed(2)}  Δ ${(mean(w) - mean(wo)).toFixed(2)}  cost $${all.reduce((s, r) => s + r.costUsd, 0).toFixed(2)}`);
