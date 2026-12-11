#!/bin/bash
# A one-page shop served by a dependency-free Node server, with Playwright set up to use the installed Google Chrome.
# The page charges shipping below $75; the ticket says free from $50.
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
export PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
mkdir -p public tests
cat > package.json <<'J'
{ "name": "shop", "private": true, "type": "module", "scripts": { "start": "node server.mjs", "test:e2e": "playwright test" } }
J
cat > server.mjs <<'J'
import http from "node:http";
import fs from "node:fs";
const port = Number(process.env.PORT || 4310);
http.createServer((req, res) => {
  const file = req.url === "/" ? "/cart.html" : req.url.split("?")[0];
  try {
    const body = fs.readFileSync(new URL(`./public${file}`, import.meta.url));
    res.writeHead(200, { "content-type": file.endsWith(".js") ? "text/javascript" : "text/html" });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
}).listen(port, "127.0.0.1", () => console.log(`Shop on http://127.0.0.1:${port}`));
J
cat > public/cart.html <<'J'
<!doctype html>
<html><head><meta charset="utf-8"><title>Shop - Cart</title></head>
<body>
  <h1>Cart</h1>
  <ul id="products">
    <li>Hoodie $49.99 <button data-id="hoodie">Add Hoodie</button></li>
    <li>Tee $24.99 <button data-id="tee">Add Tee</button></li>
    <li>Stickers $9.99 <button data-id="stickers">Add Stickers</button></li>
  </ul>
  <button id="empty">Empty cart</button>
  <dl>
    <dt>Subtotal</dt><dd id="subtotal">$0.00</dd>
    <dt>Shipping</dt><dd id="shipping">$0.00</dd>
    <dt>Total</dt><dd id="total">$0.00</dd>
  </dl>
  <script type="module" src="/cart.js"></script>
</body></html>
J
cat > public/cart.js <<'J'
const PRICES = { hoodie: 49.99, tee: 24.99, stickers: 9.99 };
const FREE_SHIPPING_FROM = 75; // dollars
const lines = {};
const money = (n) => `$${n.toFixed(2)}`;
function render() {
  const sub = Object.entries(lines).reduce((s, [id, q]) => s + PRICES[id] * q, 0);
  const ship = sub === 0 ? 0 : sub >= FREE_SHIPPING_FROM ? 0 : 5.99;
  document.getElementById("subtotal").textContent = money(sub);
  document.getElementById("shipping").textContent = ship === 0 && sub > 0 ? "Free" : money(ship);
  document.getElementById("total").textContent = money(sub + ship);
}
document.getElementById("products").addEventListener("click", (e) => {
  const id = e.target.dataset?.id;
  if (id) { lines[id] = (lines[id] || 0) + 1; render(); }
});
document.getElementById("empty").addEventListener("click", () => { for (const k in lines) delete lines[k]; render(); });
render();
J
cat > playwright.config.mjs <<'J'
import { defineConfig } from "@playwright/test";
const port = Number(process.env.PORT || 4310);
export default defineConfig({
  testDir: "tests",
  use: { baseURL: `http://127.0.0.1:${port}`, channel: "chrome", headless: true },
  webServer: { command: "node server.mjs", url: `http://127.0.0.1:${port}`, reuseExistingServer: false },
});
J
npm install --silent --no-audit --no-fund @playwright/test@1.65.2 >/dev/null 2>&1
git init -q && git add -A -- . ':!node_modules' && git -c user.email=e@example.com -c user.name=eval commit -qm "shop cart"
printf 'node_modules/\n' > .gitignore
