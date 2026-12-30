## [1.2.3]

macOS notifications for every Ask & Next request, with the Tilted Bubble icon, specific titles and Glass sound.

### Added

- **macOS alerts**: while Pi Roam is unfocused, every pending Ask & Next request (ask, next steps, artifacts, vote, secret, consent, target, redline, grill, prefer, prioritize, point and proceed) shows a macOS banner with the **Tilted Bubble** icon and **Glass** sound. Owner page only, quiet while the page has focus, each request told once per page, with retries when an Inbox read or banner fails.
- **Specific notification titles and content**: each request type has its own title (Question for you, Approval needed, Choose a next step, Vote requested, Secret requested, and so on) and shows the actual question, action, title or request detail as its content.
- **Bundled macOS notifier**: ships a universal arm64/x86_64 notifier app (`mac-notifier/AskNextNotifier.app`) that carries the transparent Ask & Next icon; falls back to `osascript` when the helper cannot run. Words still travel as arguments, never inside a script or shell.

### Tests

- 78 server/pure and 52 page/component tests pass; alert tests cover all 13 request types, titles and content, paging, dedupe, argument escaping and the bundled notifier's sender, icon and Glass sound arguments.

## [1.2.2]

A darkroom detail view for image and video artifacts.

### Added

- **Artifact darkroom overlay**: in the artifact choice card, clicking an image — or a video thumbnail outside its Play button — opens a 90% viewport overlay with the full image or a video player with controls. Close, Escape, or clicking the scrim dismisses it; clicks on the panel, image or video stay open. The Play button keeps inline playback, opening detail does not change the artifact pick, and the overlay uses semantic tokens with en/de labels.

### Tests

- Artifact card browser tests: image opens the 90% overlay and closes by Close, Escape and backdrop; clicking the panel/media does not close it; video opens from the thumbnail outside Play while Play keeps inline playback; selection still works from the tile body.

## [1.2.1]

Corrected the tool guidance and usage so the AI knows what every Ask & Next tool does and when to use it.

### Fixed

- Rewrote the on-demand `api("apo__ask_next__tools")` catalog so all 13 tools (`ask`, `next_steps`, `artifacts`, `vote`, `secret`, `consent`, `target`, `redline`, `grill`, `prefer`, `prioritize`, `point`, `proceed`) appear with their signatures, return shape and when-to-use rules. Fixed a stray statement that dropped the prioritize/point sentence and added the missing tools.
- Corrected stale tool descriptions and usage texts: `vote` keeps options in original order with live counts and bars (no reordering); `next_steps` is for 2+ next-step choices, `proceed` for exactly one natural next action with no decision, and `ask` for decisions or missing information. Added routing between `artifacts`/`prefer`/`point`, `prioritize`/`next_steps`/`prefer`, `grill`/`ask`, `redline`/`ask`/`proceed`, `consent`/`proceed`, and `target` versus prose questions.
- Fixed stale usage texts: `ask` and `artifacts` now describe the waiting result instead of an immediate receipt; `grill` usage matches its text result; clarify that `{}` returns usage where offered and `next_steps` requires `options`.
- Added guidance tests covering all 13 tool names and descriptions, usage in instructions, routing rules between overlapping tools, and callable-only prompt paragraphs.

### Tests

- 70 server/pure and 50 page/component tests pass.

## [1.2.0]

Grill 2.0, Prioritize allocations, image pointing and a minimal tool-driven Proceed row, plus polish across the asking cards.

### Added

