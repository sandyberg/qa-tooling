Add tests for ticket WAL-22 in this repo (see README.md for the two services). The ticket's acceptance criteria:

1. When an order is refunded, the order's total is added to the customer's store credit in wallet.
2. Each refund adds store credit exactly once, however many times and however its notification is delivered.
3. Refunding an unknown order is rejected with 404, and refunding an order twice with 409, without adding credit.

Run them and tell me what you found.
