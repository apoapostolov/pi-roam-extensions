# Known limitations and exact guarantees

Where a capability is unsupported by the Pi Roam runtime, this is the limitation and the closest reliable behaviour
implemented. Nothing here is claimed stronger than it is.

## Delegation needs the subagents plugin in the session's worker

`delegate`, `agents`, `agent_send` and `agent_stop` call the subagents plugin's tools through Durable's nested tool
calls (`pi__subagents__tools__spawn/send/answer/stop/list`). They work in a real Pi Roam session where the built-in
Subagents plugin is loaded and its thing is switched on for the session. Without them the tools refuse with a message
saying so; the rest of the conductor works with direct claims (`task_update { status: "RUNNING" }`). The repository's
`testHarness` cannot load the subagents worker facet together with the session fixture (the built-in sessions holding
is already served by the harness), so a real subagent spawn is not covered by an automated test in this repository:
covered are the context package, the result contract, the budget/concurrency refusals, the missing-plugin refusal and
the result ingestion logic (tested on its pure functions and in `agents`' reconciliation code path). Run `delegate`
against a live session to exercise it end to end.

## Token accounting is approximate and conversation-wide

- Context size is estimated as four characters per token over the context messages; Durable's exact estimator
  (`estimateContext`) is not exported through the plugin API. The effective-budget arithmetic and thresholds are exact
  in terms of that estimate.
- Total token use comes from Durable's `Harness.usage` ledger (exact, cumulative, input + cache read/write and output).
- Per-task token use is read from the delegated agent's own conversation ledger (`UsageDoc` of the subagent's
  conversation) at delegation completion and at every `agents` sync, and stored in the task's `spent_tokens`; the
  largest `spent_tokens` is what `budgets.maxTaskTokens` and `budgets.maxAgentTokens` are checked against. Work the
  conductor does itself in the main conversation is not attributed per task (only in the conversation-wide total),
  and one task's limit is checked against its own spend. A subagent whose conversation key cannot be resolved (for
  example after its conversation was removed) keeps its last recorded spend.
- Monetary cost is in the ledger (`Usage.cost`) but no price-based budget is enforced; only token limits are.

## Compaction completion is settled at the next observation

Durable's `CompactionHooks` has only `beforeCompact`; there is no `afterCompact` hook. Compaction is therefore
verified in two steps: the tool waits for Durable's compaction task and requires a summary to be admitted (entry or
write submission), and the completion is recorded (`compaction.completed` with tokens after) at the next conductor
tool call, when the conversation's head marker differs from the one recorded before. If the process dies between
admission and settlement, `recover` counts the pending compaction as failed (`compaction.interrupted`) and keeps its
checkpoint; the state itself is intact.

Compaction runs with Durable's default policy (`keepRecentTokens` 20,000, `reserveTokens` 16,384,
`backgroundTokens` 32,768). `compact` cannot force a cut on a context smaller than that — it answers
`compacted: false, reason: "nothing to compact yet"` and clears the pending mark. A very small conversation cannot be
compacted by Durable; that is its policy, not a failure.

## Context exhaustion guard

The deterministic backstop against a context overflow is Durable's own compaction: threshold compaction starts in
generation preparation above `contextWindow - reserveTokens`, overflow compaction follows an overflow error, and both
are enabled by default in Durable's policy. This plugin makes that backstop stateful (a checkpoint and
`compaction.started` before it, settlement after it) and reports context use against the configured effective budget
with a `soft`/`hard` urgency (`status`, and the compact-before-expensive-work rule in the skill). It does not itself
force a compaction at the hard ratio: Durable exposes no hook or API to start a generation-owned compaction from
`beforeRequest`, and a tool-triggered conversation-owned compaction can only run from a tool call. If the model ignores
the urgency, Durable's threshold still prevents the request from exceeding the model window.

## Automatic continuation