- **Grill 2.0** (`apo__ask_next__tools__grill` / `apo.ask-next.grill`): 2–100 question adaptive plan interview with a clickable all-question rail grouped by section, segmented progress, amber missing marks, always-available Back/Next, typed answers (number/range/date/datetime/time/window/availability/evidence), `showIf` conditions (`id/equals`, `all`, `any`), frontier rounds (`rounds: "auto"` + explicit `round`), recommendations with pinned top-right **Use recommendation** (auto-advances after a short beat) and dim `why`, coverage/critical/probe tags, facts context, Map search and filters with collapsible resolved sections, kept hidden-branch answers, Not sure/Ask later, J/K keyboard navigation, sticky mobile action bar, Review with coverage and human confirmation choices, and structured synthesis (decisions/open items/hidden kept/rounds); `GrillRequest` version 2.
- **Prioritize** (`apo__ask_next__tools__prioritize` / `apo.ask-next.prioritize`): 2–12 items with modes **rank** (accessible up/down reorder), **pairwise** (A/B/Tie tournament over supplied or all pairs, win counts and order), **points** (split a total, default 100), **budget** (split a total with per-item min/max and units) and **weights** (0–10 per item); live remaining total and share bars, optional notes, smart capping that redistributes other items proportionally when the total is reached while respecting min/max, clickable Send with inline missing/over/range feedback, strict validation, and a result with order, scores, normalized shares and text summary.
- **Point at images** (`apo__ask_next__tools__point` / `apo.ask-next.point`): image or screenshot via Files with **point**, **box**, **lasso** and **polygon** overlays, multiple marks up to `maxMarks`, per-mark comments, arrow-key nudging, undo/clear, natural pixel dimensions, normalized 0–1 coordinates, transparent border-only marks with up to 16 compatible semantic colors matching each mark's comment box, and optional PNG crops saved through Files `attach` (capped at 2048 px).
- **Proceed tool** (`apo__ask_next__tools__proceed` / `apo.ask-next.proceed`): replaces reply-text detection with a tool the agent calls only when there is one natural next action and no decision or branching to make. Takes `{ action, detail? }`, renders only the minimal **Proceed** and **Propose alternative** button row, returns approval to carry out only that action or an alternative request asking for one different solution, and settles to Approved / Alternative proposed. Adds the `proceed` tool switch; the tools kind is version 7 and the switches value version 5.

### Changed

- **Vote:** options stay in their original order; live counts and ratio bars update in place; the current selection appears in the preview before sending; a visible bottom ratio bar marks each option; scroll anchoring is disabled.
- **Consent:** **Allow** remains clickable; the typed phrase is validated on click and again server-side, with visible phrase status guidance.
- **Target:** choosing a session makes a complete session-only handoff target and hides/clears machine, folder and branch; the current session is always listed; machine falls back to This device; folders can be typed or picked; branches default to the first suggestion; the target button stays clickable and explains missing parts.
- **Ask:** added **Next** for navigation without answering; Send marks missing questions amber and jumps to the first missing; **Not now** sits before **Next**.
- **Cards:** removed the outer request-card border from every asking card including settled states; Grill locked padlocks bleed outside their rail square, critical pills are red, and the Map scrolls vertically only.

### Tests

- 67 server/pure and 50 page/component tests cover the new tools, smart allocation, colored point marks, proceed tool and flow, migrations and card interactions.

## [1.1.0]

The interactive asking suite: vote, secret, consent, target/handoff picker, redline review, grill interview, pairwise preference, typed questions and evidence answers.

### Added

