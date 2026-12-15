# Weak-assertion scanner: rules

`pr-gate scan --repo <path> --base <sha> --head <sha>` parses the test files changed by a PR (Babel parser, TypeScript + JSX),
and analyses **only the tests the PR added**: a test is "new" when its `it(` / `test(` line is among the lines added between the
merge-base of `<base>`/`<head>` and `<head>`. Tests that were only edited are not re-judged. JSON goes to stdout, a summary to stderr.

Design goal: **precision over recall.** Where the scanner cannot be sure (helpers it cannot see into, unusual structures) it does not flag.

| rule id | flags a new test when... | deliberately NOT flagged |
|---|---|---|
| `no-assertion` | no `expect` / `assert` / `should` / testing-library query / `done` / `expect.assertions` anywhere in the body | tests calling a helper that contains assertions (resolved within the file) or is imported from a test-helper-looking module; `it("x", someFn)` (body not visible) |
| `weak-matcher-only` | **every** assertion is `toBeDefined`, `toBeTruthy`, `toBeFalsy`, `.not.toBeNull`, `.not.toBeUndefined` or `.not.toBe(null/undefined)` | `toBeTruthy/Falsy` on an obviously boolean value (`x.includes(..)`, `a > b`, `isFoo`, `.success`...); any strong assertion in the same test |
| `snapshot-only` | the only assertions are `toMatchSnapshot`, empty `toMatchInlineSnapshot()`, `toMatchFileSnapshot`, `toHaveScreenshot` | **inline snapshots that contain their expected text** (that is a readable `toBe("...")`) |
| `mock-called-only` | the only assertions are `toHaveBeenCalled`, `toHaveBeenCalledTimes`, `toHaveBeenCalledOnce` | `toHaveBeenCalledWith(...)` (checks arguments); `.not.toHaveBeenCalled()` |
| `skipped-test` | `it.skip`, `xit`, `describe.skip`, `xdescribe`, `it.todo`, `test.fixme` declared on an added line | `it.skipIf(cond)`, `it.runIf(cond)`, runtime `test.skip(cond, "why")` |
| `swallowed-error` | a `try` block containing an assertion whose `catch` only logs / is empty / returns | catch blocks that assert, rethrow, call `fail()`, or keep the error in a variable; cleanup `try/catch` with no assertion inside |
| `tautology` | `expect(x).toBe(x)` (identical, side-effect-free expressions), `expect(true).toBe(true)`, `expect(<literal>).toBeTruthy()`, `assert.equal(x, x)`, `assert(true)` | identical *calls* (`next()` twice may differ), negated forms |

Each flag has `file`, `line`, `rule`, one-line `reason`, plus the test's `test` name and `testLine`. The JSON also contains, for every new test,
the assertions seen and how each was classified (`files[].tests[]`), so any decision can be audited.

## Known limits

- Tests are found by call shape (`it`, `test`, `specify` and their `.only/.each/.skip...` forms). Custom wrappers such as `testWithFixture(...)` are invisible.
- A call to an unknown imported function is assumed to possibly assert only if it comes from a path that looks like a test helper (`test-utils`, `helpers`, `fixtures`, ...). Otherwise `no-assertion` can fire on tests that assert inside a non-obvious helper.
- Type-only tests, Playwright/Cypress specs and chai-style `expect(x).to.be.ok` chains are treated as "has an assertion" and never judged for strength.
- Recall is not measured. A weak test mixed with a real assertion is intentionally not reported.
