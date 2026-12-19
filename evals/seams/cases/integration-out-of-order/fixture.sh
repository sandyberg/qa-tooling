#!/bin/bash
# Two services: orders (ORDERS_PORT) publishes each order's status changes to tracking (TRACKING_PORT) asynchronously.
# order.placed waits for the payment sandbox (~600 ms) while order.cancelled goes out at once, so an order cancelled
# straight after it's placed reaches tracking as cancelled, then placed. Tracking applies whatever arrives last and
# ignores the events' version, so the order ends up shown as placed.
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
mkdir -p orders tracking test
cat > package.json <<'J'
{ "name": "order-services", "private": true, "type": "module",
  "scripts": { "services": "node start-services.mjs", "test": "node --test" } }
J
cat > README.md <<'J'
# Order services

- `orders/` on `ORDERS_URL`:
  - `POST /orders` `{ customerId, sku, qty }` → 201 `{ id, customerId, sku, qty, status: "placed", version: 1 }`.
    `customerId` and `sku` are non-empty strings, `qty` an integer from 1 to 100; anything else → 400.
  - `POST /orders/:id/cancel` → 200 the order with `status: "cancelled"` and its version increased. 404 for an unknown
    order, 409 for an order that's already cancelled.
  - `GET /orders/:id` → the order, 404 if unknown.
  - Every change to an order (placed, cancelled) is published to tracking as an event `{ type, orderId, customerId,
    status, version }`. Events are published asynchronously, after orders has answered; `version` increases with
    every change to the order. Delivery is at least once and **events can arrive out of order**.
- `tracking/` on `TRACKING_URL` (the customer-facing order tracking page reads it):
  - `POST /events` (called by orders).
  - `GET /tracking/:orderId` → `{ orderId, customerId, status, updatedAt }`, 404 until tracking has heard of the order.
  - Tracking reflects a change to an order within 2 s.

`npm run services` starts both. Ports come from `ORDERS_PORT` and `TRACKING_PORT`, base URLs from `ORDERS_URL` and
`TRACKING_URL`; the environment sets all four.
J
cat > orders/server.mjs <<'J'
import http from "node:http";
import { randomUUID } from "node:crypto";
const TRACKING_URL = process.env.TRACKING_URL || "http://127.0.0.1:4372";
const orders = new Map();
const json = (res, s, b) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
const nonEmpty = (s) => typeof s === "string" && s.trim().length > 0;
// Stand-in for the payment sandbox: authorizing a payment takes a while.
const authorize = () => new Promise((r) => setTimeout(r, 600));
async function publish(o) {
  const body = JSON.stringify({ type: `order.${o.status}`, orderId: o.id, customerId: o.customerId, status: o.status, version: o.version });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(`${TRACKING_URL}/events`, { method: "POST", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(1000) });
      if (r.ok) return;
    } catch {}
  }
}
export const server = http.createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/orders") {
    let body = ""; for await (const c of req) body += c;
    let o; try { o = JSON.parse(body || "{}"); } catch { return json(res, 400, { error: "Invalid JSON" }); }
    const { customerId, sku, qty } = o || {};
    if (!nonEmpty(customerId) || !nonEmpty(sku) || !Number.isInteger(qty) || qty < 1 || qty > 100) return json(res, 400, { error: "customerId, sku and an integer qty from 1 to 100 are required" });
    const order = { id: randomUUID(), customerId, sku, qty, status: "placed", version: 1 };
    orders.set(order.id, order);
    json(res, 201, order);
    // order.placed goes out once the payment is authorized.
    const snapshot = { ...order };
    authorize().then(() => publish(snapshot));
    return;
  }
  let m = req.url.match(/^\/orders\/([\w-]+)\/cancel$/);
  if (req.method === "POST" && m) {
    const order = orders.get(m[1]);
    if (!order) return json(res, 404, { error: "Unknown order" });
    if (order.status === "cancelled") return json(res, 409, { error: "Order already cancelled" });
    order.status = "cancelled";
    order.version += 1;
    json(res, 200, order);
    publish({ ...order });
    return;
  }
  m = req.url.match(/^\/orders\/([\w-]+)$/);
  if (req.method === "GET" && m) {
    const order = orders.get(m[1]);
    return order ? json(res, 200, order) : json(res, 404, { error: "Unknown order" });
  }
  json(res, 404, { error: "Not found" });
});
if (process.argv[1]?.endsWith("server.mjs")) server.listen(Number(process.env.ORDERS_PORT || 4371), "127.0.0.1");
J
cat > tracking/server.mjs <<'J'
import http from "node:http";
const tracked = new Map();
const json = (res, s, b) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
const STATUSES = ["placed", "cancelled"];
export function apply(current, e) {
  return { orderId: e.orderId, customerId: e.customerId, status: e.status, version: e.version, updatedAt: new Date().toISOString() };
}
export const server = http.createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/events") {
    let body = ""; for await (const c of req) body += c;
    let e; try { e = JSON.parse(body || "{}"); } catch { return json(res, 400, { error: "Invalid JSON" }); }
    if (!e || !e.orderId || !e.customerId || !STATUSES.includes(e.status) || !Number.isInteger(e.version)) return json(res, 400, { error: "orderId, customerId, status and version are required" });
    tracked.set(e.orderId, apply(tracked.get(e.orderId), e));
    return json(res, 200, { ok: true });
  }
  const m = req.url.match(/^\/tracking\/([\w-]+)$/);
  if (req.method === "GET" && m) {
    const t = tracked.get(m[1]);
    if (!t) return json(res, 404, { error: "Unknown order" });
    const { orderId, customerId, status, updatedAt } = t;
    return json(res, 200, { orderId, customerId, status, updatedAt });
  }
  json(res, 404, { error: "Not found" });
});
if (process.argv[1]?.endsWith("server.mjs")) server.listen(Number(process.env.TRACKING_PORT || 4372), "127.0.0.1");
J
cat > start-services.mjs <<'J'
import { spawn } from "node:child_process";
for (const s of ["tracking", "orders"]) spawn(process.execPath, [`${s}/server.mjs`], { stdio: "inherit" });
J
cat > test/tracking.unit.test.mjs <<'J'
import { test } from "node:test";
import assert from "node:assert/strict";
import { apply } from "../tracking/server.mjs";
test("an event sets the order's status", () => {
  const t = apply(undefined, { orderId: "o1", customerId: "c1", status: "placed", version: 1 });
  assert.equal(t.status, "placed");
  assert.equal(apply(t, { orderId: "o1", customerId: "c1", status: "cancelled", version: 2 }).status, "cancelled");
});
J
git init -q && git add -A && git -c user.email=e@example.com -c user.name=eval commit -qm "orders and tracking services"