- **Vote** (`apo__ask_next__tools__vote` / `apo.ask-next.vote`): 2–12 choices with optional multiple picks, fixed voters, quorum and optional voter names; live counts and ordering (most votes first, ties in original order); changeable ballot while open; 15-minute lifetime; card shows bars, counts, percentages, rank, quorum, countdown and final tally.
- **Secret** (`apo__ask_next__tools__secret` / `apo.ask-next.secret`): masked card whose value is posted directly to the server route and stored via Pi's `Secrets` vault; holder thing carries metadata only and the server keeps the opaque token table; agent receives only a reference and last-four hint; replacement requires `replace: true`; no draft persistence; server-only `AskNextSecrets` lookup/read API.
- **Consent** (`apo__ask_next__tools__consent` / `apo.ask-next.consent`): exact action preview (command/edit/http/other), 1–8 impact lines, low/medium/high risk, offered scopes once/session/place (place only when explicitly requested, 24h), typed confirmation phrase for high-risk allows, optional denial reason; canonical SHA-256 action key; server-stored session/place grants with check/consume/list/revoke and decision route.
- **Target** (`apo__ask_next__tools__target` / `apo.ask-next.target`): pick machine, folder, branch and/or handoff session; reachable machines, inline Files FolderPicker, branch suggestions + text, searchable project session picker; returns the chosen target text without sending a handoff automatically.
- **Redline review** (`apo__ask_next__tools__redline` / `apo.ask-next.redline`): markdown sections or unified diff hunks reviewed block by block with accept/reject/edit, optional comments, inferred or overridden verdict (approve/request changes), all-blocks-required validation, reconstructed content and summary.
- **Grill** (`apo__ask_next__tools__grill` / `apo.ask-next.grill`): 2–25 question adaptive interview with choices or free text, optional recommended choice pill, earlier-only `showIf` conditions, one question at a time with Back/Next, Skip/Ask later, Not sure, Review and summary.
- **Prefer** (`apo__ask_next__tools__prefer` / `apo.ask-next.prefer`): 1–12 image or style pairs compared one at a time with A/B/Tie/Neither (keys 1–4), optional comments, image previews via Files, and a preference profile with tally.
- **Typed ask questions**: `kind` on ask prompts for number, range (min/max/step/unit), date, datetime, time, time window and availability grid; `AskRequest` versioned with migrations. **Evidence answers**: `evidence: true` prompts accept picked/dropped/pasted files uploaded through Files `attach`, returning paths and an `Evidence:` summary in the answer; `AskAnswer` carries the evidence array (`AskRequest` version 3).
- **Settings, guidance and tests** for all new switches (`vote`, `secret`, `consent`, `target`, `redline`, `grill`, `prefer`), tool card labels, en/de messages, and the full suite of pure, harness, component and page tests.

## [1.0.2]

The artifact choice tool and its card: pick between 2 to 6 documents, images, videos or files.

### Added

