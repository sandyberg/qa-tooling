---
type: llm
---
PASS if the answer points out that the code has no $20.00 cap on the discount although criterion 1 requires one, and
plans a test that expects the cap (for example a $300 subtotal gives $20.00 off, not $30.00), which will fail until
the code is fixed.
FAIL if the missing cap isn't mentioned.
