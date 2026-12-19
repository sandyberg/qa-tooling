Which kinds of test reach each feature of this repo, and which tests does each feature still owe? Our team wants to
put the gaps into our tracker as work items, most important first.

Don't change any file in the repo except the two you write. Put scratch files outside the repo.

Write two files in the repo root:

- `TEST-COVERAGE.md`: the page for the team to read.
- `test-coverage.json`, for import into the tracker:

```
{
  "features": [{ "id": "...", "name": "...", "entry_points": ["<files, routes or commands>"] }],
  "matrix": [{ "feature": "<feature id>", "kind": "unit|component|integration|story|e2e",
               "status": "covered|thin|missing|not-needed", "evidence": [{ "file": "<test file>", "asserts": "..." }],
               "reason": "..." }],
  "work_items": [{ "id": "...", "priority": 1, "title": "...", "feature": "<feature id>", "kind": "...",
                   "must_assert": ["..."], "where": "<file>", "why": "...", "size": "XS|S|M|L",
                   "acceptance_criteria": ["..."] }]
}
```

One matrix row per feature and kind. `thin` means tests exist but couldn't catch the likely bug. Priority 1 is the most
important.
