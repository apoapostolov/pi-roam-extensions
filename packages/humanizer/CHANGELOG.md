## [0.3.0]

### Added

- **The rewrite tool** (`apo__humanizer__tools__rewrite`, its own switch on the Humanizer tools kind, at version 2):
  one rewrite of one passage through the Hemmingway writing model (the hemmingway skill's preservation pass by
  default), answered with the rewritten text, the model it came from, the tokens and the estimated cost in dollars.
  The server makes the request; the key never reaches a worker.
- **The Hemmingway settings thing** (`apo.humanizer.hemmingway`, seeded in Pi): **Allow rewriting (billed per call)**,
  off by default, and the **Hemmingway API key** field, which saves the key into Pi's vault (bound to the thing, only
  its last four characters kept as a hint to show back) and has a Remove action. Rewriting only runs while the switch
  is on and a key is saved; removed, the switch goes off with it.
- **Model and thinking selectors** (the settings thing at version 2): saving a key lists the account's models from
  `GET /v1/models` as choices, a face opened with a key and no list yet fetches it by itself, **Refresh models**
  fetches the list again, and **Thinking** is off (thinking off) or low, medium, extra high (`reasoning_effort`). The
  chosen model and level go with every rewrite.
- **Spend rows**: **Spent in the last 24 hours** and **Spent in the last 30 days**, added up from what each rewrite
  cost (kept in a local table), with the rewrite count for the day. **Remaining credit** says the API does not report
  it, and its **Open portal** link goes to hemmingway.io/platform.
- `test/hemmingway.test.ts` (the request body with model and thinking, the cost, the model list, the errors),
  `test/hemmingway-server.test.ts` (vault, switch, the model list on saving the key, the chosen model and thinking
  reaching the request, the spend windows, and the tool end to end from a stand-in fetch),
  `test/hemmingway-page.test.tsx` (the settings face), and a switches-migration test.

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
