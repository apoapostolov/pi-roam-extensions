## [0.2.0]

### Added

- **Families to skip and file exceptions** (settings version 2): `off` lists family names this Pi never reports, and
  `exceptions` waives a rule for the files its globs match (`bold_lead_bullets: CHANGELOG.md; em_dashes: docs/**`,
  `all` for every rule). The settings face edits both fields, the check tool reports what they suppressed for each
  file, and a version 1 settings value migrates on read with its register, em dash rule and words kept.
- **A cap on findings**: one source answers at most 20 findings, worst (`P0`, then `P1`, `P2`) first, with `total`
  counting the ones left out.
- **`scripts/gen-from-voice-gate.py`**: regenerates `words.ts`, `catalog.ts`, `specs.ts` and, with `--parity`, the
  Voice Gate 1.5.0 fixture the engine is checked against; `specs.ts` is now its own generated file.

### Changed

- **Prose em dashes are no longer flagged by default.** The switch stays on the settings face for anyone who wants
  the strict rule; the docs register already left bullet labels and table cells alone.

## [0.1.0]

### Added

- **The check tool** (`apo__humanizer__tools__check`): the Voice Gate 1.5.0 rule engine ported to TypeScript, with 75
  tell families (stock phrases, vocabulary tiers, shape patterns, template and assistant residue) with its
  thresholds, register relaxations and severity bands. It checks `text` with the file name it stands for, or
  `paths` read from the session's machine, and answers findings with samples, line and column positions and repairs.
- **The plan tool** (`apo__humanizer__tools__plan`): the 110-pattern catalog and the ten reader checks a mechanical
  rule cannot make.
- **A standing prompt line** while the check tool is given: the agent checks the documents it writes for people
  before finishing them. Nothing intercepts a turn or a reply.
- **A seeded settings thing**: the register (auto from the file name, or one of six named registers), whether every
  prose em dash is flagged (on by default), and the owner's own words to watch for; with a Settings face for the
  three fields and a tools switches page. A viewer reads them; Edit writes them.
- The engine matches Voice Gate 1.5.0 exactly on the five samples in `test/voice-gate-1.5.0.json`.
