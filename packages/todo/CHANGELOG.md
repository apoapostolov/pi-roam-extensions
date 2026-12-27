## [0.1.0]

The first release.

### Added

- **The todo tools** (`apo__todo__tools__create`, `update`, `list`, `get`, `delete`, `clear`): create one task or a
  batch, update fields and status along the status machine, add and remove `blockedBy` dependencies without cycles,
  list with filters, read one task with what it blocks, delete as a tombstone and clear the list. Refusals leave the
  list untouched and come back as script errors.
- **The todo pill above the chat**: `done/total` and the active label of the in-progress task, in the window's
  title bar while a session shows.
- **The panel the pill expands into on hover**: the tasks in fine type, with status glyphs, active labels,
  dependencies, owners and status words; a click pins it, focus opens it, Escape closes it; reduced motion skips the
  animation.
- **The seeded tools kind** (`Todo`): one switch per tool on an agent-tools thing, and a prompt section asking for
  a todo list on multi-step work while any todo tool is callable.
- **Per-session storage**: one row per session, one transaction per call, kept across worker restarts and removed
  with the session.

### Tests

- Pure rules for create, update, transitions, dependencies and cycles, delete, list, get and clear
  (`test/todo.test.ts`).
- The board's admission: owner and participant edit, viewer reads only, outsider is refused (`test/server.test.ts`).
- The tools with an agent on a faux model, including an illegal transition as an error and the list across a worker
  restart (`test/harness.test.ts`).
- The task list and the pill's hover expansion in a browser (`test/todo-ui.test.tsx`).
