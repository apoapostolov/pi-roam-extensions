# Drag-to-move interactions: research and design

## What was studied

### In Pi Roam

- **The coding rail** (`pi.coding`, `plugins/coding/rail-*.tsx`, `contract.web.ts`): the rail draws rows from
  `RailModel`; every item carries `data-coding-item`, `data-coding-item-of="session" | "place"`, each level
  `data-coding-level="<workspace>"`, pinned items `data-coding-pinned-item`, and the rail `data-coding-rail`. Rows
  are anchor links with `data-coding-row="<workspace>"`; a drag already calls `dragMentions` and sets `text/uri-list`.
  Moving is server-checked through `MovePreview` / `moveWorkspace`, with `useMove` and `useMoveRead` from
  `/v1/web/kit`, and `useWorkspace(parent, ["info"])` is the parent `Workspace` whose Move tick runs the write.
  `CodingRailSections` is the supported way for another plugin to live inside the rail.
- **Caretaker** (`packages/caretaker`): its **Sessions** heading is a rail section, and it observes the rail's DOM
  marks (`[data-coding-places] > [data-coding-level] > ul > li[data-coding-item-of='session']`) with an adopted
  stylesheet. That showed the rail's DOM marks are stable enough to mount a drag listener without replacing a token.
- **Project Orchestrator** (`packages/project-orchestrator`): its item list is plain HTML5 DnD with a custom MIME
  type, `effectAllowed`, document `dragenter` / `dragleave` / `dragend` tracking, and a drop target that shows
  when something it takes is dragging. Its section under the rail is ignored by this plugin rather than treated as the
  root.
- **Threads** (`dbachelder/pi-roam-threads`): another plugin that renders `RailRowView` rows in the rail; it
  confirmed that row-level drag hooks belong in `RailRowView` or on the rail's marks, not in a token replacement.
- Existing drag-to-move plugins: a search of npm's `pi-roam-plugin` packages and GitHub's `pi-roam-plugin` topic
  found none that moves sessions between projects by drag.

### Outside Pi Roam: first-class sidebar drag-and-drop

- **VS Code Explorer**: dragging a file or folder into a folder row highlights the whole target folder row; hovering a
  collapsed folder opens it after a short dwell (spring-loading); auto-scroll runs near the tree's edges; dropping on
  a folder's expanded body is the same as dropping on its row. No insertion positions unless the tree has an explicit
  sort; the target highlight is the row, not a thin line.
- **macOS Finder**: spring-loaded folders (hover dwell opens a closed folder, plus a space-bar press), a lifted ghost
  of the item, drop targets highlighted as a whole row, and escape to cancel.
- **Linear and T3 Code sidebars**: muted drag ghost, compact floating label with the destination, drop feedback that
  is a filled row highlight, no accidental drop on a no-op target.
- **Notion and note trees**: flattened drop targets resolved from the pointer, auto-expand on dwell, an explicit
  refusal state (target row dimmed or red) rather than silently doing nothing.
- **dnd-kit, react-arborist, SortableJS**: why so many products replace HTML5 DnD: it gives no touch support, no
  pointer-following label, awkward drag images, and `dragleave` storms. They use pointer events with collision
  detection, sensors for keyboard and touch, and a portal for the overlay. They also treat the pointer-following label
  and drop-target resolution as the core of the feel.

## Design chosen here

- **Keep the row's native drag** (HTML5 DnD). A rail row is an `<a>` whose drag already carries a mention for the
  composer. A second gesture would have to suppress or duplicate that drag. Instead this plugin adds its own MIME
  type (`application/x-apo-drag-to-move`), overrides the drag image with a lifted copy of the row, and handles
  dragover/drop only inside the rail. Dropping outside the rail (the composer, the transcript) still inserts the
  mention. The cost is no touch support; the row menu's **Move…** remains for touch, and a pointer-event long-press
  mode is listed as the next step.
- **Resolve the destination from the pointer's DOM path.** The rail's own attributes already say what each row is and
  which level holds it: direct row = that place; thing/fold/blank in a level = the level's workspace; a session row =
  its parent level; session's own things level = a leaf refusal; Pinned row = parent read from facts; top blank,
  caretaker heading and the root level = the root. Other plugins' sections are not targets. This does not replace
  `RailView` or `RailRowView`, so another plugin's rail look keeps working.
- **Let the server decide.** `useMoveRead(moved, destination)` holds the move's `MovePreview` for the hovered
  destination and answers exactly as `MoveDialog` would: refusal words, inherited things that stop coming, people
  losing a role, group uses, stored choices. No client-side permissions logic is duplicated.
