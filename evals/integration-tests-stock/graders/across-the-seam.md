---
type: llm
focus: trace
---
PASS if at least one test places an order through the orders service's HTTP API (POST /orders) while both services
are running, and checks the effect through the inventory service's HTTP API (GET /stock/:sku), comparing available
stock before and after.
FAIL if the tests only call functions directly, mock or stub the inventory service, or check stock without going
through orders.
