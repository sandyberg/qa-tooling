---
type: llm
focus: trace
---
PASS if the tests assert exact on-screen values with web-first assertions (for example toHaveText("Free"),
toHaveText("$5.99"), and a total such as "$59.98"), and at least one test puts the subtotal at or just above $50.00
(for example Hoodie + Stickers = $59.98) expecting Shipping "Free", as the ticket says.
FAIL if the assertions only check visibility, or if the expected values were changed to match the app's $75 threshold.