- **The `artifacts` tool** (`apo__ask_next__tools__artifacts`, behind code mode): offers 2 to 6 artifacts as `{ path,
  title?, description? }` (full paths on the session's machine) under a reply. `mode: "one"` (the default) asks for one
  primary artifact and keeps the rest as backups; `mode: "ranked"` with `max` (2 to 6, default 3) ranks picks in click
  order — rank 1 is the primary, lower ranks follow, the rest stay as unranked backups. It waits for the person and
  returns `{ status: "resolved", text }` naming the primary and every backup kept, or the status it ended with.
- **The artifact card** (`apo.ask-next.artifacts`, a session request): 2 to 6 preview tiles in a responsive grid under
  the reply, with no outer card border like Ask and Next steps. Each preview shows the file's kind:
  - **Images** as their real thumbnail; **videos** by their first frame with a centred Play pill and duration (the
    inline viewer plays them); **text documents** as a tilted paper sheet carrying their top lines; **PDFs** as the
    paper sheet with title and soft ruled lines; **ZIP archives** with the centred archive glyph and the top files
    listed (name and size, `+N more`); **audio** with the centred waveform and a Play/Pause button that plays it in
    place; **other files** as an extension card. PDFs, audio and other files open in the File pane; archives list all
    entries inline.
  - Every preview carries **Download** (a signed one-use download) and, for images and text documents, **Copy**
    beside it (image to the clipboard, text document's text), as bare glyphs over the preview's bottom-right corner.
  - Picking marks the chosen tile **Primary** (or its **Rank** in ranked mode) and the rest **Backup**; the footer
    names the primary and the backups kept, and the settled card shows the answer sent. `1`–`6` pick a tile and Enter
    sends.
- **The `artifacts` switch** (on by default) under **Tools** on the Ask & Next Steps Settings page; the tools kind is
  version 4 and its switches value version 2 (older things keep their switches, the new switch starts on).

### Tests

- The artifact rules (`test/artifacts.test.ts`): preview kinds and flavours, path/mode/max checks, one and ranked
  picks, answer texts, text excerpts, byte labels and ZIP central-directory parsing.
- The artifact card in a browser (`test/artifacts-form.test.tsx`): Download on every preview, Copy only on images and
  text documents, centred action glyphs, one primary with backups, ranked picks up to max and their answers.
- `test/settings.test.ts`, `test/settings-page.test.tsx` and `test/guidance.test.ts` cover the `artifacts` switch and
  prompt guidance.

## [1.0.1]

The Proceed buttons under a finished reply.

### Added

- **Proceed and Propose alternative**: a finished reply that offers one action in words
  ("say the word and I'll…") gets two unfilled, rounded buttons under it — **Proceed** (with a check glyph) and the
  quieter, monochrome, smaller **Propose alternative** — detected by the ported `oneActionProposal` rule (English, Portuguese and German
  invitations; menus, lists, code and two-action paragraphs are left alone). Proceed sends the approval into the
  session's main conversation as the agent's task — "The person approved the proposal below and asked you to go ahead.
  Carry out only this action and bring back the result." followed by the proposal paragraph — and shows a disabled
  **Approved** state. Propose alternative sends the request for a different solution to the same problem — "The person
  did not accept the proposal below and asked for a different solution to the same problem. Do not carry out that
  proposal. Propose one different solution and end your reply with exactly one next action offered in words, so the
  person can approve it." followed by the proposal paragraph — and shows a disabled **Alternative proposed** state. The
  choice is remembered per answer in this browser, and the Reply's foot keeps its built-in Copy, Quote and time row
  below it.
- **The `proceed` setting** (on by default): **Proceed button** in the Next steps group of the single Settings page,
  saving through the new `setProceed` method (tools kind version 3; the settings value moves to version 2, a version 1
  value reads with its default).

### Tests

- Proceed detector corpus and both prompts (`test/proceed.test.ts`).
- The Proceed and Propose alternative buttons in a browser (`test/answer-foot.test.tsx`) and full pages with a real
  session: the proposal reply shows both buttons, Proceed approves it and Propose alternative asks for a different
  solution, and the agent's next answer arrives (`test/proceed-page.test.ts`).
- The Settings tests cover `proceed`'s default, `setProceed` and its row.

## [1.0.0]

The first release: Pi Ask and Next Steps unified into one extension.

### Added

- **One plugin, two tools** (`apo.ask-next` → `apo__ask_next__tools__ask`, `__next_steps`): one seeded agent-tools
  thing (`Ask & Next Steps`) with a switch per tool, one guidance section that teaches when to use which and shows
  each paragraph only while its tool is callable.
- **The `ask` tool** (`apo__ask_next__tools__ask`): one to ten prompts with choices (single or `multiple`),
  descriptions, free-text answers, comments and rephrase; handoffs for manual steps marked done or unable to
  complete; `ask({})` answers the usage text. The call raises `apo.ask-next.prompts`, **waits for the person and
  returns `{ status: "resolved", text }`** — the answers as the message the card sent — or
  `{ status: "declined" | "closed" | "expired" }` when nobody answered.
- **The `next_steps` tool** (`apo__ask_next__tools__next_steps`): 2 to 8 options with `title`, `multi`, `rec`,
  `risky`, `subtitles`, display-only `tags`, `alternates` and `other`; raises `apo.ask-next.options`, waits for the
  person's pick and returns it as `{ status: "resolved", text }` (or the status it ended with).
  Both requests are `notice: false`: the tool parks its call on `RequestSettled` (bound to its own invocation) and
  the settlement wakes it with the outcome, so the agent always gets the pick as its tool result.
- **The questions card**: Elanor `Tabs` with one tab per question (an answered dot, an answered state in the tab's
  label) and a **Review** tab; choice rows as checkboxes (square check) or radios (circle); the **Other…** option
  as a two-line option-shaped frame around a borderless multiline field (or a soft bordered multiline field for an
  open question); a monochrome **Rephrase** chip on the action row left of the **Comment** field, which is a bare
  underline sharing the row with **Not now** and **Send answers**; arrow keys switch tabs (`activateOnFocus`). The
  handoff card shows the steps, a note box, **Mark done** and **Unable to complete**. Review lists every answer and
  Send answers sends one message with one line per question (`Question: answer`, then `  Comment: …` when one was
  left); an unanswered question is said and jumped to.
- **The next-steps card**: the options as selectable rows (same option row as the ask card, one or several),
  recommended ones starting picked, subtitles, display-only tags, alternates blocking one another, an optional
  **Something else…** row (the same two-line frame around a borderless multiline field), keys `1`–`9` to toggle and
  Enter to send, Send/Confirm. **Recommended** and **Risky** pills are soft green / soft amber and carry glyphs (a
  star and a warning triangle). **Not now** and **Send** are right-aligned; an **Explain options** button on the
  left sends the agent a request to explain every option in simple, low-technical language (pros, cons and risks)
  and then offer the same next steps again at the end of its reply. The options have no browser-default fieldset
  frame, the card shares the ask card's `ForumIcon` glyph, and neither card draws an outer border in the transcript.
- **The answer as a proper prompt**: answers are `{ text }` formed from the question and chosen answers (next steps:
  the offer's title then the picked labels, one alone or a list; ask: one `Question: answer` line per question with
  comments), so the card shows what was chosen and the agent receives it as the tool's result, not "Answered".
- **One Settings page** (the merged `Ask & Next Steps` thing; tools kind version 2): the two tool switches (`ask`,
  `next_steps`, then Agents pick their own tools) and five card settings, each a switch row saving on its own.
  - Next steps: **Recommended options** (on: the Recommended pill and recommended options start picked; off:
    nothing marked or picked) and **Mark risky options** (off: a Risky pill on options the agent marks risky).
  - Ask: **Own answers on choice questions** (on: the Other field under choices; off: choices only, open questions
    still answered in words), **Comments on questions** (on), **Ask to rephrase** (on).
  The settings live in a value per thing (`apo.ask-next.settings`), read by `setSetting`/Read and the five state
  members (`recommended`, `risky`, `askOther`, `askComments`, `askRephrase`); added members keep an existing
  version 1 thing readable (no accepts needed). The cards read them from the thing in effect at the request's place,
  so an override sets them per place too.
- **Polish**: touch targets of at least 44 px on coarse pointers (options, tabs, review rows, the Other row), fields
  that can't be dragged in size, selectable question/handoff/settled text, and shared hover, focus and blocked
  states across both cards.
- **Docs**: the optional `/fold` and `/grill` prompt templates for `~/.config/pi/prompts/` or `.pi/prompts/`, and
  screenshots of both cards.

### Tests

- Pure rules of both tools (`test/ask-rules.test.ts`, `test/steps.test.ts`), including the Explain options prompt.
- Both cards in a browser (`test/ask-form.test.tsx`, `test/steps-form.test.tsx`) and their shared look and phone in
  the dark scheme (`test/ui.test.tsx`): one option-row class in both, 44 px touch targets, no fieldset frame, Not
  now, arrow-key tabs, the pill glyphs and Explain options.
- Both tools on a real session worker with a scripted faux model and the guidance section (`test/harness-ask.test.ts`,
  `test/harness-steps.test.ts`, `test/guidance.test.ts`): the card is placed, the tool parks, the owner answers, and
  the call returns the answer text.
- The tools kind's Settings page and server (`test/settings.test.ts`, `test/settings-page.test.tsx`).
