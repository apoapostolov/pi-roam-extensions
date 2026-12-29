# Todo

The agent's ordered task tree for a session: tasks with pending, in-progress, completed, cancelled and deleted statuses,
`blockedBy` dependencies, an `important` mark, cancellation reasons and timestamps, in a pill centered above the composer
with a weighted progress bar that expands into a panel above it on hover. Tasks can have subtasks (`parentId`) with
sibling order under their parent and depth-first tree order; each parent with active descendants shows its own thin
subtask progress bar in the panel. Each conversation of a session has its own list: the main conversation's is the
session's list, and every other conversation (a subagent's) gets a list of its own. An optional checkbox `TODO.md`
handoff document keeps step with the tree when Markdown is on, and an optional Project Management mode lets the AI tag
tasks with freeform labels whose story-point weights drive the progress bars. A port of the Pi **rpiv-todo** extension
to Pi Roam.

## Screenshots

![The todo pill centered above the composer, hovered open into the panel above it at the composer's width](docs/screenshot-pill.png)

![The Todo tools Settings page with its ten tool switches](docs/screenshot-settings.png)

## What it adds

- **Ten tools** (`apo__todo__tools__create`, `__update`, `__reorder`, `__list`, `__next`, `__get`, `__bulk`, `__cleanup`,
  `__delete`, `__clear`, behind code mode). Each call edits the list of the conversation it is made in: the session's
  list in the main conversation, and a list of its own in a subagent conversation (so a subagent's plan never lands in
  the orchestrator's list):
  - `create({ subject, parentId?, description?, activeForm?, owner?, blockedBy?, tags?, insertAfterId?, insertBeforeId? })` or
    `create({ parentId?, tasks: [...], insertAfterId?, insertBeforeId? })` adds one task or a batch of independent
    tasks, all pending. `parentId` makes it a subtask of an existing non-deleted task (`null` or omitted: top-level);
    a batch may set a top-level default or per-item `parentId`, never a sibling of the same batch. Without a position
    tasks append under their parent; `insertAfterId` / `insertBeforeId` inserts the task or batch among siblings under
    that parent. Order is sibling-local under `parentId` (root 0, up to 8 levels of subtasks), and the list reads in
    depth-first tree pre-order. `blockedBy` names existing task ids. `tags` is an optional list of `{ name, weight? }`
    freeform labels with an AI-judged story-point multiplier (1–13; default 1; e.g. `epic` 5, `feature` 2, `test` 1,
    `approval` 1); it requires Project Management on in Todo Settings.
  - `update({ id, parentId?, insertAfterId?, insertBeforeId?, status?, subject?, description?, activeForm?, owner?, important?, tags?, cancelReason?, addBlockedBy?, removeBlockedBy? })`
    changes only the fields given. `parentId` reparents the task and its subtree (`null` to root) and anchors place it
    among siblings; a task cannot become its own parent or move under a descendant, and the depth limit is enforced.
    Statuses are `pending`, `in_progress`, `completed`, `cancelled` and `deleted`: `pending`/`in_progress` move among
    pending, in_progress, completed, cancelled and deleted; `completed` and `cancelled` can reopen to `pending` and can
    be deleted; `deleted` is terminal and tombstones the whole subtree. `cancelReason` (only while `cancelled`) says why
    a point was dropped; cancelled and deleted tasks are skipped by `next` and must never be started or completed.
    `tags` sets or clears the task's freeform labels and story-point weights (requires Project Management on);
    `important` marks a task to finish before the rest of the list; dependencies are validated (no unknown or deleted
    ids, no self-block, no cycle).
  - `reorder({ ids })` sets every non-deleted task's order atomically; `ids` must list each once in a valid tree
    pre-order (every parent before its children, each subtree together).
  - `list({ status?, includeDeleted? })` reads tasks in tree pre-order; `next()` returns the first ready task (pending
    or in_progress, all blockers completed/cancelled/deleted, important first then tree pre-order); `get({ id })` reads
    one task with the ids it blocks.
  - `bulk({ ids, parentId?, status?, cancelReason?, important?, delete?, insertAfterId?, insertBeforeId? })` changes,
    tombstones or moves a block of tasks atomically — deleting tombstones each selected subtree; moves need one shared
    parent unless `parentId` reparents them; an ancestor and its descendant cannot both be moved. For example
    cancelling or deleting points 21 and 22 when the person drops them.
  - `cleanup({ statuses? })` removes finished tasks so long sessions stay small: defaults to `completed`, and accepts
    `cancelled` / `deleted` too. Surviving children of a removed parent are reparented to the nearest surviving
    ancestor; it strips removed ids from remaining `blockedBy` arrays and keeps ids rising.
  - `delete({ id })` keeps the task and its non-deleted subtree as hidden tombstones so historic `blockedBy` references
    resolve; `clear()` empties the list and starts ids again at 1.
  - Every task carries `parentId`, sibling `order`, `cancelReason`, `tags`, `createdAt`, `updatedAt`, `completedAt` and
    `cancelledAt`; a refused call leaves the list untouched and comes back to the script as an error.
- **The todo pill above the composer**: an Elanor soft chip centered just above the composer field while a session
  shows, with `done/total` and the present-continuous label (`activeForm`) of the task in progress, live; nothing
  without tasks. A hairline progress bar sits along its bottom edge: completed active weight over total active weight
  (pending, in_progress and completed; cancelled and deleted excluded). With Project Management off every task weighs
  1, so it is ordinary completion; with it on, each task's weight is its highest tag weight. Upright UI sans
  throughout — no italics, smaller and firmer type. On touch screens it keeps a 44 px target around its small size.
- **The panel the pill expands into on hover** (focus or a click pins it; Escape or a press outside closes it, and
  focus stays on the pill): `Todos (done/total)` as its heading, a **Clear completed** action when there is something
  to clear, and every task in tree pre-order — child rows indented one step (with a hairline guide) under their
  parent. Each row has the circle status glyph (empty pending, ring in progress, checked completed, muted dash
  cancelled), the subject and its sublines (active label, cancellation reason, `Blocked by`, `For`) in the smaller,
  firmer UI sans (no serif, no italics), small letter-spaced caps for the heading, statuses and ids, the important
  bolt button, compact status actions and the status word. Icon controls take only the width of the icons a row
  actually shows (one to three) and sit close together; closed rows reserve no steer column. Colour lives on the
  circle glyph alone (neutral, link hue, positive), never the whole row; completed and cancelled text is dim, not
  struck through. A task with active descendants shows a thin neutral progress bar directly under its name, inside
  the parent's content lane and before its sublines: completed over all active descendants, either simple items or
  story-point weights (the same highest-tag rule as the pill) when Project Management is on; cancelled and deleted
  descendants are excluded. The compact count (`done/total`) trails the fixed-width count slot with no unit suffix,
  and all parent bars at one depth share the same length regardless of row icons or text. With Project Management
  on, small neutral tag pills lead each row before the subject (no semantic colour): trailing pills collapse into a
  neutral `+N` pill when the row narrows, a long single pill ellipsizes inside its own border, and the subject
  ellipsizes to fit; the hidden weight is a property of the tag, not a separate pill. Ellipsis keeps each piece on
  one line: the sublines follow the subject after a middle dot whenever their measured text fits beside that row's
  icons and leading pills, and move under the subject only when it does not (parent rows stack name, bar, then
  sublines). Task ids (`#2`) appear beside the subjects whenever any task carries a `blockedBy`, so the dependency
  names a row. Tombstones are hidden; an empty list says so.
- **Inline actions in the panel**: people at Participant or above can start a pending task, complete an in-progress
  task, cancel a task, reopen a completed or cancelled task, and clean completed tasks, saving through the board of
  the conversation its composer belongs to (the session's board in the main conversation, that conversation's own board
  above a subagent's composer). Every icon button carries a native `title` hover matching its accessible label, so the steer, start,
  complete, cancel and reopen controls are easy to tell apart. Ordering changes through the agent's `reorder` tool
  only; the panel draws no drag handle and no manual reordering. The important bolt toggles the mark and, when
  marking, sends the session's agent a priority message steering it to finish that task as quickly as possible before
  the order it chose. Viewers still read the list only.
- **Composer commands**: `/todo` or `/todo build` sends the session's agent a request to review the session context and
  build the todo list of the non-completed planned parts; `/todo clear` removes completed tasks from the session's
  todo list (finished work ids leave the list, blockedBy references to them are stripped, and cancelled, pending and
  in-progress tasks stay). `/todo remove` removes every task, completed and incomplete, and resets the list. All
  appear in the composer's `/` completion list, clear the field without being sent as literal text, and work even when
  Row actions is off; anything else after `/todo` is left to the composer.
- **General Settings page**: a seeded configuration thing (`Todo`) opens its own Settings page with **Row actions**
  on by default, then **Markdown** and **Project Management**, both off by default. **Row actions** gates the steer
  (important) and status (start, complete, cancel, reopen) icon columns on each task row; turned off, both columns
  disappear while the status circle, status label and heading cleanup action stay. **Markdown** keeps `TODO.md` in the session's working folder as a
  checkbox handoff document on every todo change through the agent tools or the panel of the session's own list (a
  subagent conversation's list never writes `TODO.md`): `# Todos (done/total)`,
  `- [x]` completed tasks, `- [ ]` open and cancelled tasks in tree pre-order with children indented two spaces per
  depth, and indented sublines for `In progress`, `Tags` (when Project Management is on), `Important`, `For`,
  `Blocked by`, `Cancelled` and `Description`; task ids appear when any task is blocked by another. Turning Markdown off stops writing and leaves the existing file as it is.
  **Project Management** gates AI tags and story points: when off, tags are hidden in the panel, refused by the tools,
  and the progress bar is unweighted; when on, the AI may attach freeform tags with story-point multipliers (1–13,
  highest tag weight counts for the task; examples `epic` 5, `feature` 2, `test` 1, `approval` 1, but the AI chooses
  the labels and weights).
- **The tools kind, Todo tools Settings page and prompt section**: one switch per tool on a seeded agent-tools thing
  (`Todo`), switched per place or hidden like Pi Roam's own tools. Its **Todo tools** Settings page draws one row per
  switch with what the tool does, then Agents pick their own tools and Manage. A short prompt section asks for a todo
  list on multi-step work while any todo tool is callable, tells the agent to insert mid-plan steps with
  `insertAfterId`/`insertBeforeId`, close dropped points as cancelled or deleted with a reason, read the next ready
  task with `next`, and clean up finished tasks with `cleanup`.
- **The transcript's tool lines**: each call says what it did to what — a created task's subject or a batch's count,
  an updated/read/deleted task's `#id`, a reorder/bulk count, and a list's status filter.
- **For other plugins**: `@apoapostolov/pi-roam-todo/contract` exports `TodoBoard` (the session's own list) and
  `TodoThreadBoard` (a conversation's own list, by `session` and `conversation` key) with the same `items` state, the
  same methods and the same `edit` tick, so a plugin can read a conversation's tasks, as a per-thread tally.
- **Storage per session and conversation**: one row per session for the session's own list (`lists`, version 5:
  tasks carry `parentId` and sibling-local order; version 4 added AI tags; version 3 added order, cancellation and
  timestamps; version 2 added `important`; older cells migrate on read) and one row per conversation of a session for
  a subagent conversation's list (`threads`, version 2, keyed by the session and the conversation key, starting empty
  and storing the same task shape, version 1 cells gain `parentId: null` on read), each written in one transaction
  per call so two calls at once both hold; the lists survive worker restarts and go when the session is removed for
  good (every conversation's list with it). Both boards are version 5 (`TodoBoard`) and version 2 (`TodoThreadBoard`)
  and the local store is version 6. The tools kind and its switches value are version 2, keeping stored switches
  while the four new tools start on. The general settings kind and its values are version 3, keeping Markdown and
  Project Management from version 2 and adding Row actions on; Row actions starts on, while Markdown and Project
  Management start off.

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

Requires Pi Roam `^1.12.0` (1.12.0 or newer).

## Setup

Install the extension (see [Install](#install)). Nothing else is needed: the tools kind is seeded in Pi with every
switch on, and the general settings kind is seeded with **Row actions** on and **Markdown** and **Project Management**
off. To turn a tool off at a place, open the seeded `Todo` tools thing's **Todo tools** Settings page (Settings → Things
→ Todo tools), or hide or override it in that place's Settings. To hide the steer and status icon columns on task
rows, open the general **Todo** Settings page and turn **Row actions** off. To write `TODO.md` beside a session's
list, turn **Markdown** on; to let the AI tag tasks and weight the progress bar by story points, turn **Project
Management** on there too.

## What it runs, downloads and connects to

Nothing. It has no network access and runs no programs.

## Limits

- A session's list holds at most 500 tasks (tombstones and completed included until `cleanup` removes them) and a
  batch adds at most 50. Each conversation's own list holds as many and counts its ids on its own. Tasks nest up to 8
  levels below a root (root depth 0, maximum depth 8); deeper parents are refused. `cleanup` removes completed tasks by
  default (or cancelled/deleted when named), reparents surviving children to the nearest surviving ancestor, strips
  removed ids from remaining `blockedBy` arrays and never reuses their ids.
- A task holds at most 8 tags; each name is 1–32 characters and each weight is an integer 1–13 (`1` normal, higher
  multiples heavy). Duplicate tag names (case-insensitively) are refused; a task's story weight is its highest tag
  weight. With Project Management off, tags are hidden and progress counts every active task as 1.
- The agent's `metadata` field from the Pi extension is not kept; `owner` is.
- The list is edited by the agent's tools and by people at Participant or above through `TodoBoard`'s methods (a
  conversation's own list through `TodoThreadBoard`'s) and the panel's inline actions; viewers read it only. The
  session's pages, the `/todo` command and the `TODO.md` handoff hold the session's own list.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm test` covers the pure rules including subtask trees, sibling-local order, tree pre-order, depth limits, cascade
delete and cleanup reparenting and parent progress (`test/todo.test.ts`), the boards' admission and the lists' cleanup
when a session is removed (`test/server.test.ts`), the tools with an agent on a faux model, including a worker restart
and the separate lists of the main conversation and other conversations of the session (`test/harness.test.ts`), the
lists table's version 2, 3, 4 and 5 migrations, the thread table's version 1 to 2 migration and the thread lists
(`test/store.test.ts`), the switches and settings migrations (`test/switches.test.ts`,
`test/settings-migration.test.ts`), the Project Management gate and tag tools (`test/project-management.test.ts`),
the important button's full-page priority send (`test/priority.test.ts`), typed `/todo` commands and the full-page
command flow (`test/command.test.ts`, `test/todo-command.test.ts`), the inline panel actions and cleanup
(`test/actions.test.ts`), the checkbox markdown renderer including nested tree indentation (`test/markdown.test.ts`),
the `TODO.md` handoff sync through tools and the board (`test/markdown-sync.test.ts`), and the popover layering
(`test/layering.test.ts`). `npm run test:page` runs the panel and pill (centered above the composer, hover expand to
the composer's width, pin, keyboard focus, Escape, press outside, phone, inline status/cancel/reopen actions,
cleanup action, no manual reorder handle, icon-count-aware subline fitting and tight icon columns, Row actions hiding
the steer and status icon columns, leading tag pills with collapse and truncation, nested tree indentation and
per-parent subtask progress bars with equal lengths per depth, and the weighted and unweighted progress bar with air
around it) and the Todo and Todo tools Settings page component tests in Chrome or Chromium (`CHROMIUM_BIN` names a
browser it does not find by itself).
