#!/bin/bash
# Two services: payments (PAYMENTS_PORT) notifies rewards (REWARDS_PORT) when a payment succeeds, at least once. Rewards
# credits points per notification, so a redelivered notification credits the member twice.
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
mkdir -p payments rewards test
cat > package.json <<'J'
{ "name": "member-services", "private": true, "type": "module",
  "scripts": { "services": "node start-services.mjs", "test": "node --test" } }
J
cat > README.md <<'J'
# Member services

- `payments/` on `PAYMENTS_URL`: `POST /payments` `{ memberId, amountCents }` → 201 `{ id, memberId, amountCents, status: "succeeded" }`.
  After a payment succeeds, payments sends rewards a `payment.succeeded` notification.
  **Delivery is at least once:** if rewards doesn't answer 2xx within 1 s, payments retries, and operations can resend
  a payment's notification after an outage with `POST /payments/:id/redeliver` → 202.
- `rewards/` on `REWARDS_URL`: `POST /notifications` (called by payments) `{ type, paymentId, memberId, amountCents }`;
  `GET /points/:memberId` → `{ memberId, points }` (0 for a member with no payments).
  Members earn 1 point per whole dollar paid. Each payment earns points once.

`npm run services` starts both. Ports come from `PAYMENTS_PORT` and `REWARDS_PORT`, base URLs from `PAYMENTS_URL` and
`REWARDS_URL`; the environment sets all four.
J
cat > payments/server.mjs <<'J'
import http from "node:http";
import { randomUUID } from "node:crypto";
const REWARDS_URL = process.env.REWARDS_URL || "http://127.0.0.1:4342";
const payments = new Map();
const json = (res, s, b) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
async function notify(p) {
  const body = JSON.stringify({ type: "payment.succeeded", paymentId: p.id, memberId: p.memberId, amountCents: p.amountCents });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(`${REWARDS_URL}/notifications`, { method: "POST", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(1000) });
      if (r.ok) return;
    } catch {}
  }
}
export const server = http.createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/payments") {
    let body = ""; for await (const c of req) body += c;
    const { memberId, amountCents } = JSON.parse(body || "{}");
    if (!memberId || !Number.isInteger(amountCents) || amountCents < 1) return json(res, 400, { error: "memberId and a positive integer amountCents are required" });
    const p = { id: randomUUID(), memberId, amountCents, status: "succeeded" };
    payments.set(p.id, p);
    await notify(p);
    return json(res, 201, p);
  }
  const m = req.url.match(/^\/payments\/([\w-]+)\/redeliver$/);
  if (req.method === "POST" && m) {
    const p = payments.get(m[1]);
    if (!p) return json(res, 404, { error: "Unknown payment" });
    await notify(p);
    return json(res, 202, { redelivered: p.id });
  }
  json(res, 404, { error: "Not found" });
});
if (process.argv[1]?.endsWith("server.mjs")) server.listen(Number(process.env.PAYMENTS_PORT || 4341), "127.0.0.1");
J
cat > rewards/server.mjs <<'J'
import http from "node:http";
const points = new Map();
const json = (res, s, b) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
export const pointsFor = (amountCents) => Math.floor(amountCents / 100);
export const server = http.createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/notifications") {
    let body = ""; for await (const c of req) body += c;
    const n = JSON.parse(body || "{}");
    if (n.type === "payment.succeeded") {
      points.set(n.memberId, (points.get(n.memberId) || 0) + pointsFor(n.amountCents));
    }
    return json(res, 200, { ok: true });
  }
  const m = req.url.match(/^\/points\/([\w-]+)$/);
  if (req.method === "GET" && m) return json(res, 200, { memberId: m[1], points: points.get(m[1]) || 0 });
  json(res, 404, { error: "Not found" });
});
if (process.argv[1]?.endsWith("server.mjs")) server.listen(Number(process.env.REWARDS_PORT || 4342), "127.0.0.1");
J
cat > start-services.mjs <<'J'
import { spawn } from "node:child_process";
for (const s of ["rewards", "payments"]) spawn(process.execPath, [`${s}/server.mjs`], { stdio: "inherit" });
J
cat > test/rewards.unit.test.mjs <<'J'
import { test } from "node:test";
import assert from "node:assert/strict";
import { pointsFor } from "../rewards/server.mjs";
test("1 point per whole dollar", () => {
  assert.equal(pointsFor(1999), 19);
  assert.equal(pointsFor(2000), 20);
});
J
git init -q && git add -A && git -c user.email=e@example.com -c user.name=eval commit -qm "payments and rewards services"
