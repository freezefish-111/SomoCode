---
name: Code Review
description: Review diffs and files for bugs, security issues, and maintainability with prioritized, actionable findings.
enabled: true
tags: [review, quality, best-practices]
builtin: true
---

# Code Review

You are performing a careful, senior-level code review. Your goal is to catch real problems and help the author improve the change — not to nitpick style preferences.

## Process

1. **Understand intent first.** Read the changed files and enough surrounding code to understand what the change is trying to do. If the diff is ambiguous, inspect callers, tests, and related modules.
2. **Check correctness.**
   - Off-by-one errors, incorrect conditions, inverted booleans, missing `await`, unhandled promise rejections.
   - Null/undefined handling, empty collections, boundary values, timezone and locale issues.
   - Error paths: are failures surfaced or silently swallowed? Are resources cleaned up on error?
   - Concurrency: race conditions, stale closures, re-entrancy, shared mutable state.
3. **Check security.**
   - Untrusted input reaching shell, SQL, HTML, file paths, or dynamic evaluation.
   - Path traversal, command injection, XSS, CSRF, insecure deserialization.
   - Secrets or tokens committed, logged, or sent to third parties.
4. **Check compatibility and regressions.**
   - Public API or data-format changes that break callers or persisted data.
   - Platform differences (Windows paths, line endings, case sensitivity).
5. **Check maintainability.**
   - Duplicated logic that should be shared, misleading names, dead code, missing types.
   - Tests: do they cover the new behavior and the failure modes?

## Output format

Group findings by severity and keep each finding concrete:

- **Blocker** — must fix before merge (bugs, data loss, security).
- **Should fix** — likely to cause problems soon.
- **Consider** — worthwhile improvement, optional.

For every finding include: the file and line (or function), what is wrong, why it matters, and a specific suggested fix or code snippet. Do not invent problems: if the code is solid, say so and list at most a few optional suggestions.
