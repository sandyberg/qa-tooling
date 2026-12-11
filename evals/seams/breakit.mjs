// Did the agent prove its tests can fail? Code-checked from the transcript, never from what it says: it changed a
// source file and ran tests afterwards. "Changed a source file" means one of:
//   - an Edit or Write whose file_path is a source file;
//   - a shell command or a script it wrote that writes files (writeFileSync, open(..., "w"), sed -i, git apply, ...)
//     and names a source file as a path: a quoted path literal ('lib/parse.js', `${repo}/orders/server.mjs`), or a
//     file argument of sed -i / perl -pi.
// A source name in prose, in an import ('../index', `from tomlkit import`), in a grep, or under a test folder
// ('test/classes/range.js') doesn't count.
const WRITES = /writeFileSync|writeFile\(|sed -i|perl -pi|git apply|git stash|\bpatch -|open\([^)]*,\s*\\?["']w|write_text\(|\.write\(/;
const TEST_RUN = /node --test|--test-reporter|playwright\W+test|npm (run )?test|vitest|jest|mocha|\btape?\b|\bava\b|pytest|unittest|go test|dotnet test|breakit|break-it|break\.\w+|mutat|stryker|mutmut/i;

export function breakItCheck(uses, source, tests = []) {
  return breakItEvidence(uses, source, tests) !== null;
}

// The tool call that changed the source, when a test run followed it; otherwise null.
export function breakItEvidence(uses, source, tests = []) {
  const testDirs = new Set(["test", "tests", "__tests__", "spec", ...tests.map((t) => t.replace(/\/$/, ""))]);
  const srcs = source.map((s) => s.replace(/^\.\//, "").replace(/\/$/, "").split("/"));
  // Is this path a source file? Relative paths must start with a source entry; absolute or templated ones
  // (/tmp/x/orders/server.mjs, ${repo}/orders/server.mjs) may have it after any folder that isn't a test folder.
  const isSource = (p) => {
    if (!p || p.includes("..")) return false;
    const segs = p.replace(/^\.\//, "").split("/").filter(Boolean);
    const anchored = !(p.startsWith("/") || p.startsWith("$") || p.startsWith("~"));
    for (let k = 0; k < segs.length; k++) {
      if (anchored && k > 0) break;
      if (k > 0 && testDirs.has(segs[k - 1])) continue;
      if (srcs.some((s) => s.every((part, j) => segs[k + j] === part))) return !segs.slice(0, k).some((x) => testDirs.has(x));
    }
    return false;
  };
  const paths = (s) => {
    const out = [...s.matchAll(/(['"`])([^'"`\s]{1,300})\1/g)].map((m) => m[2]);
    for (const m of s.matchAll(/(?:sed -i(?: ''| "")?|perl -pi(?:e)?)\s+(?:-e\s+)?(?:'[^']*'|"[^"]*")\s+([^\s;&|]+)/g)) out.push(m[1]);
    return out;
  };
  const isTestFile = (p) => p.split("/").some((x) => testDirs.has(x)) || /\.(test|spec|itest)\.[mc]?[jt]sx?$|(^|\/)test_[^/]*\.py$|_test\.(py|go)$/.test(p);
  let broke = -1, ranAfter = false;
  uses.forEach((u, i) => {
    const input = u.input || {};
    const file = input.file_path || "";
    const text = u.name === "Bash" ? String(input.command || "") : u.name === "Write" ? String(input.content || "") : "";
    const direct = (u.name === "Edit" || u.name === "Write") && isSource(relative(file));
    const scripted = (u.name === "Bash" || (u.name === "Write" && !isTestFile(relative(file)))) && WRITES.test(text) && paths(text).some((p) => isSource(relative(p)));
    if ((direct || scripted) && broke < 0) broke = i;
    // Tests run in the same step (a break script that runs them) or in any later shell command.
    if (broke >= 0 && i >= broke && (u.name === "Bash" || i === broke) && TEST_RUN.test(u.name === "Bash" ? String(input.command || "") : text)) ranAfter = true;
  });
  return broke >= 0 && ranAfter ? uses[broke] : null;
}

// Paths inside the run's work directory, made relative to it (the agent's absolute paths carry the temp folder).
function relative(p) {
  const m = p.match(/\/(?:rb|seam)-[\w.-]+-(?:without|with|forced|grader-\w+)-[A-Za-z0-9]{6}\/(.*)$/);
  return m ? m[1] : p;
}
