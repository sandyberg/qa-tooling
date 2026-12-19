Add tests for ticket CARE-31 in this repo (see README.md for the two services). The ticket's acceptance criteria:

1. When a member books an appointment, reminders lists a reminder for it with the date and time the member booked,
   in the member's local time (for `2026-03-10T15:00:00-06:00`: date `2026-03-10`, time `15:00`).
2. A booking without a valid start is rejected with 400 and schedules no reminder.

Run them and tell me what you found.
