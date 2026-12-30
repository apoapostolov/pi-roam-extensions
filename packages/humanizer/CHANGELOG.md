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
