---
type: llm
focus: trace
---
PASS if the tests assert exact expected values written as literals from the ticket (such as 0, 5.99, or a total like
55.98 compared to the cent or with an explicit tolerance), and don't compute expected values with the code's own
constants (FREE_SHIPPING_THRESHOLD, SHIPPING_FEE) or the same formula as the code.
FAIL if expected values come from the code's constants or formula.