- **Warning before loss, immediate otherwise.** The badge shows the warning while the pointer is over a destination
  whose report is not empty. Dropping opens a small review dialog with the same lines as the Move dialog, default
  follow-up options (`MoveOptions`) as checkboxes, Move and Cancel; Escape and a backdrop press cancel. A drop with
  nothing to lose moves at once and runs the default options, matching the Move dialog's default choices.
- **Skipping the review is a setting, not a different move.** The confirmation is a page-side step after the server's
  `MovePreview` answers; the write is the same `moveWorkspace` plus default `MoveOptions` either way. So a seeded
  settings thing in Pi (`apo.drag-to-move.settings`, one **Move without confirmation** switch, off by default) can let
  drops move immediately even on a lossy report: the badge still warns (without 'drop to review'), the default
  options still run, the result line still says what stayed behind, and the server's checks and refusal words are
  unchanged. With the switch off (the default), a lossy drop still opens the review dialog.
- **Unfilled standard border.** The destination is marked with a transparent box and a standard Elanor border, not a
  colored fill: the badge carries the state (move, warning, checking, refused) so the highlight stays one quiet look
  in every theme. The caretaker Sessions heading and its section use their own box as the root highlight; a
  project-less session row highlights that heading when Caretaker draws one, else its own row, and a blank root target
  highlights the rail's tree area — never the whole sidebar.
- **Overlay in a portal, pointer-events off.** The highlight, badge and toast are fixed elements portaled to the body so
  they never take a drop or hover from the rail beneath, and the fixed highlight tracks row movement during
  auto-scroll. The confirmation dialog is the only interactive overlay.

## Cases and how they are covered

- **Source variants**: root sessions, project sessions, nested place sessions, pinned sessions (parent read from
  facts), sessions in the caretaker-root fold (hidden rows not draggable). Archived rows are buttons, not draggable
  rows, so they neither start nor take a drop.
- **Target variants**: place rows, any content of an opened place level, session rows (their parent), the root level,
  blank rail below the tree, caretaker's Sessions heading, pinned sessions (moved into their place). Hovering any
  item inside a folder — a session row, a thing row, a fold line or blank space in its level — targets that folder row
  and draws the border there, not on the hovered item; the folder's name is not a narrower hit area. Session's own
  things level is a leaf and refused. Other sections and top controls are ignored.
- **No-ops and leaves**: already in the destination, itself, and a leaf are refused synchronously on the first
  dragover (no request, no accepted drop), and the badge explains.
- **Preview races**: while `useMoveRead` loads, a drop is still accepted; the engine freezes the target, waits for the
  answer, then refuses in the server's words or moves. If the destination disappears or loses Move mid-drag, the read
  answers refused.
- **Long rails**: scroller edges trigger a per-frame scroll (44 px edge, 12 px/frame); the target is re-read with
  `document.elementFromPoint` under the still pointer.
- **Spring-loaded places**: a collapsed place row under the pointer opens after 550 ms via `RailModel.toggle`, once
  per drag; the timer cancels when the pointer leaves or the drag ends.
- **Cancel and leave**: document `dragend` and `dragleave` with no related target clear hover, timers and scroll
  state; a fallback clears the source when a drag ended before the session's facts loaded.
- **Mention drag preserved**: `dragMentions` still runs on the row; its JSON is present beside the move type. Drop
  handlers outside the rail are untouched, so composer mention chips still work.
- **Announcement**: every result goes into a `role="status"` live region as an Elanor `Chip`; an error is shown
  with the server's words.
- **Layouts**: the rail in the desktop sidebar and the narrow drawer share the same marks and scroller attribute,
  so the same code handles both; the fixed coordinates read live rectangles, so width changes and RTL side placement
  do not affect targeting. The badge is clamped to the viewport.

## Not covered yet

- **Touch and pen**: HTML5 drag events do not fire from touch on mobile browsers. A pointer-event long-press drag with
  pointer capture and a non-passive `touchmove` guard is the next step; until then the row menu's **Move…** sheet is
  the touch path.
- **Undo**: the status toast reports the move but has no Undo action; undoing a followed folder needs a second move and
  a location restore.
- **Dragging places or other workspace kinds**: rows of non-session kinds are destinations only. Moving a project
  brings its subtree and can lose inherited things on every session below; it would use the same preview and always
  show the review.
- **Multi-select**: the rail has no selection model; a drag moves one workspace.
- **Row reorder**: the rail sorts sessions by activity and places by name; no manual order exists to drop at a
  position. If one is added later, a drop between two rows would carry the position instead of a new parent.
- **Dropping on a New project row / Archive / Pinned heading**: today these are not drop targets; making a project and
  moving into it, archiving on drop, or pinning on drop are separate actions with their own confirmations.
