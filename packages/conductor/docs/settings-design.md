# Conductor Settings — Design Proposal

Status: proposal (not implemented). Scope: who may configure the Conductor, where each setting lives, what every
setting means, and how people change it at length without losing safety or clarity.

The Conductor currently has 25 configuration fields in `.conductor/config.json` written by `init` and changed by
the agent through `budget({ change })`; the only human control is the tool switches of the `apo.conductor.tools`
kind. This proposal makes every behaviour the plugin enforces a named, explained, validated setting, editable from two
surfaces — a place-level **Conductor Settings** page and an in-session **Conductor panel** — under a single
override chain, with presets for quick starts and an Expert layer for everything else.

## 1. Principles

1. **Two owners, one resolution rule.** Policy (what agents may ever do, and the defaults for new orchestrations)
   lives in a Pi Roam thing at Pi and places, inherited and lockable like every other setting. Project tuning (the
   values of one working folder's orchestration) lives in `.conductor/config.json` so it stays portable and part of
   the project. The effective value is always `clamp(project, policy cap) ?? policy default ?? built-in default`, and
   the UI shows which layer won.
2. **Depth without a wall.** Basic, Advanced and Expert views of the same schema; a search box; presets; every row has
   a one-line "what it does" and a "when it applies" hint. Expert reveals raw JSON, experimental flags and
   policy-only guardrails.
3. **No silent clamping.** A value the policy caps is shown clamped with why; an agent change that was clamped
   returns `requested`, `effective` and `clampedBy`; the journal records both.
4. **Settings are explainable and previewable.** Computed values (effective context budget, limits in force) are
   shown live; the exact prompt digest the model will receive can be previewed before saving; a self-check validates
   models, paths and rules.
5. **Every change is durable and attributable.** Edits go through the worker's state lock, are journalled with the
   actor (person or agent) and old/new value, and can be checkpointed. Validation never allows a configuration that
   breaks recovery.
6. **Core guarantees are not switches.** The completion guard (no COMPLETED without a verification), the evidence
   rule, dependency cycles and atomic writes are fixed; the UI shows them read-only with a lock glyph so a person sees
   they are guarantees, not oversights.

## 2. Today, and what changes

| Today | Proposed |
| --- | --- |
| `.conductor/config.json` (version 1, 25 flat fields: budgets, context, modelRouting, leaseMs, autoContinue, maxAgentsListed, maxTasksInPrompt) | `.conductor/config.json` version 2: the same fields under the same paths plus new groups (`scheduling`, `delegation`, `validation`, `recovery`, `knowledge`, `prompt`, `observability`, `storage`, `ui`) with a migration from version 1 |
| Changed by the agent through `budget({ change })` only | Changed by people in the project panel and by the agent through `configure`/`budget`; both go through one resolver and the same validator |
| Tool kind `apo.conductor.tools` has 17 switches only, no Settings page | The same kind (version 2) adds a **policy value** per thing, a Settings page (`switchesPage` + `more`) and the override/inherit/lock behaviour of every thing |
| No in-session UI | A status pill above the composer and an Conductor panel (Overview, Plan, Settings, Journal) with the deep Settings tab |
| Fixed compaction behaviour | Compaction policy and instructions become configurable where the runtime allows (see §7); the prompt digest's blocks and caps become settings |

## 3. Where the user customizes

### 3.1 Conductor Settings (place-level policy and defaults)

Opened like any agent tools kind: **Settings → Agent tools → Conductor** at Pi or any place (Override here,
Disable here, lock in `pi.json` work as the things layer already does). The page is built with `switchesPage(... more:
ConductorPolicySettings)`, so the tool switches come first, then the policy sections.

```text
┌ Conductor ───────────────────────────────────────────────────────────────┐
│ Durable task graph, delegation, compaction and recovery under .conductor.│
│ [Search settings…]                                                          │
├ Tools ──────────────────────────────────────────────────────────────────────┤
│ ▾ Plan & track   (7 switches)                                               │
│ ▾ Delegate       (4 switches)                                               │
│ ▾ Durability     (3 switches)                                               │
│ ▾ Quality & records (3 switches)                                            │
│   Agents pick their own tools                            [switch]          │
├ Defaults for new orchestrations ────────────────────────────────────────────┤
│ Profile for new objectives      [Balanced ▾]                                │
│ Concurrency limit               [1 · 2 · 3 · 5 · 8]  3 agents               │
│ Default attempts per task       [1 · 2 · 3 · 5]     3                       │
│ Context ceiling                 [100k · 128k · 250k · 500k] 250,000 tokens  │
│ Compaction summary instructions [Edit…]              312 characters         │
│ Model routing                   [Light] [General] [Reasoning] [Verification]│
│ …                                                                           │
├ Guardrails (caps a project cannot exceed) ──────────────────────────────────┤
│ Highest concurrency allowed     [1 · 2 · 3 · 5 · 8]  no limit               │
│ Highest total token budget      [none · 100k · 1M · 5M] no limit            │
│ Allow delegating to subagents   [switch] on                                 │
│ Require independent verification [Off · Optional · Critical · High+] Off     │
│ Allow validation commands       [switch] off (Expert)                       │
│ …                                                                           │
├ Advanced ───────────────────────────────────────────────────────────────────┤
│ ▸ Presets and what they set                                                 │
│ ▸ Reset every setting to Pi's defaults                                      │
│ ▸ Raw policy JSON                                          [View / Edit]    │
└─────────────────────────────────────────────────────────────────────────────┘
```

- Pi's Conductor thing is the default; a place overrides it whole (Override here) or hides it (Disable here);
  values inherited from above appear read-only with **From Global · read only here** — the things layer's existing
  behaviour. `pi.json` can lock the thing: `{ "kinds": { "apo.conductor.tools": { "value": { ... }, "lock": true } } }`.
- The Basic view shows: tool switches, Profile for new objectives, concurrency, attempts, context ceiling and the five
  model routing slots. "Show all settings" moves to Advanced; "Expert" reveals raw JSON, experimental flags and the
  guardrail caps that are rarely changed.
- Every policy row saves immediately on change; a multi-field change (raw JSON, reset, preset) is one action with a
  confirmation naming how many fields it writes.

### 3.2 Conductor panel (a session's project settings and live status)

A composer part (like Todo's pill) places an **Conductor pill** above the composer in any session whose working
folder has `.conductor/` (or when the conductor tools are callable):

```text
        Conductor · Running · 2/7 tasks · Context 43%
```

It opens the Conductor panel (a sheet/pane; on a phone a full-height `RowSheet`), with four tabs:

- **Overview** — objective, phase, task counts, ready/running/awaiting, active agents with status, context meter
  against the effective budget, budget meters (tokens, cost, time, agents), last checkpoint, recent events, and the
  actions: Pause/Resume, Run recovery, New checkpoint, Compact now, Open settings.
- **Plan** — the task graph grouped by state, read-only here (task edits stay with the agent and the `task_*` tools;
  a future slice may add add/cancel from the panel).
- **Settings** — the deep editor of `.conductor/config.json` described below, with the same search, Basic /
  Advanced / Expert selector and computed summary strip. This is where "customize in great depth" lives per project.
- **Journal** — the last N journal events with type, task/agent and time; a link to the files.

Also: command menu entries **Conductor settings…** and **Conductor status…**; a link on the conductor tool
cards; and when the phase becomes `budget_exhausted` or a recovery finds something, the pill shows a warning glyph and
the Overview opens with the exact reasons and a **Review limits** shortcut to Settings.

### 3.3 Agent-facing configuration

The agent keeps `budget({ change })` and gains `configure({ change?, profile? })` (same schema, same resolver). It can
propose tuning — e.g. raise a per-task budget, route verification to another model — but policy caps apply. The answer
is `{ requested, effective, clamped: [{ path, requested, effective, why }], config }`, so the model knows what took
effect and the prompt section updates on the next request. The agent cannot change place policy, tool switches or
project settings marked `humanOnly` (see §7, Safety).

## 4. The whole setting catalog

Scopes: **P** = policy (place thing), where `default` is the policy default for new projects and `cap` is the ceiling
a project may not exceed; **J** = project (`.conductor/config.json`); **F** = fixed core guarantee (shown, not
editable). Unless noted, every setting is an optional policy default + cap and a project value. Defaults shown are the
proposed built-in defaults (superset of today's).

### 4.1 Basics and presets

| Setting (JSON path) | Type / default | Scope | UI control | What it does |
| --- | --- | --- | --- | --- |
| `profile` | enum `economy`, `balanced`, `thorough`, `custom` · `balanced` | J (policy picks `defaultProfile`, `allowedProfiles`) | Dropdown | Applies a named bundle to the project settings; editing any field sets `custom`; `custom` never hides what changed (a "differs from Balanced in 4 settings" link lists them) |
| `storage.dir` | path · `.conductor` | J (P may cap to must-keep default) | Text row, Expert | Folder under the working folder that holds the state |
| `autoContinue` | bool · `true` | P default, J | Switch | Reserved for idle continuation after a compaction; today run-continuation is native — the row says "applies from a version that supports idle continuation" |

Presets are documented in §6.

### 4.2 Planning and the task graph

| Setting | Type / default | Scope | UI control | What it does |
| --- | --- | --- | --- | --- |
| `planning.defaultTaskPriority` | enum `low`, `normal`, `high`, `critical` · `normal` | P default, J | Dropdown | Priority a task gets when `task_add` omits one |
| `planning.maxTasksPerAdd` | int 1–200 · `50` | P default + cap | Number | Most tasks one `task_add` call may add |
| `planning.maxTasksPerGraph` | int or null · `200` | P cap, J | Number | Refuses new tasks past this many; null unlimited |
| `planning.maxOpenTasks` | int or null · `null` | P default, J | Number | Advisory guard: `status` warns and the skill stops planning when open (non-terminal) tasks exceed it |
| `planning.requireAcceptanceCriteria` | bool · `true` | P cap; J only if policy allows | Switch | When on, `task_add` refuses a task without at least one acceptance criterion (today only `validate` downgrades) |
| `planning.requireRequiredArtifacts` | bool · `false` | P default, J | Switch | When on, `task_add` refuses a task that names no required artifact |
| `planning.defaultTokenBudget` | int or null · `null` | P default, J | Number (tokens) | Token budget given to a task that omits `token_budget` |
| `planning.allowCancelledDependency` | bool · `false` | P cap, F when false? core allows blocked state | Switch | Off: a task depending on a cancelled dependency is reported blocked and cannot be made READY; on: the dependency is ignored (Expert) |
| `planning.allowCycles` | bool · `false` | F, read-only | Value row + lock | Always off — prevented deterministically |

### 4.3 Scheduling and execution

| Setting | Type / default | Scope | UI control | What it does |
| --- | --- | --- | --- | --- |
| `scheduling.maxConcurrentAgents` | int 1–16 · `3` | P default + cap, J | Limit presets + custom | Free concurrency slots in `next_tasks` and the active-agent limit in `delegate` |
| `scheduling.leaseMinutes` | int 1–720 · `30` | P default + cap, J | Presets (5, 15, 30, 60, 240) + custom, shown in minutes | Lease a RUNNING task holds on its agent (`leaseMs` in milliseconds is kept in the schema and formatted here) |
| `scheduling.leaseRenewal` | bool · `true` | P default, J | Switch | When the conductor sees an agent answer or runs `agents`, renew that agent's lease |
| `scheduling.priorityOrder` | ordered list of priorities · critical, high, normal, low | P default, J (Expert) | Reorderable list (move up/down) | Order the scheduler weighs priority first by |
| `scheduling.useCriticalPath` | bool · `true` | P default, J | Switch | Tie-break by longest downstream chain (critical path) |
| `scheduling.criticalPathWeight` | 0–5 · `1` | P default, J (Expert) | LimitRow 0–5 step 1 | How much a longer chain outweighs a lower priority (0 = priorities only) |
| `scheduling.roleConcurrency` | map role → int · `{}` | J | Repeatable rows | Extra per-role limit on active agents (e.g. at most 1 `reviewer`) |
| `scheduling.worktreeIsolation.enabled` | bool · `false` | P cap, J (Expert, experimental) | Switch | When implemented: each implementation task delegated with `persistence_mode: "ephemeral"` and role `implement` gets its own Git worktree; off keeps today's shared folder |
| `scheduling.worktreeIsolation.branchPrefix` | string · `conductor/` | J (Expert) | Text | Branch name prefix for worktrees |
| `scheduling.worktreeIsolation.requireIntegrationTask` | bool · `true` | J (Expert) | Switch | Adds an integration task before dependent merge tasks |

### 4.4 Context and compaction

| Setting | Type / default | Scope | UI control | What it does |
| --- | --- | --- | --- | --- |
| `context.targetCeilingTokens` | int · `250000` | P default + cap, J | Presets (100k, 128k, 250k, 500k) + custom | Configured context ceiling; effective budget = min(this, model limit) − reserves |
| `context.reservedOutputTokens` | int · `16000` | P default, J | LimitRow | Room kept for the answer |
| `context.reinjectionTokens` | int · `4000` | P default, J | LimitRow | Room reserved for the prompt digest |
| `context.safetyMarginTokens` | int · `8000` | P default, J | LimitRow | Safety margin |
| `context.softRatio` | 0–1 · `0.75` | P default, J | Percentage row | Compaction urgency `soft` at this share of the effective budget |
| `context.hardRatio` | 0–1 · `0.9` | P default, J | Percentage row | Urgency `hard`; validated ≥ soft |
| `context.estimateCharsPerToken` | 2–8 · `4` | J (Expert) | Number | Characters per token used for the approximate context estimate shown in `status` |
| `context.modelOverrides` | list of `{ match: "provider/model" or provider, contextWindow?, ceiling?, softRatio?, hardRatio? }` · `[]` | P default, J | Repeatable table | Per-model limits when the session model differs from the default |
| `context.compaction.instructions` | multiline string · built-in keep-list | P default, J (Advanced) | Textarea with character count | Extra summarization instructions Durable receives on every compaction (empty = none) |
| `context.compaction.preserveTopics` | list of strings · `[]` | P default, J | Chips / repeatable rows | Topics appended as "Preserve above all: …" |
| `context.compaction.keepRecentTokens` | int or null · `null` | P default + cap, J (Advanced) | LimitRow; null = Durable's policy | Kept verbatim on compaction (wired through `HarnessSettings.compaction` only when set and owned; otherwise shown read-only with the effective Durable value) |
| `context.compaction.reserveTokens` | int or null · `null` | P default, J (Advanced) | LimitRow | Durable's compaction reserve; null = Durable's policy |
| `context.compaction.backgroundTokens` | int or null · `null` | P default, J (Advanced) | LimitRow | Background compaction threshold; 0 disables background compaction |
| `context.compaction.proactiveAdvisory` | bool · `true` | J | Switch | The skill and prompt line mention urgency `soft`/`hard`; off hides the urgency hint (Durable's threshold still compacts) |
| `context.prompt.maxChars` | int 2000–20000 · `5200` | P default + cap, J | LimitRow | Hard bound of the `conductor` prompt section |
| `context.prompt.maxOpenTasks` | int 3–50 · `12` | P default, J | LimitRow | Open tasks listed (rest referenced to `TASKS.md`) |
| `context.prompt.maxAgents` | int 0–20 · `8` | P default, J | LimitRow | Agents listed |
| `context.prompt.maxVerifiedKnowledge` | int 0–20 · `5` | P default, J | LimitRow | Verified knowledge entries listed |
| `context.prompt.maxObjectiveChars` | int 120–2000 · `360` | P default, J | LimitRow | Objective shown before truncation |
| `context.prompt.blocks` | map block → bool · all true (`skill`, `objective`, `acceptanceCriteria`, `constraints`, `phase`, `checkpoint`, `counts`, `tasks`, `agents`, `knowledge`, `nextActions`, `context`) | P default, J (Advanced) | Group of switches | Which blocks the digest renders (minimum: `skill`, `objective`, `phase`) |
| `context.prompt.showAssumptionCount` | bool · `false` | J | Switch | Adds "N unverified assumptions in KNOWLEDGE.md" |

The compaction rows marked "when wired" are flagged in the UI: they only take effect if the worker can own Durable's
compaction policy (`HarnessSettings.compaction`), which today no plugin claims; the proposal includes claiming it with
a live watchable derived from the project config, falling back to Durable's defaults when unset.

### 4.5 Delegation, subagents and models

| Setting | Type / default | Scope | UI control | What it does |
| --- | --- | --- | --- | --- |
| `delegation.defaultPersistenceMode` | `ephemeral` \| `persistent` · `ephemeral` | P default, J | Dropdown | How `delegate` treats an agent when the call omits the mode |
| `delegation.defaultContextMode` | `fresh` \| `fork` · `fresh` | P cap (`allowFork`), J | Dropdown | Start context for a spawned subagent |
| `delegation.allowFork` | bool · `true` | P cap | Switch (guardrail) | When off, projects cannot choose `fork` |
| `delegation.waitByDefault` | bool · `false` | P default, J | Switch | Whether `delegate` waits for the result when the call omits `wait` |
| `delegation.autoArchiveEphemeral` | bool · `true` | P default, J | Switch | Archive an ephemeral agent after its result is ingested |
| `delegation.defaultTools` | list or `null` (all) · `null` | P default + cap (ceiling), J | Tool picker list | Tools a subagent gets when `delegate` omits `tools` |
| `delegation.forbidTools` | list · `[]` | P cap only | Tool picker list | Tools a subagent may never receive (intersected with the ceiling, refused with a note) |
| `delegation.maxDelegationDepth` | int · `1` | P cap, F effectively | Value row | Documented as 1 today because conductor tools are main-only; kept for a future nested orchestration |
| `delegation.maxInstructionsChars` | int 200–20000 · `4000` | P default, J | LimitRow | Bound of `instructions` accepted by `delegate` |
| `delegation.contextPackage` | map of booleans/caps: `constraints` true, `decisions` `6`, `verifiedKnowledge` `6`, `dependencies` true, `requiredArtifacts` true, `resultContract` true, `entryLimits` 200 chars | P default, J (Advanced) | Switches + small numbers | What the task context package includes and how much of each |
| `delegation.roles` | list of `{ role, match, instructions?, model?, tools?, persistenceMode? }` · `[]` | J (Advanced) | Repeatable cards with Add/Remove | Role templates: when `delegate.role` matches, defaults fill `instructions`, `model`, `tools`, persistence |
| `modelRouting.light` | model reference or null · `null` | P default, J | ModelPicker | Model for light roles / low priority tasks |
| `modelRouting.general` | model reference or null · `null` | P default, J | ModelPicker | Model for bounded implementation tasks |
| `modelRouting.reasoning` | model reference or null · `null` | P default, J | ModelPicker | Model for architecture, planning, debugging, critical tasks |
| `modelRouting.verification` | model reference or null · `null` | P default, J | ModelPicker | Model for verification/review/test/audit roles |
| `modelRouting.byPriority` | map priority → model or null · `{}` | P default, J (Advanced) | Four ModelPickers | Overrides routing by task priority |
| `modelRouting.fallback` | model reference or null · `null` | P default, J | ModelPicker | When a routed model is not offered in the session, use this instead (never silently switch provider: the fallback is explicit or the delegate refuses) |
| `modelRouting.escalateAfterAttempt` | int or null · `null` | P default, J | LimitRow | On a retry past this attempt number, route to `reasoning` model |
| `modelRouting.recordForTuning` | bool · `true` | P default, J | Switch | Journal chosen model and route on `agent.spawned` (today always recorded) |

Model references use the session's `ModelPicker` when a session exists, and a provider/model picker composed from the
place's model providers when editing place defaults; a raw `provider/modelId` text row appears in Expert.

### 4.6 Verification and quality

| Setting | Type / default | Scope | UI control | What it does |
| --- | --- | --- | --- | --- |
| `validation.requireEvidence` | bool · `true` | F (policy can only show locked on) | Switch disabled | The evidence rule; core guarantee |
| `validation.minEvidenceItems` | int 1–20 · `1` | P default, J | Number | How many evidence items PASS/PASS_WITH_WARNINGS need |
| `validation.minEvidenceChars` | int 0–200 · `0` | P default, J (Advanced) | Number | Minimum length of an evidence item (guards "done") |
| `validation.requireCriteriaForPass` | bool · `true` | P cap, J if allowed | Switch | Off: PASS with no acceptance criteria stays PASS instead of downgrading to PASS_WITH_WARNINGS |
| `validation.checkRequiredArtifacts` | bool · `true` | P default, J | Switch | Checks required artifacts exist on validate |
| `validation.independentVerifier` | enum `off`, `optional`, `critical`, `high` · `off` | P default + cap, J | Dropdown | When not `off`, `status`/`next_tasks`/skill require a separate verifier agent (a `verifier` role subagent) for tasks at that priority or above before `validate` accepts a PASS from the implementing agent; `allowSelfValidation` then controls whether self-reported PASS is allowed at all |
| `validation.allowSelfValidation` | bool · `true` | P cap, J | Switch | Off: only a validation recorded by a different agent/role can pass a task |
| `validation.correctiveTask.enabled` | bool · `true` | P default, J | Switch | After attempts are exhausted on rejected validation, create one corrective task with its own budget |
| `validation.correctiveTask.maxAttempts` | int 1–10 · `2` | P default, J | Number | Attempts of that corrective task |
| `validation.correctiveTask.priority` | priority · `high` | P default, J | Dropdown | Its priority |
| `validation.commands` | list of `{ name, command, required, timeoutMs }` · `[]` | P cap `allowValidationCommands`, J (Expert) | Repeatable table | Deterministic checks run by `validate` on the session's machine before recording the verdict (e.g. `npm test`); any required command failing forces FAIL; output kept as evidence |
| `validation.allowValidationCommands` | bool · `false` | P cap | Switch (guardrail) | Master permission for `validation.commands`; when off, projects cannot add commands |
| `validation.commandTimeoutMs` | int 1000–600000 · `120000` | P default + cap, J | LimitRow | Default timeout for those commands |

### 4.7 Budgets and resources

| Setting | Type / default | Scope | UI control | What it does |
| --- | --- | --- | --- | --- |
| `budgets.maxTotalTokens` | int or null · `null` | P default + cap, J | LimitRow (tokens, null = unlimited) | Session token limit before safe suspension |
| `budgets.maxTaskTokens` | int or null · `null` | P default + cap, J | LimitRow | Per-task limit checked against the task's metered spend |
| `budgets.maxAgentTokens` | int or null · `null` | P default + cap, J | LimitRow | Per-agent limit |
| `budgets.maxCostUsd` | number or null · `null` | P default + cap, J | LimitRow in USD | Monetary limit from the usage ledger's cost (when the provider reports it) |
| `budgets.maxExecutionMs` | int or null · `null` | P default + cap, J | LimitRow in hours/minutes | Wall-clock limit from `init` |
| `budgets.maxAttempts` | int 1–20 · `3` | P default + cap, J | Number | Default attempts for a new task (today `planning` default; kept under `budgets` for compatibility) |
| `budgets.maxCompactions` | int or null · `null` | P default + cap, J | Number | Most compactions allowed in one objective |
| `budgets.softWarningRatio` | 0–1 · `0.8` | P default, J | Percentage | At this share of any limit, `status` and the pill warn and notify (once) |
| `budgets.onExhaustion` | `suspend` \| `finishCurrent` · `suspend` | P default, J | Dropdown | Whether exhaustion suspends immediately or lets the currently running task be validated before suspending (Expert) |
| `budgets.suspendOnCostOverflow` | bool · `true` | P default, J | Switch | Whether exceeding `maxCostUsd` suspends like token limits |

### 4.8 Recovery and durability

| Setting | Type / default | Scope | UI control | What it does |
| --- | --- | --- | --- | --- |
| `recovery.autoRecoverOnOpen` | bool · `false` | P default, J | Switch | Runs `recover` automatically when a worker opens a session whose state has a pending compaction or RUNNING tasks older than their lease |
| `recovery.leaseExpiryPolicy` | `release` \| `fail` \| `keepBlocked` · `release` | P default, J | Dropdown | How `recover` treats a dead lease: READY with attempt kept (today), FAILED with a failure category, or BLOCKED for a person's decision |
| `recovery.interruptedCompaction` | `countFailed` \| `keepPending` · `countFailed` | P default, J | Dropdown | Today's behaviour (failed counter) or keep it pending for settlement |
| `recovery.autoContinueAfterRecover` | bool · `true` | P default, J | Switch | After `recover` finds ready tasks while the phase is `executing`, does the skill instruct continuing immediately (always) — setting controls the `recover` answer's hint and an optional continuation notice |
| `recovery.checkpointOn` | map → bool: `taskCreated` false, `taskCompleted` true, `taskFailed` true, `delegation` true, `settingsChange` true, `compaction` true (fixed), `automaticCompaction` true (fixed) | P default, J (Advanced) | Group of switches | Which mutations write a checkpoint |
| `recovery.maxCheckpoints` | int 5–200 · `20` | P default, J | LimitRow | Checkpoints kept; the oldest are pruned |
| `recovery.periodicCheckpointMinutes` | int or null · `null` | P default, J | Number | If set, a checkpoint is written when a tool call finds one older than this |
| `recovery.journalRetentionDays` | int or null · `null` | P default, J | Number | If set, `recover`/`status` trims journal lines older than this (never trims events referenced by the checkpoint) |
| `recovery.journalLevel` | `minimal` \| `standard` \| `verbose` · `standard` | P default, J | Dropdown | Which event types are appended: minimal (lifecycle, compaction, recovery, validation), standard (adds every task/agent event), verbose (adds claim/rollback and config events) |
| `recovery.resultRetention` | `keep` \| `archiveAfterDays` · `keep` | J (Expert) | Dropdown | Keep results forever, or move acknowledged old results under `archive/` |

### 4.9 Knowledge

| Setting | Type / default | Scope | UI control | What it does |
| --- | --- | --- | --- | --- |
| `knowledge.requireProvenanceForVerified` | bool · `true` | F (locked) | Switch disabled | A `verified` entry requires provenance |
| `knowledge.maxContentChars` | int 200–20000 · `6000` | P default, J | LimitRow | Longest knowledge content accepted |
| `knowledge.kindsEnabled` | list of kinds · all | P default, J (Advanced) | Group of switches | Which kinds `knowledge` accepts |
| `knowledge.consolidation.enabled` | bool · `false` | P default, J (Expert) | Switch | Periodic consolidation: when entries pass `everyNEntries`, a model pass proposes superseding/merging entries (never auto-verifies) |
| `knowledge.consolidation.everyNEntries` | int 5–100 · `25` | J (Expert) | Number | Entry threshold for that pass |
| `knowledge.consolidation.model` | model reference or null · `null` | J (Expert) | ModelPicker | Model used for consolidation |

### 4.10 Observability

| Setting | Type / default | Scope | UI control | What it does |
| --- | --- | --- | --- | --- |
| `observability.showPill` | bool · `true` | J (per session property? stored in config; visible to all people in the session) | Switch | Show the Conductor pill above the composer |
| `observability.pillDetails` | list of `phase`, `progress`, `context`, `budget` · all | J | Multi-check | What the pill line shows |
| `observability.notifyOn` | map → bool: `budgetWarning` true, `budgetExhausted` true, `taskFailed` true, `validationFailed` false, `compactionFailed` true, `objectiveComplete` true, `recoveryFindings` true | P default, J | Group of switches | Which events send a notice in the session (as a plugin message the agent and people see) |
| `observability.verboseToolCards` | bool · `false` | J | Switch | Tool cards show task titles and args instead of only the verb |
| `observability.journalInPanel` | int 20–500 · `100` | J | LimitRow | Events shown on the Journal tab |

### 4.11 Safety and approvals (policy only; guardrails a project cannot loosen)

| Setting | Type / default | Scope | UI control | What it does |
| --- | --- | --- | --- | --- |
| `safety.allowProjectEditsByAgent` | bool · `true` | P | Switch | Whether the session's main agent may change project settings through `configure`; off makes project settings human-only |
| `safety.humanOnlyPaths` | list of JSON paths · budget and safety paths | P | Path picker (Expert) | Settings the agent may never change even when `allowProjectEditsByAgent` is on (default: all `budgets.*`, `validation.*`, `safety.*`) |
| `safety.onlyFolders` | list of folder paths or prefixes · `[]` (everywhere) | P | Path list | Where orchestration is allowed; other folders' tools refuse to init |
| `safety.requireApprovalAboveTokens` | int or null · `null` | P | LimitRow | Before delegating a task estimated above this many tokens, the agent is instructed to ask a person (advisory; the skill enforces) |
| `safety.requireApprovalForObjectiveCompletion` | bool · `false` | P | Switch | When on, the skill stops at phase "awaiting person sign-off" after all tasks complete instead of finishing silently |
| `safety.protectUncommittedChanges` | bool · `true` | P (Expert) | Switch | Instructs delegated implementation agents never to overwrite uncommitted changes, and `delegate` adds the warning to the context package |
| `safety.forbidExternalPublish` | bool · `true` | P (Expert) | Switch | Adds the external-publication prohibition to the context package and prompt skill |
| `safety.redactSecretsInState` | bool · `true` | F/IP | Switch disabled | Results/evidence are scanned for Pi vault secret values before writing (proposal: scan against vault references when available) |

### 4.12 Advanced / Expert only

- **Raw JSON** editors for the policy value (place) and project config (panel), monospace, schema validation on input,
  unknown-key warnings with a one-click remove, Apply disabled until valid, diff count before applying.
- **Export / Import**: copy project config JSON to the clipboard or download; paste to validate and apply (a preview
  lists changed paths and clamping).
- **Reset**: per row reset to policy default; per group reset; whole project reset to policy defaults; whole policy
  reset to Pi defaults — each behind a confirmation that names the number of fields changed.
- **Experimental flags** (shown with an amber "Experimental" tag, only in Expert, and only when policy allows):
  `worktreeIsolation`, `validation.commands`, `knowledge.consolidation`, `idleAutoContinue`,
  `backgroundCompactionPolicy`.
- **Self-check** button: runs `validateConfig` + policy clamp + model availability + folder writability and lists
  pass/warn/fail lines.
- **Preview prompt section**: renders `renderPromptSection` for current saved state.

## 5. How values resolve

For each field, in order:

1. **Hard core** (F): fixed by the plugin; the UI shows it read-only with a lock and a reason ("required for reliable
   completion"). Policy cannot change it.
2. **Policy cap** (P): if set, the project's value is clamped: numbers above the cap become the cap; lists are
   intersected with the cap (tool lists, kinds); a boolean guardrail `false` wins over a project `true`; enums outside
   the cap fall back to the cap.
3. **Project value** (J): from `.conductor/config.json` (or the live draft in the panel is not applied until each
   field's save succeeds).
4. **Policy default** (P): the place's policy default for new orchestrations, when the project field is absent.
5. **Built-in default**: the table above.

`ConductorConfigShape` keeps every field present in `config.json` after `init` (resolved values at init time);
changing place policy later does not rewrite existing project files, but the effective resolution at each read still
applies policy caps and refuses values over them (so tightening a place policy takes effect at once). The project
panel shows two lines for a clamped row: the saved project value struck through and "Effective: 3 — capped by place
policy". The agent's `configure` answer carries the same information.

Journal event shape:

```json
{ "type": "config.updated", "data": { "actor": "person:01a2…" | "agent", "paths": ["scheduling.maxConcurrentAgents"], "requested": {"scheduling.maxConcurrentAgents": 8}, "effective": {"scheduling.maxConcurrentAgents": 3}, "clamped": [{"path":"scheduling.maxConcurrentAgents","cap":3}] } }
```

## 6. Presets

Presets write a bundle of project values; the panel marks the profile `custom` and lists the differing fields once any
field is edited. Policy chooses `defaultProfile`, `allowedProfiles` and optional caps.

| Key values | Economy | Balanced (default) | Thorough |
| --- | --- | --- | --- |
| `scheduling.maxConcurrentAgents` | 1 | 3 | 5 |
| `budgets.maxAttempts` | 2 | 3 | 5 |
| `context.targetCeilingTokens` | 150,000 | 250,000 | 300,000 |
| `context.softRatio` / `hardRatio` | 0.80 / 0.92 | 0.75 / 0.90 | 0.65 / 0.85 |
| `budgets.maxTotalTokens` / `maxCostUsd` | null / null | null / null | null / null (set per project) |
| `modelRouting.light` / `general` | session model / null | null / null | null / null |
| `modelRouting.reasoning` / `verification` | null / null | null / null | null / null |
| `delegation.defaultPersistenceMode` | ephemeral | ephemeral | persistent |
| `delegation.waitByDefault` | true | false | false |
| `validation.independentVerifier` | off | off | `critical` |
| `validation.minEvidenceItems` | 1 | 1 | 2 |
| `validation.correctiveTask.maxAttempts` | 1 | 2 | 3 |
| `validation.commands` | `[]` | `[]` | `[]` (project fills) |
| `recovery.checkpointOn.taskCompleted` | false | true | true |
| `recovery.maxCheckpoints` | 10 | 20 | 50 |
| `context.prompt.maxOpenTasks` | 6 | 12 | 20 |
| `observability.notifyOn.validationFailed` | false | false | true |
| `knowledge.consolidation.enabled` | false | false | false |
| `scheduling.useCriticalPath` | true | true | true |

Profiles are data, not code: one table in `presets.ts` maps profile → partial config; the UI and `init({ profile })` use
the same table; a command-line/agent can pass `profile` to `init` or `configure`.

## 7. Controls, navigation and interaction details

### Field type → control

| Field type | Control | Behaviour |
| --- | --- | --- |
| Boolean | `SwitchRow` (Settings) / `CheckRow` (make form) | Saves on flip; pending state on row (`useAction`); failure shows `ErrorLine` under the row |
| Number with sensible presets | `LimitRow` after the group's rows | Presets ascend; current non-preset value appears as its own option; label uses units (tokens, minutes, %, USD); a `RowNote` below explains the tradeoff |
| Percentage | `LimitRow` presets (50/60/70/75/80/85/90/95 %) or `InputRow` | Shown as %; stored 0–1 |
| Single line text | `InputRow` with Save button only when dirty (idle-compact pattern); Enter submits | Inline error until valid; reverts on blur only via explicit discard |
| Multiline (instructions) | Elanor `TextArea` inside a `RowList` item (custom row) with char count and Save | Monospace not required; plain text |
| Enum | `Dropdown` row (Elanor `Dropdown` in a `RowList` item) | Options with optional subline; profile resets show confirm |
| Model reference | `ModelPicker` (session models) / provider-model picker at place; null row "Session model (runtime)" | Expert shows text `provider/modelId` with validation |
| String list | Repeatable rows with remove icon, optional up/down for order, "Add" row at the bottom | Enter adds; empty state explains examples (e.g. "e.g. failing tests, agent ids") |
| Tool list | Searchable picker of the session's tool names and namespaces + chips | Shows what the ceiling/forbidden lists intersect |
| Structured list (roles, model overrides, commands) | Collapsible cards inside a `RowList`-like stack: summary line, delete, edit fields; Add opens one empty card | Validation per card, error line on the card |
| Map of booleans | Group of `SwitchRow`s under a sub-heading | Each independently saved |
| JSON (Expert) | Monospace textarea + Validate + Apply + Format | Apply disabled while invalid; confirm if >3 paths change |

### Layout and navigation

- **Place Settings page** (`switchesPage` with `more`): one column; group headings (`RowHeading`) with a short
  description (`RowNote`); the tool switches first grouped by purpose; then "Defaults for new orchestrations";
  "Guardrails"; collapsible "Advanced". A **view level** segmented control (Basic · Advanced · Expert) sits above the
  search field; Basic shows tool switches + Profile + 5 headline settings; Advanced shows everything except
  experimental/raw JSON; Expert shows all.
- **Project panel Settings tab**: a narrow left column with group names and a "jump" anchor (`Overview` is a separate
  tab); the right scrolls the groups. On a narrow screen, a `RowSheet` with a group picker or stacked collapsible
  groups. The panel header is sticky: profile selector, search, view level, Saved indicator.
- **Top computed strip** (project panel): context budget formula with the effective number, active agents limit,
  state folder, configuration version, last changed by/when. Clicking a value jumps to its field.
- **Search**: filters rows by label, description, and JSON path; opening a result switches to the view level where the
  field is editable; no matches message names examples ("Try 'concurrency', 'compaction', 'verifier'").
- **Row anatomy**: label; control; one-line description; optional state line ("From Global · read only here",
  "Capped at 3 by place policy", "Applies to new delegations", "Needs `validation.commands` on"); reset icon when the
  value differs from the inherited default; lock icon when locked in `pi.json`.
- **Effect hints**: small muted text on rows whose change is not immediate: "Applies at the next delegation",
  "Applies to the next request's prompt", "Applies to new objectives only".
- **Accessibility**: every control reachable by keyboard with a visible focus ring; switch rows announce label and
  state; groups are headings in DOM order; errors use `ErrorLine` with aria-live; reduced motion respected; no
  hover-only controls.

### Confirmation and undo

- Single toggles/values save immediately, no confirmation; the row's saved state is announced.
- Destructive multi-field actions (apply preset, reset group/project/policy, raw JSON that changes >3 paths, lowering a
  guardrail cap below a project's current values) open a confirmation that lists the affected fields and what will be
  clamped; confirm button names the count ("Apply preset · 14 changes").
- While the panel is open, each saved change shows a transient "Saved · Undo" line that writes the previous value back
  (one-step undo per action). The journal keeps every change regardless.

## 8. Storage, API and code changes

### 8.1 Policy in the thing

Extend `ConductorToolsKind` to version 2 (same pattern as Ask & Next's settings value and methods):

- `PolicyValue = conductorPlugin.thingValue(ConductorToolsKind, "policy", { version: 1, schema: Policy, empty: DEFAULT_POLICY })`.
- Kind v2 adds state/method members behind the existing ticks: Read gives `disabled` plus every policy field (as
  watchable reads or one `policy` watchable), Edit gives `switchTool` and `setPolicy({ patch })`, `resetPolicy({})`,
  `applyProfile({ profile })`; `making` seeds switches and policy from the input. `manage` stays.
- `server.ts` stops using `serveToolSwitches` and implements `thingServer(host, ConductorToolsKind, { values:
  [Switches, PolicyValue], implement, making })` like ask-next, keeping switch order and the seed.
- The policy schema is versioned and has a migration path (v1: empty → defaults); `pi.json` lock works as before.
- The worker reads the policy in effect through a `thingHarness(self, ConductorToolsKind, ...)` part into a shared
  `PolicySource` (the pattern the subagents plugin uses for `given`) consumed by the tools, prompt section and
  compaction hook.

### 8.2 Project config v2

- `ConductorConfigShape` grows to version 2 with the groups above (`planning`, `scheduling`, `delegation`,
  `validation`, `recovery`, `knowledge`, `prompt`, `observability`, `safety` read-only mirror, `storage`), keeping
  existing paths (`budgets.*`, `context.*`, `modelRouting.*`, `leaseMs` synced with `scheduling.leaseMinutes`,
  `maxAgentsListed`/`maxTasksInPrompt` mapped to `context.prompt.*`). `migrateConfig(old)` opens a version 1 file and
  fills defaults; a migration test opens a real v1 file. A file from a newer version is shown as read-only with a
  warning, never rewritten.
- `Store` gains `patchConfig(changes, actor, options)` (lock, validate, resolve with policy caps, apply, journal
  `config.updated`, optional checkpoint, regenerate views) and `effectiveConfig(snapshot, policy)`.
- Every read path uses `effectiveConfig` so caps apply immediately when place policy changes.
- `budget` and the new `configure` tool use the same patch path and return requested/effective/clamped.

### 8.3 Worker contract for the session panel

A new contract served on the session's worker, `ConductorControl({ session })`, admitted with
`admitBySessionAccess` plus a `topLevel` check for agent principals:

```ts
interface ConductorControl {
  // live view: state summary, raw config, effective config, policy, computed diagnostics
  view(): Watchable<ControlView>;
  // read-only checks before applying
  validate({ change }): { ok: boolean; errors: FieldError[]; clamped: Clamp[]; changes: FieldChange[] };
  patch({ change, actorNote? }): { requested; effective; clamped; checkpoint?: string };
  applyPreset({ profile }): { effective; changes: FieldChange[] };
  reset({ scope: "field" | "group" | "all", path?: string }): { effective };
  previewPrompt(): string;
  selfCheck(): SelfCheckReport;
  journal({ limit }): JournalEvent[];
}
```

Ticks: `read` (view/preview/selfCheck/journal) and `configure` (validate/patch/applyPreset/reset), granted to people
with Configure on the session (Editor and above) and to the session's own main agent; other workers and subagent
conversations are refused (the server's `admitBySessionAccess` plus the worker's top-level check).

### 8.4 UI files

- `settings.tsx` — the place-level policy `more` component (`ConductorPolicySettings`) using `useWatch` /
  `useAction` on the held thing, grouped rows, Basic/Advanced/Expert, search, raw JSON.
- `policy-fields.tsx` — shared row renderers and group definitions reused by the place page and the project panel
  (so labels, descriptions and validation messages are one source).
- `conductor-pill.tsx` + `composerPart` registration in `web.tsx` — the status pill (styled on Pi Roam design
  tokens, like `todo-pill.tsx`).
- `conductor-panel.tsx` — tabs Overview/Plan/Settings/Journal; Settings embeds the shared field rows driven by
  `ConductorControl`.
- `use-conductor-settings.ts` — holds `ConductorControl` via `useHeld`.
- `messages.ts` — every label, description, error and confirmation; en with German translations alongside (as Ask &
  Next does).
- `presets.ts` — the preset table (§6) with diff helpers.
- Tests: `componentPage` tests for the place Settings page and the panel (switches save, validation, clamping
  display, preset confirm, raw JSON, phone width); harness tests that a saved setting changes real behaviour (see §9).

### 8.5 Rollout slices

1. **Schema and resolution** (pure + store + tools): config v2, migration, policy schema and resolution/clamping,
   `patchConfig`, `configure` tool with requested/effective/clamped, journal actor, tests.
2. **Place Settings**: kind v2 and server methods, `switchesPage` with grouped switches and `ConductorPolicySettings`
   (Basic/Advanced), policy read in worker, component tests.
3. **Session panel**: `ConductorControl`, pill, Overview, Settings tab with Basic/Advanced groups, search, computed
   strip, confirmation/undo, component and worker tests.
4. **Depth**: model pickers, role templates, compaction policy wiring (`HarnessSettings.compaction`), validation
   commands behind policy, independent verifier enforcement, preset table and apply/diff, prompt preview and
   self-check.
5. **Expert & experimental**: raw JSON, import/export, reset scopes, knowledge consolidation, worktree isolation,
   notification events, localized messages.

## 9. Validation and tests for settings

- Pure: schema validators per field, resolution/clamping matrix (each scope combination), preset diffs, migration
  v1→v2, journal event shape.
- Store: patch under lock, concurrent patch + agent tool call, clamp+journal, checkpoint on settings change, newer
  config read-only.
- Harness (each setting has at least one behavioural test where feasible, not just a UI test):
  - lowering `planning.maxTasksPerGraph` refuses `task_add`; `requireAcceptanceCriteria` refuses tasks without
    criteria; `scheduling.maxConcurrentAgents` changes `next_tasks` slots and `delegate` refusal;
    `context.prompt.maxChars` bounds the rendered section; a block switched off disappears from `h.sections()`;
    `budget.softWarningRatio` triggers the warning; `validation.minEvidenceItems` turns one thin evidence into
    INSUFFICIENT_EVIDENCE; `recovery.leaseExpiryPolicy: "fail"` changes recovery's result; `validation.commands` runs a
    required check and fails the validation when it fails; policy caps clamp a project value in `status`.
- Component: place Settings rows save via the held thing and survive redraw; clamping/source lines; Basic/Advanced/
  Expert; search; raw JSON validation; reset confirmation; panel tabs; pill geometry at desktop and phone widths.
- Hot-swap: the new policy part, pill and panel follow the plugin's probe rules (no module-level caches keyed by
  nothing; `WeakMap` where needed), verified by the plugin's component test style.

## 10. Open decisions

1. **One thing or two?** Recommending the policy value on the existing `apo.conductor.tools` kind (one Settings
   page, one seed, one place override) rather than a new settings kind; the alternative is cleaner naming in the
   things list but adds a second thing to make and override.
2. **Compaction policy ownership.** Wiring `keepRecentTokens` / `reserveTokens` / `backgroundTokens` needs the plugin to
   own Durable's `compaction` run setting. If Pi Roam or another plugin already claims it, these rows become a
   read-only mirror of Durable's policy; the design keeps them useful either way.
3. **Independent verifier default.** Proposed off for compatibility; `Thorough` turns on `critical`. A place may cap it
   to `critical` or higher.
4. **Agent editing of project settings.** Proposed allowed by default for non-budget/non-safety paths, with budget and
   validation paths human-only by default; a place can make the whole project human-only.
5. **Project settings location for sessions without a working folder.** No `.conductor/` means the tools refuse; the
   panel is hidden and the pill absent, rather than offering a settings editor that cannot apply.
6. **Localization.** Proposed message catalog keys for every label/description and German translations as Ask & Next
   does; other languages can be added to `translations` later.
7. **Where does the "person signed off" state live?** If `requireApprovalForObjectiveCompletion` is adopted, the phase
   `complete` gains a sub-state `awaiting-signoff` stored in `state.json`; this proposal assumes that slice is last.

## 11. Wireframes

### 11.1 Project panel — Settings tab (desktop)

```text
┌ Conductor · Survive three compactions                 [Overview] Plan [Settings] Journal   ✕ ┐
│ Preset [Balanced ▾]   Show [Advanced ▾]   [Search settings…]              Saved ✓            │
├───────────────────────┬───────────────────────────────────────────────────────────────────────┤
│ Basics                │ Effective context budget   222,000 tokens  · from 250k ceiling − 28k  │
│ Planning              │ Active agents limit        3                                          │
│ Scheduling            │ State folder               .conductor · config v2                  │
│ Context & compaction  │ Last change                you · 2 minutes ago                         │
│ Delegation & models   ├───────────────────────────────────────────────────────────────────────┤
│ Verification          │ Scheduling                                          Reset group ↺     │
│ Budgets               │ Max concurrent agents        [1 · 2 · 3 · 5 · 8]      3 agents        │
│ Recovery              │ Applies to the next delegation                                        │
│ Knowledge             │  Lease                              [5 · 15 · 30 · 60 · 240] 30 min       │
│ Prompt & observability│  Renew lease while the agent works                          [on]      │
│ Safety  (policy)      │  Per-role limits           at most 1 `reviewer`            [Remove]  │
│ Advanced              │                            [+ Add role limit]                            │
│                       │ Verification                                                                      │
│                       │  Independent verifier        [Off ▾]  Optional · Critical · High+          │
│                       │  Capped at "Critical" by place policy                                 │
│                       │  Minimum evidence items      [1 · 2 · 3]              1                │
│                       │  Validation commands          [Commands…]  (needs permission)         │
│                       └───────────────────────────────────────────────────────────────────────┘
│ [Preview prompt section]  [Run self-check]                       [Reset this project…]       │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 11.2 Place Settings — Conductor policy (Advanced view, excerpt)

```text
Conductor
Durable task graph, delegation, compaction and recovery under .conductor.
[Search settings…]                                                     View: Basic · [Advanced] · Expert

Tools
  Plan & track (7)      init status task_add task_update task_list next_tasks task_invalidate
  Delegate (4)          delegate agents agent_send agent_stop
  Durability (3)        compact checkpoint recover
  Quality & records (3) validate knowledge budget
  Agents pick their own tools                                                [on]

Defaults for new orchestrations
  Profile for new objectives        [Balanced ▾]
  Max concurrent agents             [1 · 2 · 3 · 5 · 8]            3
  Default attempts per task         [1 · 2 · 3 · 5]                3
  Context ceiling                   [100k · 128k · 250k · 500k]     250,000 tokens
  Effective context budget          222,000 tokens (250k − 28k reserves)
  Compaction summary instructions   [Edit…]                        312 characters
  Model routing: Light / General / Reasoning / Verification
      Light [Session model ▾]   General [Session model ▾]   Reasoning [Session model ▾]   Verification [Session model ▾]

Guardrails — caps a project cannot exceed
  Highest concurrency allowed       no limit
  Highest total token budget        no limit
  Allow delegating to subagents     [on]
  Forbid subagent tools             [Pick tools…]                 (none)
  Allow validation commands         [off]
  Require independent verification  [Off ▾]

Advanced ▸  Presets and what they set · Reset policy to Pi defaults · Raw policy JSON
```

### 11.3 Validation and confirmation copy

- `Independent verifier capped: "Effective: Critical — place policy allows at most Critical."
- Invalid pair: "Hard limit must be at or above the soft limit (currently 85% and 75%)."
- Preset confirm: "Apply **Thorough**? It changes 14 project settings; **3 will be capped by place policy**."
- Raw JSON: "3 fields changed (`budgets.maxTotalTokens`, `context.softRatio`, `scheduling.maxConcurrentAgents`).
  Effective values differ in 1 field: maxConcurrentAgents capped at 3."
- Agent change clamped: `{ "requested": 8, "effective": 3, "clamped": ["scheduling.maxConcurrentAgents"] }`.
