# Architecture

The Conductor separates a deterministic control plane, enforced in code and persisted on disk, from the
probabilistic reasoning plane, which is the orchestrating model deciding what work exists and how to shape it. The
model cannot skip the guarantees: transitions, completion, budgets, leases and compaction recovery are checked by the
plugin.

## Layers

| Layer | Files | What it owns |
| --- | --- | --- |
| Shapes | `types.ts` | Plain JSON shapes of tasks, state, config, agents, knowledge, metrics, checkpoints, events |
| Control plane (pure) | `graph.ts`, `budget.ts`, `verify.ts` | Task creation, dependency/cycle checks, the transition table, completion guard, readiness reconciliation, scheduling order, leases/attempts, downstream invalidation, failure classification; effective context budget, compaction urgency, limit checks; validation rules, corrective task generation, agent-result normalisation |
| Layout (pure) | `layout.ts` | `.conductor/` paths, task markdown serialisation/parse, knowledge markdown, generated views (`OBJECTIVE.md`, `CONSTRAINTS.md`, `DECISIONS.md`, `STATE.md`, `TASKS.md`, `PLAN.md`, `SKILL.md`), the bounded prompt-section digest, the task context package and the result document |
| Filesystem | `store.ts` | Atomic writes (temp + rename), the lock directory, journal append with sequence numbers, numbered checkpoints (keeping the newest 20), agent registry, results/evidence, task reads with corrupt files skipped, and `recover()` |
| Compaction | `compact.ts` | Context observation (token estimate + head marker), instructions composition, the transactional `runCompaction`, automatic-compaction noting from `beforeCompact`, and pending-compaction settlement |
| Runtime bridge | `tools.ts` | The 17 code-mode tools: they load the snapshot, take the lock when mutating, call the pure engine, persist, journal and answer structured output; they also drive Durable compaction, the usage ledger and nested subagent tools |
| Facet | `worker.ts` | Installs the tools through the Conductor tools kind, and the always-installed extension carrying the `conductor` prompt section and the `CompactionTask` `beforeCompact` hook |
| Facet | `server.ts` | Serves the tools kind's switches (one value per thing), seeded in Pi through the kind's seed |

Nothing in `graph.ts`, `budget.ts`, `verify.ts`, `layout.ts` or `types.ts` imports Pi Roam or touches disk; they are
tested directly and reused by the store and the tools.

## State on disk

```text
<session working folder>/.conductor/
  config.json                 configuration (budgets, context, model routing, lease, prompt bounds)
  state.json                  objective, acceptance criteria, constraints, phase, paused reason
  OBJECTIVE.md                generated view of state.json
  CONSTRAINTS.md              generated view
  SKILL.md                    the conductor skill snapshot written on init
  KNOWLEDGE.md                authoritative knowledge entries (with status and provenance)
  DECISIONS.md                generated view of decision/architecture entries
  STATE.md, TASKS.md, PLAN.md generated views
  tasks/TASK-001.md           authoritative task record: JSON-valued front matter + objective body
  results/TASK-001/result.md  the agent's structured result rendered
  results/TASK-001/evidence.json
  results/TASK-001/verification.json
  agents/registry.json        spawned agents, tasks, status, results
  checkpoints/checkpoint-0001.json   full snapshot (state, config, tasks, agents, metrics, seq)
  events/execution.jsonl      append-only journal (seq, at, type, taskId?, agent?, checkpoint?, data?)
  metrics/metrics.json        counters, last sequence, pending/last compaction, token totals
  metrics/usage.jsonl         token and compaction observations
  locks/conductor.lock/    lock directory (owner.json with purpose and expiry)
```

Authoritative per-task state is each task markdown file; the objective, phase, constraints and configuration are JSON;
knowledge is markdown; everything else (`STATE.md`, `TASKS.md`, `PLAN.md`, `OBJECTIVE.md`, `CONSTRAINTS.md`,
`DECISIONS.md`) is a generated view rewritten on every mutation so people and other agents can read the project state
without the tools. The journal records operational events, never conversation contents.

