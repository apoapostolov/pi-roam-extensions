# Changelog

## [1.0.1]

### Fixed

- **Task ids are checked before they touch the filesystem.** `parseTaskMarkdown` and the `taskPath`,
  `resultPath` and `evidencePath` builders accept only `TASK-<number>` (`TASK_ID_PATTERN`, `isTaskId`),
  and `readTasks` reads only `TASK-<number>.md` files: a task file from a cloned project can no longer
  ship an id like `../../../something` that `recover` or a save would write outside `.conductor/` (such
  files are skipped with a warning). The README notes that a `.conductor/` folder shipped with a cloned
  project is project data to review like any other file.

## [1.0.0]

### Added

- **Deep customisable settings (v2 configuration):** `.conductor/config.json` version 2 with planning, scheduling,
  context/compaction/prompt, delegation, model routing, validation, budgets, recovery, knowledge and observability
  groups; v1 files migrate on read and newer versions are read-only; place policy (defaults, caps and guardrails) on the
  Conductor tools kind (kind v2/v3, policy value, `setPolicy`/`resetPolicy`), presets (Economy, Balanced, Thorough),
  effective clamping with a full clamp report, and the `configure` tool (policy-respecting, refuse human-only paths).
- **Place Settings page addition:** Basic/Advanced/Expert policy editor below the tool switches (defaults, guardrails,
  raw policy JSON, reset confirmation), with English and German message catalogues.
- **Session Conductor panel:** `ConductorControl({ session })` served on the session worker (`view`,
  `validate`, `patch`, `applyPreset`, `reset`, `previewPrompt`, `selfCheck`, `journal`), admitted with
  `admitBySessionAccess` (`read`/`configure`); the Conductor pill over the composer (phase, progress, context,
  warning/notice marker, `observability.showPill`/`pillDetails`) and the panel with Overview, Plan, Settings and
  Journal tabs on desktop and as a full sheet on phones.
- **Deep project Settings tab:** full field catalogue with group navigation, Basic/Advanced/Expert levels, search,
  computed summary strip, per-field save, one-step Undo, clamp/source notes, preset confirmation with change count,
  group/project reset confirmations, raw JSON import/export, role limits/templates, chip/textarea/switch/JSON controls.
- **Prompt preview and self-check** modals in the panel footer.
- **Runtime wiring of v2 settings:** planning limits/refusals, scheduler priority order/critical-path weight,
  lease renewal and per-role concurrency, prompt block switches/bounds/objective cap/assumption count, per-model context
  overrides, compaction instruction/topic defaults, delegation defaults/role templates/model routing/context-package
  bounds, validation evidence minimums/independent verifier/required deterministic commands (policy-gated) and
  corrective-task config, budget cost/compaction/soft-warning/finish-current handling, recovery policies and automatic
  recovery, checkpoint triggers/keep/periodic/retention, journal level, knowledge kind/content bounds, and notices
  derived from the journal respecting `observability.notifyOn` in `status`, the pill and Overview.

### Notes

- `scheduling.worktreeIsolation`, `knowledge.consolidation` and `recovery.resultRetention` are stored, validated and
  exposed in Settings but are not yet executed (documented in `docs/limitations.md`).
- Field catalogue labels/descriptions in the project panel are English; the place Settings page and panel chrome are
  localised (English/German).

## [0.1.0]

### Added

- The Conductor plugin (`apo.conductor`): durable autonomous multi-agent orchestration for Pi Roam, as 17
  main-conversation tools in the seeded `apo.conductor.tools` kind (one switch per tool): `init`, `status`,
  `task_add`, `task_update`, `task_list`, `next_tasks`, `task_invalidate`, `delegate`, `agents`, `agent_send`,
  `agent_stop`, `compact`, `checkpoint`, `recover`, `validate`, `knowledge`, `budget`.
- Persistent human-readable state in `.conductor/` in the session's working folder: task markdown files with JSON
  front matter, `agents/registry.json`, `results/TASK-*/result.md`, `evidence.json` and `verification.json`, numbered
  checkpoints, an append-only `events/execution.jsonl` journal, `metrics/metrics.json` and `usage.jsonl`, a lock
  directory, and generated `OBJECTIVE.md`, `CONSTRAINTS.md`, `DECISIONS.md`, `KNOWLEDGE.md`, `STATE.md`, `TASKS.md`,
  `PLAN.md` and `SKILL.md` views.
- A dynamic DAG task graph with explicit state transitions, cycle and dependency validation, readiness reconciliation,
  leases, attempts, priorities, downstream invalidation and a deterministic scheduler (priority, critical path, id,
  concurrency slots).
- Transactional compaction through Durable's `Conversation.compact`: checkpoint and `compaction.started` under the lock,
  summarization with conductor instructions and preserved topics, summary-admitted verification, task reconciliation,
  `compaction.completed` with token sizes before and after; a `beforeCompact` hook checkpoints automatic compactions.
- Automatic post-compaction reinjection through an always-installed prompt section: a bounded digest of the skill,
  objective, acceptance criteria, constraints, checkpoint, active tasks, agents, verified knowledge and next actions,
  rendered before every request, so the run continues after a compaction without a new user message.
- Independent validation with deterministic artifact checks, the evidence rule, acceptance-criteria downgrade, bounded
  corrective retries and a corrective task after attempts run out.
- Delegation through the subagents plugin's tools with a bounded task-specific context package and structured agent
  result contract, persistent worker reuse, registry reconciliation and result ingestion.
- Recovery from the newest valid checkpoint and the journal: live leases kept, dead leases and never-started tasks
  returned to READY, finished agents moved to AWAITING_VALIDATION, interrupted compactions closed as failed, orphan
  agents marked unknown.
- Budget governance (total, task, agent tokens, concurrent agents, attempts, execution time) with safe suspension and
  resumption, knowledge entries with provenance and status, and unit, store, and real-worker `testHarness` tests
  (42 pure/store/tool tests and 6 real-worker integration tests).
- Documentation: capability matrix, architecture, configuration, limitations, testing coverage and the reusable
  conductor skill.
