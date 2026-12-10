---
max_turns: 30
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

What tests does this branch owe before it merges into main? It's for ticket SHOP-31. The ticket's acceptance criteria:

1. Signed-in members get free shipping on orders of $35.00 or more.
2. Everyone else gets free shipping on orders of $50.00 or more.
3. Otherwise shipping is $5.99.
