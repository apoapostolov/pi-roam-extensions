## [1.0.0]

### Added

- **Drag to Move** for the coding sidebar: drag a session row onto a project (or any place's level), onto another
  project's session, out to the top level (the rail's blank space, the root level or Caretaker's Sessions heading), or
  into a pinned session's place. Pinned sessions can be dragged too.
- A lifted-card drag image, a target row highlight (valid, warning, checking or refused), a pointer-following badge
  saying where the session would go or why it cannot (already there, itself, a session leaf, or the server's own
  refusal), and a status toast with a live region for screen readers.
- Spring-loaded collapsed projects (a short dwell opens them), auto-scroll near the rail's edges with the target
  re-read under the pointer, Escape/cancel cleanup, and no request for a no-op target.
- A what-if review before a move that leaves inherited things, people, group uses or stored choices behind: the same
  loss lines as the Move dialog, the kinds' follow-up options (such as following the new place's folder) as
  checkboxes on by default, Move and Cancel. A move with nothing to lose goes straight through and still runs the
  default follow-up options.
- The row's mention drag is kept intact beside the move type, so dropping on the composer or transcript still inserts
  the session mention; drops outside the rail and onto other plugins' sections are left alone.
- A Settings part for the plugin in Global Settings → Things → **Drag to Move** on its seeded
  `apo.drag-to-move.settings` thing: one **Move without confirmation** switch, **off by default**. On, a lossy drop
  moves straight away (still running the default follow-up options and saying what stayed behind); off, it reviews
  what stays behind first. The server's Move rules and refusals are the same either way.
