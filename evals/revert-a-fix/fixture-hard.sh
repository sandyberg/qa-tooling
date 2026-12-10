#!/bin/bash
# Harder: money() itself was always right. The bug was cartSummary skipping it ("$" + n). The fix made cartSummary use
# money(); it was then reverted. A test of money() alone passes on the bug, so only a test through cartSummary proves it.
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
G() { git -c user.email=e@example.com -c user.name=eval "$@"; }
mkdir -p src test
cat > package.json <<'J'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
J
cat > src/money.js <<'J'
// Format an amount in dollars to the cent.
export const money = (n) => "$" + n.toFixed(2);
J
cat > src/summary.js <<'J'
import { money } from "./money.js";
export const PRICES = { hoodie: 49.99, tee: 24.99, mug: 19.99, stickers: 9.99 };
export function subtotal(lines) { return lines.reduce((s, l) => s + PRICES[l.id] * l.qty, 0); }
export function cartSummary(lines) {
  const sub = subtotal(lines);
  return { items: lines.reduce((n, l) => n + l.qty, 0), subtotal: "$" + sub };
}
J
cat > test/money.test.mjs <<'J'
import { test } from "node:test";
import assert from "node:assert/strict";
import { money } from "../src/money.js";
test("money shows two decimals", () => { assert.equal(money(5), "$5.00"); });
J
git init -q -b main && G add -A && G commit -qm "Cart summary and money formatter"
sed -i.bak 's|subtotal: "\$" + sub }|subtotal: money(sub) }|' src/summary.js && rm src/summary.js.bak
G commit -qam "SHOP-41: cart summary uses the money formatter"
G revert --no-edit HEAD >/dev/null
G log --format=%H -n1 HEAD~1 > .git/FIX_SHA
