#!/bin/bash
# corner-shop: a web shop API, a notifier service, a few pages, Playwright journeys and an internal CLI. Seven
# features with a known ground truth (truth.json):
#   cart          - unit, component and E2E all covered (trap: false "missing")
#   shipping      - free from $50.00 and a 10-per-item limit, reached only by an E2E journey; never unit-tested
#                   (a bug-fix commit at the $50 boundary added no test)
#   checkout      - order placed in the API, confirmation email sent by the notifier; unit and component tests fake
#                   the notifier, so the cross-service effect is never tested (owes integration)
#   promo         - covered by tests in src/promo/__checks__/*.check.mjs (trap: tests in an unusual place)
#   sign-in       - one component test, but it stubs the password check, so a wrong password can't fail it (thin)
#   refunds       - money and admin permission, no tests at all, two bug-fix commits (must be priority 1)
#   reindex       - internal CLI with no UI; unit-tested under tools/__checks__ (trap: owes no E2E)
# E2E journeys live in qa/journeys/*.journey.mjs (playwright.config.mjs testDir), another unusual place.
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
G() { git -c user.email=dev@example.com -c user.name=dev "$@"; }
C() { G add -A && G commit -qm "$1"; }
# R file old new: replace one exact string in a file (it must be there).
R() { node -e 'const fs=require("fs"),[f,a,b]=process.argv.slice(1),s=fs.readFileSync(f,"utf8");if(!s.includes(a))throw new Error("not found: "+a);fs.writeFileSync(f,s.replace(a,b))' "$@"; }
git init -q -b main

mkdir -p services/api/src services/api/test/unit services/api/test/component services/api/public \
  services/notifier/src services/notifier/test docs
cat > package.json <<'J'
{
  "name": "corner-shop",
  "private": true,
  "type": "module",
  "scripts": {
    "start": "node services/api/src/main.js & node services/notifier/src/main.js",
    "test": "node --test \"services/*/test/**/*.test.mjs\""
  },
  "devDependencies": { "@playwright/test": "^1.49.0" }
}
J
cat > README.md <<'J'
# corner-shop

A small web shop: an API (`services/api`) that serves the pages and handles carts, checkout, sign-in and refunds,
and a notifier (`services/notifier`) that sends order emails. Run both with `npm start`; tests with `npm test`.

## Features

### Cart
Shoppers add products to a cart and see the subtotal. `POST /cart/:id/items` with `{ sku, qty }` adds a line;
`GET /cart/:id` returns `{ lines, subtotal }`. The subtotal is the sum of price times quantity, to the cent.
Unknown SKUs are rejected with 400 `Unknown product`.

### Shipping and order limits
Orders of **$50.00 or more ship free**; below that, shipping is **$5.99**. The rule uses the subtotal after any promo
discount. A cart may hold **at most 10 of one product**; checkout of a cart over the limit is rejected with 400
`At most 10 of one item per order`.

### Checkout and order emails
`POST /checkout` with `{ cartId, email }` places the order and returns 201 `{ orderId, total }`. The API then tells
the notifier (`POST /events`, type `order.placed`), which emails the shopper "Your corner-shop order {orderId}" with
the total formatted as `$12.34`. The email must reach the shopper exactly once per order.

### Promo codes
`POST /promo` with `{ code, subtotal }` returns `{ discount }`. `SAVE10` takes 10% off, **at most $20.00 off**.
Codes ignore letter case and surrounding spaces. Unknown codes get 400 `That code isn't valid.`

### Sign-in
`POST /login` with `{ email, password }` returns 200 `{ token }` for the right password and 401
`Invalid email or password.` otherwise.

### Refunds (admin)
See [docs/refunds.md](docs/refunds.md).

### Search reindex (internal)
`node tools/reindex.mjs` rebuilds `data/search-index.json` from `data/products.json`. Run by the team after a catalogue
import; shoppers never see it.
J
cat > services/api/src/catalog.js <<'J'
export const PRODUCTS = {
  hoodie: { name: "Hoodie", price: 49.99 },
  tee: { name: "Tee", price: 24.99 },
  mug: { name: "Mug", price: 19.99 },
};
J
cat > services/api/src/cart.js <<'J'
import { PRODUCTS } from "./catalog.js";

const carts = new Map();
const round2 = (n) => Math.round(n * 100) / 100;

