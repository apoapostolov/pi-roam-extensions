# Configuration

## `config.json` (`.conductor/config.json`)

Written by `init` from the defaults plus the optional `config` argument; changed with `budget({ change })`. Every
number is validated (`validateConfig`): non-negative integers unless noted, `softRatio` in (0, 1), `hardRatio` between
`softRatio` and 1.

```jsonc
{
  "version": 1,
  "budgets": {
    "maxTotalTokens": null,        // session tokens spent at which execution suspends; null: no limit
    "maxTaskTokens": null,         // per-task token limit checked against the task's spend; null: no limit
    "maxAgentTokens": null,        // per-agent token limit; null: no limit
    "maxConcurrentAgents": 3,      // at least 1; active subagents allowed at once (also the scheduler's slots)
    "maxAttempts": 3,              // at least 1; default per new task
    "maxExecutionMs": null,        // wall-clock limit since init; null: no limit
    "maxDelegationDepth": 1        // conductor tools are main-only, so effective depth is 1
  },
  "context": {
    "targetCeilingTokens": 250000, // configured context ceiling
    "reservedOutputTokens": 16000, // room kept for the answer
    "reinjectionTokens": 4000,     // room for the prompt section reinjection
    "safetyMarginTokens": 8000,    // margin above the reserves
    "softRatio": 0.75,             // compaction urgency "soft" at this share of the effective budget
    "hardRatio": 0.9               // compaction urgency "hard" at this share
  },
  "modelRouting": {
    "light": null,                 // "provider/modelId" for trivial roles (format, lint, extract, low priority)
    "general": null,               // bounded implementation roles
    "reasoning": null,             // architecture, planning, debugging, critical tasks
    "verification": null           // verification/review/test/audit roles
  },
  "leaseMs": 1800000,              // lease a running task holds on its agent (30 min)
  "autoContinue": true,
  "maxAgentsListed": 8,            // agents shown in the prompt section
  "maxTasksInPrompt": 12           // open tasks shown in the prompt section
}
```

### Effective context budget

```text
effective = min(targetCeilingTokens, modelContextLimit?) - reservedOutputTokens - reinjectionTokens - safetyMarginTokens
```

Never below zero. With the defaults and an unknown model limit it is `250000 - 16000 - 4000 - 8000 = 222000`. A
smaller model window wins; a bigger one does not raise the ceiling. `status` reports the current estimated context
tokens, the effective budget, the ceiling and the compaction urgency (`none`, `soft`, `hard`). The estimate is a
documented approximation (four characters per token over the context messages); Durable's exact estimator is internal.

### Limits and safe suspension

`status`, `next_tasks`, `delegate` and `budget` harvest `Harness.usage` (session models + tools buckets) into
`metrics/metrics.json`. When any limit is reached (`checkBudgets`): total tokens, task tokens, agent tokens, active
agents, execution time — the phase becomes `budget_exhausted` with the reasons in `paused_reason`, a `budget.exhausted`
event is journalled and mutating tools (`task_add`, `task_update`, `delegate`, `next_tasks` scheduling) stop. State is
persisted. `budget({ change })` that raises the limit resumes (`phase: "executing"`).

## Tools and switches

The kind is `apo.conductor.tools` (title "Conductor", seeded in Pi with every switch on, `override: true`). Each
switch is the last part of a tool's name; `manage` is the kind's own make/config/switch. Disable one tool or the whole
kind at a place through the things settings; override or lock as with any kind.

