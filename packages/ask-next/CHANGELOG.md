## [0.2.0]

One Settings page for both tools, carrying Hermes Next Steps' card settings and new settings for the ask card.

### Added

- **The tools kind's Settings page** (the merged `Ask & Next Steps` thing; tools kind version 2): the two tool switches
  (`ask`, `next_steps`, then Agents pick their own tools) and five card settings, each a switch row saving on its own.
  - Next steps: **Recommended options** (on: the Recommended pill and recommended options start picked; off: nothing
    marked or picked) and **Mark risky options** (off: a Risky pill on options the agent marks risky).
  - Ask: **Own answers on choice questions** (on: the Other field under choices; off: choices only, open questions
    still answered in words), **Comments on questions** (on), **Ask to rephrase** (on).
- The settings live in a value per thing (`apo.ask-next.settings`), read by `setSetting`/Read and the five state members
  (`recommended`, `risky`, `askOther`, `askComments`, `askRephrase`); added members keep an existing version 1 thing
  readable (no accepts needed). The card forms take the settings as a prop (`ASK_NEXT_SETTINGS_DEFAULTS` when none is
  given); the registered cards read them with `useAskNextSettings` from the thing in effect at the request's place.
- The old separate plugins' leftover tools things (`apo.ask.tools`, `apo.next-steps.tools`) in Pi are left by the
  earlier plugins; remove them from Pi data when upgrading from them, so the two empty Settings pages don't linger.
- **The tools wait for the person and return the answer** (the bug where a resolved card's pick never reached the
  agent): both request types are `notice: false`. A tool raises its request from its own call (with the invocation
  bound), parks on `RequestSettled.key(request)`, and when the person answers the call wakes and returns
  `{ status: "resolved", text }` — the message the card sent (the formatted prompt, e.g. `Ship it?\n- Push the branch`) —
  or `{ status: "declined" | "closed" | "expired" }` when nobody answered. `ask({})` still answers `{ usage }`.
- **Card look**: no outer border around either card in the transcript, the same `ForumIcon` glyph for ask and next
  steps, no browser-default fieldset frame around the next-steps options, the Other / Something else field as a
  two-line option-shaped frame around a borderless multiline text field, the ask Comment field as a bare underline on
  the same row as Not now / Send answers, a monochrome Rephrase chip moved to the left of that comment (its hint
  dropped), and on the next-steps action row an **Explain options** button on the left (it sends the agent a request
  to explain each option simply — pros, cons, risks — and then offer the same next steps again) with Not now / Send
  right-aligned. Recommended and Risky pills carry a glyph (a star and a warning).

### Tests

- Server (`test/settings.test.ts`): the seeded thing starts with both switches on and the default settings; Edit's
  `setSetting` changes one setting and keeps the rest and the switches; a viewer of Pi reads the settings without
  `setSetting`.
- Page (`test/settings-page.test.tsx`): the one Settings page draws the switches, the next-steps settings and the ask
  settings under their headings, and a toggle is saved across a redraw.
- Forms (`test/ask-form.test.tsx`, `test/steps-form.test.tsx`): settings off hide Other, Comment and Rephrase on choice
  questions (open questions still take words); recommended off starts nothing picked and hides the pill while risky on
  shows it; Explain options sends the explanation request; the pills carry their glyphs.
- Rules (`test/steps.test.ts`): `explainPrompt` names every option with its marks and stays within the answer limit.
- The tools on a real session worker (`test/harness-ask.test.ts`, `test/harness-steps.test.ts` with `test/support.ts`):
  the card is placed, the tool parks, the owner answers, and the call returns `{ status: "resolved", text }` with the
  answer (plus the handoff, `ask({})` usage); the prompt section (`test/guidance.test.ts`) teaches both tools.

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
