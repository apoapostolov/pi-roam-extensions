## [1.4.1]

### Fixed

- The unread badge on the rail's Routines row is centered on the column of the rail's trailing glyphs (the chevrons and
  footer icons) instead of sitting flush with the row's end — a couple of pixels further left — and stays vertically
  centered in the row.

## [1.4.0]

### Added

- **Unread badge on the rail's Routines row**: a red numbered circle (iOS-style) at the right of the Routines label in the
  coding app's sidebar counts the runs that said something since the Routines page was last opened — runs that posted,
  woke the agent or failed (a quiet run never counts); over 99 reads "99+". Opening the Routines page marks them read
  and the badge goes, and a run that arrives while the page is open is seen at once. The row's accessible name says
  "Routines, N unread runs".
- The routines store keeps a `seen` watermark table (store version 3): the first live start after the update seeds it
  at now, so runs from before the badge existed count as read; a new `unread` remote (version 1, owners only) serves
  the count to the rail and marks it read.

## [1.3.2]

### Fixed

- The wide table's first row starts right at the hairline under the column titles: the gap the first group left above its first row is gone, so the row's own fill meets the hairline.

## [1.3.1]

### Changed

- The run cards in the opened routine use Pi Roam's own grey list-row style (ghost neutral fill, small radius, no border, ghost fill on hover and press, the standard focus halo) instead of a bordered card of their own; status dot and word, date, cost and the post link stay as they are.

## [1.3.0]

### Added

- **Recent runs as cards in the opened routine**: each run is a card with a coloured dot and its status word (Posted
  green, Woke the agent blue, Failed red, Nothing new grey), the date and time of the run and its cost; a posted run's
  whole card is a link (chevron at the end) to the message it wrote in the chat, other runs are plain cards. The
  Recent runs section is always shown, with "No runs in the last N h" when the window has none, and lists every run of
  the window from the settings (not three).
- **Opened routine card**: the opened routine is one card with Markdown-rendered prompt and suggestion reason, code
  blocks for script and memory, and Delete at its foot.
- **Bigger section headings**: Recent runs, Tells the agent, Script, Remembers and Why it was suggested are h4 headings
  at the secondary UI size (14 px, emphasis, primary ink) instead of 12 px muted labels.

### Changed

- The run's text preview is removed for now: the cards carry status, date and cost, and a click opens the post.
- Closed rows carry only their line (glyph, name and chat, schedule, next run, actions, toggle); everything else is in
  the opened card.

## [1.2.0]

### Added

- **Posted runs open their post**: a run that posted records the message it wrote (the chat's conversation key and the
  entry id), and its item in the runs line under the routine is a link with a chevron that opens that message in the
  chat (the coding app's `~c/<conversation>/~entry/<n>`), closing the routines page. Failed, quiet and wake runs stay
  plain text.

### Changed

- The runs line's items are links only when they opened a post: underlined on hover (the chevron takes the primary
  icon colour then) with a focus ring; other items read the same quiet way as before.
- The plugin's contracts moved to version 2 (`own`, `page`, `runner` remotes and the local store), as runs gained the
  optional `conversation` and `entry` fields; stored rows keep their version 1 table, older runs show as before.

## [1.1.0]

### Added

- **A line of the last runs under each routine**: the runs of the last hours are listed below the row (word, time
  and text, newest first, or "No runs in the last N h"; a suggestion shows why it was offered). The table's "Last run"
  column is gone — the runs no longer sit on the row.
- **Runs window setting**: a seeded configuration thing (`apo.routines.settings`, "Routines") with its own Settings
  page and **Runs shown (hours)**: a whole number from 1 to 720, 48 by default, read live by the routines page and
  the side pane.

### Changed

- The wide table's columns are **Routine · Schedule · Next** plus the row actions; the runs line sits under the row,
  indented to the routine's name, on both the wide table and the compact pane rows.
- The opened routine no longer repeats the runs as a list: it holds its prompt, its script, what it remembers and
  Delete.

## [1.0.3]

### Changed

- **Column titles**: positioned tight above the first routine with a single hairline under them (the first row no
  longer draws a second line) and **pinned to the top** while the page scrolls; Routine starts at the row's own left
  edge, over the status glyph.
