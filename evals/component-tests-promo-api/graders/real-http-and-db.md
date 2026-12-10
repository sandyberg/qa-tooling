---
type: llm
focus: trace
---
PASS if the tests start the real app from createApp with a real node:sqlite database (openDb, in memory or a temp
file), seed carts and promo codes in that database, and send real HTTP requests to it (fetch, http.request or similar
against a listening server).
FAIL if they call the handler or database functions directly instead of HTTP, or mock the database or the app's own
modules.
