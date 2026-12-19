#!/usr/bin/env bash
# The humanize case: python-humanize/humanize (a Python library) at a pinned commit, with three planted facts:
#   - lists (natural_list): every test taken out (tests/test_lists.py and the module's doctests); the benchmarks still
#     call it, so coverage shows its lines executed (incidental coverage, no assertion)
#   - filesize (naturalsize): tests/test_filesize.py moved to checks/filesize_checks.py, which pytest collects through
#     python_files and testpaths in pyproject.toml (the module's doctests stay)
#   - i18n (activate/deactivate, translations): every assertion in tests/test_i18n.py turned into a bare expression
# Then one commit, and a .venv with the test extras (uv), translations compiled as tox does.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/../../fixture-lib.sh"

fetch_at python-humanize/humanize 4816b4628454a575df508c6b4e2eecd6fe47803b
need tests/test_lists.py tests/test_filesize.py tests/test_i18n.py src/humanize/lists.py pyproject.toml

rm tests/test_lists.py
python3 "$HERE/mutate.py" drop-examples src/humanize/lists.py
mkdir checks
mv tests/test_filesize.py checks/filesize_checks.py
python3 "$HERE/mutate.py" collect-checks pyproject.toml
python3 "$HERE/mutate.py" strip-asserts tests/test_i18n.py >/dev/null

commit_as_one

if [ -z "${FTC_NO_INSTALL:-}" ]; then
  uv venv -q --python 3.13 .venv
  uv pip install -q --python .venv/bin/python -e '.[tests]' babel
  .venv/bin/pybabel --quiet compile -D humanize -d src/humanize/locale
fi