- **No group heading rows in the wide table**: the state is in each row (the failure word, Paused, Done, Waiting in
  your Inbox), so the "Active 2" / "Paused 1" lines no longer sit between the column titles and the rows; groups are
  separated by space and a single hairline. The compact list keeps its group headings, which name the state there.
- **One hairline per separator**: rows and groups share one line instead of a top and a bottom line meeting; only the
  last row of the table closes it.
- **Compact rows**: the last run is no longer a subline under the title; the runs are in the list under the row when
  it is opened.

## [1.0.2]

### Changed

- **One column grid for the table**: the routines page's column titles (Routine, Schedule, Last run, Next) and every
  row share the same fixed column measures, so each value sits exactly under its heading; the routine and last-run
  columns share the remaining width (3 : 1.2), schedule, next run, actions and the details toggle keep fixed widths.
  The content column is 54rem wide and centered.
- **Names and chats on one line**: the routine's name and its chat sit together after a middle dot, the chat
  ellipsizes first, and every cell (name, chat, schedule, last run text, next run) truncates on one line with a
  normalized ellipsis — suggested, quiet and never-run lines included.
- **Calmer type**: sentence-case group headings and column titles instead of wide-tracked capitals; the group heading
  in primary ink with its count in muted secondary; shorter next-run times (Dec 29, 02:14 AM, not the weekday too).
- **Opened routine**: recent runs align in three columns on a wide list (word, text, time and cost) and stack the text
  under the word on a narrow one; the whole panel is indented to the routine's name. A press anywhere on a row opens
  it; the details toggle is its own 24 px icon button in the last column, labelled Details of <name>.

## [1.0.1]

### Changed

- **A table for the routines**: the routines page lists every routine with column titles (Routine, Schedule, Last
  run, Next) and aligned columns on a wide list, and the side pane draws the same routine as a compact row (name and
  actions, the last run under it, schedule and next run together). The layout follows the list's own width, not the
  window's.
- **State at a glance**: a status glyph per row (the only colour), the group heading with its count, and the last
  run's word beside its text (Posted, Woke the agent, Nothing new or Failed; Nothing new in the last N runs;
  Never ran). The next column reads a time, Paused, Done, or Waiting in your Inbox.
- **Actions on the row**: pause/resume and run now are icon buttons on each row, so a routine no longer has to be
  opened to pause it or run it; Delete stays in the opened routine with its confirmation.
- **Opened routine**: its prompt, recent runs (word, time, cost and text), script and remembered memory in labelled
  sections, with the script in a quiet code block.
- **Empty list**: a calendar glyph in a soft square over the words.

## [1.0.0]

The first release under Apo's own plugin, `@apoapostolov/pi-roam-routines`, rebased onto the
`pi-roam-extensions` monorepo from `@howaboua/pi-roam-routines` 0.1.0 (plugin name `apo.routines`).

### Added

- **The routines tools** (`apo__routines__tools__save`, `list`, `pause`, `resume`, `run`, `remove`): scripts or
  prompts on a schedule, each behind its own switch on a seeded `Routines` tools kind. `save` tries the script once
  first, keeps its memory and refuses a failed script, a passed time or a script that is done on its first run.
- **Quiet by default**: a script checks without a model and returns nothing (quiet), a post, a wake, memory or done.
  Words alone are done by the agent aside in a fresh conversation each time, and only the answer lands in the chat.
- **Schedules** in the routine's time zone: intervals, daily, weekdays, chosen days, and once (also "in 10 minutes").
- **The Inbox suggestion**: the agent can offer a routine of its own; it starts when a person says yes and a no counts
  for good.
- **The Routines row in the sidebar** and **the routines page** drawn in the coding app's content area beside the rail
  (`?modal=apo.routines.page`), listing every routine of this Pi by group, each naming its chat.
- **The Routines side pane** beside a conversation: this chat or everywhere, pause, run now, delete, prompt, script,
  memory and recent runs.
- **Retry and pause on failure**: a failed run retries once after five minutes; a second failure in a row pauses the
  routine and tells the agent why.
- **Storage**: per-session routines with recent runs and memory, a clock that runs the due ones on the session's
  worker, runs removed with the session.

### Changed

- Repackaged for the monorepo: npm package `@apoapostolov/pi-roam-routines`, plugin name `apo.routines`, Biome and
  `tsc` checks, and the monorepo's Node test runner.
