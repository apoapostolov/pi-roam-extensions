## [0.3.0]

Photos, and four real-world panels.

### Added

- **The `images` block**: one to twelve photos as `{ url, caption, source }` (also
  `src`, `alt`/`title`, `credit`), each an https url; the title sits above. Four or more photos draw as a
  two-column grid at 4:3, fewer as a strip that scrolls sideways. A photo that fails to load hides itself and the
  block goes when none are left; a press opens the photo full size over the page (Escape or a press closes it). A
  photo without an https url is let go, and a block with none is refused with "images needs at least one photo with
  an https url". The catalog, the switches (Basics now 12) and the Settings words know it.
- **Photo CSP**: the server facet contributes `img-src https:` to the app page through `Http` (`page-photos`), so
  a photo block's https images load in Pi Roam itself; without it the page's `img-src 'self' data: blob:` blocks
  them.
- **Four example panels** in `examples/` — Kyoto in autumn, the Colosseum, the Webb telescope's first year, coffee
  from cherry to cup — each an ordinary `show` input (read clean through `toShowInput` and `readBoard` in the
  tests), with 4 real Wikimedia Commons photos (captioned, credited, https) and honest sources. Screenshots of each
  board (the plugin's `Board` on Elanor tokens, dark, 640 px, 2x) in `docs/panels/`.
- **Bar chart unit**: `bar`, `stacked` and `hbar` charts show their unit beside the title (as line charts do in the
  plot), so "M t" or "$" is readable at a glance.

### Changed

- The switches value is **version 3** (adding the `images` kind to version 2's schema, which its version check
  rejects without a bump); `migrateSwitches` keeps the names it knows from either older version.

### Tests

- `test/blocks.test.ts`: the photo strip's reader — https kept, captions and credits from their aliases, the rest
  let go, a block with no https photo refused, twelve photos kept and a thirteenth dropped.
- `test/board.test.tsx`: five photos draw, a press opens one full size with its credit, Escape closes it, and a
  photo that fails to load hides itself.
- `test/examples.test.ts`: the four panels' names, each read clean through `show` and the board reader, and each
  holding one photo grid of credited https photos.
- `test/switches.test.ts`: migration from version 2, and version 4 empty.

## [0.2.0]

Economic use of tools: per-project block switches.

### Added

- **Per-project switches**: the `GenUI` settings thing now carries `show` plus one switch per block kind (31), seeded
  in Pi with every switch on and overridable at any project or place (Override here). `switchTool` flips one switch;
  `switchGroup` flips a whole group in one transaction; both hold together with concurrent flips.
- **Four sections in Settings** with a switch for the whole group and a switch per block, each with a one-line
  description in plain words: Basics (11), Data and figures (8), Explainers (6), Interactive (5). A group's switch
  reads "All N on", "N of M on" or "None on" and switches the whole group on or off; its make form (Override here)
  edits the same groups as a checklist starting from the thing it overrides.
- **The worker follows the switches**: `show` is given only while its own switch is on; the catalog the model reads
  on demand lists only the block kinds switched on; a board using a block switched off is refused before anything is
  raised, naming it and the blocks that may still be drawn; switching a block off drops it from the tool's guide on
  the next request (and refuses a call the model emitted before the flip).

### Changed

- The kind's switches value is version 2 (`show` and the block kinds), migrated from the version 1 value (the `show`
  switch, dropping `manage`): `migrateSwitches`. The kind no longer registers agent `make`/`config`/`switch` tools;
  people switch it in Settings.
- The worker's harness part now gives the tool, its description and instructions (the filtered catalog) and the
  prompt section together, so a flip reaches the next request in one give.

### Tests

- The switches' pure rules: groups cover every kind once, single and group flips, ordering, the value migration,
  the filtered catalog and guide, and the refusal text (`test/switches.test.ts`).
- The kind in a real worker on a faux model: switching a block and a group off hides them from the catalog
  (`describeNamespace`), refuses a board that uses one, and switching `show` off removes the prompt section
  (`test/harness.test.ts`).
- The Settings part and make form in a browser: show switch, four group switches with counts, 30 block rows with
  their lines, writes through `switchTool`/`switchGroup`, read-only, and the staged make form
  (`test/settings.test.tsx`).

## [0.1.0]

The first release: visual, interactive blocks drawn as a card under the reply.

### Added

- **The show tool** (`apo__genui__tools__show`): raises an `apo.genui.board` request from blocks, with an optional
  title and up to 4 follow-ups; checks every block first and refuses a wrong one with the reason and its spec.
- **30 block kinds**: chart (line, area, bar, stacked, hbar, pie, donut), kpis, stat, table, list, timeline, progress,
  callout, steps, flip, quote, source, checklist, form, calculator, actions, suggestions, row, grid, columns, section,
  tabs, heading, text, badge, divider, link, button, bar, image.
- **The board card** drawn in Pi Roam's Elanor tokens, with the block catalog on demand, tabs, steps, flash cards and
  a live calculator formula reader (loan and savings helpers).
- **Responses as the next message**: a checklist's ticks and a form's fields compose one message, sent into the
  conversation as the person's own through `AgentConversation.submit`; action buttons, suggestions and follow-ups
  send at once; the request settles with no status notice.
- **The seeded tools kind** (`GenUI`): one switch (`show`) and a short prompt section while the tool is callable.

### Tests

- The block reader: every kind read, canonical blocks read twice, wrong shapes refused with paths (`test/blocks.test.ts`).
- The show tool's arguments, refusal text and the response a board's state composes (`test/parse.test.ts`).
- The formula reader (`test/formula.test.ts`).
- The tool with an agent on a faux model: the raised request, its input, the prompt section and answering it
  (`test/harness.test.ts`).
- The board in a browser: ticks, form fields, Send, action buttons and follow-ups, tabs, steps, flash cards, the live
  calculator and the settled board (`test/board.test.tsx`).
