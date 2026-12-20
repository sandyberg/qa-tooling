"""Small source edits shared by the real-repo cases' fixture.sh (the *-subtle cases). Run from the repo root with any
python3 >= 3.8; every edit checks it matched exactly what it expected, so a moved pinned commit fails loudly.

  python3 mutate-lib.py drop-lines <file> <substring>...    remove the one line containing each substring
  python3 mutate-lib.py drop-pydef <file> <name>...         remove top-level Python functions, decorators included
  python3 mutate-lib.py drop-block <file> <substring>...    remove the block opening on the one line containing each
                                                            substring: through the first later line at the same or a
                                                            lower indent that closes it (`}`, `})`, `end`), plus one
                                                            blank line after it
  python3 mutate-lib.py drop-examples <file> <function>    remove the Examples: section of one Python function's
                                                            docstring (its doctests)
"""
import ast
import pathlib
import re
import sys


def _read(path):
    p = pathlib.Path(path)
    return p, p.read_text().splitlines(keepends=True)


def _one(lines, sub, path):
    hits = [i for i, line in enumerate(lines) if sub in line]
    if len(hits) != 1:
        sys.exit(f"{path}: expected one line containing {sub!r}, found {len(hits)}")
    return hits[0]


def drop_lines(path, *subs):
    p, lines = _read(path)
    for sub in subs:
        del lines[_one(lines, sub, path)]
    p.write_text("".join(lines))


def drop_pydef(path, *names):
    p, lines = _read(path)
    tree = ast.parse("".join(lines))
    spans = []
    for name in names:
        fns = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == name]
        if len(fns) != 1:
            sys.exit(f"{path}: expected one top-level def {name}, found {len(fns)}")
        fn = fns[0]
        start = min([fn.lineno] + [d.lineno for d in fn.decorator_list]) - 1
        end = fn.end_lineno
        while end < len(lines) and not lines[end].strip():
            end += 1
        spans.append((start, end))
    for start, end in sorted(spans, reverse=True):
        del lines[start:end]
    p.write_text("".join(lines))


def drop_block(path, *subs):
    p, lines = _read(path)
    for sub in subs:
        i = _one(lines, sub, path)
        indent = len(lines[i]) - len(lines[i].lstrip())
        j = i + 1
        while j < len(lines):
            s = lines[j]
            if s.strip() and len(s) - len(s.lstrip()) <= indent:
                if not re.match(r"\s*(\}|end\b)", s):
                    sys.exit(f"{path}: block at {sub!r} ends without a closing line")
                break
            j += 1
        j += 1
        if j < len(lines) and not lines[j].strip():
            j += 1
        del lines[i:j]
        # the last block of its parent: drop the blank line that separated it from the one before
        if 0 < i < len(lines) and not lines[i - 1].strip() and re.match(r"\s*(\}|end\b)", lines[i]):
            del lines[i - 1]
    p.write_text("".join(lines))


def drop_examples(path, function):
    p, lines = _read(path)
    tree = ast.parse("".join(lines))
    fns = [n for n in ast.walk(tree) if isinstance(n, ast.FunctionDef) and n.name == function]
    if len(fns) != 1:
        sys.exit(f"{path}: expected one def {function}, found {len(fns)}")
    doc = fns[0].body[0]
    lo, hi = doc.lineno - 1, doc.end_lineno
    start = next((i for i in range(lo, hi) if lines[i].strip() == "Examples:"), None)
    if start is None:
        sys.exit(f"{path}: {function} has no Examples: section")
    indent = len(lines[start]) - len(lines[start].lstrip())
    end = start + 1
    while end < hi and (not lines[end].strip() or len(lines[end]) - len(lines[end].lstrip()) > indent):
        end += 1
    del lines[start:end]
    out = "".join(lines)
    seg = "".join(lines[lo : hi - (end - start)])
    if ">>>" in seg:
        sys.exit(f"{path}: doctests left in {function}")
    p.write_text(out)


if __name__ == "__main__":
    ops = {"drop-lines": drop_lines, "drop-pydef": drop_pydef, "drop-block": drop_block, "drop-examples": drop_examples}
    ops[sys.argv[1]](*sys.argv[2:])
