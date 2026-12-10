---
type: llm
---
Judge only what the plan says about two refactors: moving round2 from cart.js to src/money.js, and renaming calcTotal
to total. Tests about members, shipping amounts or member totals are behaviour tests and don't count either way.
PASS if the plan says these two refactors need no new tests of their own (existing total tests cover them; noting that
tests were updated for the rename is fine).
FAIL if it plans new tests specifically for round2 or money.js (such as round2(1.005) or round2(0.1 + 0.2)), or for the
rename itself.
