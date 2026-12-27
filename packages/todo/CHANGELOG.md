## [0.1.0]

The first release.

### Added

- **The todo tools** (`apo__todo__tools__create`, `update`, `list`, `get`, `delete`, `clear`): create one task or a
  batch, update fields and status along the status machine, add and remove `blockedBy` dependencies without cycles,
  list with filters, read one task with what it blocks, delete as a tombstone and clear the list. Refusals leave the
  list untouched and come back as script errors.
- **The todo pill above the chat**: an Elanor soft chip with `done/total` and the active label of the in-progress
  task, in the window's title bar while a session shows; a 44 px hit area on touch screens.
- **The panel the pill expands into on hover**: the tasks in fine type, with status glyphs, active labels,
  dependencies, owners and status words; task ids beside the subjects whenever anything is blocked; the metadata on
  one line. A click pins it, focus opens it, Escape or a press outside closes it (focus stays on the pill); it stays
  inside the viewport and grows from the pill's measured rectangle around its middle; reduced motion skips the
  animation.
- **The seeded tools kind and its Settings page** (`Todo`): one switch per tool on an agent-tools thing, drawn as a
  row each with what the tool does, then Agents pick their own tools and Manage; a prompt section asking for a todo
  list on multi-step work while any todo tool is callable.
- **The transcript's tool lines**: a created subject or batch count, a task's `#id`, and a list's status filter.
- **Per-session storage**: one row per session, one transaction per call, kept across worker restarts and removed
  with the session.

### Tests

- Pure rules for create, update, transitions, dependencies and cycles, delete, list, get and clear
  (`test/todo.test.ts`).
- The board's admission: owner and participant edit, viewer reads only, outsider is refused (`test/server.test.ts`).
- The tools with an agent on a faux model, including an illegal transition as an error, the prompt section and the
  list across a worker restart (`test/harness.test.ts`).
- The task list, the pill's hover expansion, click pin, keyboard focus, Escape, press outside and the phone's dark
  viewport in a browser (`test/todo-ui.test.tsx`), and the Todo Settings page switching a tool off
  (`test/settings-page.test.tsx`).