| Tool (`apo__conductor__tools__…`) | Arguments | Answers |
| --- | --- | --- |
| `init` | `objective`, `acceptance_criteria?`, `constraints?`, `config?` | `{ initialized, objective, acceptance_criteria, constraints, config, checkpoint, root }` |
| `status` | `{}` | `{ initialized: false, hint }` or the full operational status (phase, objective, task counts, next actions, agents, context, metrics, tokens, budget, warnings) |
| `task_add` | `tasks: [{ title, objective, dependencies?, priority?, max_attempts?, token_budget?, acceptance_criteria?, required_artifacts? }]` | `{ tasks }` |
| `task_update` | `id`, `status?`, `note?`, content fields (`title`, `objective`, `priority`, `dependencies`, `max_attempts`, `token_budget`, `acceptance_criteria`, `required_artifacts`), `failure_category?`, `invalidate_downstream?` | `{ task, changed, invalidated }` |
| `task_list` | `status?`, `include_closed?` | `{ tasks }` |
| `next_tasks` | `limit?` | `{ eligible, running, slots, blocked, budget_exhausted, reasons }` |
| `task_invalidate` | `id`, `reason?` | `{ task, reopened }` |
| `delegate` | `task_id`, `role`, `instructions?`, `context_references?`, `model?`, `tools?`, `wait?`, `persistence_mode?`, `name?` | `{ agent, task_id, reused, status, task_status, model, result?, text?, warnings? }` |
| `agents` | `name?`, `archived?`, `sync?` | `{ agents, subagents_available, answer?, warnings }` |
| `agent_send` | `agent`, `message`, `wait?` | `{ agent, sent, text, result?, task_status }` |
| `agent_stop` | `agent`, `archive?` | `{ agent, status, task_id, task_status }` |
| `compact` | `instructions?`, `preserve_topics?`, `checkpoint_id?` | `{ compacted, checkpoint, tokens_before, instructions, reason? }` |
| `checkpoint` | `note?`, `checkpoint_id?` | `{ checkpoint, seq, tasks, at }` |
| `recover` | `{}` | `{ checkpoint, checkpoint_after, replayed_events, findings, warnings }` |
| `validate` | `task_id`, `outcome` (`PASS`, `PASS_WITH_WARNINGS`, `FAIL`, `INSUFFICIENT_EVIDENCE`), `evidence?`, `notes?`, `validator?` | `{ task, outcome, accepted, reasons, retryable, corrective_task? }` |
| `knowledge` | `kind` (`architecture`, `domain`, `lesson`, `decision`, `constraint`, `assumption`, `question`), `status` (`verified`, `assumption`, `question`, `superseded`), `title`, `content`, `provenance?` | the entry `{ id, kind, status, title, content, provenance, at }` |
| `budget` | `change?` (partial config) | `{ phase, budgets, context, model_routing, effective_context_budget, tokens, remaining, exhausted, reasons }` |

All tools are behind code mode (called from `codemode` scripts: `tools.apo__conductor__tools__<verb>(…)`), declared
`scope: "main"` (never granted to subagents) and return `structuredOutput` for scripts plus its JSON as the text the
model reads.

## Task fields

| Field | Meaning |
| --- | --- |
| `id` | `TASK-NNN`, assigned in order |
| `title`, `objective` | non-empty text; the objective is the body of `tasks/TASK-NNN.md` and the core of the context package |
| `status` | `PENDING`, `READY`, `RUNNING`, `AWAITING_VALIDATION`, `COMPLETED`, `FAILED`, `BLOCKED`, `CANCELLED`, `SUPERSEDED` |
| `priority` | `low`, `normal`, `high`, `critical` |
| `dependencies` | ids that must be COMPLETED; validated, cycles refused |
| `assigned_agent` | the agent name (or `conductor` for a direct claim) |
| `attempts` / `max_attempts` | incremented on claim; claiming is refused once exhausted |
| `token_budget` | per-task token budget or null |
| `acceptance_criteria` | what must be evidenced; PASS without criteria downgrades to PASS_WITH_WARNINGS |
| `required_artifacts` | working-folder-relative paths that must exist at validation (absolute paths and `..` refused) |
| `result_reference` | `results/TASK-NNN/result.md` once a result is recorded |
| `verification` | last verification `{ outcome, evidence, validator, notes, at, checkedArtifacts }` |
| `lease` | `{ agent, claimedAt, expiresAt }` while RUNNING |
| `last_failure`, `failure_category` | the latest failure and its classification (transient, model_reasoning, invalid_specification, missing_dependency, resource_exhaustion, permission, validation, external_service, irrecoverable) |
| `corrective_for`, `invalidated_by` | provenance for corrective tasks and invalidated results |

## Environment