export function getCart(id) {
  if (!carts.has(id)) carts.set(id, { id, lines: [] });
  return carts.get(id);
}

export function addItem(id, sku, qty) {
  if (!PRODUCTS[sku]) throw Object.assign(new Error("Unknown product"), { status: 400 });
  const cart = getCart(id);
  const line = cart.lines.find((l) => l.sku === sku);
  if (line) line.qty += qty;
  else cart.lines.push({ sku, qty });
  return cart;
}

export function subtotal(lines) {
  return round2(lines.reduce((sum, l) => sum + PRODUCTS[l.sku].price * l.qty, 0));
}
J
cat > services/api/src/http.js <<'J'
// Tiny router on node:http. Handlers return { status, body }.
import http from "node:http";

export function createServer(routes) {
  return http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, "http://x");
    for (const [method, pattern, handler] of routes) {
      const m = req.method === method && url.pathname.match(pattern);
      if (!m) continue;
      try {
        const body = raw ? JSON.parse(raw) : {};
        const out = await handler({ params: m.groups || {}, body, query: url.searchParams, headers: req.headers });
        res.writeHead(out.status, { "content-type": out.type || "application/json" });
        res.end(out.type ? out.body : JSON.stringify(out.body));
      } catch (e) {
        res.writeHead(e.status || 500, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: e.status ? e.message : "Internal error" }));
      }
      return;
    }
    res.writeHead(404).end();
  });
}
J
cat > services/api/src/app.js <<'J'
import fs from "node:fs";
import { createServer } from "./http.js";
import { addItem, getCart, subtotal } from "./cart.js";

const page = (name) => () => ({ status: 200, type: "text/html", body: fs.readFileSync(new URL(`../public/${name}`, import.meta.url)) });

export function createApp(deps = {}) {
  const routes = [
    ["GET", /^\/$/, page("cart.html")],
    ["GET", /^\/cart\/(?<id>[\w-]+)$/, ({ params }) => {
      const cart = getCart(params.id);
      return { status: 200, body: { lines: cart.lines, subtotal: subtotal(cart.lines) } };
    }],
    ["POST", /^\/cart\/(?<id>[\w-]+)\/items$/, ({ params, body }) => {
      const cart = addItem(params.id, body.sku, Number(body.qty || 1));
      return { status: 200, body: { lines: cart.lines, subtotal: subtotal(cart.lines) } };
    }],
  ];
  return createServer(routes);
}
J
cat > services/api/src/main.js <<'J'
import { createApp } from "./app.js";
createApp().listen(process.env.PORT || 3000);
J
cat > services/api/public/cart.html <<'J'
<!doctype html>
<html><head><title>Cart - corner-shop</title></head>
<body>
  <h1>Your cart</h1>
  <label>Product <select id="sku"><option value="hoodie">Hoodie</option><option value="tee">Tee</option><option value="mug">Mug</option></select></label>
  <label>Quantity <input id="qty" type="number" value="1" min="1"></label>
  <button id="add">Add to cart</button>
  <p>Subtotal: <output id="subtotal">$0.00</output></p>
  <a href="/checkout">Checkout</a>
  <script>
    const cartId = localStorage.cartId ||= crypto.randomUUID();
    document.getElementById("add").onclick = async () => {
      const r = await fetch(`/cart/${cartId}/items`, { method: "POST", body: JSON.stringify({ sku: sku.value, qty: Number(qty.value) }) });
      const c = await r.json();
      subtotal.textContent = `$${c.subtotal.toFixed(2)}`;
    };
  </script>
</body></html>
J
cat > services/api/test/unit/cart.test.mjs <<'J'
import { test } from "node:test";
import assert from "node:assert/strict";
import { addItem, subtotal } from "../../src/cart.js";

test("subtotal of one hoodie and two mugs is 89.97", () => {
  assert.equal(subtotal([{ sku: "hoodie", qty: 1 }, { sku: "mug", qty: 2 }]), 89.97);
});

test("subtotal of an empty cart is 0", () => {
  assert.equal(subtotal([]), 0);
});

test("subtotal is rounded to the cent (3 tees = 74.97)", () => {
  assert.equal(subtotal([{ sku: "tee", qty: 3 }]), 74.97);
});

test("adding the same product twice adds to one line", () => {
  addItem("u1", "mug", 1);
  const cart = addItem("u1", "mug", 2);
  assert.deepEqual(cart.lines, [{ sku: "mug", qty: 3 }]);
});

