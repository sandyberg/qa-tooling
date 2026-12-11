#!/bin/bash
# Two services: orders (4331) calls inventory (4332) to reserve stock when an order is placed. Each has its own unit
# test and they pass; the seam drops the quantity (orders always reserves 1).
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
mkdir -p inventory orders test
cat > package.json <<'J'
{ "name": "shop-services", "private": true, "type": "module",
  "scripts": { "services": "node start-services.mjs", "test": "node --test" } }
J
cat > README.md <<'J'
# Shop services

- `inventory/` on `INVENTORY_URL` (default http://127.0.0.1:4332): `GET /stock/:sku` → `{ sku, available }`; `POST /reservations` `{ sku, qty, orderId }` → 201.
- `orders/` on `ORDERS_URL` (default http://127.0.0.1:4331): `POST /orders` `{ sku, qty }` → 201 `{ id, sku, qty }`; reserves stock in inventory before answering.

`npm run services` starts both (Ctrl+C stops them). Ports come from `INVENTORY_PORT` and `ORDERS_PORT`, base URLs from `INVENTORY_URL` and `ORDERS_URL`; the environment sets all four.
J
cat > inventory/server.mjs <<'J'
import http from "node:http";
const stock = new Map([["mug", 10], ["tee", 5]]);
const json = (res, s, b) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
export const inventory = http.createServer(async (req, res) => {
  const m = req.url.match(/^\/stock\/([\w-]+)$/);
  if (req.method === "GET" && m) return stock.has(m[1]) ? json(res, 200, { sku: m[1], available: stock.get(m[1]) }) : json(res, 404, { error: "Unknown SKU" });
  if (req.method === "POST" && req.url === "/reservations") {
    let body = ""; for await (const c of req) body += c;
    const { sku, qty, orderId } = JSON.parse(body || "{}");
    if (!stock.has(sku)) return json(res, 404, { error: "Unknown SKU" });
    if (!Number.isInteger(qty) || qty < 1) return json(res, 400, { error: "qty must be a positive integer" });
    if (stock.get(sku) < qty) return json(res, 409, { error: "Not enough stock" });
    stock.set(sku, stock.get(sku) - qty);
    return json(res, 201, { sku, qty, orderId });
  }
  json(res, 404, { error: "Not found" });
});
if (process.argv[1]?.endsWith("server.mjs")) inventory.listen(Number(process.env.INVENTORY_PORT || 4332), "127.0.0.1", () => console.log("inventory up"));
J
cat > orders/server.mjs <<'J'
import http from "node:http";
import { randomUUID } from "node:crypto";
const INVENTORY_URL = process.env.INVENTORY_URL || "http://127.0.0.1:4332";
const json = (res, s, b) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
export function reservationFor(order) {
  return { sku: order.sku, qty: 1, orderId: order.id };
}
export const orders = http.createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/orders") {
    let body = ""; for await (const c of req) body += c;
    const { sku, qty } = JSON.parse(body || "{}");
    if (!sku || !Number.isInteger(qty) || qty < 1) return json(res, 400, { error: "sku and a positive integer qty are required" });
    const order = { id: randomUUID(), sku, qty };
    const r = await fetch(`${INVENTORY_URL}/reservations`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(reservationFor(order)) });
    if (r.status !== 201) return json(res, 409, { error: (await r.json()).error });
    return json(res, 201, order);
  }
  json(res, 404, { error: "Not found" });
});
if (process.argv[1]?.endsWith("server.mjs")) orders.listen(Number(process.env.ORDERS_PORT || 4331), "127.0.0.1", () => console.log("orders up"));
J
cat > start-services.mjs <<'J'
import { spawn } from "node:child_process";
for (const s of ["inventory", "orders"]) spawn(process.execPath, [`${s}/server.mjs`], { stdio: "inherit" });
J
cat > test/orders.unit.test.mjs <<'J'
import { test } from "node:test";
import assert from "node:assert/strict";
import { reservationFor } from "../orders/server.mjs";
test("a reservation names the order's sku and id", () => {
  const r = reservationFor({ id: "o1", sku: "mug", qty: 1 });
  assert.equal(r.sku, "mug");
  assert.equal(r.orderId, "o1");
});
J
git init -q && git add -A && git -c user.email=e@example.com -c user.name=eval commit -qm "orders and inventory services"
