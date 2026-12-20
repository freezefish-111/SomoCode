---
name: Test Authoring
description: Design and write focused, reliable tests that cover real behavior and edge cases.
enabled: true
tags: [testing, unit-tests, quality]
builtin: true
---

# Test Authoring

Use this skill when asked to add tests, improve coverage, or verify a bug fix with a regression test.

## Approach

1. **Match the existing test setup.** Find the test runner, file naming conventions, assertion style, and helper utilities already in the repository and follow them. Do not introduce a new framework unless asked.
2. **Test behavior, not implementation.** Exercise public functions, components, or commands through their real inputs and outputs. Avoid asserting on private internals that make refactoring painful.
3. **Choose meaningful cases.**
   - The happy path with realistic data.
   - Boundary values: empty input, zero, one, maximum, unicode, long strings.
   - Invalid input and error handling: does it fail loudly with a useful message?
   - State transitions, ordering, and repeated calls.
   - Regression cases: the exact scenario from the reported bug.
4. **Keep tests deterministic.** No real network calls, no real clocks, no sleeps, no reliance on test execution order, no hardcoded absolute paths. Use temporary directories and clean them up.
5. **Make failures readable.** Follow Arrange–Act–Assert. Use descriptive test names that state the expected behavior. One logical assertion per test where practical.

## Checklist before finishing

- Run the new tests and confirm they pass.
- For a bug fix, confirm the new test fails without the fix when feasible.
- Keep test data small and inline unless a fixture file already exists.
- Report which tests were run and the result.
