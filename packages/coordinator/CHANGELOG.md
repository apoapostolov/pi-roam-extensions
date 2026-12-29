# Changelog

## [1.0.0]

Coordinator is adopted into the [pi-roam-extensions](https://github.com/apoapostolov/pi-roam-extensions) monorepo as
`apo.coordinator` (`@apoapostolov/pi-roam-coordinator`, folder `packages/coordinator`), from Mario Zechner's
`badlogic/pi-roam-coordinator` 0.2.0 (MIT; original authorship and credits kept). It includes everything 0.1.0 and
0.2.0 added, below.

### Changed

- **Plugin id renamed to `apo.coordinator`**: the plugin, its app (`apo.coordinator.app`), its tile
  (`apo.coordinator.tile`), its kinds (`apo.coordinator.coordinator`, `apo.coordinator.tools`, its workspace kind,
  selection and report entry), its agent tools (`apo__coordinator__workspace__make`,
  `apo__coordinator__coordinator` and its `note` tool) and its remote (`apo.coordinator.thread-messages`) now carry
  the `apo.` prefix. Stored data does not follow a plugin-name change: data an earlier `badlogic.coordinator` copy
  kept (its things, workspace kind, selection, page slots and tables) is not read under the new name and stays with the
  old plugin, so a fresh install starts with new coordinator data. The 0.2.0 and 0.1.0 headings below were unreleased
  private versions of that earlier id; none of their stored shapes changed for this release.
- Install instructions and the README now point at the monorepo: `pi-roam plugin install
  npm:@apoapostolov/pi-roam-coordinator`, or the repo folder as a plugin source.

### Fixed

- **The Overview hides thread lines until the whole list has rendered, then fades them in once** (`overview.tsx`,
  `app.module.css`): the list is laid out at its full height but transparent and hidden while its rows commit, turns
  visible with one transition after two frames, never hides again, and shows lines that arrive later at once. An
  empty list shows its empty state at once. With `prefers-reduced-motion: reduce` there is no transition. Covered by
  two page tests in `test/shots.test.ts`.

## [0.2.0]

### Added

- The coordinator is told when there is room again for work it was refused.
- **Coordinator tools** in a place's settings: whether agents there may make coordinators.
- The coordinator can read what was said in a thread, and a long message whole.

### Changed

- A report is kept until the coordinator has it: once per run, never sent to another place, and not lost when someone
  stops the coordinator.
- When something happened in a thread unseen (the plugin was off, the thread was elsewhere), the coordinator is told in
  one line when, and reads the thread before it acts.
- The coordinator starts every piece of work at once instead of holding some back by itself.
- A report names the question a person answered, whole, with its choices.
- A thread the coordinator started counts for the limit while Private, and so does one with only a subagent at work.

### Fixed

- A coordinator inside another one shows its own chat.
- A guest of one thread can no longer read the place's goal and limit.
- A coordinator's session deleted while the plugin was off is made anew.
- An answered thread at work again no longer says that it waits, and an opened report no longer repeats its start.

## [0.1.0]

### Added

- Coordinators: a place with one conversation that starts threads, each a session of its own, and a list of what every
  thread needs from you, with its questions answered in place.
- The app on Home: every coordinator you can open, what waits for you first, and New.
- Reports that carry what people wrote and answered in a thread, and links to what it made.
- A limit on how many threads work at once, kept by the server.
- An agent tool that makes a coordinator.
