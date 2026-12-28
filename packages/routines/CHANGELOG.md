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
