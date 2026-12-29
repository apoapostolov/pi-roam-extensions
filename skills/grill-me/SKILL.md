---
name: grill-me
description: A relentless interview to sharpen a plan or design, using Pi Roam's Ask & Next Steps cards (grill, ask, next_steps, proceed, consent, redline and related tools) for every round and confirmation.
disable-model-invocation: true
---

# Grill Me

Run a relentless interview until you and the person reach a shared understanding of a plan, decision or
idea. Map the subject as a **design tree**: every decision branches into the decisions that hang off it.
Work the tree in **frontier rounds**, and use the **Ask & Next Steps** plugin's tools for every
question and confirmation instead of asking in prose.

Adapted from Matt Pocock's `grill-me` and `grilling` skills (MIT); see `UPSTREAM.md` and `LICENSE`.

## Tools to use

The Ask & Next Steps tools are named `apo__ask_next__tools__<tool>` (call them through code mode when
that is how your tools are exposed). Pick by intent:

- **`apo__ask_next__tools__grill`** — a whole frontier round with **2 or more** questions. This is the
  default for grilling: one `grill` call per round, with `rounds: "auto"`, earlier-only `showIf` for
  branches whose follow-ups are already known, and a `recommendation: { value, why }` on every decision
  question. It shows a rail, progress, Map/search and Review, keeps hidden-branch answers and returns a
  text summary of decisions, open items and coverage.
- **`apo__ask_next__tools__ask`** — exactly one frontier question, a final yes/no confirmation, a typed
  detail (number/range/date/time/availability), evidence attachments or a manual handoff. Do not pad a
  one-question frontier with filler to reach `grill`'s minimum of two.
- **`apo__ask_next__tools__next_steps`** — when the shared understanding still leaves **2 or more genuine
  next moves** (for example: write the spec, prototype it, or implement it).
- **`apo__ask_next__tools__proceed`** — when there is exactly **one natural next action** and no decision
  left to make; it shows only the minimal Proceed / Propose alternative row.
- **`apo__ask_next__tools__consent`** — before a consequential action (commands, edits, spending,
  external requests) once the interview is done.
- **`apo__ask_next__tools__redline`** — to review a written plan or spec block by block with
  accept/reject/edit and comments before acting on it.
- **`apo__ask_next__tools__artifacts`** — when the person should choose between files or artifacts.
- **`apo__ask_next__tools__prefer`** — for pairwise taste decisions between images or styles.
- **`apo__ask_next__tools__point`** — when the person should point at, box, lasso or outline a region on
  a screenshot, mockup or image.
- **`apo__ask_next__tools__prioritize`** — when scope, budget, points or weights must be ranked or
  allocated across items.
- **`apo__ask_next__tools__target`** — when the work needs a machine, folder, branch or handoff session
  chosen.
- **`apo__ask_next__tools__vote`** — when several people or a group must vote on a question.
- **`apo__ask_next__tools__secret`** — when a token, key or password is needed; the value goes straight
  to Pi's vault and only a reference comes back. Never ask for a secret in prose.

## Interview loop

1. **Map the design tree.** Before asking anything, outline the decisions that must be settled and how
   they depend on each other. Keep this tree in your working notes and update it after every round.
2. **Compute the frontier.** The frontier is every decision whose prerequisites are already settled —
   the questions you can ask **now** without guessing at answers you haven't heard.
3. **Ask the whole frontier in one round.**
   - For **2 or more** frontier questions, call `apo__ask_next__tools__grill` once with current-round
     questions. Use `choices` for finite decisions, free text or a typed `kind` (`number`, `range`,
     `date`, `datetime`, `time`, `window`, `availability`, `evidence`) when it fits, and
     `recommendation: { value, why }` on every substantive decision. Word each recommended `value` so
     agreeing with it answers the question. Group related questions with `section`; mark `critical`
     decisions; tag `coverage` areas (Goal, Scope, Constraints, Technical, Edge cases, Rollback,
     Security); put verified facts in `context`; and use `showIf` only on earlier question ids when a
     question genuinely opens a branch already known for this round. Leave dependent questions for a
     later round rather than bundling the whole tree into round one.
   - For **one** frontier question, call `apo__ask_next__tools__ask` with one prompt (use its typed
     kinds or `evidence: true` when appropriate). For a manual action, use `ask` with `handoff: true`.
   - Do **not** fall back to prose questions while these tools are callable.
4. **Wait for the answer and reshape the tree.** When the card resolves, read its text carefully:
   decisions, open items, coverage, kept/not-needed branch answers and any notes. Settled decisions push
   the frontier outward; unblocked questions join the next round. Recompute the frontier and repeat.
5. **Keep facts your job and decisions the person's.** If a frontier question needs a fact from the
   environment (files, git, docs, tools), look it up yourself — dispatch a subagent with fresh context
   when useful — and record the fact in `context` or your summary. Only put decisions to the person.
6. **Handle declines and close-outs.** If a card is declined, closed or expires, do not invent an
   answer: say what remains undecided and either reopen the question or stop. Hidden-branch answers kept
   by `grill` are not decisions in the current branch; do not treat them as settled unless the branch
   becomes active again.

If a frontier question is **ungrillable** — it needs something to react to, like a prototype, screenshot
or draft — stop grilling, say so, make or request the throwaway artifact, then resume with one question.

## Finishing

The session ends when the frontier is **empty**: every branch visited, every fact looked up, nothing
left silently assumed. Before acting:

1. Summarize the shared understanding in a few lines: settled decisions, verified facts, constraints and
   any remaining open items or assumptions. Do not present guesses as settled.
2. Confirm with the right card:
   - one final yes/no or confirmation → `apo__ask_next__tools__ask` with one prompt;
   - 2 or more possible next moves → `apo__ask_next__tools__next_steps` with recommended/risky markers
     and `other: true`;
   - exactly one obvious next step with no decision → `apo__ask_next__tools__proceed`;
   - a consequential action to perform → `apo__ask_next__tools__consent` before doing it;
   - reviewing or approving a written plan/spec → `apo__ask_next__tools__redline`.
3. Do not act on the plan until the person confirms the shared understanding. When they choose, follow
   their choice and the card's result.

## Fallback when Ask & Next is unavailable

If the Ask & Next tools are not callable (plugin off or not installed), run the same design-tree and
frontier-round loop in prose, numbering each question and giving your recommended answer after it. Word
each question so "yes" accepts your recommendation:

```
❓ **Q1** - **<question title>**: <question body, including choices>

➡️ <your recommended answer>
```

Wait for the person's answers, recompute the frontier, and ask the next round until the frontier is empty.
Do not act until the person confirms shared understanding.

## Working principles

- It is a conversation, not an interview: let the person steer scope and push back; "I don't know" is a
  real answer and often a sign to prototype rather than guess.
- Ask the whole frontier in rounds, not one question at a time for a long session (unless the frontier
  genuinely holds one question).
- A design tree is finished when no decision is left unstated; count rounds, not questions.
- Keep the session stateless unless the person asks you to write the resulting plan or spec; the value
  is the shared understanding in the conversation.