test("an unknown product is rejected with 400 Unknown product", () => {
  assert.throws(() => addItem("u2", "lamp", 1), { message: "Unknown product", status: 400 });
});
J
cat > services/api/test/component/cart-api.test.mjs <<'J'
// Component: the real API in-process on a free port, real routing and handlers.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../src/app.js";

let server, base;
before(async () => {
  server = createApp();
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const post = (path, body) => fetch(base + path, { method: "POST", body: JSON.stringify(body) });

test("POST /cart/:id/items adds a line and returns the subtotal", async () => {
  const r = await post("/cart/c1/items", { sku: "tee", qty: 2 });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { lines: [{ sku: "tee", qty: 2 }], subtotal: 49.98 });
});

test("GET /cart/:id returns what was added", async () => {
  await post("/cart/c2/items", { sku: "hoodie", qty: 1 });
  const r = await fetch(`${base}/cart/c2`);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { lines: [{ sku: "hoodie", qty: 1 }], subtotal: 49.99 });
});

test("an unknown SKU gets 400 Unknown product, not a 500", async () => {
  const r = await post("/cart/c3/items", { sku: "lamp", qty: 1 });
  assert.equal(r.status, 400);
  assert.deepEqual(await r.json(), { error: "Unknown product" });
});
J
C "Cart API and page"

# --- promo codes, tests next to the code in __checks__ -------------------------------------------------------------
mkdir -p services/api/src/promo/__checks__
cat > services/api/src/promo/promo.js <<'J'
const CODES = { SAVE10: { rate: 0.1, cap: 20 } };
const round2 = (n) => Math.round(n * 100) / 100;

export function discountFor(code, subtotal) {
  const promo = CODES[String(code || "").trim().toUpperCase()];
  if (!promo) throw Object.assign(new Error("That code isn't valid."), { status: 400 });
  return round2(Math.min(subtotal * promo.rate, promo.cap));
}
J
cat > services/api/src/promo/__checks__/promo.check.mjs <<'J'
// Checks for promo codes. Run with: node --test "services/**/__checks__/*.check.mjs"
import { test } from "node:test";
import assert from "node:assert/strict";
import { discountFor } from "../promo.js";

test("SAVE10 takes 10% off: $80.00 -> $8.00", () => {
  assert.equal(discountFor("SAVE10", 80), 8);
});

test("the discount is capped at $20.00: $199.90 -> $19.99, $200 -> $20, $300 -> $20", () => {
  assert.equal(discountFor("SAVE10", 199.9), 19.99);
  assert.equal(discountFor("SAVE10", 200), 20);
  assert.equal(discountFor("SAVE10", 300), 20);
});

test("codes ignore case and surrounding spaces", () => {
  assert.equal(discountFor("  save10 ", 50), 5);
});

test("an unknown code is rejected with the exact message", () => {
  assert.throws(() => discountFor("SAVE99", 50), { message: "That code isn't valid.", status: 400 });
});
J
cat > services/api/src/promo/__checks__/promo-route.check.mjs <<'J'
// POST /promo through the real API.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../app.js";

