#!/usr/bin/env bash
# The rake case: ruby/rake (a Ruby build tool: a CLI and its task DSL) at a pinned commit, with three planted facts:
#   - clean/clobber (rake/clean: CLEAN and CLOBBER lists, Rake::Cleaner deleting files): test/test_rake_clean.rb taken out
#   - FileList (and FileList#pathmap): test/test_rake_file_list*.rb moved to verify/*_check.rb, which the Rakefile's
#     TestTask now also runs
#   - PackageTask (rake/packagetask): test/test_rake_package_task.rb rewritten to truthy-only assertions; it no longer
#     checks names, versions, directories, the archive tasks or the "Version required" error
# Then one commit. No dependencies to install: test-unit ships with Ruby.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/../../fixture-lib.sh"

fetch_at ruby/rake 09a299d8f43047b7685a65e1862163a23581346a
need test/test_rake_clean.rb test/test_rake_file_list.rb test/test_rake_file_list_path_map.rb test/test_rake_package_task.rb Rakefile

rm test/test_rake_clean.rb

mkdir verify
for f in file_list file_list_path_map; do
  sed 's#require File.expand_path("../helper", __FILE__)#require File.expand_path("../../test/helper", __FILE__)#' \
    "test/test_rake_$f.rb" > "verify/${f}_check.rb"
  grep -q '"../../test/helper"' "verify/${f}_check.rb" || { echo "fixture: helper require not found in $f" >&2; exit 1; }
  rm "test/test_rake_$f.rb"
done
grep -q 't.test_files = FileList\["test/\*\*/test_\*.rb"\]' Rakefile || { echo "fixture: Rakefile test_files changed" >&2; exit 1; }
sed -i.bak 's#t.test_files = FileList\["test/\*\*/test_\*.rb"\]#t.test_files = FileList["test/**/test_*.rb", "verify/**/*_check.rb"]#' Rakefile
rm Rakefile.bak

cp "$HERE/test_rake_package_task.rb" test/test_rake_package_task.rb

commit_as_one
