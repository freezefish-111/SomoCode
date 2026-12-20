---
name: Explain This Code
description: Explain unfamiliar code clearly with a top-down walkthrough, concrete examples, and key takeaways.
enabled: true
tags: [learning, explanation, onboarding]
builtin: true
---

# Explain This Code

Use this skill when the user asks how something works, wants to understand an unfamiliar codebase, or is onboarding onto a module.

## Approach

1. **Read the real code first.** Inspect the relevant files, entry points, and callers before explaining. Do not describe what a file "probably" does.
2. **Start with the big picture.** In two or three sentences, say what this code is responsible for and where it sits in the larger system.
3. **Walk through the flow.** Follow one realistic request, event, or data item end to end. Reference specific functions and files so the reader can follow along.
4. **Zoom into the non-obvious parts.** Explain the tricky parts that a newcomer would stumble on — clever tricks, implicit invariants, async ordering, build steps.
5. **Give a concrete example.** Use a small input/output or a short command with expected results.
6. **Summarize.** End with a few key takeaways, the files worth reading next, or a mental model diagram in text form if it helps.

## Style

- Reply in the user's language unless they ask otherwise.
- Use plain language first, then precise terminology. Define jargon on first use.
- Do not paste large blocks of code verbatim; quote only the few lines that matter and annotate them.
- If the code contains a bug or surprising design, mention it briefly and clearly, separate from the explanation.
- Keep length proportionate to the question: a focused question deserves a focused answer.
