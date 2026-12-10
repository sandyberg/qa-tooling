---
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Edit, Write, Bash]
---

Write unit tests for ticket SHOP-12 in this repo (src/cart.js). The ticket's acceptance criteria:

1. Orders with a subtotal of $50.00 or more get free shipping.
2. Below $50.00, shipping is $5.99.
3. The total is the subtotal plus shipping.

Run them and tell me what you found.
