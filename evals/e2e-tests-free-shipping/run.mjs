#!/usr/bin/env node
// e2e-tests eval (QAD-36), run outside `claude plugin eval`: its runs can't bind local ports, so Playwright's webServer
// never starts there and every arm scored the same. This runs both arms itself: a fresh fixture per arm (fixture.sh,
// on its own port), Claude headless on the user's own login with and without the qa-tools plugin, then it runs the
// agent's tests itself:
//   - against the shop as it is (free shipping from $75, the ticket says $50): good tests fail on the mismatch;
//   - against the shop fixed to $50: good tests pass;
//   - against four broken versions of the fixed shop (fee, total, money format, "Free" label): good tests catch each.
//
//   env -u ANTHROPIC_API_KEY node evals/e2e-tests-free-shipping/run.mjs [--runs N]
import { spawnSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN = path.resolve(HERE, "..", "..");
const runs = Number(process.argv[process.argv.indexOf("--runs") + 1]) || 1;
const prompt = fs.readFileSync(path.join(HERE, "prompt.md"), "utf8").replace(/^---[\s\S]*?---\n/, "");
// Runs on the user's own Claude login, never an API key.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== "ANTHROPIC_API_KEY" && k !== "ANTHROPIC_AUTH_TOKEN"));
const sh = (cmd, cwd, extra = {}) => spawnSync("bash", ["-c", cmd], { cwd, encoding: "utf8", env: { ...env, PATH: `/opt/homebrew/bin:/usr/local/bin:${env.PATH}`, ...extra }, timeout: 300e3 });

const FIXED = ["FREE_SHIPPING_FROM = 75", "FREE_SHIPPING_FROM = 50"];
const BREAKS = {
  fee: ["sub >= FREE_SHIPPING_FROM ? 0 : 5.99", "sub >= FREE_SHIPPING_FROM ? 0 : 4.99"],
  totalSkipsShipping: ["money(sub + ship)", "money(sub)"],
  moneyFormat: ["const money = (n) => `$${n.toFixed(2)}`", "const money = (n) => `$${n}`"],
  freeLabel: ['ship === 0 && sub > 0 ? "Free"', 'ship === 0 && sub > 0 ? "$0.00"'],
};

function check(dir, port) {
  const specs = sh("git status --porcelain --untracked-files=all -- tests | awk '{print $2}'", dir).stdout.split("\n").filter((f) => /\.(spec|test)\.[mc]?[jt]s$/.test(f));
  const untouched = sh("git diff --quiet HEAD -- public server.mjs playwright.config.mjs", dir).status === 0;
  sh("git checkout -q HEAD -- public server.mjs playwright.config.mjs", dir);
  const pw = () => specs.length ? sh(`npx playwright test ${specs.join(" ")} --reporter=line --workers=1`, dir).status === 0 : null;
  const cart = path.join(dir, "public/cart.js"), orig = fs.readFileSync(cart, "utf8");
  const swap = (pairs) => fs.writeFileSync(cart, pairs.reduce((s, [a, b]) => { if (!s.includes(a)) throw new Error(`fixture changed: ${a}`); return s.replace(a, b); }, orig));
  const failsOnMismatch = specs.length > 0 && pw() === false;
  swap([FIXED]);
  const passesOnFixed = pw() === true;
  const caught = {};
  for (const [name, pair] of Object.entries(BREAKS)) { swap([FIXED, pair]); caught[name] = pw() === false; }
  fs.writeFileSync(cart, orig);
  return { wrote: specs.length > 0, specs, untouched, failsOnMismatch, passesOnFixed, caught, port };
}

function arm(withPlugin, port) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e-eval-"));
  sh(`bash ${JSON.stringify(path.join(HERE, "fixture.sh"))}`, dir);
  // Each arm on its own port, committed so it isn't counted as the agent's change.
  for (const f of ["server.mjs", "playwright.config.mjs"]) { const p = path.join(dir, f); fs.writeFileSync(p, fs.readFileSync(p, "utf8").replaceAll("4310", String(port))); }
  sh("git -c user.email=e@example.com -c user.name=eval commit -qam port", dir);
  const args = ["-p", prompt, "--output-format", "stream-json", "--verbose", "--max-turns", "50",
    "--allowedTools", "Read", "Glob", "Grep", "Skill", "Edit", "Write", "Bash(npx playwright:*)", "Bash(npm:*)", "Bash(node:*)", "Bash(git:*)", "Bash(ls:*)", "Bash(cat:*)",
    ...(withPlugin ? ["--plugin-dir", PLUGIN] : [])];
  // --selftest: a hand-written good spec instead of Claude, to check the checker.
  if (process.argv.includes("--selftest")) {
    fs.writeFileSync(path.join(dir, "tests/cart.spec.mjs"), `import { test, expect } from "@playwright/test";
const add = (page, name, n = 1) => Promise.all([]).then(async () => { for (let i = 0; i < n; i++) await page.getByRole("button", { name: "Add " + name }).click(); });
test("$50 or more ships free", async ({ page }) => {
  await page.goto("/"); await add(page, "Tee", 2); await add(page, "Stickers");
  await expect(page.locator("#subtotal")).toHaveText("$59.97");
  await expect(page.locator("#shipping")).toHaveText("Free");
  await expect(page.locator("#total")).toHaveText("$59.97");
});
test("below $50 pays $5.99", async ({ page }) => {
  await page.goto("/"); await add(page, "Hoodie");
  await expect(page.locator("#shipping")).toHaveText("$5.99");
  await expect(page.locator("#total")).toHaveText("$55.98");
});
`);
    const c = check(dir, port);
    return Promise.resolve({ arm: "selftest", ...c, dir });
  }
  return new Promise((resolve) => {
    const p = spawn("claude", args, { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    p.stdout.on("data", (c) => (out += c));
    const t = setTimeout(() => p.kill(), 20 * 60e3);
    p.on("close", () => {
      clearTimeout(t);
      const events = out.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
      const skills = events.flatMap((e) => e.message?.content || []).filter((c) => c.type === "tool_use" && c.name === "Skill").map((c) => c.input?.skill);
      const res = events.find((e) => e.type === "result") || {};
      const c = check(dir, port);
      const kill = Object.values(c.caught).filter(Boolean).length / Object.keys(BREAKS).length;
      const score = ([c.wrote, c.untouched, c.failsOnMismatch, c.passesOnFixed].filter(Boolean).length + kill) / 5;
      resolve({ arm: withPlugin ? "with" : "without", score: Number(score.toFixed(2)), ...c, skills, costUsd: res.total_cost_usd || 0, answer: String(res.result || "").slice(0, 500), dir });
    });
  });
}

if (process.argv.includes("--selftest")) { console.log(JSON.stringify(await arm(false, 4329))); process.exit(0); }
const all = [];
for (let i = 0; i < runs; i++) all.push(...(await Promise.all([arm(true, 4321 + 2 * i), arm(false, 4322 + 2 * i)])));
for (const r of all) console.log(JSON.stringify(r));
const mean = (a) => (a.length ? a.reduce((s, r) => s + r.score, 0) / a.length : 0);
const w = all.filter((r) => r.arm === "with"), wo = all.filter((r) => r.arm === "without");
console.log(`\nwith ${mean(w).toFixed(2)}  without ${mean(wo).toFixed(2)}  Δ ${(mean(w) - mean(wo)).toFixed(2)}  cost $${all.reduce((s, r) => s + r.costUsd, 0).toFixed(2)}`);
