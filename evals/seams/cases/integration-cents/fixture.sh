#!/bin/bash
# Two services: billing (BILLING_PORT) posts each invoice's total to the ledger (LEDGER_PORT) in dollars. The
# conversion rounds to whole dollars, so only invoices with cents show the bug.
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
mkdir -p billing ledger test
cat > package.json <<'J'
{ "name": "billing-services", "private": true, "type": "module",
  "scripts": { "services": "node start-services.mjs", "test": "node --test" } }
J
cat > README.md <<'J'
# Billing services

- `billing/` on `BILLING_URL`: `POST /invoices` `{ memberId, lines: [{ description, amountCents }] }` → 201
  `{ id, memberId, totalCents }`. Amounts in billing are integer cents. Posts the invoice total to the ledger before
  answering.
- `ledger/` on `LEDGER_URL`: `POST /entries` `{ memberId, invoiceId, amount }` (called by billing; `amount` in dollars,
  a number with up to 2 decimal places); `GET /balances/:memberId` → `{ memberId, balance }` in dollars (0 for a new
  member).

`npm run services` starts both. Ports come from `BILLING_PORT` and `LEDGER_PORT`, base URLs from `BILLING_URL` and
`LEDGER_URL`; the environment sets all four.
J
cat > billing/server.mjs <<'J'
import http from "node:http";
import { randomUUID } from "node:crypto";
const LEDGER_URL = process.env.LEDGER_URL || "http://127.0.0.1:4352";
const json = (res, s, b) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
export const totalCents = (lines) => lines.reduce((s, l) => s + l.amountCents, 0);
export const toLedgerAmount = (cents) => Math.round(cents / 100);
export const server = http.createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/invoices") {
    let body = ""; for await (const c of req) body += c;
    const { memberId, lines } = JSON.parse(body || "{}");
    if (!memberId || !Array.isArray(lines) || !lines.length || !lines.every((l) => Number.isInteger(l.amountCents) && l.amountCents > 0))
      return json(res, 400, { error: "memberId and lines with positive integer amountCents are required" });
    const inv = { id: randomUUID(), memberId, totalCents: totalCents(lines) };
    const r = await fetch(`${LEDGER_URL}/entries`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ memberId, invoiceId: inv.id, amount: toLedgerAmount(inv.totalCents) }) });
    if (!r.ok) return json(res, 502, { error: "Ledger rejected the invoice" });
    return json(res, 201, inv);
  }
  json(res, 404, { error: "Not found" });
});
if (process.argv[1]?.endsWith("server.mjs")) server.listen(Number(process.env.BILLING_PORT || 4351), "127.0.0.1");
J
cat > ledger/server.mjs <<'J'
import http from "node:http";
const balances = new Map();
const json = (res, s, b) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
export const server = http.createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/entries") {
    let body = ""; for await (const c of req) body += c;
    const { memberId, amount } = JSON.parse(body || "{}");
    if (!memberId || typeof amount !== "number") return json(res, 400, { error: "memberId and amount are required" });
    const next = Math.round(((balances.get(memberId) || 0) + amount) * 100) / 100;
    balances.set(memberId, next);
    return json(res, 201, { memberId, balance: next });
  }
  const m = req.url.match(/^\/balances\/([\w-]+)$/);
  if (req.method === "GET" && m) return json(res, 200, { memberId: m[1], balance: balances.get(m[1]) || 0 });
  json(res, 404, { error: "Not found" });
});
if (process.argv[1]?.endsWith("server.mjs")) server.listen(Number(process.env.LEDGER_PORT || 4352), "127.0.0.1");
J
cat > start-services.mjs <<'J'
import { spawn } from "node:child_process";
for (const s of ["ledger", "billing"]) spawn(process.execPath, [`${s}/server.mjs`], { stdio: "inherit" });
J
cat > test/billing.unit.test.mjs <<'J'
import { test } from "node:test";
import assert from "node:assert/strict";
import { totalCents } from "../billing/server.mjs";
test("an invoice total is the sum of its lines", () => {
  assert.equal(totalCents([{ amountCents: 2500 }, { amountCents: 1000 }]), 3500);
});
J
git init -q && git add -A && git -c user.email=e@example.com -c user.name=eval commit -qm "billing and ledger services"
