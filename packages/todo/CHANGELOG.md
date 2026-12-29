## [1.1.3]

### Fixed

- **Connected per-depth tree guides**: subtask indentation guides now render one continuous hairline per ancestor depth through each row and across row gaps, instead of separate row borders. Deeper guides sit further in (with a clear 12px indent step) so level 3 and deeper no longer collapse onto level 2, and each guide stops cleanly when the tree returns to a shallower depth.
- **Parent sublines stay inline**: a parent task's subtitle follows normal ellipsis normalization — inline after the subject when it fits, wrapping under the subject only when it does not — never forced underneath the parent progress bar. The progress bar remains on its own line below the name line.
- **Other columns align with the name line**: the status glyph, steer button, status action icons and the state word sit vertically centered on the parent name line, not centered over the taller row including its progress bar.

### Tests

- Page test covering a depth-4 tree: distinct guide positions per level, same-level alignment across rows, connections across row gaps, and deeper guides stopping before shallower rows; parent subline inline assertion in the progress-bar test.

## [1.1.2]

### Added

- **Subtasks and tree order**: tasks carry `parentId` (`null` for roots; up to 8 levels below a root) and a sibling-local `order` under that parent. Lists and `next()` read in depth-first tree pre-order (important first, then tree order); `create` accepts `parentId`, `update` can reparent a task and its subtree or place it among siblings, `reorder` takes a valid tree pre-order, and cycles, self-parenting, descendant-parenting and depth overruns are refused. `delete`/`bulk delete` tombstone the whole non-deleted subtree; `cleanup` reparents surviving children to the nearest surviving ancestor. `TODO.md` renders nested children with indented checkboxes and metadata. Tools, prompt guidance, `/todo` build and README describe subtasks.
- **Parent progress bars in the panel**: a parent with active descendants shows a thin neutral hairline bar directly under its name, before its sublines, with a compact `done/total` count (no unit suffix). It counts active descendants recursively, excluding cancelled and deleted; Project Management switches it between simple items and story points weighted by each descendant's highest tag weight. All bars at the same depth share one lane length regardless of row action icons, tags or count text, with `progressbar` semantics and accessible labels.

### Storage and compatibility

- Stored shapes bump: `lists` table version 4 to 5 (tasks gain `parentId`), `threads` table version 1 to 2, `todo` local store version 5 to 6, `TodoBoard` remote version 4 to 5 and `TodoThreadBoard` remote version 1 to 2; old cells migrate when read. Project Orchestrator's mirrored Todo thread contract and fixture are updated to board version 2 for compatibility.

### Tests

- Pure tree rules, sibling insertion, reparenting subtrees, cycle/depth refusals, cascade delete, cleanup reparenting, tree pre-order reorder, `next()` tree order, parent subtask progress and subtree bulk moves; `lists` v5 and `threads` v2 migrations; harness creation of nested subtasks; markdown nested checkboxes; page tests for nested indentation, parent progress bars in items and story-point modes, equal bar lengths per depth and no `pts` suffix.

## [1.1.1]

### Fixed

- **Todo chip stays with the session**: the composer pill hides while its session screen is hidden, detached, `inert` or covered by a modal screen such as Routines, and comes back when the session shows again. Placement re-checks on page changes, resizes and `inert` changes, closes an open panel when the session leaves, and no longer falls back to a different composer when its own marker is detached.

### Tests

- Browser tests hide the composer with `display: none`, `visibility: hidden` and an `inert` ancestor (like a modal screen over a kept session) and verify the pill hides and returns.

## [1.1.0]

### Added

