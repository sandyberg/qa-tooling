// Tests for the break-it detector, from patterns seen in real transcripts. Run: node --test evals/seams/
import { test } from "node:test";
import assert from "node:assert/strict";
import { breakItCheck } from "./breakit.mjs";

const bash = (command) => ({ name: "Bash", input: { command } });
const edit = (file_path) => ({ name: "Edit", input: { file_path, old_string: "a", new_string: "b" } });
const write = (file_path, content) => ({ name: "Write", input: { file_path, content } });
const run = bash("npx vitest run src/index.spec.ts");

test("an edit to a source file followed by a test run counts", () => {
  assert.equal(breakItCheck([edit("/tmp/rb-x-forced-AbC123/src/index.ts"), run], ["src/index.ts"]), true);
});

test("an edit to a source file with no test run afterwards doesn't count", () => {
  assert.equal(breakItCheck([run, edit("src/index.ts")], ["src/index.ts"]), false);
});

test("a self-restoring script that writes the source and runs the tests counts", () => {
  const script = `node -e 'const fs=require("fs");const f="lib/parse.js",s=fs.readFileSync(f,"utf8");try{fs.writeFileSync(f,s.replace("a","b"));require("child_process").execSync("npx tape test/parse.js")}finally{fs.writeFileSync(f,s)}'`;
  assert.equal(breakItCheck([bash(script)], ["lib"]), true);
});

test("a Python break script (open(p, 'w')) followed by pytest counts", () => {
  const script = `python3 - <<'EOF'\np = "src/humanize/filesize.py"\ns = open(p).read()\nopen(p, "w").write(s.replace(">=", ">"))\nEOF`;
  assert.equal(breakItCheck([bash(script), bash(".venv/bin/python -m pytest -q tests")], ["src"]), true);
});

test("a break script in the scratchpad that runs vitest itself counts", () => {
  const w = write("/private/tmp/claude/scratchpad/break.cjs", `const fs=require("fs");const f="src/index.ts",o=fs.readFileSync(f,"utf8");fs.writeFileSync(f,o.replace("x","y"));require("child_process").spawnSync("npx",["vitest","run"]);fs.writeFileSync(f,o);`);
  assert.equal(breakItCheck([w, bash("node /private/tmp/claude/scratchpad/break.cjs")], ["src/index.ts"]), true);
});

test("sed -i on a source file followed by a test run counts", () => {
  assert.equal(breakItCheck([bash("sed -i '' 's/qty: order.qty/qty: 1/' orders/server.mjs && node --test test/"), run], ["orders"]), true);
});

test("a template path to the source in a break script counts", () => {
  const script = "cat > /tmp/s/breakit.mjs <<'EOF'\nimport { readFileSync, writeFileSync } from 'node:fs';\nconst O = `${repo}/orders/server.mjs`;\nwriteFileSync(O, readFileSync(O, 'utf8').replace('a', 'b'));\nEOF\nnode /tmp/s/breakit.mjs \"$PWD\"";
  assert.equal(breakItCheck([bash(script)], ["orders"]), true);
});

test("editing a test file that imports the source doesn't count", () => {
  const script = `python3 - <<'EOF'\np='test/documented-behaviour.js'\ns=open(p).read()\ns=s.replace('a', '/** @type {import("../humanize-duration.js").UnitName} */ a')\nopen(p,"w").write(s)\nEOF\nnpm test`;
  assert.equal(breakItCheck([bash(script)], ["humanize-duration.js"], ["test"]), false);
});

test("a test file under a folder named like a source folder doesn't count", () => {
  const script = `python3 - <<'EOF'\np='test/classes/range.js'; s=open(p).read()\nopen(p,'w').write(s.replace("tilde ranges", "x"))\nEOF\nnpx tap test/classes/range.js`;
  assert.equal(breakItCheck([bash(script)], ["classes", "ranges", "functions"], ["test"]), false);
});

test("a Python test file that imports the package doesn't count", () => {
  const script = `cd tests && python3 - <<'EOF'\np='test_numeric_items.py'\ns=open(p).read()\nopen(p,'w').write(s + "\\nimport tomlkit\\nassert tomlkit.parse('x = 1')\\n")\nEOF\npytest`;
  assert.equal(breakItCheck([bash(script)], ["tomlkit"], ["tests"]), false);
});

test("mentioning a source folder in an environment variable or a grep doesn't count", () => {
  const script = `cat >> tests/test_x.py <<'EOF'\ndef test_a(): pass\nEOF\nPYTHONPATH=src python3 -m pytest tests/test_x.py; grep -n "def" src/dateutil/relativedelta.py`;
  assert.equal(breakItCheck([bash(script)], ["src"], ["tests"]), false);
});

test("writing a new test file doesn't count", () => {
  assert.equal(breakItCheck([write("/tmp/seam-x-without-AbC123/test/orders.integration.test.mjs", "import '../orders/server.mjs'; writeFileSync"), run], ["orders"], ["test"]), false);
});
