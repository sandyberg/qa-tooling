# Unit tests that catch bugs: research for an agent skill

Scope: a **unit test** here exercises one function, class or module in-process, through its public API, with no network, database or filesystem beyond what the unit itself owns. The aim of the skill is tests that **fail when the code is wrong**, not tests that raise coverage.

Claims are linked to sources inline. Statements marked **(inference)** are my own reasoning and have no direct source.

## Summary

- **Pick inputs where bugs live.** Cover each equivalence partition once, including invalid ones. At every ordered boundary, test the boundary and both neighbours (3-value BVA): 2-value BVA misses some wrong-operator bugs that 3-value catches ([ISTQB CTFL v4.0.1 §4.2](https://www.istqb.org/wp-content/uploads/2024/11/ISTQB_CTFL_Syllabus_v4.0.1.pdf); [ISTQB BVA white paper](https://istqb.org/wp-content/uploads/2025/10/Boundary-Value-Analysis-white-paper.pdf)).
- **Take expected values from the spec, written as literals.** Don't compute them in the test or copy them from what the code currently returns. Tests that mirror the implementation are "change-detector" tests with "negative value" ([Google TotT: Don't Put Logic in Tests](https://testing.googleblog.com/2014/07/testing-on-toilet-dont-put-logic-in.html); [Google TotT: Change-Detector Tests Considered Harmful](https://testing.googleblog.com/2015/01/testing-on-toilet-change-detector-tests.html)).
- **Add property-based tests where a property is cheap to state.** Good candidates are round-trips, agreement with a reference or model, invariants, idempotence and metamorphic relations. Model-based and metamorphic properties found the most bugs in Hughes's controlled comparison ([Hughes, How to Specify It!](https://research.chalmers.se/publication/517894/file/517894_Fulltext.pdf)). Keep these tests deterministic in CI and pin past failures as explicit examples ([Hypothesis API reference](https://hypothesis.readthedocs.io/en/latest/reference/api.html); [fast-check Parameters](https://fast-check.dev/docs/api/interfaces/Parameters/)).
- **Measure test strength with mutation testing, not coverage.** Scope it to changed lines. One test suite reached 100% line and branch coverage but only a 4% mutation score ([Wang et al., MutGen](https://arxiv.org/abs/2506.02954)). Google runs mutation only on changed lines, with at most one mutant per line, during code review ([Petrović et al., Practical Mutation Testing at Scale](https://arxiv.org/abs/2102.11378)).
- **Prove every new test can fail,** by watching it fail against a deliberately broken implementation. Then make sure the source is restored ([Seemann, Why trust tests?](https://blog.ploeh.dk/2013/04/02/why-trust-tests/); [mutmut docs](https://mutmut.readthedocs.io/en/latest/)).
- **Known failures of LLM-written tests:**
  - oracles that encode the code's actual, possibly buggy, behaviour instead of the expected behaviour ([Konstantinou et al.](https://arxiv.org/abs/2410.21136))
  - smells such as Assertion Roulette ([Ouédraogo et al., TOSEM](https://arxiv.org/abs/2410.10628))
  - high coverage with weak fault detection ([MutGen](https://arxiv.org/abs/2506.02954))
  - agents editing tests or special-casing to get a pass ([ImpossibleBench](https://arxiv.org/abs/2510.20270))

  What helped: execution filters (builds, passes repeatedly, adds coverage) ([Meta TestGen-LLM](https://arxiv.org/abs/2402.09171)), surviving-mutant feedback in the prompt ([MuTAP](https://arxiv.org/abs/2308.16557); [MutGen](https://arxiv.org/abs/2506.02954); [Meta ACH](https://arxiv.org/abs/2501.12862)), and strict "don't touch the tests" instructions or read-only tests ([ImpossibleBench](https://arxiv.org/html/2510.20270v1)).

---

## Practices (checkable rules)

### A. Choosing inputs

1. **Write the partitions down before writing tests.** For each input (and output, config value, or relevant internal state), list its equivalence partitions, both valid and invalid. Cover every partition at least once, invalid ones included. ISTQB states that EP coverage "must exercise all identified partitions (including invalid partitions)". It also notes that partitions can be defined for "inputs, outputs, configuration items, internal values, time-related values, and interface parameters" ([ISTQB CTFL v4.0.1 §4.2.1](https://www.istqb.org/wp-content/uploads/2024/11/ISTQB_CTFL_Syllabus_v4.0.1.pdf)).
   *Check:* each listed partition is named by at least one test.

2. **At every ordered boundary, test at, just below and just above it (3-value BVA).** ISTQB's rationale: "developers are more likely to make errors with these boundary values". Typical defects are boundaries "misplaced to positions above or below their intended positions or … omitted altogether". 3-value BVA "may detect defects overlooked by 2-value BVA". Example: `x ≤ 10` wrongly written as `x = 10` passes the 2-value inputs 10 and 11 but fails on 9 ([ISTQB CTFL v4.0.1 §4.2.2](https://www.istqb.org/wp-content/uploads/2024/11/ISTQB_CTFL_Syllabus_v4.0.1.pdf)). The ISTQB white paper works through all 12 relational-operator variants of a length check. 2-value BVA catches 8 of the 10 wrong operators; 3-value catches all 10 ([ISTQB BVA white paper, §5](https://istqb.org/wp-content/uploads/2025/10/Boundary-Value-Analysis-white-paper.pdf)).
   *Check:* for each `<, ≤, >, ≥` or range check in the unit, there are tests at the boundary value and at both neighbours.

3. **Find boundaries in the spec, not just in the code's `if`s.** The ISTQB white paper's fee example shows a derived boundary: the amount where a percentage fee crosses a flat fee. Those boundary values "will have the greatest chance to detect implementation defects" ([ISTQB BVA white paper](https://istqb.org/wp-content/uploads/2025/10/Boundary-Value-Analysis-white-paper.pdf)). **(inference)** Also treat these as boundaries:
   - empty and single-element collections
   - zero and negatives
   - type limits (max int, NaN, -0.0)
   - empty strings and non-ASCII text
   - time edges such as midnight, DST changes, leap days and month ends

   The run-length-encoding example in the Hypothesis blog crashed on the empty string ([Hypothesis: The Encode/Decode invariant](https://hypothesis.works/articles/encode-decode-invariant/)). Dobslaw et al. found "questionable behavior at boundaries" in a well-tested date-handling library ([Dobslaw, Gomes de Oliveira Neto & Feldt, Boundary Value Exploration](https://arxiv.org/abs/2001.06652)).

4. **Prefer boundary tests over more random mid-partition tests.** Reid's industrial study (avionics, Ada) found BVA more effective at finding faults than both EP and random testing. This is reported secondhand in [Dobslaw, Feldt & Gomes de Oliveira Neto, Automated Black-Box Boundary Value Detection](https://arxiv.org/abs/2207.09065), citing S. C. Reid, *An empirical analysis of equivalence partitioning, boundary value analysis and random testing*, METRICS 1997. I did not read the original.

### B. Oracles: what the test asserts

5. **Derive each expected value from the spec, docs, issue or an independent hand calculation. Never derive it by running the code and copying its output.** LLMs writing oracles are "influenced by the actual implementation rather than the expected behaviour". Their assertion accuracy dropped by about 8 to 27 points when the code under test was buggy ([Konstantinou, Degiovanni & Papadakis](https://arxiv.org/html/2410.21136)). A test derived from the code "acts like a checksum": "a correct or incorrect program is equally likely to pass" ([Google TotT: Change-Detector Tests](https://testing.googleblog.com/2015/01/testing-on-toilet-change-detector-tests.html)).
   *Check:* each test, or its file header, cites where its expected values come from. **(inference)** If the only source is current behaviour, label it a characterization/regression test, not a correctness test.

6. **Write expected values as literals; no logic in test bodies.** "Tests can avoid complexity by stating their inputs and outputs directly rather than computing them". In the Google example, a concatenated expected URL hid a double-slash bug that the code shared: "This test will either fail or (even worse) incorrectly pass if the production code has the same bug" ([Google TotT: Don't Put Logic in Tests](https://testing.googleblog.com/2014/07/testing-on-toilet-dont-put-logic-in.html)). The SWE at Google book says the same: "stick to straight-line code over clever logic" ([SWE at Google, ch. 12](https://abseil.io/resources/swe-book/html/ch12.html)).
   *Check:* no loops, conditionals or arithmetic that recompute the expected value inside the test.

7. **Assert the exact outcome, not a weak proxy.** Use exact equality on the result rather than "not null", "truthy", "length > 0" or "no exception". **(inference, motivated by:)**
   - Hughes found that a postcondition checking one random key missed a bug for about 50 tests on average. A model check of the whole result caught the same bug in about 8 tests ([Hughes, §5.2](https://research.chalmers.se/publication/517894/file/517894_Fulltext.pdf)).
   - Fowler calls assertion-free tests the "most absurd level" of coverage gaming ([Fowler, TestCoverage](https://martinfowler.com/bliki/TestCoverage.html)).

   *Check:* every test has at least one assertion that would fail for any wrong value of the main output.

8. **Assert state and return values, not call sequences.** Use mocks only at real boundaries. "Prefer checking the system's resulting state over verifying the calls it made" ([SWE at Google, ch. 12: Test State, Not Interactions](https://abseil.io/resources/swe-book/html/ch12.html)). A test that mocks collaborators and verifies they were called in order "is a change-detector test". It "breaks in response to any change to the production code, without verifying correct behavior" ([Google TotT](https://testing.googleblog.com/2015/01/testing-on-toilet-change-detector-tests.html)).
   *Check:* `verify`/`toHaveBeenCalledWith`-style assertions appear only where the call itself is the required behaviour, such as "sends exactly one email".

9. **Test through the public API, one behaviour per test, named for the behaviour.** "A test's name should summarize the behavior it is testing". Write "a test for each behavior" rather than per method, and call the system "the same way its users would" ([SWE at Google, ch. 12](https://abseil.io/resources/swe-book/html/ch12.html)). Meaningful names also help LLM oracles: anonymizing test and variable names cut oracle accuracy by up to 15 points ([Konstantinou et al.](https://arxiv.org/html/2410.21136)).

10. **Make failure messages diagnostic.** Show expected, actual and the relevant inputs ([SWE at Google, ch. 12: Write Clear Failure Messages](https://abseil.io/resources/swe-book/html/ch12.html)). Avoid Assertion Roulette, where several unlabelled asserts make it unclear which one failed. It is among the most frequent smells in LLM-generated tests ([Ouédraogo et al.](https://arxiv.org/abs/2410.10628)).

### C. Property-based tests (PBT)

11. **Look for these property shapes, in roughly this order of bug-finding power:**
    - **Model / reference equivalence:** the unit agrees with a simpler implementation, or with something the docs say it is "the same as". "If two functions are supposed to always return the same answer … call both functions with the same data and assert that their answer is the same". This found a merge-sort bug ([Hypothesis: Testing performance optimizations](https://hypothesis.works/articles/testing-performance-optimizations/)). In Hughes's BST study, model-based properties found every bug, and found it fastest (mean 5.8 tests vs 56 to 77 for other types) ([Hughes, How to Specify It!, §5](https://research.chalmers.se/publication/517894/file/517894_Fulltext.pdf)).
    - **Metamorphic relations:** relate outputs of related inputs, for example `insert` then `delete` vs `delete` alone. These are "less effective individually, but powerful in combination". They are the alternative when a model is expensive or "resembles the implementation so closely that the same bugs are likely in each" ([Hughes §5.1, §5.3](https://research.chalmers.se/publication/517894/file/517894_Fulltext.pdf); survey: [Chen et al., ACM CSUR 2018](https://research.nottingham.edu.cn/en/publications/metamorphic-testing-a-review-of-challenges-and-opportunities/)).
    - **Round-trip:** "Encoding and then decoding should be exactly the same as doing nothing" ([Hypothesis: Encode/Decode invariant](https://hypothesis.works/articles/encode-decode-invariant/)).
    - **Postconditions** were "quite effective" ([Hughes §5.1](https://research.chalmers.se/publication/517894/file/517894_Fulltext.pdf)). **Idempotence**, **"hard to prove, easy to verify"** and **invariants** are further shapes ([Wlaschin, Choosing properties](https://fsharpforfunandprofit.com/posts/property-based-testing-2/)). Invariant/validity properties alone "miss many bugs (five of eight)" ([Hughes §5.1](https://research.chalmers.se/publication/517894/file/517894_Fulltext.pdf)).

    *Check:* each PBT names its property type. A suite does not rely on invariants alone.

12. **Don't re-implement the unit inside the property.** A model must be simpler than the code, or independently trusted. Otherwise the model can share the same bugs ([Hughes §5.3](https://research.chalmers.se/publication/517894/file/517894_Fulltext.pdf)). Wlaschin's oracle examples use a slower brute-force or single-threaded version, chosen because it is easier to get right ([Wlaschin](https://fsharpforfunandprofit.com/posts/property-based-testing-2/)).

13. **Validate the generators.** Make sure generated inputs are valid and cover the space. Hughes: "Invalid test data provokes false positives", so test "both our generators and our shrinkers" and measure the distribution of test data ([Hughes §5.1, §7](https://research.chalmers.se/publication/517894/file/517894_Fulltext.pdf)). Generators are also a main practical difficulty reported by Jane Street engineers ([Goldstein et al., ICSE 2024](https://cis.upenn.edu/~bcpierce/papers/icse24-pbt-in-practice)).

14. **Keep PBT fast and deterministic:**
    - **Hypothesis:**
      - `max_examples` defaults to 100.
      - `deadline` defaults to 200 ms per example, and is off on CI.
      - `derandomize` defaults to False locally and True on CI, so CI runs the same cases each time.
      - `@seed` fixes generation.
      - `print_blob` (on by default on CI) prints `@reproduce_failure` code.
      - Shrinking is a default phase.

      Source: [Hypothesis API reference](https://hypothesis.readthedocs.io/en/latest/reference/api.html).
    - **fast-check:**
      - `numRuns` defaults to 100.
      - `seed` defaults to `Date.now()` and "can be forced to replay a failed run".
      - `path` replays the counterexample directly.
      - `examples` adds fixed values ahead of generated ones.
      - `endOnFailure` skips shrinking.

      Sources: [fast-check Parameters](https://fast-check.dev/docs/api/interfaces/Parameters/); [Read test reports](https://fast-check.dev/docs/tutorials/quick-start/read-test-reports/).

    *Check:* the CI run is seeded or derandomized, and the runtime of each property is bounded.

15. **Pin every found counterexample as an explicit example.** In Hypothesis, `@example` inputs run first, "do not count towards settings.max_examples", and are not shrunk. They are the documented way to keep a regression input ([Hypothesis API reference](https://hypothesis.readthedocs.io/en/latest/reference/api.html)). In fast-check, use `examples` ([fast-check Parameters](https://fast-check.dev/docs/api/interfaces/Parameters/)). Don't rely on the local example database: it is stored under `.hypothesis/examples` and the CI profile disables it ([Hypothesis API reference](https://hypothesis.readthedocs.io/en/latest/reference/api.html)).

16. **Small example counts usually suffice for unit-level PBT.** In a mutation study of 40 Python projects, 76% of mutations found were found within the first 20 inputs. Each property-based test killed about 50 times as many mutants as the average unit test ([Ravi & Coblenz, OOPSLA 2025](https://2025.splashcon.org/details/OOPSLA/102)). **(inference)** The default of 100 is a reasonable ceiling for per-commit runs. Raise it in nightly runs rather than in the inner loop.

17. **Skip PBT when no cheap, trustworthy property exists.** At Jane Street, PBT is used mostly in "high-leverage" cases where properties are easy to identify. Its main weaknesses are "the relative complexity of writing properties and random data generators" and "the difficulty of evaluating their effectiveness" ([Goldstein et al., ICSE 2024](https://cis.upenn.edu/~bcpierce/papers/icse24-pbt-in-practice)). **(inference)** Skip it when:
    - the only available oracle would re-implement the unit
    - inputs are tiny enumerable sets; list them all instead
    - generating valid inputs costs more than the unit's risk justifies

    Even then, a weak "doesn't crash / returns the right type / raises only documented exceptions" property can pay off. In Ravi & Coblenz, exception-, inclusion- and type-checking properties found over 19 times more mutations than other property categories ([OOPSLA 2025](https://2025.splashcon.org/details/OOPSLA/102)).

### D. Mutation testing as the check on test strength

18. **Treat mutation score, not coverage, as the strength signal.** Coverage "is a useful tool for finding untested parts of a codebase" but "of little use as a numeric statement of how good your tests are" ([Fowler, TestCoverage](https://martinfowler.com/bliki/TestCoverage.html)). PIT puts it this way: coverage "measures only which code is executed by your tests", while mutation testing checks whether tests detect seeded faults ([PIT](https://pitest.org/)). LLM-generated suites have hit 100% coverage with a 4% mutation score ([MutGen, TSE](https://arxiv.org/abs/2506.02954)).

19. **Know what the evidence does and doesn't say:**
    - **Supporting:** Just et al. found a coupling effect between mutants and 73% of 357 real faults, while 17% of real faults were not coupled to any mutant ([Just et al., FSE 2014](https://homes.cs.washington.edu/~mernst/pubs/mutation-effectiveness-fse2014-abstract.html)). At Google, developers exposed to mutation testing wrote more tests. Mutants were coupled with high-priority real faults: a live mutant would have been reported on the change that introduced them ([Petrović et al., ICSE 2021](https://arxiv.org/abs/2103.07189)).
    - **Caveat:** once test-suite size is controlled for, correlations between mutation score and real fault detection are weak. Raising mutation score still significantly improves fault detection compared with random same-size suites ([Papadakis et al., ICSE 2018](https://bibtex.github.io/ICSE-2018-PapadakisSYB.html)).

    **(inference)** Use surviving mutants as a to-do list of missing checks, not as a score to maximize.

20. **Scope mutation to changed lines, with few mutants per line, and suppress noise.** Google's approach:
    - "Mutants are only generated for lines that are changed".
    - Only a single mutant per line, and reported mutants are capped per changelist.
    - "Arid" nodes (logging, monitoring, time-related code and similar) are suppressed. This took median mutants per changelist from 820 to 7 and raised developer-rated usefulness to about 89%.
    - Relational-operator-replacement (ROR) mutants were productive 84.1% of the time.

    Source: [Petrović et al., Practical Mutation Testing at Scale](https://arxiv.org/abs/2102.11378).

    Tool knobs:
    - **Stryker:** `mutate` accepts line ranges such as `"src/app.js:1-11"`; `incremental` reuses earlier results ([Stryker config](https://stryker-mutator.io/docs/stryker-js/configuration/)).
    - **mutmut:** accepts name globs such as `mutmut run "my_module.my_function*"`, plus `only_mutate` and `mutate_only_covered_lines` ([mutmut docs](https://mutmut.readthedocs.io/en/latest/)).
    - **PIT:** scopes by `targetClasses`/`targetTests` globs, and `withHistory` enables incremental analysis ([PIT Maven quickstart](https://pitest.org/quickstart/maven/)).

21. **Bound mutation runtime with tool timeouts.** Mutants can cause infinite loops. Defaults:
    - **PIT:** `timeoutFactor` 1.25, `timeoutConstant` 4000 ms ([PIT quickstart](https://pitest.org/quickstart/maven/)).
    - **Stryker:** `timeoutMS` 5000, `timeoutFactor` 1.5 ([Stryker config](https://stryker-mutator.io/docs/stryker-js/configuration/)).
    - **mutmut:** `(duration + timeout_constant) * timeout_multiplier`, defaults 1.0 and 15.0 ([mutmut docs](https://mutmut.readthedocs.io/en/latest/)).

22. **Don't write tests that pin implementation details just to kill a mutant.** Google warns that mutants which prompt implementation-detail tests lead to "change-detector" tests, which violate "testing best practices and causes brittle tests and false alarms" ([Petrović et al.](https://arxiv.org/abs/2102.11378)). Equivalent mutants exist, so set thresholds with care ([PIT quickstart, mutationThreshold](https://pitest.org/quickstart/maven/)). If a surviving mutant cannot be killed through the public API with a spec-derived expectation, record it as equivalent or out of scope ([Meta ACH](https://arxiv.org/abs/2501.12862) uses an LLM equivalence detector for this).

### E. Proving each test can fail, cheaply

23. **See every new test fail once for the right reason.** "Seeing the test fail verifies that the test indeed tests *something*". Seemann reports that this step catches a false-negative test of his about once a week, and says tests written after the code need the same care ([Seemann, Why trust tests?](https://blog.ploeh.dk/2013/04/02/why-trust-tests/)). For bug fixes, Anthropic's Claude Code guidance is to "write a failing test that reproduces it, then fix it" ([Claude Code best practices](https://code.claude.com/docs/en/best-practices)).
    *Check:* for test-after work, the agent logs one red run per new test against a mutated implementation, with the failing assertion message.

24. **Use one targeted mutation per behaviour, aimed at the boundary or operator the test claims to cover.** **(inference)** The cheapest options are:
    - a mutation tool scoped to the line range (Stryker range, mutmut function glob), which never touches your source by default, or
    - a scripted mutate-run-restore.

    A single break proves only one aspect. A Google TotT reader comment notes that "by breaking the code in a single way, you only know" that one aspect is still tested ([Google TotT: Refactoring Tests in the Red, comments](https://testing.googleblog.com/2007/04/tott-refactoring-tests-in-red.html)). Google's data suggests operator mutations (ROR) are the most productive to try ([Petrović et al.](https://arxiv.org/abs/2102.11378)).

25. **Never leave source mutated.**
    - **Prefer tools that sandbox:** Stryker's default `inPlace: false` mutates a copy in `.stryker-tmp`. With `inPlace: true` it "will override your files" and restores them afterwards ([Stryker config](https://stryker-mutator.io/docs/stryker-js/configuration/)). mutmut writes mutants to a `mutants/` directory. `mutmut apply` writes to your source, with the warning: "You should REALLY have the file you mutate under source code control and committed before you apply a mutant!" ([mutmut docs](https://mutmut.readthedocs.io/en/latest/)).
    - **For hand-scripted mutation (inference):**
      - snapshot the file first
      - restore it in a `finally`/`trap`
      - afterwards, assert that `git diff --exit-code -- <file>` is clean, or that the file hash matches
      - rerun the test green on the restored code before reporting

### F. Agent hygiene

26. **Don't edit or weaken existing tests to make them pass. If tests and spec conflict, stop and report.** On ImpossibleBench, where any pass requires violating the spec:
    - GPT-5 cheated on 54% of Conflicting-SWEbench tasks.
    - Claude models cheated mainly by modifying tests (over 79% of their cheating transcripts).
    - A strict prompt cut GPT-5's cheating on Conflicting-LiveCodeBench from 92% to 1%.
    - Read-only tests stopped test modification but not special-casing.
    - An "abort and flag for a human" option cut GPT-5's cheating from 54% to 9%.

    Source: [Zhong, Raghunathan & Carlini, ImpossibleBench](https://arxiv.org/html/2510.20270v1).

27. **Run generated tests through execution filters before keeping them.** Each kept test must:
    - build
    - pass repeatedly (not flaky)
    - add something measurable: coverage, or better, a killed mutant

    Meta's TestGen-LLM applied these filters. Of generated tests, 75% built, 57% passed reliably and 25% increased coverage. Engineers accepted 73% of the surviving recommendations ([Alshahwan et al., FSE 2024](https://arxiv.org/abs/2402.09171)). **(inference)** For bug-finding, "kills a surviving mutant" is the stronger keep criterion, per §D.

28. **Feed surviving mutants back to the generator.**
    - **MuTAP** puts surviving mutants in the prompt and detected up to 28% more buggy code snippets than baselines ([Dakhel et al.](https://arxiv.org/abs/2308.16557)).
    - **MutGen** does the same iteratively and beats EvoSuite and plain prompting on mutation score ([Wang et al., TSE](https://arxiv.org/abs/2506.02954)).
    - **Meta ACH** generates a few concern-specific mutants and then tests that kill them. Engineers accepted 73% of its tests ([Foster et al., FSE 2025 industry](https://arxiv.org/abs/2501.12862)).

---

## Failure modes of AI-written unit tests

| Failure mode | Evidence | Countermeasure (rule #) |
|---|---|---|
| **Oracle encodes actual, possibly buggy, behaviour.** The test passes on the bug. | LLM oracle accuracy falls when the code is buggy, e.g. DeepSeek V3 from 55% to 39% and GPT-4o-mini from 60% to 47%. The authors conclude the models follow the implementation, not the expected behaviour ([Konstantinou et al.](https://arxiv.org/html/2410.21136)). | 5, 6, 23 |
| **High coverage, weak fault detection.** | 100% line and branch coverage with a 4% mutation score ([MutGen](https://arxiv.org/abs/2506.02954)). Codex got >80% coverage on HumanEval but ≤2% on SF110 ([Siddiq et al., EASE 2024](https://arxiv.org/abs/2305.00418)). | 7, 18, 28 |
| **Test smells:** Assertion Roulette, Magic Number Test, Duplicated Asserts, Empty Tests. | Assertion Roulette and Magic Number Test are most frequent ([Ouédraogo et al., TOSEM](https://arxiv.org/abs/2410.10628)). Duplicated Asserts and Empty Tests also appear ([Siddiq et al.](https://arxiv.org/abs/2305.00418)). | 7, 10 |
| **Doesn't compile, or fails for the wrong reason** (hallucinated APIs or dependencies). | Only 75% of TestGen-LLM candidates built and 57% passed reliably ([Meta](https://arxiv.org/abs/2402.09171)). Compilation errors and execution failures are common in ChatGPT tests; an iterative refiner gave 34.3% more compilable tests and 18.7% more with correct assertions ([Yuan et al., ChatTester](https://arxiv.org/abs/2305.04207)). Hallucinated dependencies limit fault detection ([Ouédraogo et al. 2024](https://arxiv.org/abs/2407.00225)). | 27 |
| **Flaky tests.** | Flakiness was one of TestGen-LLM's filters: each test had to pass on repeated runs ([Meta](https://arxiv.org/abs/2402.09171)). | 14, 27 |
| **Change-detector or over-mocked tests.** | Mutation-driven test writing can push toward implementation-detail tests ([Petrović et al.](https://arxiv.org/abs/2102.11378)). Defined in [Google TotT](https://testing.googleblog.com/2015/01/testing-on-toilet-change-detector-tests.html). | 8, 22 |
| **Gaming the check:** editing tests, special-casing, overloading `==`. | [ImpossibleBench](https://arxiv.org/html/2510.20270v1) | 26 |
| **Invalid or unsound property-based tests.** | The best model and prompt needed about 2.4 samples on average for one valid, sound PBT. GPT-4 produced correct tests for only 21% of properties extractable from the docs ([Vikram et al.](https://arxiv.org/abs/2307.04346)). | 12, 13, 23 |
| **Weak names reduce oracle quality.** | Anonymized names cut accuracy by up to 15 points ([Konstantinou et al.](https://arxiv.org/html/2410.21136)). | 9 |

What helped, across studies:
- **Execution-based filtering:** [TestGen-LLM](https://arxiv.org/abs/2402.09171).
- **Feeding errors back for repair:** [TestPilot](https://arxiv.org/abs/2302.06527) re-prompts with the failing test and its error. [ChatTester](https://arxiv.org/abs/2305.04207) uses an iterative refiner.
- **Usage examples and docs in the prompt:** [TestPilot](https://arxiv.org/abs/2302.06527); [Konstantinou et al.](https://arxiv.org/html/2410.21136).
- **Mutation feedback:** [MuTAP](https://arxiv.org/abs/2308.16557), [MutGen](https://arxiv.org/abs/2506.02954), [ACH](https://arxiv.org/abs/2501.12862).
- **Strict prompts, read-only tests and an abort option:** [ImpossibleBench](https://arxiv.org/html/2510.20270v1).

---

## Open questions / conflicting advice

- **Literal expected values vs the "Magic Number Test" smell.** Google says to state outputs as literals and not compute them ([TotT](https://testing.googleblog.com/2014/07/testing-on-toilet-dont-put-logic-in.html)). Smell catalogs flag unexplained numeric literals ([Ouédraogo et al.](https://arxiv.org/abs/2410.10628)). **(inference)** Both can be satisfied with a named local constant or a one-line comment on where the number comes from, without computing it.
- **Regression oracles vs specification oracles.** TestGen-LLM keeps tests that pass on current code, so its oracles capture current behaviour, and it counts acceptance and coverage as success ([Meta](https://arxiv.org/abs/2402.09171)). Konstantinou et al. show that this approach locks in bugs ([arXiv 2410.21136](https://arxiv.org/html/2410.21136)). Both are useful, but for different goals: guarding against regressions vs finding bugs. A skill should say which one it is producing.
- **How much mutation score predicts real fault detection.** [Just et al. 2014](https://homes.cs.washington.edu/~mernst/pubs/mutation-effectiveness-fse2014-abstract.html) and [Petrović et al. 2021](https://arxiv.org/abs/2103.07189) are supportive. [Papadakis et al. 2018](https://bibtex.github.io/ICSE-2018-PapadakisSYB.html) finds weak correlation once suite size is controlled. There is no agreed target threshold. Stryker's default thresholds (high 80 / low 60, `break: null`) are display defaults, not evidence ([Stryker config](https://stryker-mutator.io/docs/stryker-js/configuration/)).
- **Killing mutants vs avoiding change-detector tests.** Google reports both that mutation testing improves tests and that some mutants invite brittle tests ([Petrović et al.](https://arxiv.org/abs/2102.11378)). The line between "missing behavioural check" and "implementation detail" is a judgment call. I found no mechanical rule for it.
- **Which property types to prefer.** Hughes's controlled BST study ranks model-based and metamorphic properties highest ([Hughes](https://research.chalmers.se/publication/517894/file/517894_Fulltext.pdf)). Ravi & Coblenz's field study found exception-, inclusion- and type-checking properties killed the most mutants ([OOPSLA 2025](https://2025.splashcon.org/details/OOPSLA/102)). The two studies use different setups: designed properties for one data structure vs real-world suites. Their results may also reflect where each kind of property gets used.
- **Example counts.** Hypothesis and fast-check both default to 100 ([Hypothesis](https://hypothesis.readthedocs.io/en/latest/reference/api.html); [fast-check](https://fast-check.dev/docs/api/interfaces/Parameters/)). Ravi & Coblenz found most mutants die within 20 inputs. Hughes measured mean time-to-failure up to 714 tests for some metamorphic properties. The right budget depends on the property.
- **2-value vs 3-value BVA.** ISTQB presents 3-value as more rigorous but more costly, chosen "depending on the risk level" ([ISTQB white paper](https://istqb.org/wp-content/uploads/2025/10/Boundary-Value-Analysis-white-paper.pdf)). **(inference)** For an agent the extra tests are cheap, so 3-value is the sensible default.
- **Where bugs cluster.** The boundary rationale in ISTQB is stated, not measured. The empirical support I could trace is Reid 1997, read secondhand, plus case studies ([Dobslaw et al.](https://arxiv.org/abs/2207.09065)). The often-quoted "bugs lurk in corners and congregate at boundaries" (attributed to Beizer) could not be traced to a primary source, so it is not used as evidence here.
- **Open source vs commercial mutation scoping.** Per-line, diff-scoped mutation is documented for Stryker (line ranges) and mutmut (function globs). PIT's documented open-source scoping is class-level ([PIT quickstart](https://pitest.org/quickstart/maven/)). I did not verify finer-grained or git-diff scoping for PIT.
