# Todo

The agent's task list for a session: tasks with pending, in-progress and completed statuses and `blockedBy`
dependencies, in a pill centered above the composer that expands into a panel above it on hover. A port of the Pi
**rpiv-todo** extension to Pi Roam.

## Screenshots

![The todo pill centered above the composer, hovered open into the panel above it at the composer's width](docs/screenshot-pill.png)

![The Todo Settings page with its six tool switches](docs/screenshot-settings.png)

## What it adds

- **Six tools** (`apo__todo__tools__create`, `__update`, `__list`, `__get`, `__delete`, `__clear`, behind code mode):
  - `create({ subject, description?, activeForm?, owner?, blockedBy? })` or `create({ tasks: [...] })` adds one task
    or a batch of independent tasks, all pending, in one call; `blockedBy` names existing task ids.
  - `update({ id, status?, subject?, description?, activeForm?, owner?, important?, addBlockedBy?, removeBlockedBy? })`
    changes only the fields given: status follows the machine (`pending` → `in_progress`/`completed`/`deleted`,
    `in_progress` → `pending`/`completed`/`deleted`, `completed` → `deleted`, `deleted` terminal; a same-status
    update is a no-op), `important` marks a task to be finished before the rest of the list, and dependencies are
    validated (no unknown or deleted ids, no self-block, no cycle).
  - `list({ status?, includeDeleted? })`, `get({ id })` (with the ids the task blocks), `delete({ id })` (a
    tombstone, kept so historic `blockedBy` references resolve), `clear()` (empties the list, ids start again at 1).
  - A refused call leaves the list untouched and comes back to the script as an error.
- **The todo pill above the composer**: an Elanor soft chip centered just above the composer field while a
  session shows, with `done/total` and the present-continuous label (`activeForm`) of the task in progress, live;
  nothing without tasks. Upright UI sans throughout — no italics, smaller and firmer type. On touch screens it keeps
  a 44 px target around its small size.
- **The panel the pill expands into on hover** (focus or a click pins it; Escape or a press outside closes it, and
  focus stays on the pill): `Todos (done/total)` as its heading and every task on one line — the subject and its
  sublines (active label, `Blocked by`, `For`) in the smaller, firmer UI sans (no serif, no italics), small
  letter-spaced caps for the heading, statuses and ids — with the circle status glyph (empty circle pending, ring in
  progress, checked completed), the important button in its own column before the status word (aligned down the
  list, with the states aligned beside it), and the status word. Colour lives on the circle glyph alone
  (neutral, link hue, positive), never the whole row; completed text is dim, not struck through. Ellipsis keeps each
  piece on one line: the sublines follow the subject after a middle dot, and only a subject long enough for half the
  line puts them under it. Task ids (`#2`) appear beside the subjects whenever any task carries a `blockedBy`, so
  the dependency names a row. Tombstones are hidden; an empty list says so. The important button (a bolt glyph)
  toggles the task's `important` mark and, when marking, sends the session's agent a priority message steering it
  to finish that task as quickly as possible before the order it chose. The panel opens above the pill at the
  composer's width, stays inside the viewport (it scrolls past 26 rem and never grows past the room above it), and
  grows upward out of the pill's own measured rectangle from its bottom centre (reduced motion skips the animation).
- **The tools kind, Settings page and prompt section**: one switch per tool on a seeded agent-tools thing (`Todo`),
  switched per place or hidden like Pi Roam's own tools. Its Settings page draws one row per switch with what the
  tool does, then Agents pick their own tools and Manage. A short prompt section asks for a todo list on multi-step
  work while any todo tool is callable, and treats a task marked `important` as a priority.
- **The transcript's tool lines**: each call says what it did to what — a created task's subject or a batch's count,
  an updated, read or deleted task's `#id`, and a list's status filter.
- **Storage per session**: one row per session (`lists`, version 2: tasks carry `important`, and a version 1 cell
  migrates on read), written in one transaction per call so two calls at once both hold; the list survives worker
  restarts and goes when the session is removed for good.

## Install

Install from npm:

```sh
pi-roam plugin install npm:@apoapostolov/pi-roam-todo
```

Or install from a checkout of this repository:

```sh
git clone https://github.com/apoapostolov/pi-roam-extensions.git
pi-roam plugin install ./pi-roam-extensions/packages/todo
```

After updating the source, run Apply on the Plugins page (or call `pi__control__plugins__apply({})`).

## Setup

Install the extension (see [Install](#install)). Nothing else is needed: the tools kind
is seeded in Pi with every switch on. To turn a tool off at a place, open the seeded `Todo` tools thing's Settings
(Settings → Things → Todo), or hide or override it in that place's Settings.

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

`npm test` covers the pure rules (`test/todo.test.ts`), the board's admission (`test/server.test.ts`), the tools
with an agent on a faux model, including a worker restart (`test/harness.test.ts`), the lists table's version 2
migration (`test/store.test.ts`), the important button's full-page priority send (`test/priority.test.ts`) and the
popover layering (`test/layering.test.ts`).
`npm run test:page` runs the panel and pill (centered above the composer, hover expand to the composer's width, pin,
keyboard focus, Escape, press outside, phone) and the Todo Settings page component tests in Chrome or Chromium
(`CHROMIUM_BIN` names a browser it does not find by itself).
