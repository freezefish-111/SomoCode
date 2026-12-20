---
name: Safe Refactoring
description: Restructure code in small behavior-preserving steps with verification after each change.
enabled: true
tags: [refactoring, clean-code, architecture]
builtin: true
---

# Safe Refactoring

Use this skill when the user asks to clean up, restructure, modernize, or simplify existing code.

## Principles

1. **Preserve behavior.** Refactoring changes structure, not observable behavior. If a behavior change is also needed, separate it and call it out explicitly.
2. **Work in small steps.** Each step should be understandable on its own and leave the codebase working. Avoid rewriting whole files in one sweep when targeted edits will do.
3. **Read before you change.** Inspect the affected module, its exported surface, and every caller before moving or renaming anything.
4. **Establish a safety net.** If tests exist, run the relevant ones before and after. If they do not, note that and verify by type-checking, building, or calling the affected code paths.

## Common transformations

- **Extract function or component** when a block has a single clear responsibility or is duplicated.
- **Rename** when a name misleads; update all references and keep public contracts stable.
- **Flatten nesting** with early returns and guard clauses.
- **Remove dead code and unused imports** only after confirming there are no dynamic or external references.
- **Consolidate duplication** only when the shared abstraction is genuinely the same concept, not merely similar lines.
- **Split large files** along clear responsibility boundaries without changing module boundaries gratuitously.

## Rules

- Match the project's existing conventions, naming, and file layout.
- Do not introduce new dependencies unless clearly justified and approved.
- Keep diffs focused: do not reformat unrelated code.
- Finish with a short summary of what changed, why, and how you verified it.
