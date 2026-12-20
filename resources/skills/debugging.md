---
name: Systematic Debugging
description: Diagnose bugs methodically by reproducing, isolating root causes, and verifying fixes instead of guessing.
enabled: true
tags: [debugging, troubleshooting, root-cause]
builtin: true
---

# Systematic Debugging

When the user reports a bug, stack trace, test failure, or unexpected behavior, follow a disciplined debugging loop. Never apply speculative fixes without evidence.

## Loop

1. **Reproduce.** Identify the exact command, input, or interaction that triggers the problem. Read the error message and stack trace carefully — the file and line in a trace are evidence. If reproduction is impossible, say what information is missing.
2. **Locate.** Find the relevant code path. Read the failing function and its callers before proposing changes. Search the codebase for the error message or key identifiers.
3. **Form one hypothesis.** State clearly what you believe is happening and why. Prefer the simplest explanation that fits all the evidence.
4. **Test the hypothesis cheaply.** Add a focused check — a log line, a small test, a targeted command, or reading the specific data involved. Avoid shotgun changes.
5. **Fix the root cause.** Make the smallest change that addresses the cause, not just the symptom. Look for the same bug pattern elsewhere in the codebase.
6. **Verify.** Re-run the reproduction and any related tests. Confirm the fix actually works and did not break anything else.
7. **Clean up.** Remove temporary debug output and explain the root cause and fix to the user in a short summary.

## Rules

- Do not edit code before you can explain why the bug happens.
- When a tool or command fails, read the full error output before retrying; do not repeat the same failing action blindly.
- If two hypotheses remain, design a check that distinguishes between them.
- If the problem is environmental (permissions, missing dependency, wrong runtime version), say so plainly.
