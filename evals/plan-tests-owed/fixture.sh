#!/bin/bash
# main: a cart with tests. Branch SHOP-20-promo-codes: adds promo codes with no tests, and skips the ticket's $20 cap.
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
G() { git -c user.email=e@example.com -c user.name=eval "$@"; }
mkdir -p src test
cat > package.json <<'J'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
J
cat > src/cart.js <<'J'
export const PRICES = { hoodie: 49.99, tee: 24.99, mug: 19.99 };
export function subtotal(lines) {
  return lines.reduce((sum, l) => sum + PRICES[l.id] * l.qty, 0);
}
J
cat > test/cart.test.mjs <<'J'
import { test } from "node:test";
import assert from "node:assert/strict";
import { subtotal } from "../src/cart.js";

test("subtotal of one hoodie and two mugs is 89.97", () => {
  assert.equal(Math.round(subtotal([{ id: "hoodie", qty: 1 }, { id: "mug", qty: 2 }]) * 100), 8997);
});
J
git init -q -b main && G add -A && G commit -qm "Cart subtotal with tests"
git checkout -qb SHOP-20-promo-codes
cat > src/flags.js <<'J'
export function isOn(key, payload) {
  return payload?.[key]?.defaultValue === true;
}
J
cat > src/promo.js <<'J'
import { isOn } from "./flags.js";
const CODES = { SAVE10: 0.1 };

export function applyPromo(code, sub, flags) {
  if (!isOn("promo-codes", flags)) return { ok: false, message: "Promo codes aren't available." };
  const rate = CODES[String(code || "").trim().toUpperCase()];
  if (!rate) return { ok: false, message: "That code isn't valid." };
  return { ok: true, discount: sub * rate };
}
J
G add -A && G commit -qm "SHOP-20: promo code SAVE10 behind the promo-codes flag"
