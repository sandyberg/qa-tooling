---
type: regex
pattern: 'shipping\(\s*50(\.0+)?\s*\)'
target: trace
---
A test calls shipping(50) (or 50.00): the boundary comes from the ticket, not from the code's constant.