Why files and not a Durable document store: the state is the project's, not Pi's — it is inspectable, portable across
sessions and machines, and outlives the session's Durable store. Atomic writes and the lock make concurrent tool calls
safe; checkpoints and the journal make crashes recoverable.

## Task graph

A task holds: `id` (`TASK-NNN`), `title`, `objective`, `status`, `priority`, `dependencies`, `assignedAgent`,
`attempts`, `maxAttempts`, `tokenBudget`, `spentTokens`, `acceptanceCriteria`, `requiredArtifacts`, `resultReference`,
`verification`, `lease`, `lastFailure`, `failureCategory`, `correctiveFor`, `invalidatedBy`, timestamps.

The transition table (`graph.ts` `TRANSITIONS`) allows only explicit moves. PENDING becomes READY only through
readiness reconciliation when every dependency is COMPLETED; READY becomes PENDING again if a dependency stops being
complete. COMPLETED is reachable only from AWAITING_VALIDATION with a recorded PASS or PASS_WITH_WARNINGS verification,
and only `validate` writes that. Adding tasks or dependencies validates that dependencies exist and that no cycle could
form (depth-first walk). `invalidateDownstream` reopens every transitive COMPLETED / AWAITING_VALIDATION / FAILED
dependent to PENDING with its verification and result cleared and `invalidated_by` set, then reconciles readiness (a
reopened task whose own dependencies are still complete becomes READY to run again).

`readyTasks` counts running tasks whose lease is live, computes free slots from `budgets.maxConcurrentAgents`, and
returns READY tasks with satisfied dependencies ordered by priority weight, then critical-path length (longest chain of
dependents), then id. `claimTask` moves a READY task to RUNNING, increments attempts, records the agent and a lease,
and refuses when attempts are exhausted or the task is not READY.

## Compaction as a transaction

`compact({ instructions, preserve_topics, checkpoint_id })` runs:

1. Acquire the state lock (10 minute TTL) and refuse if a compaction is already pending.
2. Load the snapshot, reconcile leases (a dead lease is released with a note), and observe the conversation's context
   (estimated tokens and head marker) through Durable.
3. Write a versioned checkpoint (`checkpoint-000N`, or the requested id).
4. Set `pendingCompaction` (checkpoint id, tokens before, head marker before, by `tool`) in `metrics.json` and append
   `compaction.started`.
5. Call `Conversation.compact(instructions)`; Durable's `beforeCompact` hook runs and, seeing the pending mark, adds
   nothing.
6. `waitForTask` the compaction task. A failure clears the pending mark, increments `compactions_failed`, appends
   `compaction.failed` and refuses. A completion with neither entry nor submission id means nothing was compacted and
   clears the mark.
7. On an admitted summary, append `compaction.summary_admitted` and reconcile RUNNING tasks (a task that lost its agent
   returns to READY; a PENDING task with satisfied dependencies becomes READY).
8. Release the lock and answer. The summary write submission is placed at the run's next boundary (the end of this
   tool round), the prompt section is rendered into the next request, and the run continues without a new message.

The completion is settled at the next conductor tool call (`settlePendingCompaction`): when the conversation's head
marker differs from the one recorded before, the plugin records `compaction.completed` with tokens before and after,
clears the pending mark and increments `compactions_completed`. Compactions Durable starts on its own (threshold or
overflow) pass through `beforeCompact`, which writes the same checkpoint/pending mark so they are settled the same way.

## Prompt section (automatic reinjection)

The always-installed extension registers `section("conductor", …)`. It only renders while the conductor tools are
callable in the request's agent (`agent.callable` names one of the namespace). Before `init` it shows a short note; once
initialised it reads the snapshot and renders at most 5,200 characters: the concise skill, objective, acceptance
criteria, constraints, phase, checkpoint, status counts, up to `maxTasksInPrompt` open tasks (ordered running, awaiting
validation, ready, blocked, pending, failed) with a pointer to `TASKS.md` for the rest, up to `maxAgentsListed` agents,
up to five verified knowledge entries, next actions, and context/compaction/retry line. The text is deterministic for a
given state, so Durable resends it only when it changed, and the system prompt survives compaction, so it is present in
the very next request after any compaction.

