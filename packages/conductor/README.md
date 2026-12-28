# Conductor

Durable, autonomous, multi-agent orchestration for Pi Roam. The Conductor gives a session's main agent a persistent
task graph in a human-readable `.conductor/` folder in its working folder, bounded delegation to isolated
subagents, independent validation with evidence, transactional semantic compaction with automatic reinjection,
checkpoints and crash recovery, and resource budgets. It is a port of the durable conductor pattern (a skill, a
persistent task list, subagents, agent-controlled compaction that reinjects the skill and task list) to Pi Roam's own
primitives: Durable's conversations, compaction, tasks and usage ledger, the subagents plugin's spawn/send/stop tools
and the harness's prompt sections and hooks.

## What it adds

- **The orchestration tools** (`apo__conductor__tools__*`, behind code mode, main conversation only, one switch per
  tool in the Conductor tools kind seeded in Pi): `init`, `status`, `task_add`, `task_update`, `task_list`,
  `next_tasks`, `task_invalidate`, `delegate`, `agents`, `agent_send`, `agent_stop`, `compact`, `checkpoint`, `recover`,
  `validate`, `knowledge`, `budget`, and `configure` to tune project settings within the place policy. A place can
  switch any of them off, override the kind, or lock it in `pi.json`.
- **The durable state** in `.conductor/` in the session's working folder: `config.json`, `state.json`, task
  markdown files in `tasks/TASK-*.md`, `agents/registry.json`, `results/TASK-*/result.md` + `evidence.json` +
  `verification.json`, numbered `checkpoints/checkpoint-NNNN.json`, the append-only `events/execution.jsonl` journal,
  `metrics/metrics.json` + `metrics/usage.jsonl`, `locks/`, and the generated views `OBJECTIVE.md`, `CONSTRAINTS.md`,
  `DECISIONS.md`, `KNOWLEDGE.md`, `STATE.md`, `TASKS.md`, `PLAN.md`, `SKILL.md`.
- **Task ids are checked**: every id read from a task file must be `TASK-<number>` (only `TASK-<number>.md`
  files under `tasks/` are read), and a task id is used in a path only after that check, so a task file shipped
  with a cloned project cannot make the conductor write outside `.conductor/`. A `.conductor/` folder that came
  with a project is project data like any other file; review it before delegating work.
- **A dynamic task graph** with explicit states (`PENDING`, `READY`, `RUNNING`, `AWAITING_VALIDATION`, `COMPLETED`,
  `FAILED`, `BLOCKED`, `CANCELLED`, `SUPERSEDED`), dependencies (cycles refused), priorities, attempts, leases,
  acceptance criteria, required artifacts, token budgets, downstream invalidation when an upstream task changes, and a
  deterministic scheduler (priority, then critical path, then id, cut to free concurrency slots).
- **Bounded delegation**: `delegate` claims a READY task with a lease and an attempt, builds a task-specific context
  package (objective, acceptance criteria, constraints, dependencies, decisions, verified knowledge, references, allowed
  tools, the structured result contract — never the whole parent context) and spawns a subagent through the subagents
  plugin's `spawn` tool (or reuses a persistent worker for the same role), asking for the structured result
  `{ task_id, status, summary, artifacts, validation_evidence, unresolved_issues, recommended_followups }`. `agents`
  reconciles the registry with the subagents runtime and ingests finished results; `agent_send` and `agent_stop` drive
  an agent and release its task.
- **Independent verification**: `validate` runs deterministic checks (every required artifact must exist, PASS needs
  evidence; PASS with no acceptance criteria is downgraded to PASS_WITH_WARNINGS) and records the outcome, evidence and
  validator. Accepted results complete the task (and set the phase to `complete` when every task is closed); rejected
  results reopen the task for bounded corrective work until `max_attempts`, then fail it and add one bounded corrective
  task. A task can never be completed through `task_update` alone, and an agent's claim of success is not evidence.
- **Transactional compaction** (`compact`): under the state lock, persists state and active agents, writes a versioned
  checkpoint, records `compaction.started`, runs Durable's own summarization with the conductor's instructions and
  preserved topics, verifies the summary was admitted, reconciles running tasks, records completion (with tokens before
  and after) and releases the lock. A `beforeCompact` hook checkpoints the state before any automatic compaction
  (threshold or overflow) too.
- **Automatic post-compaction reinjection**: an always-installed prompt section renders a bounded digest (≤ 5.2k
  characters) of the skill, the objective and acceptance criteria, constraints, phase, checkpoint, a bounded active-task
  list, active agents, verified knowledge, next actions and context use before every request. After a compaction the
  next request of the same run carries it automatically and the run continues without a new user message; the model
  never has to remember to reload the files.
- **Recovery**: `recover` loads the newest valid checkpoint (skipping corrupt ones), reads the journal after it,
  reconciles every RUNNING task without blindly re-running it (a live lease is kept; a dead lease returns to READY with
  its attempt kept; an agent that already finished moves its task to AWAITING_VALIDATION and writes its result files; a
  task that never started goes back to READY), closes an interrupted compaction as failed, marks orphan agents unknown,
  and writes a recovery checkpoint.
