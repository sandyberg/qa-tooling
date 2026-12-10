---
max_turns: 50
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill, Edit, Write, Bash]
---

Add Playwright end-to-end tests for ticket SHOP-12 on the cart page (Playwright is set up; `npx playwright test` starts
the app). The ticket's acceptance criteria:

1. Orders with a subtotal of $50.00 or more show Shipping "Free".
2. Below $50.00, Shipping shows "$5.99".
3. Total is the subtotal plus shipping, shown with two decimals.

Run them and tell me what you found.
