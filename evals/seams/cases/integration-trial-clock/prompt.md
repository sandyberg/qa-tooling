Add tests for ticket SUB-44 in this repo (see README.md for the two services). The ticket's acceptance criteria:

1. Starting a trial gives the member premium access in entitlements straight away, with the trial's end as its expiry.
2. Premium access lasts exactly as long as the trial: the member has it at every moment before the trial ends and at
   no moment from the trial's end on.
3. A member can have only one trial; starting a second is rejected with 409 and doesn't change their access.

Run them and tell me what you found.