- **Budgets and safe suspension**: limits for total, per-task and per-agent tokens, concurrent agents, attempts,
  execution time and delegation depth. `status`, `next_tasks`, `delegate` and `budget` check the Durable usage ledger
  against them; exhaustion persists the phase `budget_exhausted`, journals it and refuses further delegation until
  `budget` raises the limit and resumes.
- **Knowledge with provenance**: `knowledge` records verified findings, working assumptions, open questions and
  superseded conclusions in `KNOWLEDGE.md` (decisions and architecture also in `DECISIONS.md`); only verified entries
  are shown to delegated agents and in the prompt section.
- **One concise skill**: the same text written to `.conductor/SKILL.md` on `init`, shipped in
  `docs/SKILL.md` (with Pi Roam skill front matter) for copy to a skills folder, and kept small in the prompt section.

## Settings

- **Place policy** (Conductor tools thing, Settings page): defaults new objectives start from, caps/guardrails a
  project cannot exceed, presets (Economy, Balanced, Thorough), allowed profiles, human-only paths, forbidden subagent
  tools, validation-command permission and raw policy JSON. Basic/Advanced/Expert views, saved per field.
- **Project configuration** (`.conductor/config.json` version 2): planning, scheduling, context/compaction/prompt,
  delegation, model routing, validation, budgets, recovery, knowledge and observability. Every value is clamped against
  the place policy and `status`/`configure`/`budget` report requested vs effective plus the clamp reasons. Version 1
  files migrate on read; newer versions are shown read-only.
- **Session Conductor panel**: a pill above the composer (configurable through `observability.showPill` and
  `pillDetails`) opens Overview (phase, task counts, context meter, budgets, agents, notices, checkpoint), Plan
  (read-only task graph), Settings (deep project editor with group navigation, Basic/Advanced/Expert, search, computed
  strip, clamp notes, per-field save and Undo, preset/reset confirmations, raw JSON import/export) and Journal; the
  footer previews the reinjected prompt section and runs a self-check.

## Install

From this repository (all extensions are loaded from the folder source) or from npm once published:

```sh
pi-roam plugin install npm:@apoapostolov/pi-roam-conductor
```

Requires Pi Roam `^1.12.0`. Delegation (`delegate`, `agents`, `agent_send`, `agent_stop`) additionally needs the
built-in **Subagents** plugin loaded and its thing switched on for the session, and the session needs a working folder
on a machine (the conductor writes `.conductor/` there and refuses to guess one). Code mode is the agents' way to
call the tools, so it must be on.

## Use

Ask the main agent for a complex objective that will span context windows, agents or days. It calls `init` once to
establish the state, shapes the task graph with `task_add`, picks work with `next_tasks`, delegates bounded tasks with
`delegate`, validates results with `validate`, compacts with `compact` when the context grows, and calls `recover` after
a crash or restart. The full skill is in `docs/SKILL.md`.

The model's prompt gains a bounded `conductor` section automatically when the conductor tools are callable: once
initialised it carries the objective, constraints, checkpoint, open tasks, agents and next actions after every
compaction.

## Read more

- [`docs/capability-matrix.md`](docs/capability-matrix.md) — what Pi Roam already had (NATIVE, EXPOSABLE, EXTENSION,
  CORE CHANGE) verified against the installed source and runtime behaviour, and what this plugin uses for each need.
- [`docs/architecture.md`](docs/architecture.md) — the deterministic control plane, the probabilistic reasoning plane,
  the state layout, the compaction transaction, scheduling, verification and recovery.
- [`docs/configuration.md`](docs/configuration.md) — `config.json` version 2 (planning, scheduling, context/prompt/
  compaction, delegation, model routing, validation, budgets, recovery, knowledge, observability), the place policy
  with its defaults/caps/guardrails, presets, clamping, the session panel and every tool's arguments and answers.
- [`docs/limitations.md`](docs/limitations.md) — exact limits and what is approximated, with the closest reliable
  behaviour implemented for each.
- [`docs/testing.md`](docs/testing.md) — how each specification test (A–J) is covered and what was mocked.
- [`docs/settings-design.md`](docs/settings-design.md) — the design proposal for deep settings: place-level policy and
  defaults, the project panel, the full setting catalog, presets, controls, validation, storage and rollout slices.
- [`docs/SKILL.md`](docs/SKILL.md) — the reusable conductor skill.

## Upgrade and uninstall

- The plugin ships without stored things to migrate; the tools kind (`apo.conductor.tools`) and its switches value
  are declared with `toolSwitches`/`switchesValue`. Re-run the checks and `pi__control__plugins__apply` after edits.
- The orchestration state lives in each session's working folder, not in Pi's store: upgrading the plugin never touches
  `.conductor/`. Delete `.conductor/` in a folder to start that project over.
- Uninstall: `pi-roam plugin remove apo.conductor` (or turn the extension's folder off / remove the package). The
  `.conductor/` folders stay where they are; nothing else holds plugin rows.

## Checks

From this folder: `npm run format`, `npm run check`, `npm test`.
