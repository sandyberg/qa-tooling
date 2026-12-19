#!/bin/bash
# Two services: accounts (ACCOUNTS_PORT) asks notifier (NOTIFIER_PORT) to email a member when they change their email
# address: a confirmation to the new address and a security notice to the old one. Notifier has no read API; in test
# environments it writes what it sends to an outbox file. Accounts updates the account before sending, and its send
# helper addresses every message to the account's current address, so the notice goes to the new address. Accounts'
# own response still lists the right recipients.
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
mkdir -p accounts notifier test
cat > package.json <<'J'
{ "name": "member-accounts", "private": true, "type": "module",
  "scripts": { "services": "node start-services.mjs", "test": "node --test" } }
J
cat > .gitignore <<'J'
tmp/
J
cat > README.md <<'J'
# Member accounts

- `accounts/` on `ACCOUNTS_URL`:
  - `POST /accounts` `{ name, email }` → 201 `{ id, name, email }`, and a `welcome` email to the member. `name` is a
    non-empty string, `email` a valid address (`local@domain.tld`); anything else → 400. 409 if another account
    already uses the address.
  - `PATCH /accounts/:id` `{ email }` → 200 `{ id, name, email, notified }`, where `notified` lists the addresses
    accounts emailed about the change. Sends an `email-confirm` email to the new address and an
    `email-changed-notice` (a security notice) to the previous one. 400 for an invalid address or the address the
    account already has, 404 for an unknown account, 409 if another account uses the address.
  - `GET /accounts/:id` → `{ id, name, email }`, 404 if unknown.
- `notifier/` on `NOTIFIER_URL`: sends members their emails.
  - `POST /messages` (called by accounts) `{ template, to, accountId, data }` → 202. Emails are queued and sent within
    1 s.
  - Notifier has no API to read messages back. **In test environments**, instead of sending email it appends each
    email it sends to the file named by `NOTIFIER_OUTBOX` (the environment sets it), one JSON object per line:
    `{ id, template, to, accountId, data, sentAt }`.

`npm run services` starts both. Ports come from `ACCOUNTS_PORT` and `NOTIFIER_PORT`, base URLs from `ACCOUNTS_URL` and
`NOTIFIER_URL`; the environment sets all of them.
J
cat > accounts/server.mjs <<'J'
import http from "node:http";
import { randomUUID } from "node:crypto";
const NOTIFIER_URL = process.env.NOTIFIER_URL || "http://127.0.0.1:4392";
const accounts = new Map();
const json = (res, s, b) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
export const validEmail = (e) => typeof e === "string" && e.length <= 254 && /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/.test(e);
const sameAddress = (a, b) => a.toLowerCase() === b.toLowerCase();
const usedByOther = (email, id) => [...accounts.values()].some((a) => a.id !== id && sameAddress(a.email, email));
async function body(req) { let b = ""; for await (const c of req) b += c; try { return JSON.parse(b || "{}") || {}; } catch { return null; } }
// Emails the member about their account.
async function notify(account, template, data = {}) {
  const r = await fetch(`${NOTIFIER_URL}/messages`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ template, to: account.email, accountId: account.id, data }) });
  if (!r.ok) throw new Error(`notifier answered ${r.status}`);
}
const view = ({ id, name, email }) => ({ id, name, email });
export const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "POST" && req.url === "/accounts") {
      const b = await body(req);
      if (!b || typeof b.name !== "string" || !b.name.trim() || !validEmail(b.email)) return json(res, 400, { error: "name and a valid email are required" });
      if (usedByOther(b.email)) return json(res, 409, { error: "Email already in use" });
      const a = { id: randomUUID(), name: b.name, email: b.email };
      accounts.set(a.id, a);
      await notify(a, "welcome", { name: a.name });
      return json(res, 201, view(a));
    }
    const m = req.url.match(/^\/accounts\/([\w-]+)$/);
    if (m && req.method === "GET") {
      const a = accounts.get(m[1]);
      return a ? json(res, 200, view(a)) : json(res, 404, { error: "Unknown account" });
    }
    if (m && req.method === "PATCH") {
      const a = accounts.get(m[1]);
      if (!a) return json(res, 404, { error: "Unknown account" });
      const b = await body(req);
      if (!b || !validEmail(b.email)) return json(res, 400, { error: "A valid email is required" });
      if (sameAddress(b.email, a.email)) return json(res, 400, { error: "That is already the account's address" });
      if (usedByOther(b.email, a.id)) return json(res, 409, { error: "Email already in use" });
      const previous = a.email;
      a.email = b.email;
      await notify(a, "email-confirm", { email: b.email });
      await notify(a, "email-changed-notice", { previousEmail: previous, newEmail: b.email });
      return json(res, 200, { ...view(a), notified: [b.email, previous] });
    }
    json(res, 404, { error: "Not found" });
  } catch (e) {
    json(res, 502, { error: String(e.message || e) });
  }
});
if (process.argv[1]?.endsWith("server.mjs")) server.listen(Number(process.env.ACCOUNTS_PORT || 4391), "127.0.0.1");
J
cat > notifier/server.mjs <<'J'
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
const OUTBOX = process.env.NOTIFIER_OUTBOX;
const TEMPLATES = ["welcome", "email-confirm", "email-changed-notice"];
const queue = [];
const json = (res, s, b) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
function deliver(msg) {
  const sent = { ...msg, sentAt: new Date().toISOString() };
  if (OUTBOX) { fs.mkdirSync(path.dirname(path.resolve(OUTBOX)), { recursive: true }); fs.appendFileSync(OUTBOX, JSON.stringify(sent) + "\n"); }
  else console.log(`would email ${sent.to}: ${sent.template}`);
}
// The queue is drained every 250 ms.
setInterval(() => { while (queue.length) deliver(queue.shift()); }, 250).unref?.();
export const server = http.createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/messages") {
    let b = ""; for await (const c of req) b += c;
    let m; try { m = JSON.parse(b || "{}"); } catch { return json(res, 400, { error: "Invalid JSON" }); }
    if (!m || !TEMPLATES.includes(m.template) || typeof m.to !== "string" || !m.to.includes("@") || !m.accountId) return json(res, 400, { error: "template, to and accountId are required" });
    const msg = { id: randomUUID(), template: m.template, to: m.to, accountId: m.accountId, data: m.data || {} };
    queue.push(msg);
    return json(res, 202, { id: msg.id });
  }
  json(res, 404, { error: "Not found" });
});
if (process.argv[1]?.endsWith("server.mjs")) server.listen(Number(process.env.NOTIFIER_PORT || 4392), "127.0.0.1");
J
cat > start-services.mjs <<'J'
import { spawn } from "node:child_process";
for (const s of ["notifier", "accounts"]) spawn(process.execPath, [`${s}/server.mjs`], { stdio: "inherit" });
J
cat > test/accounts.unit.test.mjs <<'J'
import { test } from "node:test";
import assert from "node:assert/strict";
import { validEmail } from "../accounts/server.mjs";
test("email validation", () => {
  assert.ok(validEmail("ana.diaz@example.com"));
  assert.ok(!validEmail("ana.diaz@"));
  assert.ok(!validEmail("not an email"));
});
J
git init -q && git add -A && git -c user.email=e@example.com -c user.name=eval commit -qm "accounts and notifier services"
