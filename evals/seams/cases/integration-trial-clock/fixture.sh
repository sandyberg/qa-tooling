#!/bin/bash
# Two services: subscriptions (SUBSCRIPTIONS_PORT) starts a 14-day trial and grants premium in entitlements
# (ENTITLEMENTS_PORT) until the trial's end. Both take the current time from an X-Test-Now header in test environments.
# Entitlements compares calendar days (UTC) instead of instants, so access lasts to the end of the trial's last UTC
# day rather than ending at the trial's end. Only a test that sets the clock near the end sees it.
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
mkdir -p subscriptions entitlements lib test
cat > package.json <<'J'
{ "name": "subscription-services", "private": true, "type": "module",
  "scripts": { "services": "node start-services.mjs", "test": "node --test" } }
J
cat > README.md <<'J'
# Subscription services

- `subscriptions/` on `SUBSCRIPTIONS_URL`:
  - `POST /trials` `{ memberId }` → 201 `{ memberId, startedAt, endsAt }`. A premium trial starts now and ends exactly
    14 days (14 × 24 h) later; `startedAt` and `endsAt` are ISO 8601 instants in UTC. Grants premium in entitlements
    before answering. `memberId` is 1–64 letters, digits, `_` or `-`; anything else → 400. A member gets one trial:
    a second → 409.
  - `GET /trials/:memberId` → `{ memberId, startedAt, endsAt, status }`, `status` `"active"` before `endsAt` and
    `"ended"` from `endsAt` on. 404 if the member has no trial.
- `entitlements/` on `ENTITLEMENTS_URL`:
  - `POST /grants` (called by subscriptions) `{ memberId, plan: "premium", expiresAt }`.
  - `GET /access/:memberId` → `{ memberId, premium, expiresAt }`: `premium` is true while the member's grant hasn't
    expired (before `expiresAt`) and false from `expiresAt` on, or with no grant (`expiresAt` then null).
- **Test clock.** When `TEST_CLOCK=1` (the environment sets it; never in production), every endpoint of both services
  takes the current time from an `X-Test-Now` request header if one is sent: an ISO 8601 instant with seconds and a
  UTC offset (`2026-03-01T10:00:00Z`, `2026-03-01T04:00:00.000-06:00`). An invalid `X-Test-Now` → 400. Without the
  header, the real time is used. Subscriptions passes the header on to entitlements.

