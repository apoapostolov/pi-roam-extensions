## [1.1.0]

Hermes-genui 0.6 parity: 37 new block kinds (53 total), 11 new tools, live feeds, boards and a phone layout. Look and
feel stays Pi Roam (tokens only); 1.0.0's blocks, switches, photo blocks and photo search are unchanged.

### Blocks
- Shared envelope: `align` / `text_align` on any block; 31 icons (`icon` on list rows, timeline stops, figure items);
  `info` / `info_title` details (ⓘ peek, Escape closes) on blocks, list rows, timeline stops, checklist items, figures
  and photos.
- Charts: all 21 kinds (adds combo, scatter, waterfall, histogram, range, gauge, bullet, funnel, pareto, radar,
  control, bubble, box, treemap/heatmap), plus stepped lines, tone: change, sort_desc, right axis, labels, caveat and
  point_info chips.
- New kinds: calendar, calendar_add, person, streak, heatmap, flow, layers, tiles, cards, tasks, result, upnext,
  weather, simulate (sliders, formulas, dots or chart, Play/Pause/Restart), widget (expression-checked state and view
  tree), story (2-12 slides, four themes, full-screen Present with arrow keys, Play and shown-one-at-a-time points),
  notes (book / newspaper / magazine looks, marks, paragraphs, rules, figures), motion (race, lines, donut, stack,
  bubbles played frame by frame), drawing (SVG sanitised by cleanSvg to an element/attribute allow-list, no scripts,
  links, styles, handlers or url()), video (YouTube, Vimeo or https file; poster with Play, then the player; CSP
  frame-src/media-src for those hosts only), briefing (Today's top: weather, stocks, waiting items, live boards, machine)
  and include (a saved board placed by id, nested two deep, cycles refused).

### Tools
- check_render_capability, block_guide (compact menu), market_history (Yahoo Finance prices), videos (oEmbed facts),
  recipes + save_recipe (six shipped layouts, recipe checks), boards (saved boards: list/get/save/live/remove; show({ id })
  updates a board in place with versions and state), board_page (a board as one self-contained HTML page),
  prompt_ideas (15 shipped templates + saved prompts store), assistant (waiting items, states, ideas),
  standin_photos (testing aid).
- boards-blocks-text.ts: boardMarkdown() writes every block as Markdown for surfaces that do not draw the card.
- The ✦ prompt ideas button in the composer (a chip under the field, its panel in the composer's upper right
  corner): the 15 templates with their [blanks] insert at the caret; the person's own prompts can be saved.
- dashboard tool: saves a board as a kept live dashboard (updates in place by id) with a self-contained HTML page.
  `dashboard({ today: true, place?, symbols?, range? })` builds and saves the Today page: the briefing
  block over the live feeds and waiting items, then an include of every live board.
- New general setting "Prompt ideas button": a switch (on by default) that shows or hides the ✦ ideas chip and its menu
  in the composer; stored as the `ideas` switch (switches schema v7, tools kind v4).
- Every agent tool has its own switch and a group switch in the GenUI settings (show, the block kinds, and find_photos,
  check_render_capability, block_guide, market_history, videos, recipes, save_recipe, boards, board_page, prompt_ideas,
  assistant, standin_photos grouped as lookups / boards and records); switches value schema version 5, tools kind
  version 2.
- Settings page renamed to GenUI: Unsplash Access Key (needed for Unsplash) and optional Openverse app credentials
  (client ID + secret, kept in Pi's vault, exchanged for a bearer token; Openverse is asked anonymously without them,
  Wikimedia Commons needs no key).

### Stores, feeds and pages
- Board store with versions, live flag and cleaned state; the card restores ticks, fields, sliders and tabs from the
  draft and writes them back.
- Feeds with one cache and stale-while-revalidate: weather (Open-Meteo), stocks (market.ts), system (uptime, memory);
  todayBriefing() gathers them with the assistant's waiting items and live boards.
- Phone layout under 560px: one column, tables and tab strips scroll, peeks open in place, Present fits the screen.

### Polish
- Shared focus rings, quiet hovers, reduced-motion stops, no raw colours anywhere in the sheet; tests for tokens, the
  phone breakpoint and the catalog/settings/messages audit (53 kinds, every kind in exactly one group).

## [1.0.0]

The first stable release: the boards of 0.3.0 — 31 block kinds with photos, the per-project switches and the
example panels — plus the photo search and its settings page.

### Added

- **The `find_photos` tool** (`apo__genui__tools__find_photos`): real photos for an `images` or `image` block,
  offered while a photo block is switched on with `show` (and refused when the switches move under a call). It
  searches Wikimedia Commons and Openverse without any key, and Unsplash when an access key is set; a named place puts
  Wikimedia first, a mood or theme Unsplash, providers are taken in turns and each picture kept once, watermarked
  stock previews left out. Every photo is checked to load — https only, a host resolving to public addresses, at most
  3 redirects, an `image/*` answer (HEAD, one-byte GET when HEAD is refused); a provider's own image host needs no
  check. It answers `{ photos: [{ url, caption, source, licence }], text }` and is marked `replay: "safe"`.
- **The GenUI Photos settings page** (`apo.genui.photos`, a seeded thing in Pi, Settings → GenUI Photos): enter the
  Unsplash Access Key once. It is written into Pi's vault through `Secrets` — the thing's state carries only whether
  a key is set and its last 4 characters as a hint; replacing or removing it clears the old vault value. Owners
  (Admin at Pi) may change it; others read whether a key is set.
- **The server's photo search** (`apo.genui.photo-search`, a remote admitted for a session's worker only): reads the
  key from the vault with `withSecret` per call (never the state), asks the providers under a 6-second budget each
  (a failing provider is skipped) and checks each photo (3 s each). The key row lives in the plugin's `keys` table;
  the `store` local object feeds the settings page and the search.

### Tests

- `test/photos.test.ts`: each provider's answer read (Wikimedia, Openverse, Unsplash), mixing and de-duplication,
  places vs themes, stock previews, trusted hosts and photo lines.
- `test/photos-net.test.ts`: the search against a stand-in fetch — which providers are asked and with what
  headers, load checks dropping non-images, dead links, plain-http hops and private addresses, a failing provider
  costing nothing, the limit holding.
- `test/photos-kind.test.ts`: the seeded thing on a real Pi — the owner saves the key into the vault (hint of its
  last 4 characters), replaces it and removes it; a person who is no owner gets the read only.
- `test/photos-settings.test.tsx`: the settings part in a browser — the state line, a secret input whose Save waits
  for a long-enough key, saving trimmed, the Remove action, and read only without controls.
- `test/find-photos.test.ts`: `find_photos` end to end through the worker, the server remote and a stand-in fetch:
  no Unsplash call without a key, the key used as `Client-ID` once the owner saves one in Settings.
- `test/harness.test.ts`: `find_photos` among the tools and named in the prompt while a photo block is on; gone
  (and unnamed) once both photo blocks are switched off.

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
