#!/usr/bin/env bash
# The koa-subtle case: koajs/koa at the same commit as `koa`, with gaps a quick look misses:
#   - partial gap, ctx.back(): the two tests of a referrer from another origin (https://other.com/login, and
#     //evil.com/login/) taken out; the six same-origin, relative, alt and no-referrer tests in
#     tests/unit/response/back.test.js stay, so the origin check's "not the same host" side never runs
#   - wrong level, ctx.subdomains: tests/unit/request/subdomains.test.js taken out; the only check left is
#     tests/unit/application/index.test.js building an app with subdomainOffset 0 and reading one host's subdomains
#     (no IP hosts, IPv6, trailing dot, other offsets or forwarded host)
#   - uncollected, ctx.attachment(): tests/unit/response/attachment.test.js renamed attachment.spec.js in the same
#     folder; `npm test` is a bare `node --test`, whose default patterns (*.test.js, *-test.js, *_test.js, test-*.js,
#     test.js, test/**) don't match it, and nothing else tests attachment()
# Then one commit and `npm ci`.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/../../fixture-lib.sh"
M="python3 $HERE/../../mutate-lib.py"

fetch_at koajs/koa b217a69d45c96f976e23f734e7fc0927f37a4150
need tests/unit/response/back.test.js tests/unit/request/subdomains.test.js tests/unit/response/attachment.test.js \
  tests/unit/application/index.test.js package.json
node -e 'if (require("./package.json").scripts.test !== "node --test") throw new Error("unexpected test script")'

$M drop-block tests/unit/response/back.test.js "it('should redirect to root if the same origin referrer is not present'" \
  "it('should fix Trailing Double-Slash security issue'"
! grep -qE "other\.com|evil\.com" tests/unit/response/back.test.js || { echo "fixture: cross-origin back test left" >&2; exit 1; }

rm tests/unit/request/subdomains.test.js
grep -q "assert.deepStrictEqual(ctx.subdomains, \['com', 'example', 'ferrets', 'tobi'\])" tests/unit/application/index.test.js \
  || { echo "fixture: app-level subdomains check changed" >&2; exit 1; }

mv tests/unit/response/attachment.test.js tests/unit/response/attachment.spec.js

commit_as_one

if [ -z "${FTC_NO_INSTALL:-}" ]; then
  npm ci --silent --no-audit --no-fund >/dev/null
fi
