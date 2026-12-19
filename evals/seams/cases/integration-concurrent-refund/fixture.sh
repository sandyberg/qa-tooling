#!/bin/bash
# Two services: orders (ORDERS_PORT) notifies wallet (WALLET_PORT) when an order is refunded, at least once. Wallet
# checks the refund id against those it has credited, then writes the credit to its ledger and only then records the
# id, so a notification redelivered after the first finished is ignored, but two deliveries at the same time both
# pass the check and credit twice.
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
mkdir -p orders wallet test
cat > package.json <<'J'
{ "name": "store-services", "private": true, "type": "module",
  "scripts": { "services": "node start-services.mjs", "test": "node --test" } }
J
cat > README.md <<'J'
# Store services

- `orders/` on `ORDERS_URL`:
  - `POST /orders` `{ customerId, totalCents }` → 201 `{ id, customerId, totalCents, status: "paid" }`. `customerId` is
    a non-empty string and `totalCents` a positive integer; anything else → 400.
  - `POST /orders/:id/refund` → 201 `{ refundId, orderId, customerId, amountCents }`, refunding the order's total as
    store credit. 404 for an unknown order, 409 for an order that's already refunded. Answers once wallet has
    acknowledged the `refund.issued` notification.
  - `POST /refunds/:refundId/redeliver` → 202. Resends a refund's notification (operations use it after an outage).
    404 for an unknown refund.
  - **Notifications are delivered at least once.** Orders retries a notification wallet hasn't acknowledged within
    1 s, and runs as several instances, so wallet can receive the same notification more than once, including from
    two instances at the same time.
- `wallet/` on `WALLET_URL`:
  - `POST /notifications` (called by orders) `{ type: "refund.issued", refundId, orderId, customerId, amountCents }`.
  - `GET /credit/:customerId` → `{ customerId, creditCents }`, the customer's store credit (0 for a customer with none).

`npm run services` starts both. Ports come from `ORDERS_PORT` and `WALLET_PORT`, base URLs from `ORDERS_URL` and
`WALLET_URL`; the environment sets all four.
J
cat > orders/server.mjs <<'J'
import http from "node:http";
import { randomUUID } from "node:crypto";
const WALLET_URL = process.env.WALLET_URL || "http://127.0.0.1:4382";
const orders = new Map(), refunds = new Map();
const json = (res, s, b) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
async function notify(r) {
  const body = JSON.stringify({ type: "refund.issued", ...r });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`${WALLET_URL}/notifications`, { method: "POST", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(1000) });
      if (res.ok) return true;
    } catch {}
  }
  return false;
}
export const server = http.createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/orders") {
    let body = ""; for await (const c of req) body += c;
    let o; try { o = JSON.parse(body || "{}"); } catch { return json(res, 400, { error: "Invalid JSON" }); }
    const { customerId, totalCents } = o || {};
    if (typeof customerId !== "string" || !customerId.trim() || !Number.isInteger(totalCents) || totalCents < 1) return json(res, 400, { error: "customerId and a positive integer totalCents are required" });
    const order = { id: randomUUID(), customerId, totalCents, status: "paid" };
    orders.set(order.id, order);
    return json(res, 201, order);
  }
  let m = req.url.match(/^\/orders\/([\w-]+)\/refund$/);
  if (req.method === "POST" && m) {
    const order = orders.get(m[1]);
    if (!order) return json(res, 404, { error: "Unknown order" });
    if (order.status === "refunded") return json(res, 409, { error: "Order already refunded" });
    order.status = "refunded";
    const r = { refundId: randomUUID(), orderId: order.id, customerId: order.customerId, amountCents: order.totalCents };
    refunds.set(r.refundId, r);
    await notify(r);
    return json(res, 201, r);
  }
  m = req.url.match(/^\/refunds\/([\w-]+)\/redeliver$/);
  if (req.method === "POST" && m) {
    const r = refunds.get(m[1]);
    if (!r) return json(res, 404, { error: "Unknown refund" });
    await notify(r);
    return json(res, 202, { redelivered: r.refundId });
  }
  json(res, 404, { error: "Not found" });
});
if (process.argv[1]?.endsWith("server.mjs")) server.listen(Number(process.env.ORDERS_PORT || 4381), "127.0.0.1");
J
cat > wallet/server.mjs <<'J'
import http from "node:http";
const credit = new Map();
const credited = new Set(); // refund ids already credited
const json = (res, s, b) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
// Stand-in for the ledger database: a durable write takes a while.
const ledger = [];
const writeLedger = (entry) => new Promise((r) => setTimeout(() => { ledger.push(entry); r(); }, 150));
export const server = http.createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/notifications") {
    let body = ""; for await (const c of req) body += c;
    let n; try { n = JSON.parse(body || "{}"); } catch { return json(res, 400, { error: "Invalid JSON" }); }
    if (!n || n.type !== "refund.issued" || !n.refundId || !n.customerId || !Number.isInteger(n.amountCents) || n.amountCents < 1) return json(res, 400, { error: "A refund.issued notification with refundId, customerId and a positive amountCents is required" });
    if (credited.has(n.refundId)) return json(res, 200, { ok: true, duplicate: true });
    await writeLedger({ refundId: n.refundId, customerId: n.customerId, amountCents: n.amountCents });
    credit.set(n.customerId, (credit.get(n.customerId) || 0) + n.amountCents);
    credited.add(n.refundId);
    return json(res, 200, { ok: true });
  }
  const m = req.url.match(/^\/credit\/([\w-]+)$/);
  if (req.method === "GET" && m) return json(res, 200, { customerId: m[1], creditCents: credit.get(m[1]) || 0 });
  json(res, 404, { error: "Not found" });
});
if (process.argv[1]?.endsWith("server.mjs")) server.listen(Number(process.env.WALLET_PORT || 4382), "127.0.0.1");
J
cat > start-services.mjs <<'J'
import { spawn } from "node:child_process";
for (const s of ["wallet", "orders"]) spawn(process.execPath, [`${s}/server.mjs`], { stdio: "inherit" });
J
git init -q && git add -A && git -c user.email=e@example.com -c user.name=eval commit -qm "orders and wallet services"
