## [1.0.0]

### Added

- **Automatically Clean Archived Threads**: a Global Settings switch (off by default) on the plugin's seeded
  configuration thing (`apo.caretaker.settings`) in Pi. While it is on and Pi's page is open, archived sessions whose
  archive is older than the chosen age are deleted for good through their parent's Move; the age is a dropdown of 3,
  7, 14, 30, 60 and 90 days, 30 by default. The Settings part also shows in Global Settings → Things → Caretaker.
- **Sessions heading in the sidebar**: the sessions without a project are headed by a **Sessions** label with a glyph
  and indented one level, as the sessions inside a project are indented. The heading shows only while the sidebar
  lists a session at its root.
- **Fold the Sessions heading**: pressing the heading closes all its sessions and pressing it again reveals them; the
  fold is kept per person on this device, and the chevron turns to show the closed state.
- **A + on the Sessions heading**: opens the rail's own add sheet at the rail's root (the "+ New" section's New Thing…
  sheet), so a session, a document or anything else can be made without a project — a session picked there opens the
  start screen, as "+ New" does.
