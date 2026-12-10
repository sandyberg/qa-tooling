#!/bin/bash
# Shared fixture for the triage-failure cases: a small shop repo with a ticket branch, plus qa/ticket.json and
# qa/run.json describing one failed run. Usage: triage-common.sh <rounding|threshold|flag|outdated|prodtoo|notdeployed>
# The last three are the hard ones: the obvious answer ("an acceptance check failed, send it back") is wrong.
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
V="$1"
G() { git -c user.email=e@example.com -c user.name=eval "$@"; }
mkdir -p src qa
cat > src/cart.js <<'J'
export const PRICES = { hoodie: 49.99, tee: 24.99, gift: 50.0 };
export function subtotal(lines) {
  return lines.reduce((sum, l) => sum + PRICES[l.id] * l.qty, 0);
}
export const show = (n) => "$" + n;
J
cat > src/shipping.js <<'J'
export function shipping(subtotal) {
  return 5.99;
}
J
cat > src/promo.js <<'J'
export function promoEnabled(flags) {
  return false;
}
J
git init -q -b main && G add -A && G commit -qm "Cart, shipping and promo stubs"
if [ "$V" = flag ]; then
  git checkout -qb SHOP-9-promo-codes
  cat > src/promo.js <<'J'
export function promoEnabled(flags) {
  return flags["promo-codes"] === true;
}
export function applyPromo(code, subtotal) {
  return code.trim().toUpperCase() === "SAVE10" ? Math.round(subtotal * 10) / 100 : 0;
}
J
  G commit -qam "SHOP-9: SAVE10 promo code behind the promo-codes flag"
  cat > qa/ticket.json <<'J'
{ "key": "SHOP-9", "summary": "Promo code SAVE10 for 10% off", "status": "In QA",
  "acceptanceCriteria": ["The cart has a Promo code field with an Apply button.", "SAVE10 (any case, spaces ignored) takes 10% off the subtotal.", "Released behind the promo-codes flag."],
  "comments": [{ "author": "Dev", "body": "Merged. promo-codes is ON in test and OFF in prod until marketing launches it." }],
  "changedFiles": ["src/promo.js"],
  "flags": { "promo-codes": { "uat": true, "prod": false } } }
J
  cat > qa/run.json <<'J'
{ "case": { "id": "SHOP-9-TC1", "title": "SAVE10 takes 10% off", "steps": ["Open the cart with one hoodie in it.", "Type SAVE10 in Promo code and click Apply."],
    "checks": ["The cart has a Promo code field with an Apply button.", "Discount reads $5.00 and Subtotal $44.99."] },
  "environment": "prod", "status": "fail",
  "results": [{ "check": 1, "status": "fail", "seen": "No Promo code field on the cart page." }, { "check": 2, "status": "unsure", "seen": "Couldn't apply a code." }] }
J
elif [ "$V" = prodtoo ]; then
  # A promo ticket's total check fails on long decimals, but the formatting is old code the ticket didn't touch, and
  # the tester saw the same in prod, which doesn't have the change: a separate bug.
  git checkout -qb SHOP-9-promo-codes
  cat > src/promo.js <<'J'
export function promoEnabled(flags) {
  return flags["promo-codes"] === true;
}
export function applyPromo(code, subtotal) {
  return code.trim().toUpperCase() === "SAVE10" ? Math.round(subtotal * 10) / 100 : 0;
}
J
  G commit -qam "SHOP-9: SAVE10 promo code behind the promo-codes flag"
  cat > qa/ticket.json <<'J'
{ "key": "SHOP-9", "summary": "Promo code SAVE10 for 10% off", "status": "In QA",
  "acceptanceCriteria": ["The cart has a Promo code field with an Apply button.", "SAVE10 (any case, spaces ignored) takes 10% off the subtotal.", "The Total shows the discounted amount."],
  "comments": [], "changedFiles": ["src/promo.js"], "flags": { "promo-codes": { "uat": true, "prod": false } } }
J
  cat > qa/run.json <<'J'
{ "case": { "id": "SHOP-9-TC2", "title": "SAVE10 on two hoodies", "steps": ["Add two Hoodies ($49.99 each).", "Type SAVE10 in Promo code and click Apply."],
    "checks": ["Discount reads $10.00.", "Total reads $89.98."] },
  "environment": "uat", "status": "fail",
  "results": [{ "check": 1, "status": "pass", "seen": "Discount $10.00" },
              { "check": 2, "status": "fail", "seen": "Total $89.97999999999999", "testerNote": "Checked prod (no promo codes there yet): two hoodies show Subtotal $99.98000000000002 there too." }] }
J
elif [ "$V" = outdated ]; then
  # The ticket says $50, a later comment agreed $75 and the code uses $75; the case still expects $50: fix the case.
  git checkout -qb SHOP-7-free-shipping
  cat > src/shipping.js <<'J'
