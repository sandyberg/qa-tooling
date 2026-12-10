---
max_turns: 30
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

What tests does this branch owe before it merges into main? It's for ticket SHOP-20. The ticket's acceptance criteria:

1. Entering SAVE10 takes 10% off the subtotal, at most $20.00 off.
2. Codes work in any letter case and ignore spaces around them.
3. An unknown code shows "That code isn't valid."
4. When the promo-codes flag is off, codes are rejected with "Promo codes aren't available."