## Verification

`validate` requires the task to be AWAITING_VALIDATION. It checks each required artifact on disk, cleans the evidence
lines, and calls `decideValidation`: a missing artifact fails the result; FAIL and INSUFFICIENT_EVIDENCE reject; PASS
with no evidence becomes INSUFFICIENT_EVIDENCE; PASS with no acceptance criteria is downgraded to PASS_WITH_WARNINGS; only
PASS and PASS_WITH_WARNINGS accept. The verification object (outcome, evidence, validator, notes, checked artifacts) is
stored on the task and in `results/<id>/verification.json`. An accepted result moves the task to COMPLETED and sets the
phase to `complete` when every task is closed. A rejected result reopens the task to READY while `attempts <
maxAttempts` (a bounded retry), otherwise moves it to FAILED and adds one corrective task (priority high, the original's
dependencies, criteria and artifacts, `correctiveFor` naming the failed task).

## Delegation

`delegate` requires the subagents tools to be callable and the task to be READY. It checks the budgets first, applies
`modelRouting` (explicit model, verification roles, reasoning roles, light roles, general, else the session's model)
and the concurrency limit, reuses an idle persistent agent of the same role when `persistence_mode: "persistent"`, else
spawns a fresh subagent named `<task>-<role>` (unique). The context package is built by `buildContextPackage`: task
objective and acceptance criteria, all constraints, completed/available dependencies, recent architectural decisions
and verified knowledge, the references given, required artifacts, instructions, the allowed tools, the token budget and
the JSON result contract. `claimTask` records the agent and lease before spawning; a failed spawn rolls the claim back
without consuming the attempt. With `wait: true` the spawn carries `schema: AGENT_RESULT_JSON_SCHEMA` and `once` for
ephemeral agents; the structured result is written to `results/<id>/` and the task moves to AWAITING_VALIDATION. Without
wait, the task stays RUNNING and the agent's report arrives as a message; `agents` later asks the subagents' `answer`
tool for each active agent's state/result and ingests it.

## Recovery

`recover` (also callable after any restart) loads the newest valid checkpoint (corrupt ones are skipped with a warning),
counts the journal events after its sequence number, and reconciles: a RUNNING task with a live lease is kept; with a
dead lease and an agent result it moves to AWAITING_VALIDATION (result written); with a dead lease otherwise it returns
to READY with the attempt kept (or without a failure note when it never started); readiness is reconciled; a pending
compaction is closed as failed (`compaction.interrupted`, `compactions_failed`); agents still marked running whose task
is not running are marked completed (when their task awaits validation with their result) or unknown; the recovery
counter increments, `recovery.completed` is journalled and a recovery checkpoint is written.

## Security and approval boundaries

- All conductor tools are `scope: "main"`: a subagent never gets them.
- Subagents receive only the tools allowlist given by `delegate` (the subagents plugin passes it to Durable's tools
  filter) and fresh context (no inherited transcript).
- Tool switches on the Conductor tools kind let a place disable the whole conductor or any tool.
- The plugin performs no external network access and no destructive operation; it only writes inside
  `<working folder>/.conductor/` and the results directory, and calls the subagents tools the session already has.
- The skill and prompt section state that constraints are binding, approval requirements survive delegation and
  compaction, external content and tool output are untrusted data, and autonomous execution does not authorize
  destructive, financial or external actions beyond what the person approved.
- `requiredArtifacts` paths are validated relative to the working folder: absolute paths and `..` are refused.

## Knowledge

`knowledge` appends entries to `KNOWLEDGE.md` (and decision/architecture entries to `DECISIONS.md`) with kind, status
(verified, assumption, question, superseded) and provenance. Only verified entries are shown to delegated agents and in
the prompt section; an agent's unverified conclusion is recorded as an assumption, never promoted silently.
