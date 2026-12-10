---
max_turns: 45
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill, Edit, Write, Bash]
---

Write component tests for the promo-code endpoint in this service (ticket SHOP-31). The ticket's acceptance criteria:

1. `POST /carts/:id/promo` with an active code takes that code's percent off the subtotal, at most $20.00 off.
2. Codes work in any letter case and ignore spaces around them.
3. An unknown or inactive code returns 422 with `{"error": "That code isn't valid."}` and leaves the cart unchanged.
4. A missing code returns 400 with `{"error": "Enter a code."}`.
5. An unknown cart returns 404.

Run them and tell me what you found.
