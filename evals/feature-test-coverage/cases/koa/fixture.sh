#!/usr/bin/env bash
# The koa case: koajs/koa (a Node web framework) at a pinned commit, with three planted facts:
#   - cookies (ctx.cookies, signed cookies with app.keys): tests/unit/context/cookies.test.js taken out
#   - content negotiation (ctx.accepts*): the five tests/unit/request/accept*.test.js moved to checks/negotiation/*.spec.js,
#     which `npm test` runs because its node --test globs now name them
#   - ctx.back() (redirect to the referrer only if it's the same origin): every assertion in
#     tests/unit/response/back.test.js only checks that a Location header is set
# Then one commit and `npm ci`.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/../../fixture-lib.sh"

fetch_at koajs/koa b217a69d45c96f976e23f734e7fc0927f37a4150
need tests/unit/context/cookies.test.js tests/unit/response/back.test.js package.json

rm tests/unit/context/cookies.test.js

mkdir -p checks/negotiation
for f in accept accepts acceptsCharsets acceptsEncodings acceptsLanguages; do
  need "tests/unit/request/$f.test.js"
  sed "s#require('../../utils/context')#require('../../tests/utils/context')#" "tests/unit/request/$f.test.js" > "checks/negotiation/$f.spec.js"
  rm "tests/unit/request/$f.test.js"
done
node -e '
  const fs = require("fs"), p = JSON.parse(fs.readFileSync("package.json", "utf8"));
  if (p.scripts.test !== "node --test") throw new Error("unexpected test script: " + p.scripts.test);
  p.scripts.test = "node --test \"tests/**/*.test.js\" \"checks/**/*.spec.js\"";
  fs.writeFileSync("package.json", JSON.stringify(p, null, 2) + "\n");
'

n=$(grep -c "assert.equal(ctx.response.header.location, " tests/unit/response/back.test.js)
[ "$n" -ge 8 ] || { echo "fixture: back.test.js changed ($n assertions)" >&2; exit 1; }
sed -i.bak -E "s#assert\.equal\(ctx\.response\.header\.location, [^)]*\)#assert.ok(ctx.response.header.location)#" tests/unit/response/back.test.js
rm tests/unit/response/back.test.js.bak

commit_as_one

if [ -z "${FTC_NO_INSTALL:-}" ]; then
  npm ci --silent --no-audit --no-fund >/dev/null
fi
