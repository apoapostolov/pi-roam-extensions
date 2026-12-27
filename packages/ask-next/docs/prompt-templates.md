# Prompt templates for Ask

The Pi extension shipped two prompt templates, `/fold` and `/grill`. Pi Roam's prompt plugin reads templates from
`~/.config/pi/prompts/` and from a project's `.pi/prompts/`: save either block below as a `.md` file there (for
example `~/.config/pi/prompts/ask-fold.md`) and call it from the composer with `/ask-fold`.

## Fold a reply or a list into review questions

```markdown
---
description: Fold a long report or list into review questions
argument-hint: "[report or instructions]"
---

Fold this material into ask:

$ARGUMENTS

If no material follows the command, use the most recent lengthy report or structured list in the conversation.

Call `apo__ask_next__tools__ask` once with one question per independently decidable item:

- Keep the title short.
- Preserve concrete evidence, consequences, and recommendations in the body.
- Use the source's natural choices. For review findings, default to Fix, Defer, and Reject.
- Group coupled points. Use explanations as context, not standalone decisions.

Present the material only in ask. After the responses, summarise dispositions briefly and act only within existing authorisation.
```

## Grill an idea into an agreed plan

```markdown
---
description: Grill an idea into an agreed plan
argument-hint: "[idea or plan]"
---

Grill this into an agreed plan:

$ARGUMENTS

Investigate first. Find answers yourself where possible; use ask for decisions that need me.

Repeat until I dismiss or answer the questions:

1. Use `apo__ask_next__tools__ask` for the next set of decisions. Research between rounds as needed.
2. After each answer round, save the current plan to `docs/<short-name>.md`.

Keep a usable plan at every stopping point, not a transcript. Include:

- goal
- agreed decisions
- important tradeoffs
- relevant user reasoning
- open questions
- proposed next steps

When the questions are answered:

- give a short summary of what was agreed
- print the plan's file path

You MUST NOT implement without my explicit approval.
```