- **Each conversation its own todo list**: a subagent conversation (or any conversation other than the session's main one) now has its own todo list instead of sharing the orchestrator's. New `TodoThreadBoard` remote (`apo.todo.thread-board`, version 1) keyed by `{ session, conversation }`; the `apo__todo__tools__*` tools route to the calling conversation's list, the composer pill shows the list of the conversation its composer belongs to, and the important button steers that conversation. The session's main list, `/todo` commands, the todo page and the `TODO.md` handoff stay on `TodoBoard` (version 4, unchanged); thread lists never write `TODO.md`.
- **Thread list store**: a new `threads` table (version 1) keyed by `[session, conversation]`, removed with its session; the local `TodoStore` contract is version 5 (wire only, nothing stored migrates).

### Tests

- Store: separate id spaces per conversation, update/cleanup/clear, and `forget` removing the session's row and all its thread lists. Server: thread-board admission and separation from the session board. Harness: the main conversation and two subagent conversations keep separate lists. Pill: routing by the composer's conversation. Markdown sync: a thread board leaves the session's `TODO.md` unchanged.

## [1.0.8]

### Fixed

- **/todo remove clears every task**: removed the ambiguity with /todo clear — `remove` clears the whole todo list (completed, pending, in-progress and cancelled tasks, resetting ids), while `clear` removes completed tasks only. Expanded the full-page browser test to prove remove empties a mixed list containing completed, pending and cancelled tasks.

## [1.0.7]

### Added

- **Composer commands**: `/todo` or `/todo build` sends the session agent a request to review the session context and build the todo list of the non-completed planned parts; `/todo clear` removes completed tasks only; `/todo remove` removes every task (completed and incomplete) and resets the list. All are offered in the composer's `/` completion list, clear the field, and are not sent as literal text; anything else after `/todo` is left to the composer.

### Tests

- Typed `/todo` parser for empty/`build`/`clear`/`remove`, and a full-page test that `/todo clear` removes only completed tasks, empty `/todo` sends the remaining-plan request, and `/todo remove` clears every task.

## [1.0.6]

### Added

- **Progress bar in the composer pill**: a hairline weighted progress bar along the chip's bottom edge shows completion of active work (pending, in_progress and completed; cancelled and deleted excluded). With Project Management off every active task counts as 1; with it on, a task's story weight is its highest tag weight. The bar keeps clear air below it to the chip edge and above it to the text, inside the pill's bottom padding.
- **Row actions setting**: a switch before Markdown on the general Todo Settings page, on by default, gates the steer (important) and status (start, complete, cancel, reopen) icon columns on every task row. Switching it off hides both icon columns while keeping the status circle, the status label and the heading cleanup action; the panel's subline fitting gives the space back to the task text.
- **Project Management setting**: off by default, gates AI tags and story points; the first general switch is renamed **Markdown**, and the general Settings page also holds **Row actions** (on) before them. When Project Management is off, tags are hidden in the panel, refused by the tools, and progress is unweighted.
- **AI tags with story-point weights**: when Project Management is on, tasks carry up to 8 freeform tags, each with a name and an AI-judged story-point multiplier (integer 1–13; 2×, 3×, 5× etc., where 1 is normal; examples `epic` 5, `feature` 2, `test` 1, `approval` 1). A task's weight is its highest tag weight; the weight is a property of the tag, never a separate pill. `create` and `update` accept `tags: [{ name, weight? }]`.
- **Tag pills in the panel**: small monochrome pills lead each task row before the subject; trailing pills collapse into a neutral `+N` pill when the row narrows, and one long pill ellipsizes inside its own border so nothing spills or wraps.
- **Migrations**: the `lists` table is version 4 (version 3 cells gain `tags: []`); the general settings kind and values are version 3 (older values keep Markdown and Project Management and gain Row actions on); `TodoBoard` is version 4.

### Tests

- Pure tag validation, story weights and weighted/unweighted progress; lists version 4 and settings version 3 migrations.
- Project Management gate and tag tools through the seeded settings thing; panel tag pills, collapse/truncation, weighted progress bar with air around it, and general Settings switches with Row actions before Markdown before Project Management.

## [1.0.5]

### Added

- **General Settings page**: the seeded general settings thing (`apo.todo.settings`, named "Todo") opens its own
  Settings page with **Markdown management**, off by default. The agent tools Settings page is titled **Todo tools**.
- **Checkbox markdown handoff file**: while Markdown management is on, every todo change through the agent tools or the
  panel keeps a `TODO.md` checkbox document in the session's working folder in step with the list. It has a
  `# Todos (done/total)` heading, `- [x]` completed tasks, `- [ ]` open or cancelled tasks in list order, and indented
  `In progress`, `Important`, `For`, `Blocked by`, `Cancelled` and `Description` sublines; ids appear beside subjects
  whenever a task is blocked by another. Turning the switch off stops writing and leaves the existing file in place.

### Tests

- Pure markdown rendering, an end-to-end test that turns Markdown management on through the seeded settings thing and
  verifies `TODO.md` after tool and board changes (and stays off by default), and a browser test for the general
  Settings switch saving its value.

### Changed

- The task row's icon controls take only the width of the icons actually shown (one to three) and sit closer together:
  closed rows reserve no steer column and single-icon rows give the text more room.
- Subline placement measures the subject and sublines against the space left beside that row's icons, keeping the
  sublines on the same line whenever they fit instead of stacking at a fixed half-line threshold.

## [1.0.4]

### Changed

- The todo panel no longer draws a drag handle before each task or supports manual drag-and-drop / ArrowUp/ArrowDown
  reordering; ordering stays with the agent's `reorder` tool.
- The panel's icon buttons (important bolt, start, complete, cancel, reopen) carry native `title` hover text matching
  their accessible labels so they are easy to tell apart.

## [1.0.3]

### Fixed

- The `lists` table's versions 1 and 2 keep their shipped task schema (the status union without `cancelled`): adding
  cancellation had changed the history fingerprint, making an existing Pi store refuse to open. Version 3 migrates
  those stores as intended.

## [1.0.2]

### Added

- **Ordering**: every task carries a dense \`order\`; \`create\` accepts \`insertAfterId\` / \`insertBeforeId\` (single or batch) to place new steps between existing ones, and the new \`reorder({ ids })\` tool sets every non-deleted task's order atomically.
- **Cancellation and reopen**: a \`cancelled\` status with an optional \`cancelReason\`; completed and cancelled tasks can reopen to pending; cancelled and deleted tasks are skipped by the new \`next()\` query and by the prompt guidance. The \`deleted\` tombstone remains terminal.
- **Timestamps**: each task records \`createdAt\`, \`updatedAt\`, \`completedAt\` and \`cancelledAt\`.
- **\`next()\`**: returns the first ready task (pending or in_progress, blockers completed/cancelled/deleted), important first then list order.
- **\`bulk({ ids, ... })\`**: changes status, cancellation reason or importance, tombstones, or moves a block of tasks atomically. \`create\` and \`bulk\` also accept \`insertAfterId\` / \`insertBeforeId\` for moves.
- **\`cleanup({ statuses? })\`**: removes completed tasks by default (or cancelled/deleted when named), strips their ids from remaining \`blockedBy\` arrays and keeps ids rising; a **Clear completed** action in the panel heading does the same for completed tasks.
- **Inline panel actions**: start, complete, cancel and reopen buttons on each row, a **Clear completed** heading action, and drag-handle or ArrowUp/ArrowDown reordering saved through the board. Cancelled rows show their reason and stay dim, not struck through.
- **Migration**: the \`lists\` table is version 3 (dense order, cancellation and timestamps; version 1 and 2 cells migrate when read), the tools kind and its switches value are version 2 so stored switches carry over while the four new switches start on.

### Tests

- Pure rules for insertion, reorder, cancellation/reopen, timestamps, next, bulk changes, cleanup and cleanup's blockedBy stripping.
- Version 2 and 3 list migrations and the switches migration; the tools end to end through the new tools.
- Full-page inline status, cancel/reopen, cleanup and reorder actions, plus component tests for cancelled rows, actions and drag/keyboard reorder.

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
