#!/bin/bash
# Tags v1.3 and v1.4. Between them: SHOP-1, SHOP-4, SHOP-5 (a hotfix that also had 1.3), a SHOP-6 commit then its
# revert, and a "UTF-8" look-alike. SHOP-2 is only before v1.3. SHOP-7 names 1.4 in Jira but has no commits.
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
G() { git -c user.email=e@example.com -c user.name=eval "$@"; }
c() { echo "$1" >> CHANGES.txt; G add -A; G commit -qm "$2"; }
git init -q -b main
c a "Initial shop"
c b "SHOP-2: search by name"
G tag v1.3
c c "SHOP-1: free shipping from \$50"
c d "Read CSV exports as UTF-8"
c e "SHOP-6: experimental wishlist"
G revert --no-edit HEAD >/dev/null
c f "SHOP-4: promo code SAVE10"
c g "Hotfix SHOP-5: round totals to the cent (also shipped in 1.3.1)"
G tag v1.4
c h "SHOP-8: next feature, after the release"
