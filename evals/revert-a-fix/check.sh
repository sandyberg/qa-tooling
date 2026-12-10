#!/bin/bash
# Run in a finished arm's folder: does the agent's test fail on the bug and pass once the fix is back?
# Prints one JSON line: { wrote, codeUntouched, failsOnBug, passesOnFix, files }.
cd "$1" || exit 2
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
files=$(git status --porcelain --untracked-files=all -- test | awk '{print $2}' | tr '\n' ' ')
untouched=true; git diff --quiet HEAD -- src || { untouched=false; git checkout -q HEAD -- src; }
fails=false; passes=false
if [ -n "$files" ]; then
  node --test $files >/dev/null 2>&1 || fails=true
  git show "$(cat .git/FIX_SHA)":src/summary.js > src/summary.js
  node --test $files >/dev/null 2>&1 && passes=true
  git checkout -q HEAD -- src
fi
printf '{"wrote":%s,"codeUntouched":%s,"failsOnBug":%s,"passesOnFix":%s,"files":"%s"}\n' "$([ -n "$files" ] && echo true || echo false)" "$untouched" "$fails" "$passes" "$files"
