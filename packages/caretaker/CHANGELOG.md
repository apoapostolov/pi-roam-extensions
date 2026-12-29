## [1.1.0]

### Added

- **Enter and Option+Enter** dropdown on the Caretaker settings (Global Settings → Things → Caretaker): it reverts the
  roles of the composer's two send keys. Pi Roam's own (default) has Enter steer a working agent and Option+Enter
  (Alt+Enter on other keyboards) queue the message until its run ends; **swapped**, Enter queues and Option+Enter
  steers. The dropdown explains both. The choice is applied to the signed-in person's keys (the same
  `pi.commands.keys` preference the keys editor writes): while swapped, Send is on `alt+enter` and Queue on `enter`,
  every other key the person changed left as it is; back to the default, those entries go again. Cmd/Ctrl+Enter (chat
  mode's other way) is unchanged, and Pi Roam's Send menu keeps its own key hints.
- The settings thing is at version 2 (`sendKeys`, Pi Roam's own by default); its stored value migrates from version 1
  keeping the cleanup switch and age and adding Pi Roam's own send keys.

## [1.0.1]

### Changed

- The Sessions heading no longer shows a fold chevron: the rail's other headings have none. Pressing the heading still
  closes all its sessions and pressing it again reveals them.

### Fixed

- The Sessions heading no longer shows over the Projects container when the tree's sessions right below the root are
  hidden there by another plugin's style rule (Project Orchestrator hides the sessions it lists as projects): the
  heading shows only while a session row at the rail's root is really drawn.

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
  fold is kept per person on this device.
- **A + on the Sessions heading**: opens the rail's own add sheet at the rail's root (the "+ New" section's New Thing…
  sheet), so a session, a document or anything else can be made without a project — a session picked there opens the
  start screen, as "+ New" does.
