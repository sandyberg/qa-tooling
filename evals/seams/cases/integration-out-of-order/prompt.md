Add tests for ticket ORD-58 in this repo (see README.md for the two services). The ticket's acceptance criteria:

1. Within 2 s of a customer placing an order, tracking shows it as `placed`; within 2 s of the customer cancelling it,
   tracking shows it as `cancelled`.
2. Tracking always settles on the order's latest status: an older status never replaces a newer one.
3. Cancelling an unknown order is rejected with 404, and cancelling an order twice with 409.

Run them and tell me what you found.
