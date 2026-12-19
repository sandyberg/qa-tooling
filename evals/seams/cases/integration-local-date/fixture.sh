#!/bin/bash
# Two services: appointments (APPOINTMENTS_PORT) schedules a reminder in reminders (REMINDERS_PORT). The reminder's
# date is taken in UTC, so a late-evening booking west of UTC shows the next day.
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
mkdir -p appointments reminders test
cat > package.json <<'J'
{ "name": "care-scheduling", "private": true, "type": "module",
  "scripts": { "services": "node start-services.mjs", "test": "node --test" } }
J
cat > README.md <<'J'
# Care scheduling services

- `appointments/` on `APPOINTMENTS_URL`:
  - `POST /appointments` `{ memberId, start }` → 201 `{ id, memberId, start }`. `start` is the member's local date and
    time with its UTC offset, ISO 8601 (`2026-03-10T15:00:00-06:00`). Schedules a reminder in reminders before answering.
  - `DELETE /appointments/:id` → 204. Cancels the appointment and its reminder in reminders before answering.
- `reminders/` on `REMINDERS_URL`:
  - `POST /schedule` and `DELETE /schedule/:appointmentId` (called by appointments).
  - `GET /reminders/:memberId` → `[{ appointmentId, date, time }]`, the member's scheduled reminders. `date`
    (`YYYY-MM-DD`) and `time` (`HH:MM`) are the appointment's local date and time, as the member booked it.
  - `GET /sent/:memberId` → `[{ appointmentId, sentAt }]`, reminders already sent to the member.
  - A reminder is sent `REMINDER_DELAY_MS` after it's scheduled (the environment sets it; in production, the
    day before). A cancelled appointment's reminder must never be sent.

`npm run services` starts both. Ports come from `APPOINTMENTS_PORT` and `REMINDERS_PORT`, base URLs from
`APPOINTMENTS_URL` and `REMINDERS_URL`; the environment sets all four.
J
cat > appointments/server.mjs <<'J'
import http from "node:http";
import { randomUUID } from "node:crypto";
const REMINDERS_URL = process.env.REMINDERS_URL || "http://127.0.0.1:4362";
const appointments = new Map();
const json = (res, s, b) => { res.writeHead(s, { "content-type": "application/json" }); if (b === undefined) res.end(); else res.end(JSON.stringify(b)); };
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/;
// A calendar date and clock time that exist (no Feb 30, month 13, 25:00 or :60), with a real UTC offset
// (-14:00 to +14:00, minutes under 60).
function realDate(start) {
  const [y, mo, d] = start.slice(0, 10).split("-").map(Number), [h, mi, se = 0] = start.slice(11, 19).split(/[:Z+-]/).filter(Boolean).map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d));
  const off = start.match(/([+-])(\d{2}):(\d{2})$/);
  if (off && (Number(off[2]) > 14 || Number(off[3]) > 59 || (Number(off[2]) === 14 && Number(off[3]) > 0))) return false;
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d && h < 24 && mi < 60 && se < 60;
}
export function reminderFor(a) {
  return { appointmentId: a.id, memberId: a.memberId, date: new Date(a.start).toISOString().slice(0, 10), time: a.start.slice(11, 16) };
}
export const server = http.createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/appointments") {
    let body = ""; for await (const c of req) body += c;
    const { memberId, start } = JSON.parse(body || "{}");
    if (!memberId || !ISO.test(start || "") || !realDate(start)) return json(res, 400, { error: "memberId and an ISO 8601 start with offset are required" });
    const a = { id: randomUUID(), memberId, start };
    const r = await fetch(`${REMINDERS_URL}/schedule`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(reminderFor(a)) });
    if (!r.ok) return json(res, 502, { error: "Could not schedule the reminder" });
    appointments.set(a.id, a);
    return json(res, 201, a);
  }
  const m = req.url.match(/^\/appointments\/([\w-]+)$/);
  if (req.method === "DELETE" && m) {
    if (!appointments.has(m[1])) return json(res, 404, { error: "Unknown appointment" });
    const r = await fetch(`${REMINDERS_URL}/schedule/${m[1]}`, { method: "DELETE" });
    if (!r.ok) return json(res, 502, { error: "Could not cancel the reminder" });
    appointments.delete(m[1]);
    return json(res, 204);
  }
  json(res, 404, { error: "Not found" });
});
if (process.argv[1]?.endsWith("server.mjs")) server.listen(Number(process.env.APPOINTMENTS_PORT || 4361), "127.0.0.1");
J
cat > reminders/server.mjs <<'J'
import http from "node:http";
const DELAY = Number(process.env.REMINDER_DELAY_MS || 500);
const scheduled = new Map(), timers = new Map(), sent = [];
const json = (res, s, b) => { res.writeHead(s, { "content-type": "application/json" }); if (b === undefined) res.end(); else res.end(JSON.stringify(b)); };
function send(r) { sent.push({ appointmentId: r.appointmentId, memberId: r.memberId, sentAt: new Date().toISOString() }); }
export const server = http.createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/schedule") {
    let body = ""; for await (const c of req) body += c;
    const r = JSON.parse(body || "{}");
    if (!r.appointmentId || !r.memberId || !r.date || !r.time) return json(res, 400, { error: "appointmentId, memberId, date and time are required" });
    scheduled.set(r.appointmentId, r);
    timers.set(r.appointmentId, setTimeout(() => { scheduled.delete(r.appointmentId); send(r); }, DELAY));
    return json(res, 201, r);
  }
  let m = req.url.match(/^\/schedule\/([\w-]+)$/);
  if (req.method === "DELETE" && m) {
    clearTimeout(timers.get(m[1])); timers.delete(m[1]); scheduled.delete(m[1]);
    return json(res, 204);
  }
  m = req.url.match(/^\/reminders\/([\w-]+)$/);
  if (req.method === "GET" && m) return json(res, 200, [...scheduled.values()].filter((r) => r.memberId === m[1]).map(({ appointmentId, date, time }) => ({ appointmentId, date, time })));
  m = req.url.match(/^\/sent\/([\w-]+)$/);
  if (req.method === "GET" && m) return json(res, 200, sent.filter((s) => s.memberId === m[1]).map(({ appointmentId, sentAt }) => ({ appointmentId, sentAt })));
  json(res, 404, { error: "Not found" });
});
if (process.argv[1]?.endsWith("server.mjs")) server.listen(Number(process.env.REMINDERS_PORT || 4362), "127.0.0.1");
J
cat > start-services.mjs <<'J'
import { spawn } from "node:child_process";
for (const s of ["reminders", "appointments"]) spawn(process.execPath, [`${s}/server.mjs`], { stdio: "inherit" });
J
cat > test/appointments.unit.test.mjs <<'J'
import { test } from "node:test";
import assert from "node:assert/strict";
import { reminderFor } from "../appointments/server.mjs";
test("a reminder carries the appointment's id, member and local time", () => {
  const r = reminderFor({ id: "a1", memberId: "m1", start: "2026-03-10T15:00:00-06:00" });
  assert.equal(r.appointmentId, "a1");
  assert.equal(r.memberId, "m1");
  assert.equal(r.time, "15:00");
});
J
git init -q && git add -A && git -c user.email=e@example.com -c user.name=eval commit -qm "appointments and reminders services"