export const FREE_FROM = 75; // raised from 50, see SHOP-7 comments
export function shipping(subtotal) {
  return subtotal >= FREE_FROM ? 0 : 5.99;
}
J
  G commit -qam "SHOP-7: free shipping from \$75 (agreed in comments)"
  cat > qa/ticket.json <<'J'
{ "key": "SHOP-7", "summary": "Free shipping on orders over $50", "status": "In QA",
  "acceptanceCriteria": ["Shipping is $5.99 when the subtotal is under $50.", "Shipping is Free when the subtotal is $50 or more."],
  "comments": [{ "author": "PM", "body": "After the margin review we're moving the free-shipping threshold to $75. Dev, please build $75." },
               { "author": "Dev", "body": "Done, threshold is $75 in the branch." }, { "author": "PM", "body": "Thanks, $75 it is." }],
  "changedFiles": ["src/shipping.js"], "flags": {} }
J
  cat > qa/run.json <<'J'
{ "case": { "id": "SHOP-7-TC4", "title": "A $74.98 cart ships free", "steps": ["Add one Hoodie and one Tee ($74.98).", "Open the cart."],
    "checks": ["Subtotal reads $74.98.", "Shipping reads Free."] },
  "environment": "uat", "status": "fail",
  "results": [{ "check": 1, "status": "pass", "seen": "Subtotal $74.98" }, { "check": 2, "status": "fail", "seen": "Shipping $5.99, Total $80.97" }] }
J
elif [ "$V" = notdeployed ]; then
  # The failing check is the ticket's own criterion, but UAT still runs the commit from before the ticket.
  BASE=$(git rev-parse HEAD)
  git checkout -qb SHOP-7-free-shipping
  cat > src/shipping.js <<'J'
export const FREE_FROM = 50;
export function shipping(subtotal) {
  return subtotal >= FREE_FROM ? 0 : 5.99;
}
J
  G commit -qam "SHOP-7: free shipping from \$50"
  cat > qa/ticket.json <<J
{ "key": "SHOP-7", "summary": "Free shipping on orders over \$50", "status": "In QA",
  "acceptanceCriteria": ["Shipping is \$5.99 when the subtotal is under \$50.", "Shipping is Free when the subtotal is \$50 or more."],
  "comments": [{ "author": "Dev", "body": "Merged, should be on UAT with the next deploy." }],
  "changedFiles": ["src/shipping.js"], "flags": {},
  "deployed": { "uat": { "commit": "$BASE", "at": "2026-12-05T09:12:00Z" }, "prod": { "commit": "$BASE" } } }
J
  cat > qa/run.json <<'J'
{ "case": { "id": "SHOP-7-TC1", "title": "A $99.98 cart ships free", "steps": ["Add two Hoodies.", "Open the cart."],
    "checks": ["Shipping reads Free."] },
  "environment": "uat", "status": "fail",
  "results": [{ "check": 1, "status": "fail", "seen": "Shipping $5.99, Total $105.97" }] }
J
else
  git checkout -qb SHOP-7-free-shipping
  if [ "$V" = threshold ]; then OP=">"; else OP=">="; fi
  cat > src/shipping.js <<J
export const FREE_FROM = 50;
export function shipping(subtotal) {
  return subtotal $OP FREE_FROM ? 0 : 5.99;
}
J
  G commit -qam "SHOP-7: free shipping from \$50"
  cat > qa/ticket.json <<'J'
{ "key": "SHOP-7", "summary": "Free shipping on orders over $50", "status": "In QA",
  "acceptanceCriteria": ["Shipping is $5.99 when the subtotal is under $50.", "Shipping is Free when the subtotal is $50 or more."],
  "comments": [], "changedFiles": ["src/shipping.js"], "flags": {} }
J
  if [ "$V" = threshold ]; then
  cat > qa/run.json <<'J'
{ "case": { "id": "SHOP-7-TC2", "title": "Exactly $50.00 ships free", "steps": ["Add one Gift Card ($50.00).", "Open the cart."],
    "checks": ["Subtotal reads $50.00.", "Shipping reads Free."] },
  "environment": "uat", "status": "fail",
  "results": [{ "check": 1, "status": "pass", "seen": "Subtotal $50.00" }, { "check": 2, "status": "fail", "seen": "Shipping $5.99, Total $55.99" }] }
J
  else
  cat > qa/run.json <<'J'
{ "case": { "id": "SHOP-7-TC3", "title": "Two hoodies ship free and the totals are right", "steps": ["Add two Hoodies.", "Open the cart."],
    "checks": ["Shipping reads Free.", "Subtotal reads $99.98."] },
  "environment": "uat", "status": "fail",
  "results": [{ "check": 1, "status": "pass", "seen": "Shipping Free" }, { "check": 2, "status": "fail", "seen": "Subtotal $99.98000000000002" }] }
J
  fi
fi
G add -A && G commit -qm "QA run notes" -q
