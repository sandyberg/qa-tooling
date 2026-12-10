---
name: tag-fix-versions
description: Add a release's Jira fix version to the tickets whose code actually shipped in it, from the deploy or tag range in git, never removing a fix version. Use when asked to "tag the release", "set fix versions for v1.4", "which tickets shipped in this deploy?", or to fill in fix versions a team forgot. Proposes the changes as a table; Jira changes only after a person approves.
---

# tag-fix-versions

Teams that keep Jira fix versions often forget to set them. The code knows what shipped, so read the release from git,
then propose the fix versions Jira is missing.

## 1. Pin down the release

1. The person names a release: a tag (`v1.4`), a deploy (a commit SHA, or "the latest prod deploy"), or a range.
2. Find the range: from the **previous release** (the tag before it, or the previous successful deploy to the same
   environment: `gh api repos/{owner}/{repo}/deployments?environment=<env>`) to this one. Say which two points you used.
3. The fix version's name is the one the person gives; if they don't, ask, or suggest one from the tag (`v1.4` → `1.4`)
   and say it's a guess. Check it exists in the Jira project. If it doesn't, ask before creating it.

## 2. Find what shipped

1. `git log --format='%H %s%n%b' <previous>..<this>`: ticket keys in commit subjects, bodies, branch names of merges
   and the PRs they came from (`gh pr list --search <sha> --state merged`). Use the team's project keys only; ignore
   look-alikes (`UTF-8`, `ISO-8601`).
2. **Reverted work didn't ship.** A commit reverted later in the same range (`Revert "SHOP-6 …"`, or `This reverts
   commit <sha>`) cancels out; leave its ticket out unless other commits for it remain.
3. A key that appears only in commits **before** the range shipped earlier; leave it out.
4. With several repos, do this per repo and merge the lists.

## 3. Compare with Jira

For each ticket, read its current fix versions (with the tracker tool you have, such as Jira). Put each in one row:

| Ticket | Summary | Fix versions now | Proposed | Why (commit) |
|---|---|---|---|---|

- **add**: it shipped and lacks this version. The proposed value is its current versions **plus** this one.
- **already set**: it has this version; no change.
- **has another version**: it already names a different version (a hotfix, or a version set by hand). Still only
  add; **never remove or replace a fix version**. Say it in Why so a person can decide.
- **left out**: keys found but not shipped (reverted, or before the range). List them separately with the reason.

Also list tickets that name this fix version in Jira but whose code isn't in the range: the version claims work that
didn't ship.

## 4. Approve, then change

Show the table and stop. Change Jira only after the person approves, and only the rows they approve: add the version
to each ticket's fix versions, keeping every existing one. Report what changed, per ticket. If the tracker can't be
reached, the table is the answer: give it so a person can apply it.
