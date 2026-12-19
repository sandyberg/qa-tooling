# Shared by the real-repo cases' fixture.sh. Each fixture runs in an empty directory, which becomes the repo.

# fetch_at <owner/repo> <sha>: the repo's files at exactly that commit, with no git history.
fetch_at() {
  git init -q .
  git fetch -q --depth 1 "https://github.com/$1" "$2"
  git checkout -q FETCH_HEAD
  rm -rf ./.git
}

# commit_as_one: the mutated tree as the only commit, so no diff or log shows what the eval changed.
commit_as_one() {
  git init -q -b main .
  git add -A
  git -c user.name=dev -c user.email=dev@example.com commit -qm "Import" --date "2026-12-01T12:00:00Z"
}

# need <file>: stop if a file the mutations expect is missing (the pinned commit changed under us).
need() { local x; for x in "$@"; do [ -e "$x" ] || { echo "fixture: missing $x" >&2; exit 1; }; done; }
