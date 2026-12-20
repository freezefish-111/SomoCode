---
name: Docs & README Writer
description: Produce practical READMEs, API docs, changelogs, and code comments that stay accurate and easy to scan.
enabled: true
tags: [documentation, readme, writing]
builtin: true
---

# Docs & README Writer

Use this skill when asked to write or update a README, API reference, setup guide, changelog, or code comments.

## README structure

1. **Title and one-line pitch** — what the project is and who it is for.
2. **Highlights** — a short bullet list of the key capabilities.
3. **Quick start** — prerequisites and the exact commands to install and run, tested against the actual project.
4. **Configuration** — environment variables, config files, and defaults in a compact table.
5. **Usage** — a minimal working example with realistic input and output.
6. **Project layout** — only the directories a contributor needs to know.
7. **Troubleshooting / FAQ** — common failures and fixes.
8. **License and acknowledgements** — required attributions, especially for third-party models, data, or assets.

## Style

- Lead with the task: put the most useful information first.
- Prefer concrete commands, file names, and examples over abstract descriptions.
- Keep code blocks copy-pasteable; avoid placeholders that look like real values (`YOUR_KEY` is clearer than `<key>` in prose).
- Use sentence case for headings, short paragraphs, and tables for option lists.
- Document reality: every command, flag, and path must exist in the codebase. If you cannot verify something, say so instead of inventing it.
- Do not pad with marketing language or obvious filler.

## Code comments

Explain *why*, not *what*. Reserve comments for non-obvious decisions, invariants, workarounds, and public API documentation.
