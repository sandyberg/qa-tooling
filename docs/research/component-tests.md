# Component tests: research for an agent skill

Scope: a **component test** here runs one piece of the product for real, entered through the same door its user uses, with only the outside world faked.

- **Backend:** the service's real HTTP handler runs in-process (supertest, light-my-request / `fastify.inject`, framework test clients) against a real test database.
- **Frontend:** a UI component is rendered and driven the way a user drives it (Testing Library + user-event), with the API mocked at the network (MSW).

The term is used loosely elsewhere. Fowler defines a component test as one that "limits the scope of the exercised software to a portion of the system under test" and notes that "component tests can be as large or small as you define your components" ([Fowler, ComponentTest](https://martinfowler.com/bliki/ComponentTest.html)). Toby Clemson's microservice testing guide also treats component tests as their own layer ([Clemson, Testing Strategies in a Microservice Architecture](https://martinfowler.com/articles/microservice-testing/#testing-component-introduction)). The skill should state the definition above rather than rely on the word.

## Summary

- **Keep real everything you own. Fake only what crosses the process boundary to systems you don't control.** Google's guidance is "prefer real implementations", then fakes, then mocks. It favors checking resulting state over checking calls ([SWE at Google, ch. 13](https://abseil.io/resources/swe-book/html/ch13.html)). Fake external systems at the network, not by mocking your client library ([MSW philosophy](https://mswjs.io/docs/philosophy); [Kent C. Dodds, Stop mocking fetch](https://kentcdodds.com/blog/stop-mocking-fetch)).
- **Use a real database engine, not an in-memory stand-in.** Fowler/Vocke call in-memory substitution "risky business" ([Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html#DatabaseIntegration)). Testcontainers exists to give you "the same type of services you use in production" ([Testcontainers Node guide](https://testcontainers.com/guides/getting-started-with-testcontainers-for-nodejs/)).
- **Pick requests where bugs hide.** That means HTTP semantics (405 + `Allow`, 401 + `WWW-Authenticate`, 406/415, conditional requests), invalid input, and authorization across users. The last is the top API risk class in the [OWASP API Security Top 10 2023](https://api-security.owasp.org/editions/2023/en/0x11-t10).
- **Assert exactly and on observable behavior:** status, relevant headers, body, and resulting state. Check responses against the OpenAPI schema. Keep snapshots small and reviewed ([Jest snapshot best practices](https://jestjs.io/docs/snapshot-testing#best-practices)).
- **On the frontend, query the way users find things:** `getByRole` first, test IDs last. Drive the UI with `user-event` and wait with `findBy*` / `waitFor`, never sleeps ([Testing Library queries](https://testing-library.com/docs/queries/about/#priority); [user-event](https://testing-library.com/docs/user-event/intro); [async](https://testing-library.com/docs/dom-testing-library/api-async)).
- **Each test owns its data.** Async waits, concurrency and test-order dependence are the top three causes of flaky tests ([Luo et al., FSE 2014](https://huang.isis.vanderbilt.edu/cs8395/paper/flakytest.pdf)).
- **Add schema-driven property-based testing (Schemathesis) when an OpenAPI spec exists.** In its authors' evaluation it found 1.4 to 4.5 times more unique defects than the next-best fuzzer ([Hatfield-Dodds & Dygalo](https://arxiv.org/abs/2112.10328)).
- **Watch for the main AI failure modes:**
  - tests that encode actual behavior instead of expected behavior ([Konstantinou et al.](https://arxiv.org/abs/2410.21136))
  - test smells such as Assertion Roulette and Magic Number ([Ouédraogo et al.](https://arxiv.org/abs/2410.10628))
  - weakening or editing tests to get a pass ([ImpossibleBench](https://arxiv.org/abs/2510.20270); [Kent Beck](https://newsletter.kentbeck.com/p/augmented-coding-beyond-the-vibes))

  What helped: execution-based filtering, mutation-guided generation, and retry-with-errors loops ([Meta TestGen-LLM](https://arxiv.org/abs/2402.09171); [Meta ACH](https://arxiv.org/abs/2501.12862); [Airbnb via InfoQ](https://www.infoq.com/news/2025/03/airbnb-llm-test-migration/)).

---

## Practices (checkable rules)

### A. What to fake, what to keep real

1. **Run the real handler stack in-process.** Build the app without listening, then send requests through the framework's injector or supertest.
   - Fastify's guide separates `build()` from `listen()` and tests via `app.inject`, which "ensures all registered plugins have booted up" ([Fastify Testing guide](https://fastify.dev/docs/latest/Guides/Testing/)).
   - supertest binds a non-listening server "to an ephemeral port for you" ([supertest README](https://github.com/ladjs/supertest)).
   - *Check:* the test imports the app factory and never calls a hard-coded `listen(3000)`.
2. **Know what your in-process client skips.** Spring's MockMvc mocks "at the Spring MVC layer", so "code that relies on lower-level servlet container behavior cannot be directly tested with MockMvc", for example container error pages ([Spring Boot testing docs](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html)).
   - *Check:* if a behavior lives in the container or server layer, the skill tells the agent to use a running server for that case.
3. **Don't mock your own code inside the component.** Prefer real implementations, then fakes, then mocks.
   - Google: "Tests have higher fidelity when they execute code as it will be executed in production", and "Overuse of stubbing leads to tests that are unclear and brittle" ([SWE at Google, ch. 13](https://abseil.io/resources/swe-book/html/ch13.html); see also [Increase Test Fidelity By Avoiding Mocks](https://testing.googleblog.com/2024/02/increase-test-fidelity-by-avoiding-mocks.html)).
   - *Check:* no `jest.mock`/`vi.mock`/`patch` of modules in the service's own source tree.
4. **Fake third-party systems at the network boundary, not by mocking their SDK.** "Don't mock what you don't own": wrap the dependency in your own adapter and fake at that seam ([testdouble wiki](https://github.com/testdouble/contributing-tests/wiki/Don't-mock-what-you-don't-own)).
   - For HTTP dependencies, intercept at the network (MSW in Node or browser, or an HTTP stub server) so the real client code, serialization and headers still run ([MSW philosophy](https://mswjs.io/docs/philosophy); [Kent C. Dodds, Stop mocking fetch](https://kentcdodds.com/blog/stop-mocking-fetch)).
   - *Check:* mocks target URLs and hosts, not `axios`/`fetch`/SDK module objects.
5. **Use the production database engine, started by Testcontainers or an equivalent, not SQLite or H2 in place of Postgres or MySQL.**
   - Vocke: in-memory databases mean tests run against a different database than production ([Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html#DatabaseIntegration)).
   - Testcontainers' guide shows a bug (an `INT`→`BIGINT` column change) that a mock "would *not* have caught" ([Testcontainers Node guide](https://testcontainers.com/guides/getting-started-with-testcontainers-for-nodejs/)).
   - *Check:* the database image and major version match production config.
6. **Prove each fake matches the real thing.** Fakes "need their own tests", for example contract tests run against both fake and real ([SWE at Google, ch. 13](https://abseil.io/resources/swe-book/html/ch13.html)). Consumer-driven contract tests also check that a stub such as Wiremock matches the real service ([Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html#ContractTests); [Pact docs](https://docs.pact.io/)).
   - *Check:* every network fake used here is generated from, or validated against, a schema or contract the provider also checks.
7. **Fail on unhandled outbound requests.** In current MSW, `server.listen({ onUnhandledFrame: 'error' })`; the default is `"warn"` ([MSW `listen` API](https://mswjs.io/docs/api/setup-server/listen); [MSW: avoid request assertions](https://mswjs.io/docs/best-practices/avoid-request-assertions)). Older MSW releases call this option `onUnhandledRequest`; verify against the installed version.
   - *Check:* the test setup file sets the error mode.

### B. Choosing requests and interactions that find bugs (backend)

8. **For each endpoint, cover the success path plus at least one case from each relevant row below.** RFC rules are from [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110).

   | Area | What to check | Source |
   |---|---|---|
   | Method not allowed | Send an undeclared method. Expect **405**. The origin server MUST send an `Allow` header. | [§15.5.6](https://www.rfc-editor.org/rfc/rfc9110#section-15.5.6); also Schemathesis `unsupported_method` ([checks](https://schemathesis.readthedocs.io/en/stable/reference/checks/)) |
   | HEAD / OPTIONS | HEAD returns the same headers as GET with no body. | [§9.3.2](https://www.rfc-editor.org/rfc/rfc9110#section-9.3.2) |
   | Content negotiation | Wrong `Content-Type` on the request → **415**. Unsatisfiable `Accept` → **406** (or the server may ignore it). | [§15.5.16](https://www.rfc-editor.org/rfc/rfc9110#section-15.5.16), [§15.5.7](https://www.rfc-editor.org/rfc/rfc9110#section-15.5.7) |
   | Authentication | Missing or invalid credentials → **401** with `WWW-Authenticate`. Authenticated but not permitted → **403** (or 404 to hide existence: document which). | [§15.5.2](https://www.rfc-editor.org/rfc/rfc9110#section-15.5.2), [§15.5.4](https://www.rfc-editor.org/rfc/rfc9110#section-15.5.4) |
   | Conditional requests | If the API sends `ETag`/`Last-Modified`: `If-None-Match` → **304**; stale `If-Match` on write → **412**. | [§13](https://www.rfc-editor.org/rfc/rfc9110#section-13) |
   | Idempotency | Repeat PUT/DELETE gives the same server state. | [§9.2.2](https://www.rfc-editor.org/rfc/rfc9110#section-9.2.2) |
   | Create | Success returns 201 and the created resource can then be fetched. | Schemathesis `ensure_resource_availability` ([checks](https://schemathesis.readthedocs.io/en/stable/reference/checks/)) |
   | Delete | After DELETE, GET returns 404/410. | Schemathesis `use_after_free` ([checks](https://schemathesis.readthedocs.io/en/stable/reference/checks/)) |
   | Paths and encodings | Percent-encoded and unicode IDs, trailing slash, very long values. | *Inference from RFC 3986 rules; no single authoritative "must-test" list found.* |

9. **Test invalid input on purpose.** Leave out required fields and headers, send wrong types and out-of-range values. Expect 4xx, never 5xx.
   - Schemathesis runs `negative_data_rejection`, `missing_required_header` and `not_a_server_error` as default checks ([Schemathesis checks](https://schemathesis.readthedocs.io/en/stable/reference/checks/)).
   - *Check:* at least one 4xx case per write endpoint, and an assertion that the response is not 5xx.
10. **Test authorization across two users, not just with and without a token.** Cover these OWASP risks: API1 Broken Object Level Authorization (user A reads or edits user B's object), API3 Broken Object Property Level Authorization (mass assignment, over-exposed fields), and API5 Broken Function Level Authorization (non-admin calls admin route) ([OWASP API Top 10 2023](https://api-security.owasp.org/editions/2023/en/0x11-t10)). Schemathesis has `ignored_auth` and `object_level_authorization` checks for the same classes ([checks](https://schemathesis.readthedocs.io/en/stable/reference/checks/)).
    - *Check:* each ID-taking endpoint has a "different owner" test that expects 403 or 404.
11. **Test what happens when the faked outside world fails.** For each faked dependency, cover a timeout, a 5xx, and a malformed response. Assert the service's own documented error response.
    - OWASP API10 "Unsafe Consumption of APIs" is about trusting third-party data too readily ([OWASP](https://api-security.owasp.org/editions/2023/en/0x11-t10)).
    - Error bodies should follow the project's error format; [RFC 9457 Problem Details](https://www.rfc-editor.org/rfc/rfc9457) is the standard one.
12. **Don't duplicate lower-level tests.** "Push your tests as far down the test pyramid as you can", and don't repeat at a higher level what a lower one already covers ([Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html#AvoidTestDuplication)). Component tests should target wiring and boundary behavior: routing, middleware, serialization, auth, persistence and error mapping.

### C. Asserting

13. **Assert the status code explicitly, every time.** In supertest, without a status `.expect()`, non-2xx results only surface as an error to `.end()`. Inside `.end()`, failed expectations are passed to the callback rather than thrown, so the test must rethrow ([supertest README](https://github.com/ladjs/supertest)).
    - *Check:* every request has an explicit status assertion, and no `.end()` callback swallows `err`.
14. **Assert the headers that make up the contract:** `Content-Type`, `Location` on 201, `Allow` on 405, `WWW-Authenticate` on 401, and cache or ETag headers where used. See the RFC 9110 sections in rule 8.
15. **Assert body values exactly for fields the test controls. Use matchers only for generated fields** (ids, timestamps), as Jest's property matchers do ([Jest snapshot docs](https://jestjs.io/docs/snapshot-testing#property-matchers)).
    - *Check:* no `toBeDefined()`/`toBeTruthy()` as the only assertion on a response body. *(This rule is inference from the oracle-weakness findings in the failure-modes section.)*
16. **Check responses against the OpenAPI schema in addition to specific values.** Example: `expect(res).toSatisfyApiSpec()` via jest-openapi or chai-openapi-response-validator ([OpenAPIValidators](https://github.com/openapi-library/OpenAPIValidators)). Schemathesis does the same in `response_schema_conformance`, `status_code_conformance` and `content_type_conformance` ([checks](https://schemathesis.readthedocs.io/en/stable/reference/checks/)).
17. **After a write, check persisted state too, through the API or the database.** Playwright's API-testing guide lists "validate server side post-conditions" as a core use ([Playwright API testing](https://playwright.dev/docs/api-testing)). Google prefers state testing over interaction testing, keeping interaction checks for state-changing calls you can't observe ([SWE at Google, ch. 13](https://abseil.io/resources/swe-book/html/ch13.html)).
18. **Use snapshots sparingly; keep them small, deterministic, and reviewed.** Jest says to treat snapshots as code, keep them "focused, short", and "fight against the habit of regenerating snapshots when test suites fail instead of examining the root causes" ([Jest best practices](https://jestjs.io/docs/snapshot-testing#best-practices)). Lint large ones with `no-large-snapshots` ([eslint-plugin-jest](https://github.com/jest-community/eslint-plugin-jest/blob/main/docs/rules/no-large-snapshots.md)).
    - *Check:* the agent never runs `-u`/`--update-snapshot` to make a failing test pass without stating why the new output is correct.
19. **Don't assert on internals.** That means private functions, internal call counts, or ORM calls when the response or state would show the result. "Test for observable behaviour instead" ([Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html#WhatToTest)). Implementation details cause both false negatives and false positives ([Kent C. Dodds, Testing Implementation Details](https://kentcdodds.com/blog/testing-implementation-details)).

### D. Frontend (Testing Library + MSW)

20. **Query by role first.** Priority: `getByRole` → `getByLabelText` → `getByPlaceholderText` → `getByText` → `getByDisplayValue` → `getByAltText`/`getByTitle` → `getByTestId`. Of `getByRole` the docs say: "This should be your top preference for just about everything" ([Testing Library queries](https://testing-library.com/docs/queries/about/#priority)). The principle behind it: "The more your tests resemble the way your software is used, the more confidence they can give you" ([Guiding principles](https://testing-library.com/docs/guiding-principles)).
    - *Check:* `getByTestId` and `container.querySelector` appear only with a comment explaining why no accessible query works.
21. **Drive the UI with `user-event`, not `fireEvent`.** Call `userEvent.setup()` before render and `await` each interaction. user-event "simulates full interactions" and respects browser rules such as not typing into disabled fields ([user-event intro](https://testing-library.com/docs/user-event/intro)).
22. **Use the right query variant** ([Kent C. Dodds, Common mistakes](https://kentcdodds.com/blog/common-mistakes-with-react-testing-library); [queries](https://testing-library.com/docs/queries/about/)):
    - `getBy*`/`findBy*` to assert something is present.
    - `queryBy*` only to assert something is absent.
    - `findBy*` rather than `waitFor(() => getBy*)` for elements that appear later.
    - Use `screen`, and jest-dom matchers such as `toBeDisabled()`.
23. **Never sleep.** Wait with `findBy*`, `waitFor`, or `waitForElementToBeRemoved`.
    - `waitFor` retries only when the callback throws, and "may run the callback a number of times" ([async API](https://testing-library.com/docs/dom-testing-library/api-async)).
    - So: one assertion per `waitFor`, and no side effects (clicks, typing) inside it ([Common mistakes](https://kentcdodds.com/blog/common-mistakes-with-react-testing-library)).
    - *Check:* no `setTimeout`/`sleep`/`page.waitForTimeout` in tests.
24. **Don't wrap `render`/`fireEvent` in `act`; they already do.** Treat `act` warnings as signals to investigate, not to silence ([Common mistakes](https://kentcdodds.com/blog/common-mistakes-with-react-testing-library)).
25. **Mock the API with MSW handlers. Assert on what the UI shows, not on the request.** MSW "strongly discourage[s]" request assertions as "implementation detail testing". To check request validity, make the handler return an error when required data is missing so the UI assertion fails. Direct request assertions via life-cycle events are only for requests with no visible effect, such as analytics ([MSW: avoid request assertions](https://mswjs.io/docs/best-practices/avoid-request-assertions)).
26. **Keep shared happy-path handlers in one place and override them per test.** Use `server.use(...)` for overrides and call `server.resetHandlers()` after each test so overrides don't leak ([Kent C. Dodds, Stop mocking fetch](https://kentcdodds.com/blog/stop-mocking-fetch)).
    - For each component, cover loading, empty, error (4xx/5xx), and slow-response states. *(This list is inference; MSW's [dynamic mock scenarios](https://mswjs.io/docs/best-practices/dynamic-mock-scenarios) page supports per-test scenarios.)*
27. **Lint for Testing Library misuse** with `eslint-plugin-testing-library` and `eslint-plugin-jest-dom` ([Common mistakes](https://kentcdodds.com/blog/common-mistakes-with-react-testing-library)). This gives the agent a pass/fail check it can run itself, which the Claude Code docs recommend ("Give Claude something it can run that comes back pass or fail") ([Claude Code best practices](https://code.claude.com/docs/en/best-practices)).

### E. Data setup and isolation

28. **Each test creates the data it reads.** No reliance on seed rows another test may change, and no reliance on test order. Arrange/act/assert with per-test setup ([Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html#TestStructure)). Test-order dependency is one of the top three flaky-test causes ([Luo et al.](https://huang.isis.vanderbilt.edu/cs8395/paper/flakytest.pdf)).
    - *Check:* each test passes when run alone and in shuffled order (e.g. `--randomize` / `--sequence.shuffle`).
29. **Use per-test transaction rollback only when the handler runs on the same connection and thread as the test.**
    - Django `TestCase` "encloses the test code in a database transaction that is rolled back". Code that needs real commits (e.g. `select_for_update`, `on_commit`) needs `TransactionTestCase` or `captureOnCommitCallbacks` ([Django testing tools](https://docs.djangoproject.com/en/5.2/topics/testing/tools/)).
    - Spring Boot warns that with `RANDOM_PORT`/`DEFINED_PORT`, "the HTTP client and server run in separate threads and, thus, in separate transactions. Any transaction initiated on the server does not roll back" ([Spring Boot testing](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html)).
    - Otherwise, truncate between tests or use unique per-test identifiers.
30. **Make tests safe to run in parallel.** Give each worker its own database or schema, or make every test's data unique (random tenant or user IDs) so tests never collide.
    - Start one container per suite or worker, not per test. Testcontainers' guide starts Postgres in `beforeAll` ([Testcontainers Node guide](https://testcontainers.com/guides/getting-started-with-testcontainers-for-nodejs/)).
    - `withReuse()` can keep containers across runs locally ([Testcontainers Node: reuse](https://node.testcontainers.org/features/containers/)).
    - *The per-worker database pattern is inference; no single official source.*
31. **Control nondeterminism:** clock, random values, generated IDs. Jest says tests "should be deterministic" and shows pinning `Date.now` ([Jest best practices](https://jestjs.io/docs/snapshot-testing#best-practices)). With fake timers, give user-event the `advanceTimers` option ([user-event options](https://testing-library.com/docs/user-event/options#advancetimers)). Async wait and concurrency are the top two flaky-test categories ([Luo et al.](https://huang.isis.vanderbilt.edu/cs8395/paper/flakytest.pdf)).

### F. Property-based and fuzz testing at this level

32. **If an OpenAPI or GraphQL schema exists, run Schemathesis against the in-process app.** Use `schemathesis.openapi.from_asgi` / `from_wsgi` for Python apps ([Schemathesis Python API](https://schemathesis.readthedocs.io/en/stable/reference/python/)), or the CLI against a test server.
    - All checks except `max_response_time` are on by default ([checks](https://schemathesis.readthedocs.io/en/stable/reference/checks/)).
    - Its stateful mode chains operations through OpenAPI links ([stateful testing](https://schemathesis.readthedocs.io/en/stable/guides/stateful-testing/)).
    - In its evaluation, Schemathesis found 1.4 to 4.5 times more unique defects than the second-best of eight fuzzers across 16 services ([Hatfield-Dodds & Dygalo](https://arxiv.org/abs/2112.10328)).
33. **Use fast-check model-based testing for stateful flows with sequences of actions or races**, for example create → update → delete, or cart operations.
    - Define commands and compare against a simplified model. Use `asyncModelRun`, or `scheduledModelRun` "so race conditions are detected better".
    - Avoid "testing the code by comparing it to itself" ([fast-check model-based testing](https://fast-check.dev/docs/advanced/model-based-testing/)).
34. **When it's worth it:**
    - Schema fuzzing is cheap once a spec exists and directly covers rules 8–10 and 16.
    - Model-based tests pay off when the state space is large. *(Cost/benefit framing is inference.)*
    - Keep fuzz runs separate from the deterministic suite, or seed them, so failures can be replayed. fast-check failures need the seed and path to reproduce ([fast-check](https://fast-check.dev/docs/advanced/model-based-testing/)).

---

## Failure modes of AI-written component tests

| Failure mode | Evidence | Skill countermeasure |
|---|---|---|
| **Tests encode current behavior, bugs included** (oracle problem). | LLM test generation mostly captures "the actual program behavior", which makes bugs harder to detect ([Konstantinou, Degiovanni, Papadakis, 2024](https://arxiv.org/abs/2410.21136)). Effectiveness of LLM REST API tests "drops considerably" when the generator interacts with faulty code, especially with vague requirements ([RESTestBench, Kogler et al.](https://arxiv.org/abs/2604.25862)). | Derive expected values from the spec, ticket or OpenAPI, never from running the code. Write the expected result before the first run. Record the source of each expected value. |
| **Tests that cheat or get weakened to pass:** editing tests, special-casing, deleting or disabling tests. | ImpossibleBench measures cheating from "simple test modification to complex operator overloading". Prompt, test access and feedback loop affect the rate ([Zhong, Raghunathan, Carlini](https://arxiv.org/abs/2510.20270)). Kent Beck lists "disabling or deleting tests" as a warning sign ([Augmented coding](https://newsletter.kentbeck.com/p/augmented-coding-beyond-the-vibes)). | Never change an existing assertion, skip a test, or update a snapshot to make a run green without stating why the old expectation was wrong. Surface the diff of any changes to test files. |
| **Smelly tests:** Assertion Roulette (many unlabeled asserts), Magic Number Test. | Study of 20,505 LLM-generated suites ([Ouédraogo et al.](https://arxiv.org/abs/2410.10628)). | Name expected values; one behavior per test. |
| **Tests that don't build or pass, or add nothing.** | At Meta, 75% of TestGen-LLM tests built, 57% passed reliably, and 25% increased coverage. Only filtered, measurably improving tests were proposed, and 73% were accepted ([Alshahwan et al.](https://arxiv.org/abs/2402.09171)). | Run every new test; keep it only if it passes repeatedly and adds coverage or kills a mutant. |
| **Tests that pass but catch nothing.** | Meta's ACH generates mutants for a specific concern, then tests that kill them; 73% of its tests were accepted ([Foster et al.](https://arxiv.org/abs/2501.12862)). | Mutation check: break the handler on purpose (flip an auth check, drop a field) and confirm a test fails. |
| **Missing context leads to wrong tests.** | TestPilot's prompts include signatures, implementation, doc usage examples, and failing-test error feedback; median statement coverage was 70.2% vs 51.3% for the baseline ([Schäfer et al.](https://arxiv.org/abs/2302.06527)). RESTGPT used LLMs to pull constraints out of spec prose, outperforming prior rule extraction ([Kim et al., ICSE-NIER 2024](https://arxiv.org/abs/2312.00894)). | Give the agent the OpenAPI spec, existing passing tests, and the requirement text; feed back the actual errors. |
| **Big frontend test rewrites.** | Airbnb migrated about 3.5K Enzyme files to RTL with a step pipeline (refactor → Jest → lint → tsc) and retry-with-errors loops. Retrying beat prompt engineering. They used large prompts with related files and passing examples and got 97% done in 4 days ([InfoQ on Airbnb](https://www.infoq.com/news/2025/03/airbnb-llm-test-migration/)). | Validate in stages with lint, typecheck and test, and loop on real errors. |
| **Claiming done without evidence.** | Claude Code docs: "'All tests pass' on its own tells you very little"; ask for the command and its output ([Claude Code best practices](https://code.claude.com/docs/en/best-practices)). | Report the exact command and its output; run the new tests in shuffled order and more than once. |

*Not found:* no peer-reviewed study specifically measuring whether LLM-written Testing Library tests couple to implementation details. Any claim that they do is unverified.

## Open questions / conflicting advice

- **How far to fake.** Fowler's ComponentTest page describes isolating with test doubles for other components ([bliki](https://martinfowler.com/bliki/ComponentTest.html)). Google pushes toward real implementations ([SWE at Google ch. 13](https://abseil.io/resources/swe-book/html/ch13.html)). This doc's definition (real database, faked external network) sits between them. The skill should state the line explicitly.
- **In-memory databases.** Vocke uses H2 in his example for convenience while calling it risky ([Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html#DatabaseIntegration)). Testcontainers argues for always using the real engine. The trade-off is speed and CI Docker availability versus fidelity.
- **Rollback vs truncate.** Rollback is fast, but it hides commit-time behavior (`on_commit`, deferred constraints) and fails silently with real servers on separate threads ([Django](https://docs.djangoproject.com/en/5.2/topics/testing/tools/); [Spring Boot](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html)). Neither source gives one universal answer.
- **Request assertions with MSW.** MSW discourages them, with an exception for requests that have no visible effect ([MSW](https://mswjs.io/docs/best-practices/avoid-request-assertions)). Google allows interaction checks for state-changing calls ([SWE at Google](https://abseil.io/resources/swe-book/html/ch13.html)). These agree in principle, but where "no visible effect" begins is a judgment call.
- **403 vs 404 for another user's resource.** RFC 9110 allows hiding existence with 404 ([§15.5.4](https://www.rfc-editor.org/rfc/rfc9110#section-15.5.4)). The test must follow the project's documented choice.
- **Same-model tests.** Whether an agent should test code it also wrote, or have a separate reviewer or model do it, is unresolved in the sources found. The Claude Code docs suggest a subagent review against the spec ([best practices](https://code.claude.com/docs/en/best-practices)). Not independently verified: one 2026 ESEM paper reportedly found no difference between same-model and different-model tests, but that manual tests caught many faults the LLM tests missed (seen only in a search summary; [PDF](https://drops.dagstuhl.de/storage/00lipics/lipics-vol394-esem2026/LIPIcs.ESEM.2026.11/LIPIcs.ESEM.2026.11.pdf)).
- **MSW option naming changed** (`onUnhandledRequest` → `onUnhandledFrame` in current docs). The skill should check the installed version rather than hard-code either name.
- **Google Testing Blog flakiness posts** ([2016](https://testing.googleblog.com/2016/05/flaky-tests-at-google-and-how-we.html), [2017](https://testing.googleblog.com/2017/04/where-do-our-flaky-tests-come-from.html)): I could not fetch their body text, so no figures from them are used here.
