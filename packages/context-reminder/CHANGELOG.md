# Changelog

## [1.0.0]

Context Reminder is adopted into the [pi-roam-extensions](https://github.com/apoapostolov/pi-roam-extensions) monorepo
as `apo.context-reminder` (`@apoapostolov/pi-roam-context-reminder`, folder `packages/context-reminder`), from
[socaseinpoint/pi-roam-context-reminder](https://github.com/socaseinpoint/pi-roam-context-reminder) 0.2.0
(commit `b997f31`, MIT; original authorship and credits kept). It includes everything 0.2.0 added, below.

### Changed

- **Plugin id renamed to `apo.context-reminder`**: the plugin, its kind (`apo.context-reminder.reminder`), its
  thing values (`kept`, `handoff`), its chat entries (`apo.context-reminder.said` and
  `apo.context-reminder.said-cleared`) and its package (`@apoapostolov/pi-roam-context-reminder`) now carry the
  `apo.` prefix. Stored data does not follow a plugin-name change: things, thing values and entries an earlier
  `socaseinpoint.context-reminder` copy kept are not read under the new name and stay with that plugin, so a fresh
  install seeds its own reminder in Pi. The kind's own versions did not change for this release: the 0.1.0 to 0.1.1
  and 0.1.1 to 0.2.0 migrations (thing version 1 to 2) and their tests are as they were.
- Targets Pi Roam `^1.12.0` (peer range and dev dependency); the settings and the chat line run against the 1.12
  page, and the plugin is checked by `pi-roam plugin check` in the monorepo's own `npm run check`.
- Install instructions point at the monorepo: `pi-roam plugin install npm:@apoapostolov/pi-roam-context-reminder`, or
  the repository folder as a plugin source.

### Tests

- Replaced the 1.10-era `pageStandIns` settings suite (`test/screen.test.tsx`) with component tests on a real Pi in
  Chromium: the seeded reminder's words on a Russian page, moving a handle (one change sent for the mark it rests at),
  ready sets, a refused change showing the kept marks, the handoff choice for an owner, the choice read-only for an
  Editor who is no owner, a Viewer seeing no Edit, and the reminder's quiet line in the chat.
- The server, worker, harness, migration and full-page browser suites are kept as upstream wrote them, and pass
  against Pi Roam 1.12.

## [0.2.0] - 2026-12-24 | First public version

### Added

- One short message asks an agent to wrap up when its context reaches a mark you set. It asks you about a fresh context, or a subagent hands in its report and ends.
- "Hands off by itself", if an owner of the Pi allows it: agents and subagents save their memory and move to a fresh context.
- The settings show each model window as a bar: drag the first reminder and the step to the next. You see how many come before Pi compacts.
- Three ready sets: Early, Balanced and Late.
- Settings of its own for a project or a session.
- The settings show, word for word, what the main agent reads.
