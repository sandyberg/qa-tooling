#!/usr/bin/env node
// Runs a test command with a case's services up: frees the case's ports (a server the agent left running would
// otherwise answer with old code), starts each service, waits until it answers, runs the command, stops the services.
//   SEAM_SERVICES='[{"cmd":["node","a.mjs"],"ready":"http://..."}]' SEAM_PORTS=21001,21002 node with-services.mjs <cmd...>
import { spawn, spawnSync } from "node:child_process";

const services = JSON.parse(process.env.SEAM_SERVICES || "[]");
const ports = (process.env.SEAM_PORTS || "").split(",").filter(Boolean);

function free() {
  for (const p of ports) {
    const r = spawnSync("lsof", ["-ti", `tcp:${p}`, "-sTCP:LISTEN"], { encoding: "utf8" });
    for (const pid of (r.stdout || "").split("\n").filter(Boolean)) { try { process.kill(Number(pid), "SIGKILL"); } catch {} }
  }
}

async function ready(url) {
  for (let i = 0; i < 100; i++) {
    try { await fetch(url); return true; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

free();
const procs = services.map((s) => spawn(s.cmd[0], s.cmd.slice(1), { stdio: "ignore", env: process.env }));
for (const s of services) if (!(await ready(s.ready))) console.log(`# service not ready: ${s.cmd.join(" ")} (${s.ready})`);
const [cmd, ...args] = process.argv.slice(2);
const r = spawnSync(cmd, args, { stdio: "inherit", env: process.env });
for (const p of procs) p.kill("SIGKILL");
free();
process.exit(r.status ?? 1);
