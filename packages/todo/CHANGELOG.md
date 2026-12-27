## [1.0.1]

### Fixed

- The todo pill and panel no longer draw above the composer footer's context and cache popovers: the layer takes no
  z-index and paints under the popovers' portal.

## [1.0.0]

The first release.

### Added

- **The todo tools** (`apo__todo__tools__create`, `update`, `list`, `get`, `delete`, `clear`): create one task or a
  batch, update fields and status along the status machine, mark a task `important`, add and remove `blockedBy`
  dependencies without cycles, list with filters, read one task with what it blocks, delete as a tombstone and clear
  the list. Refusals leave the list untouched and come back as script errors.
- **The todo pill above the composer**: an Elanor soft chip centered just above the composer field while a session
  shows, with `done/total` and the active label of the in-progress task in upright UI sans — smaller and firmer,
  no italics; a 44 px hit area on touch screens.
- **The panel the pill expands into on hover**: one line per task in the smaller, firmer UI sans — no serif, no
  italics — with the subject and its sublines (active label, dependencies, owner) on that line after a middle dot,
  or under the subject only when the subject is long enough for half the line; ellipsis keeps every piece on one
  line. Colour lives on the circle status glyph (empty pending, ring in progress, checked completed) alone, and
  completed text is dim, not struck through. Task ids sit beside the subjects whenever anything is blocked. A bolt
  button in its own column before each task's state (aligned down the list) marks a task important (toggling the mark) and sends the session's agent a priority message to finish it
  as quickly as possible before the order it chose. The panel opens above the pill at the composer's width and grows
  upward from the pill's measured rectangle from its bottom centre; a click pins it, focus opens it, Escape or a
  press outside closes it (focus stays on the pill); it stays inside the viewport; reduced motion skips the
  animation.
- **The seeded tools kind and its Settings page** (`Todo`): one switch per tool on an agent-tools thing, drawn as a
  row each with what the tool does, then Agents pick their own tools and Manage; a prompt section asking for a todo
  list on multi-step work while any todo tool is callable.
- **The transcript's tool lines**: a created subject or batch count, a task's `#id`, and a list's status filter.
- **Per-session storage**: one row per session, one transaction per call, kept across worker restarts and removed
  with the session. The `lists` table's version 2 adds each task's `important` mark; a version 1 cell migrates when
  read.

### Tests

- Pure rules for create, update, transitions, dependencies and cycles, delete, list, get and clear
  (`test/todo.test.ts`).
- The board's admission: owner and participant edit, viewer reads only, outsider is refused (`test/server.test.ts`).
- The tools with an agent on a faux model, including an illegal transition as an error, the prompt section and the
  list across a worker restart (`test/harness.test.ts`).
- The lists table's version 2 migration, both pure and through a store written at version 1 and opened at version 2
  (`test/store.test.ts`).
- The task list (including the important button, the sublines' inline and stacked placement and the fonts), the pill
  centered above the composer, its hover expansion above it at the composer's width, click pin, keyboard focus,
  Escape, press outside and the phone's dark viewport in a browser (`test/todo-ui.test.tsx`), the Todo Settings
  page switching a tool off (`test/settings-page.test.tsx`), and the important button sending the agent its
  priority message in a full page (`test/priority.test.ts`).
