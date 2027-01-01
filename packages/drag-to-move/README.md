# Drag to Move

Drag a session in the coding sidebar to move it: from no project into a project, from one project to another, out to
the top level, or into a nested workspace. A drop target lights up under the pointer, a badge says where it will go or
why it can't, a closed project opens while you dwell on it, and a move that would leave things behind asks first.

## What it does

### Dragging a session

Grab a session's row in the coding app's rail and drag it over the rail. The row's ghost follows the pointer with a
badge saying what a drop would do.

- **Into a project**: drop on a project's row, or anywhere in its opened level (its things, fold lines, blank space),
  and the session moves there.
- **From one project to another**: drop on the other project. Dropping on a session row means the project that holds
  that session, so you can aim anywhere in the target project's list.
- **Out of a project**: drop on the rail's top level, the **Sessions** heading, a session at the top level, or the
  blank rail below the tree. The session moves out of its project.
- **A pinned session** can be dragged from the Pinned section, and dropping onto a pinned session moves the dragged
  session into that pinned session's place.
- **Already where it is**, **into itself**, and **into a session's own things** are refused locally, without a
  request, and the badge says why.
- **A refused destination** (no Move at either end, no Share in the session, a destination that is archived or gone)
  is shown in the badge with the server's own words. A destination still being checked accepts the drop and waits for
  its answer before moving.

### What a move does, and what it asks

The move is the server's own `moveWorkspace`, through the parent's `Workspace`, exactly as the **Move** dialog does
it. The kinds' follow-up options that are on by default run after the move (for a session, **Work in the new place's
folder** when the new place has a folder default), so a moved session works in its new project's folder.

If moving would leave something behind — inherited things that stop coming, people who lose their role, uses of a
group, or stored choices naming a lost thing — the badge warns before the drop (**Some things won't move with it —
drop to review**). Dropping opens a confirmation listing what stays behind, with the follow-up options as checkboxes,
**Move** and **Cancel**; Escape or a press on the backdrop cancels and nothing moves. When nothing stays behind, the
drop moves straight away.

A result line (or a refusal) appears at the bottom for a few seconds and is announced to screen readers.

### Move without confirmation (setting)

Global Settings → Things → **Drag to Move** holds one switch, **Move without confirmation**, off by default.

- **Off**: a move that would leave something behind shows the warning badge and the review dialog first; Move commits,
  Cancel or Escape leaves everything untouched.
- **On**: dropping moves straight away even when inherited things, people, group uses or stored choices stay behind.
  The badge still says what won't follow, the kinds' default follow-up options still run after the move (such as
  following the new place's folder), and the result line says some things stayed behind. Only the review dialog is
  skipped: the server's own Move rules, permissions and refusals still apply, and a refusal is shown in the server's
  words as before.

The confirmation is a page-side review step after the move's preview; the move itself is the same `moveWorkspace`
call either way, so skipping it changes only whether the dialog is shown, not what the move checks or runs.

### The feel

- The dragged row is shown as a lifted card under the pointer, not the browser's link preview.
- The destination is marked with an unfilled standard border from Elanor's tokens (no fill): a solid primary border
  for a move, a secondary one while checking or refused (dashed for a refusal), and the badge says what it would do.
- A closed project under the pointer opens after about half a second (spring-loaded folders), and the list keeps
  following the pointer while it scrolls.
- Near the top or bottom of the rail the list scrolls one step per frame while dragging, and the target under the
  pointer is read again as rows pass beneath it.
- The rail's own drag is kept: dropping a session on the composer or the transcript still inserts it as a mention, and
  dropping elsewhere works as before. The rail's row menu **Move…** remains the keyboard- and touch-accessible way to
  move a session.

## Fringe cases

Covered, and how:

| Case | How it behaves |
| --- | --- |
| A session at the root vs inside a project, moved either way | Both directions work; the top level is a first-class drop target. |
| Dropping on a session row | Means that session's project, never the session itself (a session holds no workspaces). |
| Dropping on a session's own opened things | Refused as a leaf destination. |
| Dropping on a project's things, fold lines or empty notes | Moves into that project. |
| Pinned sessions (the tree leaves them out) | Draggable from Pinned; inspected for their parent from their facts; dropping onto one moves into its place. |
| Caretaker's **Sessions** heading and its fold | The heading is a top-level drop target; hidden rows cannot be dragged. |
| Archive, Projects (Project Orchestrator) and other plugin sections | Not drop targets: the badge disappears and the drop is not taken. |
| The composer and transcript | Still take the row's mention; the rail's move only takes drops inside the rail. |
| A destination checked by the server | The drop waits for the answer; a refusal is shown in the server's words and nothing moves. |
| A move that loses something | The warning badge and confirmation dialog show what stays behind; Cancel or Escape leaves it untouched. |
| Moving a session whose project sets a folder default | The default follow-up option runs (the session works in the new place's folder), or can be unticked in the confirmation. |
| Collapsed projects | Spring open after a dwell; a fast drop on the closed row still moves into it. |
| Long lists | Auto-scrolls near the rail's top and bottom edges, re-reading the target under the pointer. |
| Dropping where the session already lives, or onto itself | Refused locally without a request. |
| The destination going away mid-drag | The preview answers refused; the drop shows the refusal and nothing changes. |
| A drag that leaves the window or is cancelled | `dragleave` (no related target) or `dragend` clears the highlight and badge. |
| Another plugin replacing `RailView` | The drag listens to the rail's DOM marks, not its components; without the marks it simply does nothing. |
| Screen readers and keyboards | The row menu's **Move…** remains; results are in a live region. |
| Touch | The row menu's **Move…** opens the level-by-level picker; browsers do not run HTML5 drag from touch. |

Proposed next (not in 1.0.0):

- **Touch and pen long-press drag** in the phone drawer, using pointer capture and a follow-up question of the same
  preview; today the row menu covers touch.
- **Undo** on the result line: move back (and restore a followed folder) for one press.
- **Dragging projects and other non-session workspaces**, with the same preview and a confirmation whenever their
  subtree loses things; today a place's row is a destination only.
- **Dropping onto a New project row** to make a project there and move into it in one step.
- **Multi-select drag** once the rail has selection; a drag of one row moves one session today.
- **Optional reorder** if Pi Roam ever stores a manual row order; the rail currently sorts sessions by activity and
  places by name, so a drop means a new place, never a position.

## Research notes

What the interaction is modeled on, and where the pieces came from, are in
[`docs/interactions.md`](docs/interactions.md).

## What it runs, downloads and connects to

Nothing: no programs, no downloads, no network connections and no secrets. Its server facet only seeds one settings
thing in Pi (`apo.drag-to-move.settings`, the **Move without confirmation** switch, off by default); it has no worker
and runs nothing. The page reads a dragged session's workspace facts and the destination's move preview through Pi
Roam's existing page API, and moves with the server's own `moveWorkspace` under the signed-in person's ticks.

## Install

```sh
pi-roam plugin install npm:@apoapostolov/pi-roam-drag-to-move
```

From this repository, add the repository as a plugin source and run Apply. Requires Pi Roam 1.12 or newer.