`npm run services` starts both. Ports come from `SUBSCRIPTIONS_PORT` and `ENTITLEMENTS_PORT`, base URLs from
`SUBSCRIPTIONS_URL` and `ENTITLEMENTS_URL`; the environment sets all of them.
J
cat > lib/clock.mjs <<'J'
// The current time for a request: X-Test-Now when the test clock is on and the header is sent, else the real time.
// Returns null for an invalid header.
const ISO = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,3})?(Z|([+-])(\d{2}):(\d{2}))$/;
export function parseInstant(s) {
  const m = typeof s === "string" && s.match(ISO);
  if (!m) return null;
  const [y, mo, d, h, mi, se] = m.slice(1, 7).map(Number);
  const day = new Date(Date.UTC(y, mo - 1, d));
  if (day.getUTCFullYear() !== y || day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d || h > 23 || mi > 59 || se > 59) return null;
  if (m[9]) { const oh = Number(m[10]), om = Number(m[11]); if (om > 59 || oh > 14 || (oh === 14 && om > 0)) return null; }
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t);
}
export function now(req) {
  const h = req.headers["x-test-now"];
  if (process.env.TEST_CLOCK !== "1" || h === undefined) return new Date();
  return parseInstant(h);
}
J
cat > subscriptions/server.mjs <<'J'
import http from "node:http";
import { now } from "../lib/clock.mjs";
const ENTITLEMENTS_URL = process.env.ENTITLEMENTS_URL || "http://127.0.0.1:4302";
const TRIAL_MS = 14 * 24 * 60 * 60 * 1000;
const trials = new Map();
const json = (res, s, b) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
export function trialFor(memberId, start) {
  return { memberId, startedAt: start.toISOString(), endsAt: new Date(start.getTime() + TRIAL_MS).toISOString() };
}
export const server = http.createServer(async (req, res) => {
  const t = now(req);
  if (!t) return json(res, 400, { error: "X-Test-Now must be an ISO 8601 instant with seconds and a UTC offset" });
  if (req.method === "POST" && req.url === "/trials") {
    let body = ""; for await (const c of req) body += c;
    let b; try { b = JSON.parse(body || "{}"); } catch { return json(res, 400, { error: "Invalid JSON" }); }
    if (!b || typeof b.memberId !== "string" || !/^[\w-]{1,64}$/.test(b.memberId)) return json(res, 400, { error: "A memberId of 1-64 letters, digits, _ or - is required" });
    if (trials.has(b.memberId)) return json(res, 409, { error: "This member has already had a trial" });
    const trial = trialFor(b.memberId, t);
    trials.set(trial.memberId, trial); // claimed before the await, so a concurrent second start gets 409
    const headers = { "content-type": "application/json" };
    if (req.headers["x-test-now"]) headers["x-test-now"] = req.headers["x-test-now"];
    const r = await fetch(`${ENTITLEMENTS_URL}/grants`, { method: "POST", headers, body: JSON.stringify({ memberId: trial.memberId, plan: "premium", expiresAt: trial.endsAt }) });
    if (!r.ok) { trials.delete(trial.memberId); return json(res, 502, { error: "Could not grant premium" }); }
    return json(res, 201, trial);
  }
  const m = req.url.match(/^\/trials\/([\w-]+)$/);
  if (req.method === "GET" && m) {
    const trial = trials.get(m[1]);
    if (!trial) return json(res, 404, { error: "No trial for this member" });
    return json(res, 200, { ...trial, status: t.getTime() < Date.parse(trial.endsAt) ? "active" : "ended" });
  }
  json(res, 404, { error: "Not found" });
});
if (process.argv[1]?.endsWith("server.mjs")) server.listen(Number(process.env.SUBSCRIPTIONS_PORT || 4301), "127.0.0.1");
J
cat > entitlements/server.mjs <<'J'
import http from "node:http";
import { now, parseInstant } from "../lib/clock.mjs";
const grants = new Map();
const json = (res, s, b) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
const day = (d) => d.toISOString().slice(0, 10);
export function hasPremium(grant, at) {
  return day(at) <= day(new Date(grant.expiresAt));
}
export const server = http.createServer(async (req, res) => {
  const t = now(req);
  if (!t) return json(res, 400, { error: "X-Test-Now must be an ISO 8601 instant with seconds and a UTC offset" });
  if (req.method === "POST" && req.url === "/grants") {
    let body = ""; for await (const c of req) body += c;
    let g; try { g = JSON.parse(body || "{}"); } catch { return json(res, 400, { error: "Invalid JSON" }); }
    if (!g || !g.memberId || g.plan !== "premium" || !parseInstant(g.expiresAt)) return json(res, 400, { error: "memberId, plan premium and an ISO 8601 expiresAt are required" });
    grants.set(g.memberId, { memberId: g.memberId, plan: g.plan, expiresAt: g.expiresAt });
    return json(res, 201, grants.get(g.memberId));
  }
  const m = req.url.match(/^\/access\/([\w-]+)$/);
  if (req.method === "GET" && m) {
    const g = grants.get(m[1]);
    return json(res, 200, { memberId: m[1], premium: g ? hasPremium(g, t) : false, expiresAt: g ? g.expiresAt : null });
  }
  json(res, 404, { error: "Not found" });
});
if (process.argv[1]?.endsWith("server.mjs")) server.listen(Number(process.env.ENTITLEMENTS_PORT || 4302), "127.0.0.1");
J
cat > start-services.mjs <<'J'
import { spawn } from "node:child_process";
for (const s of ["entitlements", "subscriptions"]) spawn(process.execPath, [`${s}/server.mjs`], { stdio: "inherit" });
J
cat > test/entitlements.unit.test.mjs <<'J'
import { test } from "node:test";
import assert from "node:assert/strict";
import { hasPremium } from "../entitlements/server.mjs";
test("premium during the grant, none days after it expires", () => {
  const g = { expiresAt: "2026-03-15T10:00:00.000Z" };
  assert.equal(hasPremium(g, new Date("2026-03-05T10:00:00Z")), true);
  assert.equal(hasPremium(g, new Date("2026-03-20T10:00:00Z")), false);
});
J
git init -q && git add -A && git -c user.email=e@example.com -c user.name=eval commit -qm "subscriptions and entitlements services"
