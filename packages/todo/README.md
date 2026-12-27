# Todo

The agent's task list for a session: tasks with pending, in-progress and completed statuses and `blockedBy`
dependencies, in a pill above the chat that expands into a panel of the tasks on hover. A port of the Pi
**rpiv-todo** extension to Pi Roam.

## What it adds

- **Six tools** (`apo__todo__tools__create`, `__update`, `__list`, `__get`, `__delete`, `__clear`, behind code mode):
  - `create({ subject, description?, activeForm?, owner?, blockedBy? })` or `create({ tasks: [...] })` adds one task
    or a batch of independent tasks, all pending, in one call; `blockedBy` names existing task ids.
  - `update({ id, status?, subject?, description?, activeForm?, owner?, addBlockedBy?, removeBlockedBy? })` changes
    only the fields given: status follows the machine (`pending` → `in_progress`/`completed`/`deleted`,
    `in_progress` → `pending`/`completed`/`deleted`, `completed` → `deleted`, `deleted` terminal; a same-status
    update is a no-op), and dependencies are validated (no unknown or deleted ids, no self-block, no cycle).
  - `list({ status?, includeDeleted? })`, `get({ id })` (with the ids the task blocks), `delete({ id })` (a
    tombstone, kept so historic `blockedBy` references resolve), `clear()` (empties the list, ids start again at 1).
  - A refused call leaves the list untouched and comes back to the script as an error.
- **The todo pill above the chat**: a small pill in the window's title bar while a session shows, with
  `done/total` and the present-continuous label (`activeForm`) of the task in progress, live; nothing without tasks.
- **The panel the pill expands into on hover** (focus or a click pins it, Escape closes it): `Todos (done/total)`
  and every task in fine type — prose serif subjects, small letter-spaced caps for the heading and statuses — with
  its status glyph (empty circle pending, ring in progress, checked completed), the active label in italic, what it
  waits on, its owner and its status word. Tombstones are hidden; an empty list says so. The pill's rectangle grows
  into the panel (the scale runs from the pill's own measured size; reduced motion skips it).
- **The tools kind and prompt section**: one switch per tool on a seeded agent-tools thing (`Todo`), switched per
  place or hidden like Pi Roam's own tools. A short prompt section asks for a todo list on multi-step work while any
  todo tool is callable.
- **Storage per session**: one row per session (`lists`), written in one transaction per call so two calls at once
  both hold; the list survives worker restarts and goes when the session is removed for good.

## Setup

Install the extension (the repository, or `npm:@apoapostolov/pi-roam-todo`). Nothing else is needed: the tools kind
is seeded in Pi with every switch on. To turn a tool off at a place, hide or override the `Todo` tools thing in its
Settings.

## What it runs, downloads and connects to

Nothing. It has no network access and runs no programs.

## Limits

- A session's list holds at most 500 tasks (tombstones included) and a batch adds at most 50.
- The agent's `metadata` field from the Pi extension is not kept; `owner` is.
- The list is edited by the agent's tools (and by people through `TodoBoard`'s methods); the pill and its panel are
  read-only.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm test` covers the pure rules (`test/todo.test.ts`), the board's admission (`test/server.test.ts`) and the tools
with an agent on a faux model, including a worker restart (`test/harness.test.ts`); `npm run test:page` runs the
panel and pill (hover expand, pin, Escape) component tests in Chrome or Chromium (`CHROMIUM_BIN` names a browser
it does not find by itself).
