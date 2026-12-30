# Ask & Next Steps

How the agent asks you: proper questions with choices, your own words, comments and rephrases, handoffs for steps
only you can do, and clickable next steps at the end of a reply. Two tools, two card layouts, one plugin and one
visual language. A port of the Pi **Ask** and **Next Steps** (and Hermes Next Steps) extensions to Pi Roam.

## New in 1.2.3

Beyond questions, next steps, artifacts and the Proceed approval card, the plugin now offers the full interactive asking suite:

- **macOS alerts (1.2.3):** while Pi Roam is unfocused, pending Ask & Next requests show a macOS banner with the transparent **Tilted Bubble** icon and **Glass** sound, with a specific title per request type and the actual question or action as content.
- **Vote** (`vote`): live-tally questions with ordering, quorum, multi-pick ballots and anonymous counts.
- **Secret** (`secret`): masked vault-backed entry; the agent only receives a reference and last-four hint.
- **Consent** (`consent`): exact action previews, impact bullets, risk, once/session/place scopes and typed high-risk confirmation.
- **Target** (`target`): machine, folder, branch and handoff-session pickers.
- **Redline review** (`redline`): block-by-block accept/reject/edit with comments and a verdict.
- **Grill 2.0** (`grill`): adaptive interview with an all-question rail, rounds, pinned recommendations that auto-advance, typed/evidence questions, kept hidden-branch answers, map/search and collapsible sections, J/K navigation, mobile action bar and a human confirmation Review.
- **Preference** (`prefer`): pairwise image/style comparisons with A/B/Tie/Neither and comments.
- **Prioritize** (`prioritize`): rank items, compare pairs, split points or a budget, or set 0–10 weights with live totals, share bars and smart capping that moves others back proportionally.
- **Point at images** (`point`): border-only point, box, lasso or polygon marks in 16 compatible colors matching their comment boxes, with keyboard nudging and optional PNG crops.
- **Proceed** (`proceed`): a tool for one natural next action with a minimal Proceed and Propose alternative button row, used only when there is no decision or branching to make.
- **Artifact darkroom (1.2.2):** clicking an image, or a video thumbnail outside its Play button, opens a 90% viewport detail overlay; Close, Escape or the scrim dismisses it while clicks inside the panel stay open.
- **Corrected AI tool guidance (1.2.1):** the on-demand catalog lists all 13 tools with signatures, return shape and when-to-use rules, with clearer routing between overlapping tools and corrected vote, next-steps, proceed, ask, consent, secret, prefer, point and prioritize descriptions.
- **Typed questions and evidence** on Ask: number, range, date, datetime, time, time window and availability grid questions, plus file attachments uploaded through Files.

All tools have their own switch on the Settings page and guidance paragraph shown while callable.

## Screenshots

![The Ask card: numbered question tabs with Review, choice rows, the Other field as a two-line frame, and Rephrase beside the underlined Comment](docs/screenshot-ask.png)

![The Next steps card: option rows with the star Recommended and warning Risky pills, the Something else field, and Explain options beside Not now and Send](docs/screenshot-next-steps.png)

## macOS alerts

While Pi Roam is unfocused, a new pending Ask & Next request (any card: ask, next steps, artifacts, vote, secret,
consent, target, redline, grill, prefer, prioritize, point or proceed) asks the Mac for a banner with the Ask & Next
icon and the **Glass** system alert sound. The plugin ships a small macOS notifier app for the icon, and falls back to
`osascript` if it cannot run; in both cases the words are passed as arguments. Only an owner's page requests alerts;
each request is told once per page, reloads tell still-waiting requests again, and nothing alerts while the page has
focus.

## What it adds

- **The `ask` tool** (`apo__ask_next__tools__ask`, behind code mode): takes one to ten `prompts`, each `{ title,
  body?, multiple?, choices?: [{ label, description? }] }`. A question with no choices is answered in your own words;
  `multiple: true` lets several choices be picked. `ask({})` answers the usage text. With `handoff: true` it opens a
  handoff for a manual step (sign-in, authorisation, hardware, another step only you can do), with the prompts as its
  steps. The call waits for the person and returns `{ status: "resolved", text }` — the answers as the message they
  sent — or `{ status: "declined" | "closed" | "expired" }` when nobody answered.
- **The questions card** (`apo.ask-next.prompts`, a session request): one tab per question and a **Review** tab.
  Each question shows its title and body, its choices (a check when picked) or a free-text box, an **Other…** option
  as a two-line option-shaped frame around a borderless multiline field, and a monochrome **Rephrase** chip on the
  action row (left of the comment) that asks the agent to put a choice question another way. The **Comment** field is
  a bare underline on the same row as **Not now** and **Send answers**, saving a row. Review lists every answer and
  **Send answers** sends one message with one line per question (`Question: answer`, then `  Comment: …` when you left
  one). An unanswered question is said and jumped to. The handoff card shows the steps, a note box, **Mark done** and
  **Unable to complete**.