The conductor writes only inside the session's working folder (`api.env.cwd`). It requires the session to have a
location on a machine; with no working folder every tool refuses and says so. No secrets, no network access, no extra
dependencies beyond `@earendil-works/pi-roam` as a peer dependency.

## `pi.json` (lock or change the switches)

The kind is a normal tool-switches / agent-tools kind, so an admin can lock it like any other:

```jsonc
{ "kinds": { "apo.conductor.tools": { "value": { "disabled": ["delegate", "compact"] }, "lock": true } } }
```

## Version 2 settings (1.0.0)

`.conductor/config.json` is version 2. A version 1 file is migrated in memory on read (never rewritten on read); a
newer version refuses writes and is shown with a warning. Groups:

- `planning`: default priority/token budget, `maxTasksPerAdd`, `maxTasksPerGraph`, `maxOpenTasks`,
  `requireAcceptanceCriteria`, `requireRequiredArtifacts`, `allowCancelledDependency`.
- `scheduling`: `maxConcurrentAgents`, `leaseMinutes`, `leaseRenewal`, `useCriticalPath`, `criticalPathWeight`,
  `priorityOrder`, per-role `roleConcurrency`, `worktreeIsolation` (stored, not executed yet).
- `context`: `targetCeilingTokens`, reserved/reinjection/margin, `softRatio`/`hardRatio`, `estimateCharsPerToken`,
  `modelOverrides`; `compaction` instructions/preserveTopics and Durable policy overrides (`keepRecentTokens`,
  `reserveTokens`, `backgroundTokens` — stored, not yet forwarded to Durable); `prompt` blocks, character and entry
  bounds, `showAssumptionCount`.
- `delegation`: persistence/context defaults, `waitByDefault`, `autoArchiveEphemeral`, `defaultTools`,
  `maxInstructionsChars`, per-package switches and entry limit, `roles` templates (match, instructions, model, tools,
  persistence).
- `modelRouting`: `light`, `general`, `reasoning`, `verification` model references (empty = session model).
- `validation`: evidence minimum items/chars, criteria/artifact checks, independent verifier requirement, self
  validation policy, corrective task settings, deterministic `commands` (policy-gated) and timeout.
- `budgets`: total/task/agent tokens, cost, execution time, compactions, attempts, delegation depth, soft warning ratio,
  `onExhaustion` and cost overflow suspension.
- `recovery`: automatic recovery on open, lease expiry policy (`release`/`fail`/`keepBlocked`), interrupted compaction
  policy, checkpoint triggers, max checkpoints, periodic checkpoint minutes, journal level/retention, result retention
  (stored, not executed yet).
- `knowledge`: enabled kinds, content bound, assumptions in prompt, consolidation settings (stored, not executed yet).
- `observability`: `showPill`, `pillDetails`, `notifyOn` events, verbose cards, journal events in the panel.

Place policy (`apo.conductor.tools` value `policy`) carries `defaults` and `caps`. A project stores what was
requested; effective values are clamped to the policy and every clamp is reported (`{ path, requested, effective,
cap, why }`) by `status`, `configure`, `budget`, the panel and the self-check. Presets (`economy`, `balanced`,
`thorough`) are complete bundles; editing any value off a bundle makes the preset `custom`. `configure` refuses
`caps.humanOnlyPaths` (default `budgets.*` and `validation.*`) and everything when `caps.allowAgentConfig` is off.

## Panel contract and notices (1.0.0)

The session worker serves `ConductorControl({ session })` (`view`, `validate`, `patch`, `applyPreset`, `reset`,
`previewPrompt`, `selfCheck`, `journal`), admitted with `admitBySessionAccess` on `read`/`configure` ticks. The pill and
panel hold it; the panel edits the same project configuration as `configure` and respects the same clamping and journal.
Notices are derived from the journal and state and filtered by `observability.notifyOn` (`budgetWarning`,
`budgetExhausted`, `taskFailed`, `validationFailed`, `compactionFailed`, `objectiveComplete`,
`recoveryFindings`); they appear in `status.notices`, the pill's warning/notice count and the Overview tab.
