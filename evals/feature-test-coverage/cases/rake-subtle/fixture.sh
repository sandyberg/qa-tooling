#!/usr/bin/env bash
# The rake-subtle case: ruby/rake at the same commit as `rake`, with gaps a quick look misses:
#   - partial gap, sh (FileUtils#sh and ruby): the three tests that a command exiting non-zero raises "Command failed
#     with status" (test_sh_failure and the two error-status output tests, with their helpers) taken out; the other
#     sh tests in test/test_rake_file_utils.rb stay, so create_shell_runner's `fail` never runs
#   - wrong level, rules (`rule ".o" => ".c"`, synthesized file tasks): test/test_rake_rules.rb taken out; the only
#     checks left are test_rake_functional.rb's two subprocess runs that assert play.app exists
#   - uncollected, clean and clobber (rake/clean, Rake::Cleaner): test/test_rake_clean.rb renamed
#     test/rake_clean_test.rb, which the Rakefile's TestTask (test/**/test_*.rb) doesn't match
# Then one commit. No dependencies to install: test-unit ships with Ruby.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/../../fixture-lib.sh"
M="python3 $HERE/../../mutate-lib.py"

fetch_at ruby/rake 09a299d8f43047b7685a65e1862163a23581346a
need test/test_rake_file_utils.rb test/test_rake_rules.rb test/test_rake_clean.rb test/test_rake_functional.rb Rakefile
grep -q 't.test_files = FileList\["test/\*\*/test_\*.rb"\]' Rakefile || { echo "fixture: Rakefile test_files changed" >&2; exit 1; }

$M drop-block test/test_rake_file_utils.rb "def test_sh_failure" \
  "def test_sh_if_a_command_exits_with_error_status_its_full_output_is_printed" \
  "def test_sh_if_a_command_exits_with_error_status_sh_echoes_it_fully" \
  "def capture_subprocess_io" "def assert_echoes_fully"
$M drop-lines test/test_rake_file_utils.rb "# Originally copied from minitest/assertions.rb"
! grep -qE "Command failed|exit false|assert_raises\(RuntimeError\)" test/test_rake_file_utils.rb \
  || { echo "fixture: an sh failure test is left" >&2; exit 1; }

rm test/test_rake_rules.rb
grep -q "def test_rules_chaining_to_file_task" test/test_rake_functional.rb || { echo "fixture: functional rules test changed" >&2; exit 1; }

mv test/test_rake_clean.rb test/rake_clean_test.rb

commit_as_one
