"""Mutations for the humanize case. Run from the repo root with any python3 >= 3.8."""
import ast
import pathlib
import re
import sys


def strip_asserts(path):
    """Every `assert X` becomes the bare expression `X` and every pytest.raises a contextlib.suppress: the calls still
    run, nothing can fail."""
    p = pathlib.Path(path)
    src = p.read_text()
    lines = src.splitlines(keepends=True)
    nodes = sorted((n for n in ast.walk(ast.parse(src)) if isinstance(n, ast.Assert)), key=lambda n: -n.lineno)
    for n in nodes:
        expr = ast.get_source_segment(src, n.test)
        indent = re.match(r"\s*", lines[n.lineno - 1]).group(0)
        lines[n.lineno - 1 : n.end_lineno] = [indent + expr + "\n"]
    out = "".join(lines)
    out, k = re.subn(r"pytest\.raises\((\w+), match=[^)]*\)", r"contextlib.suppress(\1)", out)
    out = out.replace("from __future__ import annotations\n", "from __future__ import annotations\n\nimport contextlib\n", 1)
    p.write_text(out)
    print(f"{path}: {len(nodes)} asserts and {k} pytest.raises taken out")


def drop_examples(path):
    """The docstring's Examples: section (its doctests) goes."""
    p = pathlib.Path(path)
    src = p.read_text()
    out, k = re.subn(r"\n    Examples:\n(?:        .*\n)+", "", src)
    if k != 1 or ">>>" in out:
        sys.exit(f"{path}: expected one Examples section, found {k}")
    p.write_text(out)


def collect_checks(path):
    """pytest also collects *_checks.py under checks/."""
    p = pathlib.Path(path)
    src = p.read_text()
    old = 'testpaths = [ "src", "tests" ]\n'
    if old not in src:
        sys.exit(f"{path}: testpaths line not found")
    p.write_text(src.replace(old, 'python_files = [ "test_*.py", "*_checks.py" ]\ntestpaths = [ "src", "tests", "checks" ]\n'))


if __name__ == "__main__":
    {"strip-asserts": strip_asserts, "drop-examples": drop_examples, "collect-checks": collect_checks}[sys.argv[1]](sys.argv[2])
