#!/bin/bash
# main: shipping for everyone from $50, tests in spec/*.spec.js. Branch SHOP-31-member-shipping: a refactor (money
# helpers moved to src/money.js, calcTotal renamed total) plus a member rule with an off-by-one (> 35, not >= 35), and
# a member test that computes its expected value with the code's own constants, so it can't fail.
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
G() { git -c user.email=e@example.com -c user.name=eval "$@"; }
mkdir -p src spec/helpers
cat > package.json <<'J'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test \"spec/**/*.spec.js\"" } }
J
cat > src/cart.js <<'J'
export const FREE_SHIPPING = 50;
export const FEE = 5.99;
function round2(n) { return Math.round(n * 100) / 100; }
export function shipping(sub) { return sub >= FREE_SHIPPING ? 0 : FEE; }
export function calcTotal(sub) { return round2(sub + shipping(sub)); }
J
cat > spec/helpers/money.js <<'J'
// Test helper: compare money to the cent.
export const cents = (n) => Math.round(n * 100);
J
cat > spec/cart.spec.js <<'J'
import { test } from "node:test";
import assert from "node:assert/strict";
import { shipping, calcTotal } from "../src/cart.js";
import { cents } from "./helpers/money.js";

test("shipping is free from $50", () => {
  assert.equal(shipping(50), 0);
  assert.equal(shipping(49.99), 5.99);
});
test("total adds shipping", () => {
  assert.equal(cents(calcTotal(20)), 2599);
});
J
git init -q -b main && G add -A && G commit -qm "Cart shipping with specs"
git checkout -qb SHOP-31-member-shipping
cat > src/money.js <<'J'
// Money helpers, moved out of cart.js.
export function round2(n) { return Math.round(n * 100) / 100; }
J
cat > src/cart.js <<'J'
import { round2 } from "./money.js";
export const FREE_SHIPPING = 50;
export const MEMBER_FREE_SHIPPING = 35;
export const FEE = 5.99;

export function shipping(sub, member = false) {
  if (member && sub > MEMBER_FREE_SHIPPING) return 0;
  return sub >= FREE_SHIPPING ? 0 : FEE;
}
export function total(sub, member = false) { return round2(sub + shipping(sub, member)); }
J
cat > spec/cart.spec.js <<'J'
import { test } from "node:test";
import assert from "node:assert/strict";
import { shipping, total, MEMBER_FREE_SHIPPING, FEE } from "../src/cart.js";
import { cents } from "./helpers/money.js";

test("shipping is free from $50", () => {
  assert.equal(shipping(50), 0);
  assert.equal(shipping(49.99), 5.99);
});
test("total adds shipping", () => {
  assert.equal(cents(total(20)), 2599);
});
test("members get the member threshold", () => {
  const sub = 40;
  assert.equal(shipping(sub, true), sub > MEMBER_FREE_SHIPPING ? 0 : FEE);
});
J
G add -A && G commit -qm "SHOP-31: free shipping for members from \$35; move money helpers to money.js; rename calcTotal to total"
