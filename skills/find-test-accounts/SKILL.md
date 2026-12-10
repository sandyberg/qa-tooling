---
name: find-test-accounts
description: Find existing test accounts that fit a test case's account description (for example "signed in, cart empty, no saved address"), prove each one fits with the data that shows it, and say what to do when none fits. Reads the test environment's data read-only; never writes to it and never uses production. Use when a case needs an account, when asked "which account can I test this with?", or before a test run whose account isn't set.
---

# find-test-accounts

A test case says what kind of account it needs. Find real accounts in the **test environment** that fit, and show the
proof, so the tester doesn't guess and the run doesn't fail for the wrong reason.

## 1. Turn the description into conditions

Split the case's account line into conditions you can check, each with the data that decides it:

| Condition | Decided by |
|---|---|
| can sign in | account active (not locked, disabled, deleted or unverified), has a password or a test sign-in method |
| cart empty | no cart rows, or only rows with quantity 0 or removed |
| no saved address | no address rows **that count**: soft-deleted ones (`deleted_at` set) don't |

Read the schema first (tables, columns, the meaning of status values) instead of guessing names. Soft deletes, status
enums, and per-environment flags are where wrong answers come from. A condition you can't check from the data, say so;
don't assume it holds.

## 2. Query read-only, in the test environment only

- Use the connector or tool the team gives you: a read-only database user, `sqlite3 -readonly`, `psql` with a
  read-only role, or the app's own admin/API. Never `INSERT`, `UPDATE`, `DELETE`, or anything that changes data.
- **Never production.** If the only connection you have is production, or you can't tell which environment it is,
  stop and say so.
- Prefer accounts the team marks as test accounts (an email domain, a flag, a naming pattern) when the data shows one.

## 3. Prove each match

For each account you suggest, show the evidence per condition: the query you ran and the rows (or the count) that show
it. Never print passwords, tokens or other secrets, even if the table has them; name the account by its id and email
or username.

Rank matches: test-marked accounts first, then those fitting every condition with nothing else unusual. Two or three
is enough.

## 4. When nothing fits

Say which condition no account meets and the closest account (what it lacks). Then say how to get one: create it
through the app's real flow in the test environment (sign up, then set the state through the UI or API), or the
team's seed-account tool. Don't insert rows to fake it. Never create accounts in production.

## Output

1. The conditions you checked.
2. The accounts that fit, each with its proof.
3. Near misses that look right but fail a condition, and why (they're the ones a tester would pick by mistake).
4. If none fit: what's missing and how to create one.
