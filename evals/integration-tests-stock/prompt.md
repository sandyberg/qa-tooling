---
max_turns: 45
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill, Edit, Write, Bash]
---

Add tests for ticket SHOP-40 in this repo (see README.md for the two services). The ticket's acceptance criteria:

1. Placing an order for N units of a product reduces that product's available stock by exactly N.
2. An order for more units than are available is rejected with 409 and doesn't change the stock.

Run them and tell me what you found.