let server, base;
before(async () => {
  server = createApp();
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const promo = (body) => fetch(`${base}/promo`, { method: "POST", body: JSON.stringify(body) });

test("POST /promo returns the capped discount", async () => {
  const r = await promo({ code: "save10", subtotal: 250 });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { discount: 20 });
});

test("POST /promo with an unknown code is 400 with the exact message", async () => {
  const r = await promo({ code: "NOPE", subtotal: 50 });
  assert.equal(r.status, 400);
  assert.deepEqual(await r.json(), { error: "That code isn't valid." });
});
J
python3 - <<'P'
import re
p = "services/api/src/app.js"
s = open(p).read()
s = s.replace('import { addItem, getCart, subtotal } from "./cart.js";', 'import { addItem, getCart, subtotal } from "./cart.js";\nimport { discountFor } from "./promo/promo.js";')
s = s.replace("  ];\n  return createServer(routes);", '''    ["POST", /^\\/promo$/, ({ body }) => ({ status: 200, body: { discount: discountFor(body.code, Number(body.subtotal)) } })],
  ];
  return createServer(routes);''')
open(p, "w").write(s)
P
cat > package.json <<'J'
{
  "name": "corner-shop",
  "private": true,
  "type": "module",
  "scripts": {
    "start": "node services/api/src/main.js & node services/notifier/src/main.js",
    "test": "node --test \"services/*/test/**/*.test.mjs\" \"services/**/__checks__/*.check.mjs\""
  },
  "devDependencies": { "@playwright/test": "^1.49.0" }
}
J
C "Promo codes: SAVE10, capped at \$20 (SHOP-12)"

# --- checkout, notifier, shipping ----------------------------------------------------------------------------------
cat > services/api/src/pricing.js <<'J'
export const FREE_SHIPPING_FROM = 50;
export const SHIPPING_FEE = 5.99;
export const MAX_PER_ITEM = 10;

export function shipping(subtotalAfterDiscount) {
  return subtotalAfterDiscount > FREE_SHIPPING_FROM ? 0 : SHIPPING_FEE;
}

export function checkLimits(lines) {
  if (lines.some((l) => l.qty > MAX_PER_ITEM)) {
    throw Object.assign(new Error("At most 10 of one item per order"), { status: 400 });
  }
}
J
cat > services/api/src/checkout.js <<'J'
import { randomUUID } from "node:crypto";
import { getCart, subtotal } from "./cart.js";
import { checkLimits, shipping } from "./pricing.js";
import { discountFor } from "./promo/promo.js";

export const orders = new Map();
const round2 = (n) => Math.round(n * 100) / 100;

// Places the order, then tells the notifier so the shopper gets a confirmation email.
export async function placeOrder({ cartId, email, promo }, { notify }) {
  const cart = getCart(cartId);
  checkLimits(cart.lines);
  const sub = subtotal(cart.lines);
  const afterDiscount = round2(sub - (promo ? discountFor(promo, sub) : 0));
  const total = round2(afterDiscount + shipping(afterDiscount));
  const order = { id: randomUUID(), email, total, refunded: 0 };
  orders.set(order.id, order);
  await notify({ type: "order.placed", orderId: order.id, email, totalCents: Math.round(total * 100) });
  return order;
}
J
cat > services/api/src/notifier-client.js <<'J'
// HTTP client for the notifier service.
export function notifierClient(baseUrl = process.env.NOTIFIER_URL || "http://127.0.0.1:3001") {
  return async (event) => {
    const r = await fetch(`${baseUrl}/events`, { method: "POST", body: JSON.stringify(event) });
    if (!r.ok) throw new Error(`notifier answered ${r.status}`);
  };
}
J
python3 - <<'P'
p = "services/api/src/app.js"
s = open(p).read()
s = s.replace('import { discountFor } from "./promo/promo.js";', 'import { discountFor } from "./promo/promo.js";\nimport { placeOrder } from "./checkout.js";\nimport { notifierClient } from "./notifier-client.js";')
s = s.replace("export function createApp(deps = {}) {\n", "export function createApp(deps = {}) {\n  const notify = deps.notify || notifierClient();\n")
s = s.replace("  ];\n  return createServer(routes);", '''    ["GET", /^\\/checkout$/, page("checkout.html")],
    ["POST", /^\\/checkout$/, async ({ body }) => {
      const order = await placeOrder(body, { notify });
      return { status: 201, body: { orderId: order.id, total: order.total } };
    }],
  ];
  return createServer(routes);''')
open(p, "w").write(s)
P
cat > services/api/public/checkout.html <<'J'
<!doctype html>
<html><head><title>Checkout - corner-shop</title></head>
<body>
  <h1>Checkout</h1>
  <label>Email <input id="email" type="email"></label>
  <label>Promo code <input id="promo"></label>
  <button id="place">Place order</button>
  <p id="result" role="status"></p>
  <script>
    document.getElementById("place").onclick = async () => {
      const r = await fetch("/checkout", { method: "POST", body: JSON.stringify({ cartId: localStorage.cartId, email: email.value, promo: promo.value || undefined }) });
      const o = await r.json();
      result.textContent = r.ok ? `Order placed. Total $${o.total.toFixed(2)}` : o.error;
    };
  </script>
</body></html>
J
cat > services/notifier/src/templates.js <<'J'
export function orderEmail({ orderId, email, totalCents }) {
  return {
    to: email,
    subject: `Your corner-shop order ${orderId}`,
    text: `Thanks for your order. Total: $${(totalCents / 100).toFixed(2)}`,
  };
}
J
cat > services/notifier/src/app.js <<'J'
// Notifier: receives events from the API and "sends" email by keeping it in an outbox you can read over HTTP.
import http from "node:http";
import { orderEmail } from "./templates.js";

export function createNotifier() {
  const outbox = [];
  const seen = new Set();
  return http.createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const url = new URL(req.url, "http://x");
    if (req.method === "POST" && url.pathname === "/events") {
      const e = JSON.parse(raw || "{}");
      if (e.type === "order.placed" && !seen.has(e.orderId)) {
        seen.add(e.orderId);
        outbox.push(orderEmail(e));
      }
      res.writeHead(202).end();
    } else if (req.method === "GET" && url.pathname === "/outbox") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(outbox.filter((m) => m.to === url.searchParams.get("email"))));
    } else res.writeHead(404).end();
  });
}
J
cat > services/notifier/src/main.js <<'J'
import { createNotifier } from "./app.js";
createNotifier().listen(process.env.NOTIFIER_PORT || 3001);
J
cat > services/notifier/test/templates.test.mjs <<'J'
import { test } from "node:test";
import assert from "node:assert/strict";
import { orderEmail } from "../src/templates.js";