- **The `next_steps` tool** (`apo__ask_next__tools__next_steps`, behind code mode): at a choice point or when a reply
  would end with "say the word and I'll…", it offers 2 to 8 short options with `title`, `multi`, `rec` and `risky`
  (1-based indexes), `subtitles`, display-only `tags`, `alternates` (groups like `"1,3|2"` whose options exclude one
  another) and `other` (a free-text row). It waits for the person's pick and returns `{ status: "resolved", text }`
  with the pick as the message they sent, or the status it ended with when nobody picked.
- **The next-steps card** (`apo.ask-next.options`, a session request): the offered options as selectable rows,
  recommended ones starting picked, a risky option carrying its pill, a subtitle as a dim second line, a tag beside
  the label, alternates greying out while a partner is picked, an optional **Something else…** option as the same
  two-line frame around a borderless multiline field, and Send (Confirm for a single choice). Press `1`–`9` on the
  card to toggle an option and Enter to send. Pills carry a glyph — a star for **Recommended**, a warning for
  **Risky** (soft green and soft amber). The action row has a monochrome **Explain options** button on the left and
  **Not now** / **Send** right-aligned; Explain options sends the agent a request to explain each option in simple,
  low-technical language (pros, cons and risks) and then offer the same next steps again at the end of its reply.
  The options have no outer frame (the fieldset's default border is reset), the card carries the same glyph as the ask
  card, and neither card draws an outer border in the transcript.
- **The `proceed` tool and card** (`apo__ask_next__tools__proceed` / `apo.ask-next.proceed`): when there is exactly
  one natural next action to take and no decision or branching for the person to make — only approval to go ahead —
  the agent calls `proceed({ action, detail? })` with a short action label and optional detail. The card shows that
  action and detail with **Proceed** (check glyph, unfilled) and the quieter **Propose alternative** beside it. Proceed
  resolves the tool with approval to carry out only that action and bring back the result; Propose alternative tells
  the agent not to carry it out and to propose one different solution for approval again. The card settles to
  **Approved** or **Alternative proposed**. The agent is guided to use `next_steps` for two or more options, `ask` for
  decisions or missing information, and `artifacts` for a file choice — no reply-text pattern matching is used.
- **The `prioritize` tool and card** (`apo__ask_next__tools__prioritize` / `apo.ask-next.prioritize`): 2–12 items
  `{ id, label, description?, min?, max?, unit? }` with five modes: **rank** (up/down reorder, complete order),
  **pairwise** (A/B/Tie picks over supplied `pairs` or all pairs, win counts and order), **points** (split a total,
  default 100), **budget** (split a total respecting per-item min/max) and **weights** (0–10 per item). The card
  shows live remaining/total and per-item share bars, keeps optional notes, validates bounds and exact totals, and
  sends `{ order, scores, picks, notes }`; the result carries the order, scores, normalized shares and a text
  summary with item labels and units.
- **The `point` tool and card** (`apo__ask_next__tools__point` / `apo.ask-next.point`): an image on the session's
  machine (`path`, PNG/JPEG/WebP/SVG) with mode `point`, `box`, `lasso` or `polygon`, optional `question`,
  `multiple`/`maxMarks` (1–20) and `crop: true`. The card overlays an SVG on the image: click to place a point, drag
  a box or lasso, click corners then finish a polygon; marks carry optional comments, arrow keys nudge a selected
  point (Shift moves faster), and undo/clear controls sit beside the mark list. Crops are drawn on canvas and saved
  as PNG files through Files `attach`; the answer returns normalized 0–1 coordinates, comments, natural pixel
  dimensions and crop paths.
- **The `artifacts` tool and card** (`apo__ask_next__tools__artifacts` / `apo.ask-next.artifacts`, behind code mode):
  at the end of a reply, offers 2 to 6 files as `{ path, title?, description? }` to choose between. `mode: "one"` (the
  default) picks one **Primary** artifact and keeps the rest as **Backups**; `mode: "ranked"` with `max` (2 to 6, default
  3) ranks picks in click order (rank 1 highest), the rest staying as unranked backups. Previews are tiles: images show
  their thumbnail, videos their first frame with a Play pill and duration, text documents a tilted paper sheet with their
  top lines, PDFs a paper sheet with soft ruled lines, ZIP archives the centred archive glyph over their top files
  (name, size, `+N more`), audio the centred waveform with an in-place Play/Pause button, and other files an
  extension card. Every preview has **Download** at its bottom right and images/text documents **Copy** beside it
  (bare glyphs: image to the clipboard, text as text); PDFs, audio and other files open in the File pane, archives
  list all entries inline. Clicking an image, or a video thumbnail outside its Play button, opens the **darkroom**
  overlay at 90% of the viewport with the full image or video controls; Close, Escape or a backdrop click dismisses
  it. The footer names the primary and backups kept, and the settled card shows the answer sent.
- **The answer comes back to the agent as the tool's result**: both requests are `notice: false`, so settling one
  wakes the parked tool call (`RequestSettled`) instead of posting a separate message. The tool returns
  `{ status: "resolved", text }` and `text` is a proper prompt — for next steps the offer's title on its own line,
  then the picked labels (one alone, several as a list) and anything written in the other row, e.g.
  `Ship it?\n- Push the branch\n- Write the release note`; for ask the question lines with answers and comments. The
  card itself shows the settled answer, so the transcript shows what you chose, not "Answered".
- **Tools kind and prompt section**: all asking tools live on one seeded agent-tools thing (`Ask & Next Steps`) with a
  switch per tool (`ask`, `next_steps`, `artifacts`, `vote`, `secret`, `consent`, `target`, `redline`, `grill`,
  `prefer`, `prioritize`, `point`, `proceed`), switched per place or hidden like Pi Roam's own tools. One guidance
  section teaches when to call each — `ask` when the agent can't go on without your input, `next_steps` to end a
  finished reply, `artifacts` for files, `proceed` for one obvious next action with no decision, and focused cards
  for voting, secrets, consent, targets, redlines, interviews, preferences, priorities and image pointing — and each
  paragraph shows only while its tool is callable.
- **One Settings page** for the tools, on that same `Ask & Next Steps` thing: each tool's switch, then settings for
  the next-steps card and the ask card, each a switch row that saves on its own:
  - **Recommended options** (on): show the Recommended pill on options the agent marks recommended and start them
    picked. Off leaves every option unmarked and nothing picked.
  - **Mark risky options** (off): show a Risky pill on options the agent marks risky (ones that could damage files, a
    build or money). Off hides the mark.
  - **Own answers on choice questions** (on): let people answer a question with choices in their own words, under the
    choices. Off makes choice questions pick-from-the-list only (a question with no choices still takes a written
    answer).
  - **Comments on questions** (on): let people add an optional comment to each question.
  - **Ask to rephrase** (on): let people ask the agent to put a choice question another way.
  The cards read these from the thing in effect at their place, so an override sets them per place too. (The Hermes
  classifier, grill interviews, steer mode and written-offer rewrite have no counterpart in Pi Roam and are not
  settings here.)

## Install

Install from npm:

```sh
pi-roam plugin install npm:@apoapostolov/pi-roam-ask-next
```

Or install from a checkout of this repository:

```sh
git clone https://github.com/apoapostolov/pi-roam-extensions.git
pi-roam plugin install ./pi-roam-extensions/packages/ask-next
```

After updating the source, run Apply on the Plugins page (or call `pi__control__plugins__apply({})`).

Requires Pi Roam `^1.12.0` (1.12.0 or newer).

## Setup

Install the extension (see [Install](#install)). Nothing else is needed: the tools
kind is seeded in Pi with every tool switch on and the default settings, and the cards are drawn wherever a session's
transcript is.

To turn a tool off at a place or change what the cards offer there, hide or override the `Ask & Next Steps` tools
thing in its Settings (General → Settings → Ask & Next Steps).

### Prompt templates (optional)

The Pi extension's `/fold` and `/grill` prompt templates can be saved as prompt templates of Pi Roam
(`~/.config/pi/prompts/` or a project's `.pi/prompts/`): see [`docs/prompt-templates.md`](docs/prompt-templates.md).

## What it runs, downloads and connects to

Nothing. It has no network access and runs no programs; its server facet only declares its request types, the tools
kind's switches and settings.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm test` covers the pure rules and session flows of the tools (`test/ask-rules.test.ts`, `test/steps.test.ts`,
`test/artifacts.test.ts`, `test/proceed.test.ts`, and the other tool test files), both base tools with an agent on a
real session worker and a scripted faux model (`test/harness-ask.test.ts`, `test/harness-steps.test.ts`), the prompt
section (`test/guidance.test.ts`) and the settings (`test/settings.test.ts`); `npm run test:page` runs the cards'
component tests, including Proceed and Propose alternative (`test/proceed-form.test.tsx`), in Chrome or Chromium
(`CHROMIUM_BIN` names a browser it does not find by itself).
