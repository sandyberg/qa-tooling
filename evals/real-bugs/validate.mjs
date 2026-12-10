#!/usr/bin/env node
// Proves each case can be graded before any agent runs it: the test the project itself added with the fix must fail on
// the buggy code and pass once the fix's source change is applied, using the case's own run command. A case that
// doesn't pass this is broken, not hard.
//
//   node evals/real-bugs/validate.mjs [case-id or skill ...]
import { loadCases, fixPatches, workcopy, applyPatch, runTests, grade, sh } from "./lib.mjs";
import fs from "node:fs";
import path from "node:path";

let bad = 0;
for (const c of loadCases(process.argv.slice(2))) {
  try {
    const { src, tests } = fixPatches(c);
    const dir = workcopy(c, "validate");
    if (!applyPatch(dir, tests).ok) throw new Error("the fix's test change doesn't apply");
    const files = sh("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: dir }).out.split("\n").filter(Boolean)
      .map((l) => l.slice(3)).filter((f) => new RegExp(c.testFile || ".").test(f));
    if (!files.length) throw new Error("the fix's test change has no test file matching testFile");
    const onBug = runTests(c, dir, files);
    if (!applyPatch(dir, src).ok) throw new Error("the fix's source change doesn't apply");
    const onFix = runTests(c, dir, files);
    fs.rmSync(dir, { recursive: true, force: true });
    // Check the grader too: the project's own test must grade as caught, a test that can't fail as missed.
    const good = workcopy(c, "grader-good");
    applyPatch(good, tests);
    const gGood = grade(c, good, src);
    const weak = workcopy(c, "grader-weak");
    const weakFile = path.join(c.tests[0], `eval-weak${c.weakExt || path.extname(files[0])}`);
    fs.writeFileSync(path.join(weak, weakFile), c.weakTest || "");
    const weakRuns = runTests(c, weak, [weakFile]).ok; // it must really run and pass on the bug, or "missed" proves nothing
    const gWeak = grade(c, weak, src);
    for (const d of [good, weak]) fs.rmSync(d, { recursive: true, force: true });
    if (!gGood.caught) console.log(`     grader: the project's own test graded as missed: ${JSON.stringify(gGood).slice(0, 300)}`);
    if (gWeak.caught) console.log("     grader: a test that can't fail graded as caught");
    if (!weakRuns) console.log("     grader: the weak test doesn't run and pass on the buggy code (wrong name or extension for the runner?)");
    const ok = !onBug.ok && onFix.ok && gGood.caught && !gWeak.caught && weakRuns && gWeak.wrote;
    if (!ok) bad++;
    console.log(`${ok ? "OK  " : "BAD "} ${c.id}  upstream test: ${onBug.ok ? "PASSES on bug" : "fails on bug"}, ${onFix.ok ? "passes on fix" : "FAILS on fix"}`);
    if (!onFix.ok) console.log(onFix.out.slice(-1200));
  } catch (e) {
    bad++;
    console.log(`BAD  ${c.id}  ${e.message.split("\n")[0]}`);
  }
}
process.exit(bad ? 1 : 0);
