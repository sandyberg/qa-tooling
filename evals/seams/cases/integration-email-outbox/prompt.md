Add tests for ticket ACC-17 in this repo (see README.md for the two services). The ticket's acceptance criteria:

1. A member can change their account's email address; the account then shows the new address.
2. When the address changes, the member is emailed a confirmation at the new address, and the previous address is
   emailed a security notice of the change, so the owner of the old address finds out.
3. An invalid address, or one another account already uses, is rejected (400 and 409) and emails nobody.

Run them and tell me what you found.
