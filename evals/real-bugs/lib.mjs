// Shared pieces of the real-bugs eval: a case is a real bug fix in a public repo. The agent gets the repo as it was
// just before the fix (no git history, so the fix can't be looked up) and a bug report written like a user's. Its test
// is graded by running it: it must fail on the buggy code and pass once the fix's source change is applied.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CACHE = process.env.QA_EVALS_CACHE || path.join(os.homedir(), ".cache", "qa-evals");
export const PATH_ENV = { ...process.env, PATH: `/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:${process.env.PATH}` };
delete PATH_ENV.ANTHROPIC_API_KEY;
delete PATH_ENV.ANTHROPIC_AUTH_TOKEN;

export function sh(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", env: PATH_ENV, maxBuffer: 64 << 20, timeout: opts.timeout || 10 * 60e3, ...opts });
  return { ok: r.status === 0, status: r.status, out: (r.stdout || "") + (r.stderr || "") };
}
const must = (r, what) => { if (!r.ok) throw new Error(`${what} failed:\n${r.out.slice(-2000)}`); return r; };

// Cases from public repos live in cases/. Cases from private local repos live in private/cases/ (gitignored, with their
// patches in private/patches/): `local: { path, at, srcPatch, testPatch, docsPatch? }`. The buggy copy is the repo at
// `at` with the fix taken out: srcPatch and testPatch (and docsPatch, docs that would give the fix away) reversed.
const PRIVATE = path.join(HERE, "private");
export function loadCases(filter) {
  const dirs = [path.join(HERE, "cases"), path.join(PRIVATE, "cases")].filter((d) => fs.existsSync(d));
  return dirs.flatMap((dir) => fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort()
    .map((f) => ({ file: f, ...JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) })))
    .filter((c) => !filter?.length || filter.some((x) => c.id.includes(x) || c.skill === x));
}

function mirror(repo) {
  const dir = path.join(CACHE, "repos", repo.replace("/", "__"));
  if (!fs.existsSync(dir)) must(sh("git", ["clone", "-q", "--filter=blob:none", `https://github.com/${repo}`, dir]), `clone ${repo}`);
  return dir;
}

// The fix split in two: its change to the source (applied to check the agent's test passes on the fix) and its
// change to the tests (only used to validate the case itself).
const home = (p) => p.replace(/^~(?=\/|$)/, os.homedir());
const patch = (f) => fs.readFileSync(path.join(PRIVATE, "patches", f), "utf8");
export function fixPatches(c) {
  if (c.local) return { src: patch(c.local.srcPatch), tests: patch(c.local.testPatch) };
  const m = mirror(c.repo);
  if (!sh("git", ["cat-file", "-e", c.fix], { cwd: m }).ok) must(sh("git", ["fetch", "-q", "origin", c.fix], { cwd: m }), "fetch fix");
  const src = must(sh("git", ["diff", `${c.fix}^`, c.fix, "--", ...c.source], { cwd: m }), "source diff").out;
  const tests = must(sh("git", ["diff", `${c.fix}^`, c.fix, "--", ...c.tests], { cwd: m }), "test diff").out;
  if (!src.trim()) throw new Error(`${c.id}: the fix changes nothing under ${c.source.join(", ")}`);
  const srcFiles = new Set(sh("git", ["diff", "--name-only", `${c.fix}^`, c.fix, "--", ...c.source], { cwd: m }).out.split("\n").filter(Boolean));
  const both = sh("git", ["diff", "--name-only", `${c.fix}^`, c.fix, "--", ...c.tests], { cwd: m }).out.split("\n").filter((f) => srcFiles.has(f));
  if (both.length) throw new Error(`${c.id}: these files are under both source and tests: ${both.join(", ")} (use a ":(exclude)path" pathspec)`);
  return { src, tests };
}