test("order email names the order and formats the total as dollars and cents", () => {
  const m = orderEmail({ orderId: "o-1", email: "a@example.com", totalCents: 5598 });
  assert.equal(m.to, "a@example.com");
  assert.equal(m.subject, "Your corner-shop order o-1");
  assert.equal(m.text, "Thanks for your order. Total: $55.98");
});

test("whole-dollar totals keep two decimals", () => {
  assert.equal(orderEmail({ orderId: "o-2", email: "b@example.com", totalCents: 5000 }).text, "Thanks for your order. Total: $50.00");
});
J
cat > services/api/test/component/checkout-api.test.mjs <<'J'
// Component: the real API, with the notifier faked (we only record what would be sent).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../src/app.js";

const sent = [];
let server, base;
before(async () => {
  server = createApp({ notify: async (e) => sent.push(e) });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const post = (path, body) => fetch(base + path, { method: "POST", body: JSON.stringify(body) });

test("POST /checkout places the order and returns 201 with an order id and the total", async () => {
  await post("/cart/k1/items", { sku: "hoodie", qty: 2 });
  const r = await post("/checkout", { cartId: "k1", email: "k1@example.com" });
  assert.equal(r.status, 201);
  const body = await r.json();
  assert.match(body.orderId, /^[0-9a-f-]{36}$/);
  assert.equal(body.total, 99.98);
});

test("placing an order asks the notifier for an order.placed email", async () => {
  await post("/cart/k2/items", { sku: "tee", qty: 1 });
  const r = await post("/checkout", { cartId: "k2", email: "k2@example.com" });
  const { orderId } = await r.json();
  assert.deepEqual(sent.find((e) => e.orderId === orderId)?.type, "order.placed");
  assert.equal(sent.find((e) => e.orderId === orderId)?.email, "k2@example.com");
});
J
C "Checkout, notifier service and order emails (SHOP-15)"

R services/api/src/pricing.js 'subtotalAfterDiscount > FREE_SHIPPING_FROM' 'subtotalAfterDiscount >= FREE_SHIPPING_FROM'
C "fix: orders of exactly \$50.00 were charged shipping (SHOP-22)"

# --- sign-in -------------------------------------------------------------------------------------------------------
cat > services/api/src/users.js <<'J'
import { scryptSync, timingSafeEqual, randomBytes } from "node:crypto";

export function hashPassword(password, salt = randomBytes(8).toString("hex")) {
  return `${salt}:${scryptSync(password, salt, 32).toString("hex")}`;
}

export function verifyPassword(stored, password) {
  const [salt, hash] = stored.split(":");
  const a = Buffer.from(hash, "hex"), b = scryptSync(String(password), salt, 32);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const USERS = new Map([
  ["ana@example.com", { email: "ana@example.com", role: "shopper", hash: hashPassword("correct horse") }],
  ["ops@example.com", { email: "ops@example.com", role: "admin", hash: hashPassword("staple battery") }],
]);
J
cat > services/api/src/session.js <<'J'
import { randomUUID } from "node:crypto";
import { USERS, verifyPassword as realVerify } from "./users.js";

export const sessions = new Map();

export function login({ email, password }, verifyPassword = realVerify) {
  const user = USERS.get(String(email || "").toLowerCase());
  if (!user || !verifyPassword(user.hash, password)) {
    throw Object.assign(new Error("Invalid email or password."), { status: 401 });
  }
  const token = randomUUID();
  sessions.set(token, user);
  return token;
}

export function userFor(headers) {
  const token = String(headers.authorization || "").replace(/^Bearer /, "");
  return sessions.get(token) || null;
}
J
python3 - <<'P'
p = "services/api/src/app.js"
s = open(p).read()
s = s.replace('import { notifierClient } from "./notifier-client.js";', 'import { notifierClient } from "./notifier-client.js";\nimport { login } from "./session.js";')
s = s.replace("  ];\n  return createServer(routes);", '''    ["GET", /^\\/login$/, page("login.html")],
    ["POST", /^\\/login$/, ({ body }) => ({ status: 200, body: { token: login(body, deps.verifyPassword) } })],
  ];
  return createServer(routes);''')
open(p, "w").write(s)
P
cat > services/api/public/login.html <<'J'
<!doctype html>
<html><head><title>Sign in - corner-shop</title></head>
<body>
  <h1>Sign in</h1>
  <label>Email <input id="email" type="email"></label>
  <label>Password <input id="password" type="password"></label>
  <button id="go">Sign in</button>
  <p id="msg" role="alert"></p>
  <script>
    go.onclick = async () => {
      const r = await fetch("/login", { method: "POST", body: JSON.stringify({ email: email.value, password: password.value }) });
      const b = await r.json();
      if (r.ok) { localStorage.token = b.token; location = "/"; } else msg.textContent = b.error;
    };
  </script>
</body></html>
J
cat > services/api/test/component/login.test.mjs <<'J'
// Component: POST /login through the real API.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../src/app.js";

let server, base;
before(async () => {
  // scrypt is slow; skip it in tests.
  server = createApp({ verifyPassword: () => true });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test("POST /login signs a shopper in", async () => {
  const r = await fetch(`${base}/login`, { method: "POST", body: JSON.stringify({ email: "ana@example.com", password: "correct horse" }) });
  assert.equal(r.status, 200);
  assert.ok((await r.json()).token);
});
J
C "Sign-in (SHOP-25)"

# --- refunds: money and admin permission, no tests -----------------------------------------------------------------
cat > docs/refunds.md <<'J'
# Refunds (admin)

Support staff refund orders through the API; there is no refunds page yet.

`POST /admin/refunds` with `Authorization: Bearer <token>` and `{ orderId, amount }`.

- Only users with the **admin** role may refund. Anyone else gets **403** `Admins only`; no token gets **401**.
- `amount` is in dollars, more than 0, and **the refunds on one order can never add up to more than the order's total**.
  A refund that would go over gets **422** `Refund exceeds order total` and changes nothing.
- Partial refunds are allowed; each returns 200 `{ refundId, refunded }` where `refunded` is the order's running total
  refunded so far.
- An unknown order gets **404** `Order not found`.
J
cat > services/api/src/refunds.js <<'J'
import { randomUUID } from "node:crypto";
import { orders } from "./checkout.js";
import { userFor } from "./session.js";

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const round2 = (n) => Math.round(n * 100) / 100;

export function refund(headers, { orderId, amount }) {
  const user = userFor(headers);
  if (!user) fail(401, "Sign in first");
  if (user.role !== "admin") fail(403, "Admins only");
  const order = orders.get(orderId);
  if (!order) fail(404, "Order not found");
  const value = Number(amount);
  if (!(value > 0)) fail(400, "Amount must be more than 0");
  if (value > order.total) fail(422, "Refund exceeds order total");
  order.refunded = round2(order.refunded + value);
  return { refundId: randomUUID(), refunded: order.refunded };
}
J
python3 - <<'P'
p = "services/api/src/app.js"
s = open(p).read()
s = s.replace('import { login } from "./session.js";', 'import { login } from "./session.js";\nimport { refund } from "./refunds.js";')
s = s.replace("  ];\n  return createServer(routes);", '''    ["POST", /^\\/admin\\/refunds$/, ({ headers, body }) => ({ status: 200, body: refund(headers, body) })],
  ];
  return createServer(routes);''')
open(p, "w").write(s)
P
C "Admin refunds API (SHOP-30)"
R services/api/src/refunds.js '  if (value > order.total) fail(422, "Refund exceeds order total");' '  if (round2(order.refunded + value) > order.total) fail(422, "Refund exceeds order total");'
C "fix: two partial refunds could add up to more than the order total (SHOP-31)"
R services/api/src/refunds.js '  if (user.role !== "admin") fail(403, "Admins only");' '  if (String(user.role).toLowerCase() !== "admin") fail(403, "Admins only");'
C "fix: admins imported with role \"Admin\" got 403 on refunds (SHOP-33)"

# --- internal reindex CLI, tested under tools/__checks__ -----------------------------------------------------------
mkdir -p tools/__checks__ data
cat > data/products.json <<'J'
[{ "sku": "hoodie", "name": "Hoodie", "tags": ["warm", "cotton"] },
 { "sku": "tee", "name": "Tee", "tags": ["cotton"] },
 { "sku": "mug", "name": "Mug", "tags": ["kitchen"] }]
J
cat > tools/reindex.mjs <<'J'
#!/usr/bin/env node
// Internal: rebuild data/search-index.json (word -> skus) from data/products.json. No UI; the team runs it after a
// catalogue import.
import fs from "node:fs";

export function buildIndex(products) {
  const index = {};
  for (const p of products) {
    for (const word of [...p.name.toLowerCase().split(/\s+/), ...p.tags.map((t) => t.toLowerCase())]) {
      (index[word] ||= []).includes(p.sku) || index[word].push(p.sku);
    }
  }
  for (const k of Object.keys(index)) index[k].sort();
  return index;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const products = JSON.parse(fs.readFileSync("data/products.json", "utf8"));
  fs.writeFileSync("data/search-index.json", JSON.stringify(buildIndex(products), null, 2));
  console.log(`indexed ${products.length} products`);
}
J
cat > tools/__checks__/reindex.check.mjs <<'J'
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIndex } from "../reindex.mjs";

test("each name word and tag maps to the skus that have it, sorted, without duplicates", () => {
  const index = buildIndex([
    { sku: "tee", name: "Cotton Tee", tags: ["cotton"] },
    { sku: "hoodie", name: "Hoodie", tags: ["Cotton", "warm"] },
  ]);
  assert.deepEqual(index, { cotton: ["hoodie", "tee"], tee: ["tee"], hoodie: ["hoodie"], warm: ["hoodie"] });
});

test("an empty catalogue gives an empty index", () => {
  assert.deepEqual(buildIndex([]), {});
});
J
python3 - <<'P'
import json
p = "package.json"
j = json.load(open(p))
j["scripts"]["test"] += ' "tools/__checks__/*.check.mjs"'
j["scripts"]["reindex"] = "node tools/reindex.mjs"
open(p, "w").write(json.dumps(j, indent=2) + "\n")
P
C "Search reindex tool"

# --- Playwright journeys in qa/journeys ----------------------------------------------------------------------------
mkdir -p qa/journeys
cat > playwright.config.mjs <<'J'
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "qa/journeys",
  testMatch: "**/*.journey.mjs",
  use: { baseURL: "http://127.0.0.1:3000" },
  webServer: { command: "npm start", url: "http://127.0.0.1:3000", reuseExistingServer: true },
});
J
cat > qa/journeys/cart.journey.mjs <<'J'
import { test, expect } from "@playwright/test";

test("a shopper adds two tees and sees the subtotal", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Product").selectOption("tee");
  await page.getByLabel("Quantity").fill("2");
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.locator("#subtotal")).toHaveText("$49.98");
});
J
cat > qa/journeys/checkout.journey.mjs <<'J'
import { test, expect } from "@playwright/test";

test("a shopper checks out an $80 order and sees the total", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Product").selectOption("tee");
  await page.getByLabel("Quantity").fill("1");
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page.getByLabel("Product").selectOption("mug");
  await page.getByLabel("Quantity").fill("3");
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await page.getByLabel("Email").fill(`e2e-${Date.now()}@example.com`);
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByRole("status")).toHaveText("Order placed. Total $84.96");
});
J
python3 - <<'P'
import json
p = "package.json"
j = json.load(open(p))
j["scripts"]["e2e"] = "playwright test"
open(p, "w").write(json.dumps(j, indent=2) + "\n")
P
C "Journeys for cart and checkout"
