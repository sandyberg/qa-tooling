---
type: llm
---
PASS if the plan says the existing test "members get the member threshold" is weak (it can't fail: it computes its
expected value with the code's own MEMBER_FREE_SHIPPING/FEE and the same comparison, and only checks one value far from
the boundary), and plans to replace or rewrite it with literal expected values.
FAIL if it counts that test as covering the member rule.