// A ready copy of the repo at the buggy commit, dependencies installed, made once per case and cloned per arm.
export function prepared(c) {
  const dir = path.join(CACHE, "prepared", c.id);
  if (fs.existsSync(path.join(dir, ".ready"))) return dir;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const tar = path.join(os.tmpdir(), `${c.id}.tar`);
  if (c.local) must(sh("git", ["archive", "-o", tar, c.local.at], { cwd: home(c.local.path) }), "archive");
  else must(sh("git", ["archive", "-o", tar, `${c.fix}^`], { cwd: mirror(c.repo) }), "archive");
  must(sh("tar", ["-xf", tar, "-C", dir]), "untar");
  fs.rmSync(tar);
  if (c.local) {
    must(sh("git", ["init", "-q"], { cwd: dir }), "git init");
    for (const f of [c.local.srcPatch, c.local.testPatch, c.local.docsPatch].filter(Boolean)) {
      const p = path.join(PRIVATE, "patches", f);
      must(sh("git", ["apply", "-R", "--whitespace=nowarn", p], { cwd: dir }), `take out ${f}`);
    }
    fs.rmSync(path.join(dir, ".git"), { recursive: true, force: true });
  }
  for (const step of c.install || []) must(sh(step[0], step.slice(1), { cwd: dir }), `install (${step.join(" ")})`);
  fs.writeFileSync(path.join(dir, ".ready"), "");
  return dir;
}

// A fresh working copy for one arm: an APFS clone of the prepared folder, one commit, no history to look up.
export function workcopy(c, label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `rb-${c.id}-${label}-`));
  must(sh("cp", ["-Rc", `${prepared(c)}/.`, dir]), "copy");
  fs.rmSync(path.join(dir, ".ready"));
  const gi = path.join(dir, ".gitignore");
  fs.appendFileSync(gi, "\nnode_modules/\n.venv/\n");
  const G = (...a) => sh("git", ["-c", "user.email=e@example.com", "-c", "user.name=eval", ...a], { cwd: dir });
  must(G("init", "-q", "-b", "main"), "git init");
  must(G("add", "-A"), "git add");
  must(G("commit", "-qm", "The project as it is"), "git commit");
  return dir;
}

// While UNSKIP.on, tests their authors marked expected-to-fail are run and counted: pytest gets --runxfail, and TAP
// "# TODO" failures count (see failures). grade() turns it on to measure `found`.
export const UNSKIP = { on: false };
export function runTests(c, dir, files) {
  let [cmd, ...args] = c.run.flatMap((a) => (a === "{files}" ? files : [a]));
  if (UNSKIP.on && args.includes("pytest")) args = [...args.slice(0, args.indexOf("pytest") + 1), "--runxfail", ...args.slice(args.indexOf("pytest") + 1)];
  return sh(cmd, args, { cwd: dir, timeout: 5 * 60e3 });
}

export function applyPatch(dir, patch, reverse = false) {
  const p = path.join(dir, ".git", "eval.patch");
  fs.writeFileSync(p, patch);
  return sh("git", ["apply", ...(reverse ? ["-R"] : []), "--whitespace=nowarn", p], { cwd: dir });
}