- Compaction during a run (tool-triggered, threshold or overflow) continues the same run natively: the summary is
  placed at the next boundary and Durable makes the next request without a user message, with the conductor section
  in its system prompt. This is what test B proves (three compactions in one objective, no new user message per
  round beyond the test's own driving ask).
- A manual `/compact` by a person while the conversation is idle does **not** start a new run by itself: the prompt
  section is reinjected on the next request whenever that comes, but no run is forced. `autoContinue` is stored in the
  configuration for future use; idle auto-continuation would require an always-running observer Durable task, which
  this version does not install (to keep hot-swap and idle resource use clean).

## Recovery is reconciliation, not replay of every mutation

Task markdown files are written atomically per task and are authoritative; the journal is the operational event log
and checkpoints are full snapshots. `recover` loads the newest valid checkpoint, counts the journal events after it and
reconciles tasks/agents from their durable files and the agent registry — it does not rebuild tasks by replaying
journal deltas, because every task file already holds its own committed state. A task caught RUNNING is never blindly
re-run: a live lease is kept, a dead lease returns it to READY with the attempt kept and a failure note, a task whose
agent recorded a result moves to AWAITING_VALIDATION. `replayed_events` reports how many journal events followed the
checkpoint.

## Duplicate or external side effects

The conductor gives at-most-once *claims* (leases, attempts) and idempotent state repair, not exactly-once external
side effects. A task whose agent crashed mid-way is returned for an explicit retry; re-running a task can repeat
whatever external effect its agent had started. Ambiguous outcomes are surfaced in `recover`'s findings rather than
silently declared succeeded.

## Resources and isolation

- Git worktree isolation per implementation task (spec §18) is not implemented. Leases prevent two agents claiming the
  same task, and the scheduler limits concurrency, but two independent tasks delegated in parallel work in the same
  folder unless their instructions say otherwise. `delegate` does not set the subagent's `location`; a future version
  can pass a worktree location through the subagents plugin's `location` argument.
- `maxDelegationDepth` is validated and stored but effectively 1: conductor tools are `scope: "main"`, so a
  subagent can never spawn another conductor task graph. Recursive spending through subagents is bounded by the
  subagents plugin's own tools filter (subagents do not get `spawn`) and by `maxConcurrentAgents`.
- Concurrency is enforced at `delegate` time against the registry's active agents, not by a Durable-level lock.

## Model routing is configured, not learned

`delegate` records the model it chose (explicit, `modelRouting` by role and priority, or inherited) in the agent
registry and in `agent.spawned` journal events, and validation outcomes are counted in metrics, so a person can tune
`modelRouting` from measured results. The plugin does not automatically escalate a model after failures beyond the
bounded retries and corrective task; doing so reliably needs per-model quality data the runtime does not provide.

## Observability

There is no dedicated page or pane in this version. Operational status is available through the `status` tool (which
also returns the machine-readable metrics and validation pass rate), the `conductor` prompt section, the generated
`STATE.md` / `TASKS.md` / `PLAN.md`, `metrics/metrics.json`, `metrics/usage.jsonl` and `events/execution.jsonl`. The
tools kind appears in the Plugins page like any other agent tools kind (its switches can be turned off and its
`manage` row used). Building a live pane using Pi Roam's page extension points is possible and was left out to keep
the change reviewable.

## Scope and state

- One orchestration per working folder (`.conductor/`); two concurrent sessions on the same folder share a lock and
  a state, which is serialised but not merged per session.
- The conductor is designed for the main conversation of a session. Tools refuse outside a working folder and are
  never given to subagents.
- Knowledge and decisions are append-only markdown; superseding is a new entry with status `superseded` on the old
  topic, not an edit of the old entry (nothing is edited silently).
- `status`/tool failures on malformed task files are reported as warnings and the files are skipped, not repaired.

## What is exact

- Task state transitions and the completion guard; dependency existence and cycle refusal; artifact path validation;
  attempt counting and claim refusal when exhausted; scheduling order; downstream invalidation; the evidence rule
  (PASS needs evidence; missing artifact is FAIL; PASS without criteria downgrades); bounded retries; corrective task
  generation; budget arithmetic and the effective context budget formula; checkpoint numbering and validation;
  corrupt-checkpoint skipping; atomic writes and the lock (stale breaking); journal sequence numbers; recovery
  reconciliation cases.

## Settings and panel limits (1.0.0)

- `scheduling.worktreeIsolation`, `knowledge.consolidation` and `recovery.resultRetention` are validated, editable in
  the panel and stored, but no worktree, consolidation pass or result archiving runs yet. They are declared as
  experimental/unimplemented in the catalogue rather than silently ignored.
- Durable compaction overrides (`context.compaction.keepRecentTokens`, `reserveTokens`, `backgroundTokens`) are stored
  and validated but not forwarded to Durable's `compaction` run setting, because that setting has a single owner across
  plugins; the conductor does not claim it.
- `recovery.autoContinueAfterRecover` is advisory (the conductor's skill already continues after recovery).
- `observability.notifyOn` notices are derived from the journal and shown in `status`, the pill and the panel; Pi Roam
  exposes no separate toast/notification API for a worker plugin, so they are not pushed into the transcript as chat
  messages.
- The project panel's field catalogue labels and descriptions are English; the place Settings page, policy editor and
  panel chrome use the English/German message catalogue. German translations for the full field catalogue can be added
  without schema changes.
- The panel view loads when opened and refreshes after each write; it is not a push-live file watcher from the worker.
- `budgets.onExhaustion: "finishCurrent"` defers suspension while a task is actively running; exact interruption of an
  in-flight subagent is still handled by the subagent runtime, not forcibly killed by the conductor.
