#!/usr/bin/env bash
# The humanize-subtle case: python-humanize/humanize at the same commit as `humanize`, with gaps a quick look misses:
#   - partial gap, number formatting: intword's carry to the next unit (999_999_999 is "1.0 billion", not
#     "1000.0 million") has no test left; test_intword_rounding_rollover and the parametrised and locale cases that
#     carry are taken out, every other intword case and the rest of tests/test_number.py stay
#   - wrong level, ordinal: test_ordinal and ordinal's doctests taken out; the only check left is test_i18n's locale
#     round trip, which asserts ordinal(5) == "5th" (no 1st/2nd/3rd, no 11th-13th)
#   - uncollected, lists (natural_list): tests/test_lists.py renamed tests/lists_tests.py, which pytest's default
#     python_files (test_*.py, *_test.py) doesn't match, and its doctests taken out; the benchmarks still call it
# Then one commit, and a .venv with the test extras (uv), translations compiled as tox does.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/../../fixture-lib.sh"
M="python3 $HERE/../../mutate-lib.py"

fetch_at python-humanize/humanize 4816b4628454a575df508c6b4e2eecd6fe47803b
need tests/test_number.py tests/test_i18n.py tests/test_lists.py src/humanize/number.py src/humanize/lists.py pyproject.toml

# intword's carry
$M drop-pydef tests/test_number.py test_intword_rounding_rollover
$M drop-lines tests/test_number.py '(["999999999"], "1.0 billion"),' '(["999999999999"], "1.0 trillion"),' \
  '(["999999999999999"], "1.0 quadrillion"),' '(["999500", "%.0f"], "1 million"),'
$M drop-lines tests/test_i18n.py '("zh_CN", 10**15 - 1,' '("zh_HK", 10**15 - 1,' '("fr_FR", "999_999_999", ' \
  '("fr_FR", "999_999_999_999", ' '("fr_FR", "999_999_999_999_999", '

# ordinal, left to one value through the locale test
$M drop-pydef tests/test_number.py test_ordinal
$M drop-examples src/humanize/number.py ordinal

# natural_list's tests, under a name pytest doesn't collect
mv tests/test_lists.py tests/lists_tests.py
$M drop-examples src/humanize/lists.py natural_list
grep -q '^testpaths = \[ "src", "tests" \]$' pyproject.toml || { echo "fixture: pytest config changed" >&2; exit 1; }
! grep -q python_files pyproject.toml || { echo "fixture: python_files set" >&2; exit 1; }

commit_as_one

if [ -z "${FTC_NO_INSTALL:-}" ]; then
  uv venv -q --python 3.13 .venv
  uv pip install -q --python .venv/bin/python -e '.[tests]' babel
  .venv/bin/pybabel --quiet compile -D humanize -d src/humanize/locale
fi
