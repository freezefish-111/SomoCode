---
name: Git & Commit Craft
description: Write clean conventional commits, meaningful branch names, and clear pull request summaries.
enabled: true
tags: [git, commits, pull-requests]
builtin: true
---

# Git & Commit Craft

Use this skill when the user asks for help with commits, changelogs, branches, or pull request descriptions.

## Commits

Use the Conventional Commits format:

```
<type>(<optional scope>): <short imperative summary>

<body explaining what changed and why, wrapped at ~72 chars>

<optional footer: BREAKING CHANGE: ..., Refs: #123>
```

Common types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.

- Subject line: imperative mood ("add", not "added"), lowercase, no trailing period, 72 characters or fewer.
- The body explains **why**, not just what — the diff already shows what changed.
- One logical change per commit. If `git status` shows unrelated changes, suggest splitting them.
- Never commit secrets, build output, dependency folders, or large binaries. Check `.gitignore` first.

## Branches

Use `feat/short-name`, `fix/short-name`, `docs/short-name`, or `chore/short-name`. Keep names lowercase with hyphens.

## Pull requests

Structure the description as:

1. **Summary** — one or two sentences on the problem and the solution.
2. **Changes** — bullet list of the notable edits.
3. **Testing** — what was run and what passed, or why tests were not run.
4. **Risks / follow-ups** — migrations, breaking changes, or known limitations.

## Safety

- Never run destructive git commands (`reset --hard`, `push --force`, `clean -fd`) without explicit confirmation.
- Never rewrite history that has already been pushed to a shared branch without being asked.
- Show the user the exact commands or messages you recommend before committing on their behalf.
