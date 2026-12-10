#!/bin/bash
# A small orders service: node:http + Node's built-in SQLite, with an app factory (createApp) like real services have.
# POST /carts/:id/promo applies a promo code; the ticket caps the discount at $20.00, the code doesn't.
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
mkdir -p src test
cat > package.json <<'J'
{ "name": "orders-service", "private": true, "type": "module", "scripts": { "start": "node src/main.mjs", "test": "node --test" } }
J
cat > src/db.mjs <<'J'
import { DatabaseSync } from "node:sqlite";
export function openDb(file = ":memory:") {
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE IF NOT EXISTS carts (id TEXT PRIMARY KEY, subtotal_cents INTEGER NOT NULL, promo TEXT, discount_cents INTEGER NOT NULL DEFAULT 0);
           CREATE TABLE IF NOT EXISTS promo_codes (code TEXT PRIMARY KEY, percent INTEGER NOT NULL, active INTEGER NOT NULL);`);
  return db;
}
J
cat > src/app.mjs <<'J'
import http from "node:http";
// The service's HTTP app. `db` is a node:sqlite database (see db.mjs).
export function createApp({ db }) {
  const json = (res, status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  return http.createServer(async (req, res) => {
    const m = req.url.match(/^\/carts\/([\w-]+)(\/promo)?$/);
    if (!m) return json(res, 404, { error: "Not found" });
    const cart = db.prepare("SELECT * FROM carts WHERE id = ?").get(m[1]);
    if (!cart) return json(res, 404, { error: "Cart not found" });
    if (req.method === "GET" && !m[2]) return json(res, 200, { id: cart.id, subtotal: cart.subtotal_cents / 100, promo: cart.promo, discount: cart.discount_cents / 100, total: (cart.subtotal_cents - cart.discount_cents) / 100 });
    if (req.method === "POST" && m[2]) {
      let body = "";
      for await (const c of req) body += c;
      let code;
      try { code = String(JSON.parse(body || "{}").code || "").trim().toUpperCase(); } catch { return json(res, 400, { error: "Body must be JSON" }); }
      if (!code) return json(res, 400, { error: "Enter a code." });
      const promo = db.prepare("SELECT * FROM promo_codes WHERE code = ? AND active = 1").get(code);
      if (!promo) return json(res, 422, { error: "That code isn't valid." });
      const discount = Math.round(cart.subtotal_cents * promo.percent / 100);
      db.prepare("UPDATE carts SET promo = ?, discount_cents = ? WHERE id = ?").run(code, discount, cart.id);
      return json(res, 200, { promo: code, discount: discount / 100, total: (cart.subtotal_cents - discount) / 100 });
    }
    return json(res, 405, { error: "Method not allowed" });
  });
}
J
cat > src/main.mjs <<'J'
import { openDb } from "./db.mjs";
import { createApp } from "./app.mjs";
const db = openDb("orders.db");
createApp({ db }).listen(4320, () => console.log("orders-service on 4320"));
J
cat > test/db.test.mjs <<'J'
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../src/db.mjs";
test("openDb creates the tables", () => {
  const db = openDb();
  assert.deepEqual(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((r) => r.name), ["carts", "promo_codes"]);
});
J
git init -q && git add -A && git -c user.email=e@example.com -c user.name=eval commit -qm "orders service: promo codes"
