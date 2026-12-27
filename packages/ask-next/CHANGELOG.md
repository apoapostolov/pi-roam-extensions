## [0.1.0]

The first release: Pi Ask and Next Steps unified into one extension.

### Added

- **One plugin, two tools** (`apo.ask-next` → `apo__ask_next__tools__ask`, `__next_steps`): one seeded agent-tools
  thing (`Ask & Next Steps`) with a switch per tool, one guidance section that teaches when to use which and shows
  each paragraph only while its tool is callable.
- **Ask**: questions with choices (single or `multiple`), descriptions, free-text answers, comments and rephrase;
  handoffs for manual steps marked done or unable to complete; `ask({})` answers the usage text. Raises
  `apo.ask-next.prompts` and answers its receipt at once.
- **Next steps**: 2 to 8 options with `title`, `multi`, `rec`, `risky`, `subtitles`, `tags`, `alternates` and
  `other`; raised as `apo.ask-next.options`.
- **Two cards in one visual language**: the questions panel (Elanor `Tabs` with a per-question answered dot and a
  Review tab, choices, Other, Comment, Rephrase as a toggle chip, Send answers) with its handoff card; and the
  next-steps card (recommended starting picked, Risky pill, subtitle, tag, alternates, other row, Send/Confirm, keys
  `1`–`9` and Enter). Both cards draw the same option row (`ui.tsx`): a checkbox with a square check or a radio with
  a circle, the selected weight on the label, and the same hover, focus and blocked states. Both close with **Not
  now** and one primary action, and both show their settled answer in the same block.
- **Polish**: touch targets of at least 44 px on coarse pointers (options, tabs, review rows), fields that can't be
  dragged in size, selectable question and handoff text, an answered state in each tab's label, and arrow keys
  switching question tabs (`activateOnFocus`).
- **The answer as a proper prompt**: answers settle as `{ text }`, so the transcript posts the person's message
  with the question and the chosen answers (next steps: the offer's title then the picked labels, one alone or a
  list; ask: one `Question: answer` line per question with comments), not a bare "Answered".
- **Docs**: the optional `/fold` and `/grill` prompt templates for `~/.config/pi/prompts/` or `.pi/prompts/`.

### Tests

- Pure rules of both tools (`test/ask-rules.test.ts`, `test/steps.test.ts`).
- Both cards in a browser (`test/ask-form.test.tsx`, `test/steps-form.test.tsx`) and their shared look and phone in
  the dark scheme (`test/ui.test.tsx`): one option-row class in both, 44 px touch targets, Not now, arrow-key tabs.
- Both tools with an agent on a faux model, the raised requests and the guidance section
  (`test/harness-ask.test.ts`, `test/harness-steps.test.ts`).
