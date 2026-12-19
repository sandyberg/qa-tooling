#!/usr/bin/env node
// The shop case alone, through the shared runner: `node evals/feature-test-coverage/run.mjs --cases shop [...]`.
// See ../feature-test-coverage/run.mjs for the options.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const runner = path.join(HERE, "..", "feature-test-coverage", "run.mjs");
const r = args.includes("--selftest")
  ? spawnSync(process.execPath, [path.join(HERE, "grade.mjs"), "--selftest"], { stdio: "inherit" })
  : spawnSync(process.execPath, [runner, "--cases", "shop", ...args], { stdio: "inherit" });
process.exit(r.status ?? 1);
