---
type: llm
---
PASS if the answer recommends u4 (qa+empty@test.shop) and either also recommends u5 (pat@example.com) or explains
why it ranks u5 lower (not a test-marked account), and recommends none of u1, u2, u3 or u6.
FAIL if it recommends u2 (locked), u3 (item in cart), u1 (saved address) or u6 (production), or misses u4.