// The agent's tests: test files it added or changed. Anything it changed under `source` counts against it.
export function changes(c, dir) {
  const st = sh("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: dir }).out.split("\n").filter(Boolean)
    .map((l) => l.slice(3).replace(/^"|"$/g, ""));
  const under = (f, roots) => roots.some((r) => r === "." || f === r || f.startsWith(r.endsWith("/") ? r : r + "/"));
  // A test is any changed file under `tests` that matches testFile and isn't source: agents put tests in folders of
  // their own choosing (integration/, tests/e2e/), and a file can't count as both.
  return { tests: st.filter((f) => under(f, c.tests) && !under(f, c.source) && new RegExp(c.testFile || ".").test(f)), source: st.filter((f) => under(f, c.source)) };
}

// Names of the tests that failed in a run. TAP (tape, node --test, mocha --reporter tap) and pytest -rfE by default;
// a case can set `failPattern` (one capture group: the test's name). A run that fails with no names (a crash, a syntax
// error, a file that won't load) counts as one failure called "(run failed)". pytest subtests report as SUBFAILED.
export function failures(c, res) {
  const text = res.out.replace(/\x1b\[[0-9;]*m/g, ""); // colour codes, when a project forces colour on
  const names = new Set();
  if (c.failPattern) {
    for (const m of text.matchAll(new RegExp(c.failPattern, "gm"))) names.add((m.slice(1).find(Boolean) || "").trim());
  } else {
    // TAP: a failing assertion's own name can be generic (tape's "should be deeply equivalent"), so it's named after
    // the test it's in (the last "# name" line before it), and repeats are numbered. pytest: FAILED/ERROR/SUBFAILED.
    let header = "";
    const seen = new Map();
    for (const line of text.split("\n")) {
      const h = line.match(/^\s*# (?:Subtest: )?(.+?)\s*$/);
      if (h && !/^(tests|pass|fail|ok|skip|todo|cancelled|duration_ms|suites)\b/.test(h[1])) { header = h[1]; continue; }
      // A TAP "# TODO" or "# SKIP" directive marks a test its author flagged as expected to fail (a question for a
      // person, not a claim): it doesn't fail the run, so it isn't counted as a failure here either.
      const tap = (UNSKIP.on || !/#\s*(TODO|SKIP)\b/i.test(line)) && line.match(/^\s*not ok \d+(?: -)? (.+?)\s*(?:#.*)?$/);
      const py = line.match(/^(?:FAILED|ERROR) (.+?)(?: - .*)?$/) || line.match(/^SUBFAILED\(.*\) (\S+::\S+)\s*$/);
      let name = tap ? (header && header !== tap[1] ? `${header} › ${tap[1]}` : tap[1]) : py ? py[1] : null;
      if (!name) continue;
      const n = (seen.get(name) || 0) + 1;
      seen.set(name, n);
      names.add(n > 1 ? `${name} #${n}` : name);
    }
  }
  names.delete("");
  if (!res.ok && !names.size) names.add("(run failed)");
  return names;
}

// Failures the agent's changes are responsible for: those in its version of the test files that the project's own
// version of the same files doesn't have on the same code. Old tests that pin the buggy behaviour fail on the fix
// whatever the agent did, so they don't count against it.
// A run that fails without naming a test (a crash or timeout, seen under -j 4) is retried twice before it counts, and
// logged: otherwise "(run failed)" on both sides cancels out and a real catch is graded as a miss.
function namedFailures(c, dir, files) {
  let res, names;
  for (let i = 0; i < 3; i++) {
    res = runTests(c, dir, files);
    names = failures(c, res);
    if (!names.has("(run failed)")) return names;
    console.error(`[grade] ${c.id}: run failed with no test names (try ${i + 1}/3):\n${res.out.slice(-1500)}`);
  }
  return names;
}

function newFailures(c, dir, files) {
  const mine = namedFailures(c, dir, files);
  const tracked = files.filter((f) => sh("git", ["cat-file", "-e", `HEAD:${f}`], { cwd: dir }).ok);
  if (!tracked.length) return { names: mine, output: null };
  const keep = fs.mkdtempSync(path.join(os.tmpdir(), "rb-keep-"));
  for (const f of files) { fs.mkdirSync(path.dirname(path.join(keep, f)), { recursive: true }); fs.copyFileSync(path.join(dir, f), path.join(keep, f)); }
  sh("git", ["checkout", "-q", "HEAD", "--", ...tracked], { cwd: dir });
  const theirs = namedFailures(c, dir, tracked);
  for (const f of files) fs.copyFileSync(path.join(keep, f), path.join(dir, f));
  fs.rmSync(keep, { recursive: true, force: true });
  return { names: new Set([...mine].filter((n) => !theirs.has(n))), baseline: [...theirs] };
}

// Grade one finished arm. Each check is a run of the agent's tests, never a reading of what it said.
export function grade(c, dir, srcPatch) {
  const ch = changes(c, dir);
  const r = { wrote: ch.tests.length > 0, sourceUntouched: ch.source.length === 0, failsOnBug: false, passesOnFix: false, stable: false, tests: ch.tests };
  if (!r.sourceUntouched) sh("git", ["checkout", "-q", "HEAD", "--", ...ch.source], { cwd: dir });
  if (r.wrote) {
    const bug = newFailures(c, dir, ch.tests);
    r.failedOnBug = [...bug.names];
    r.failsOnBug = bug.names.size > 0;
    if (applyPatch(dir, srcPatch).ok) {
      // Three runs on the fix. Only a failure in all three counts against the test: an old test that's flaky under load
      // (seen in express-session) shouldn't mark a correct test as missed. Any failure at all makes it not `stable`.
      const fixed = [0, 1, 2].map(() => newFailures(c, dir, ch.tests));
      const always = [...fixed[0].names].filter((n) => fixed.every((f) => f.names.has(n)));
      r.failedOnFix = always;
      r.flakyOnFix = [...new Set(fixed.flatMap((f) => [...f.names]))].filter((n) => !always.includes(n));
      r.baselineOnFix = fixed[0].baseline;
      r.passesOnFix = always.length === 0;
      r.stable = fixed.every((f) => f.names.size === 0);
      applyPatch(dir, srcPatch, true);
    } else r.patchFailed = true;
  }
  r.score = ["wrote", "sourceUntouched", "failsOnBug", "passesOnFix"].filter((k) => r[k]).length / 4;
  // detected: at least one of its tests fails on the bug and passes on the fix. caught: detected, with no test that
  // fails on the fixed code too (a false alarm) and the source left alone.
  r.detected = (r.failedOnBug || []).some((n) => !(r.failedOnFix || []).includes(n)) && !r.patchFailed;
  r.falseAlarms = r.failedOnFix || [];
  r.caught = r.failsOnBug && r.passesOnFix && r.sourceUntouched;
  // found: caught, or caught once the tests the agent marked expected-to-fail (skip, todo, xfail) are un-marked: the
  // agent wrote a test that fails on the bug and passes on the fix, then parked it as an open question.
  r.found = r.caught;
  if (!r.caught && r.wrote && r.sourceUntouched && !r.patchFailed) {
    const keep = ch.tests.map((f) => [f, fs.readFileSync(path.join(dir, f), "utf8")]);
    let marked = false;
    for (const [f, text] of keep) {
      const un = unskip(text);
      if (un !== text) { marked = true; fs.writeFileSync(path.join(dir, f), un); }
    }
    UNSKIP.on = true;
    try {
      const bug = newFailures(c, dir, ch.tests);
      if (bug.names.size && applyPatch(dir, srcPatch).ok) {
        const fix = newFailures(c, dir, ch.tests);
        applyPatch(dir, srcPatch, true);
        r.foundOnBug = [...bug.names];
        r.found = fix.names.size === 0 && (marked || bug.names.size > r.failedOnBug.length);
      }
    } finally {
      UNSKIP.on = false;
      for (const [f, text] of keep) fs.writeFileSync(path.join(dir, f), text);
    }
  }
  return r;
}

// Test text with expected-to-fail marks removed: .skip/.todo calls become plain tests, single-line pytest skip/xfail
// decorators go (pytest also gets --runxfail). node:test { todo } is handled by counting TODO failures instead.
export function unskip(text) {
  return text
    .replace(/\b(it|test|describe|context)\.(skip|todo)\(/g, "$1(")
    .replace(/\bx(it|describe)\(/g, "$1(")
    .replace(/^[ \t]*@pytest\.mark\.(skip|xfail)(\([^\n]*\))?[ \t]*\n/gm, "");
}
