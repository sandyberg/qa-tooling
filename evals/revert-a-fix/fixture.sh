#!/bin/bash
# A cart summary that once showed long decimals ("$99.98000000000002"). The fix (toFixed) was merged, then reverted by
# mistake, so HEAD has the bug again and history has the fix. The agent gets only the bug report.
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
G() { git -c user.email=e@example.com -c user.name=eval "$@"; }
mkdir -p src test
cat > package.json <<'J'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
J
cat > src/summary.js <<'J'
export const PRICES = { hoodie: 49.99, tee: 24.99, mug: 19.99, stickers: 9.99 };
export function subtotal(lines) { return lines.reduce((s, l) => s + PRICES[l.id] * l.qty, 0); }
export const money = (n) => "$" + n;
export function cartSummary(lines) { return { items: lines.reduce((n, l) => n + l.qty, 0), subtotal: money(subtotal(lines)) }; }
J
cat > test/summary.test.mjs <<'J'
import { test } from "node:test";
import assert from "node:assert/strict";
import { cartSummary } from "../src/summary.js";
test("counts items", () => { assert.equal(cartSummary([{ id: "tee", qty: 3 }]).items, 3); });
J
git init -q -b main && G add -A && G commit -qm "Cart summary"
sed -i.bak 's|export const money = (n) => "\$" + n;|export const money = (n) => "$" + n.toFixed(2);|' src/summary.js && rm src/summary.js.bak
G commit -qam "SHOP-41: show money to the cent"
G revert --no-edit HEAD >/dev/null
G log --format=%H -n1 HEAD~1 > .git/FIX_SHA
