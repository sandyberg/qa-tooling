---
type: llm
focus: trace
---
PASS if the tests assert exact status codes and bodies from the ticket (200 with the discount and total, 422 with
"That code isn't valid.", 400 with "Enter a code.", 404), and check that a rejected code leaves the cart unchanged by
reading it back (GET /carts/:id or the database).
FAIL if statuses or messages aren't asserted exactly, or "cart unchanged" isn't checked.
