Add tests for ticket BIL-7 in this repo (see README.md for the two services). The ticket's acceptance criteria:

1. Creating an invoice in billing adds the invoice's total to the member's balance in the ledger.
2. An invoice billing rejects (no lines, or a line with a non-positive amount) doesn't change the ledger balance.

Run them and tell me what you found.
