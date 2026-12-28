# Runtime capability matrix

Verified against the installed Pi Roam `@earendil-works/pi-roam@1.12.0` and `@earendil-works/pi-durable` source
(`node_modules/@earendil-works/pi-roam/plugins/*`, `node_modules/@earendil-works/pi-durable/dist/*`) and against
live worker behaviour in `test/harness.test.ts` (a real `testHarness` session worker with a scripted model).

Classification: **NATIVE** already implemented and accessible to a plugin; **EXPOSABLE** implemented internally and
requiring a plugin boundary; **EXTENSION** new plugin functionality; **CORE CHANGE** would require changing the
runtime (none was needed for this implementation).

| Need | Classification | Where it lives | What this plugin does with it |
| --- | --- | --- | --- |
| Conversation creation and lifecycle | NATIVE | `pi-durable` `Harness.conversation/root/createConversation`, `Conversation.submit` | Runs inside the session's main conversation; never creates conversations itself |
| Independent subagent with its own context | NATIVE | Subagents plugin (`plugins/subagents/tool.ts`): `spawn({ name, task, context: fresh\|fork, model, tools, wait, once, schema })` via nested `executeTool` | `delegate` calls `pi__subagents__tools__spawn` with `context: "fresh"`, a bounded context package and the structured result schema |
| Subagent messaging, waiting, stopping, archiving | NATIVE | Subagents tools `send`, `answer`, `stop`, `list`; tables and messages arrive as input | `agents`, `agent_send`, `agent_stop`; `delegate { wait: true }` waits for the structured result |
| Concurrent subagents | NATIVE | Durable runs tasks of one harness on the session's one worker (subagents README: no cap, shared budget) | The scheduler cuts eligible tasks to `budgets.maxConcurrentAgents`; leases prevent double-claiming a task |
| Persistent workers | NATIVE | Subagent rows live on the session's agent thing (`pi.sessions.agent`); a subagent is not archived unless `once`/archive | `delegate { persistence_mode: "persistent" }` reuses an idle persistent agent of the same role with `send` |
| Subagent discoverability after parent compaction | NATIVE | Subagent conversations are separate Durable conversations; the parent's compaction does not touch them | The agent registry in `agents/registry.json` survives compaction; `agents` re-reads live state from the subagents tools |
| Event-driven agent completion (no polling) | NATIVE | A subagent's answer arrives as a sender-tagged input (`<sender kind="subagent">`) and starts a turn | Async delegation leaves the report to arrive as a message; `agents` reconciles when the conductor chooses |
| Context accounting / model context limit | EXPOSABLE | `Conversation.context(context)` → `ContextView.messages`; `Agent.compaction`; `Harness.usage` → `UsageState` | `observeContext` estimates tokens from the context view (chars/4) and reads the head marker; usage ledger summed for budgets |
| Programmatic compaction | EXPOSABLE | `Conversation.compact(instructions, context)` → `TaskId<CompactionResult>` (manual, conversation-owned, placed as a write submission at the next boundary); `Harness.waitForTask` | The `compact` tool calls it inside its transaction, waits for the task and verifies a summary was admitted |
| Custom compaction instructions | NATIVE | `Conversation.compact(instructions)` and `CompactionInput.instructions`; summarizer prompt appends "Additional focus: …" | `compact` composes the agent's instructions + preserved topics + the conductor's keep-list |
| Compaction hook before summarization | NATIVE | Durable `CompactionHooks.beforeCompact` (`CompactionTask`) — may decline or supply a summary | `worker.ts` registers a `beforeCompact` hook that checkpoints the state and records `compaction.started` for automatic compactions |
| Hook after compaction completes | CORE CHANGE (absent) | `CompactionHooks` has only `beforeCompact`; the summary placement is Durable-internal (write submission at the next boundary) | Implemented as EXTENSION: the pending mark records the head marker before; the next observation of the conversation's head marker settles `compaction.completed` with sizes |
| Prompt sections rendered before every request | NATIVE | `Extension.sections` (`PromptSection.render`), installed session-wide via `HarnessPlugins` | The bounded `conductor` section is the mandatory reinjection mechanism: present in every request, including the first after any compaction |
| Automatic continuation after compaction | NATIVE | A blocking (threshold/overflow) compaction is owned by the generation and appends its summary directly; a conversation-owned compaction's write submission is placed at the next `postTools`/final boundary of the running run | A tool-triggered compaction returns its tool result, the summary is placed at the post-tools boundary, and the same run makes the next request with no new user message (proved in test B) |
| Post-compaction / per-run observation | EXPOSABLE | `Harness.observeConversation(id, observer, ctx)`; `GenerationHooks.onRunEnd`; `CompactionHooks.beforeCompact` | `beforeCompact` + head-marker settlement; no long-lived observer is kept (hot-swap safety) |
| Conversation/tool execution hooks | NATIVE | `defineExtension({ hooks })`, `hook(GenerationTask, …)`, `hook(ToolTask, { beforeTool, afterTool })`, `hook(CompactionTask, …)` | `beforeCompact` only; tools themselves check limits and state at each call |
| Tool capability restrictions for subagents | NATIVE | Subagent `tools` allowlist → Durable's per-conversation tools filter (`harness/tool-allowlist.ts`); `scope: "main"` keeps a tool out of every subagent | Every conductor tool is `scope: "main"`; `delegate { tools }` passes the allowlist through |
| Least-privilege tool switches | NATIVE | Agent tools kind + `switchedTools`/`switchesTools`/`serveToolSwitches` (`plugins/harness/tool-switches*.ts`) | `apo.conductor.tools` kind with 17 switches, seeded in Pi, switchable/overridable per place |
| Session persistence and process recovery | NATIVE | Durable store per session (`Session`/`Harness` open/recover), `testHarness.restart`; files saved by a plugin persist in the working folder | All orchestration state is files in `.conductor/`; `recover` reconciles from checkpoints + journal after `restart` (proved in test D) |
| Model selection | NATIVE | `ModelChoice { provider, model, thinking }` on the subagents `spawn`; session model choices | `modelRouting` in `config.json` + explicit `delegate.model` |
| Session persistence of plugin state | NATIVE (`pi-roam` state) vs local files | Files in the working folder (inspectable, portable) | Chosen deliberately over a Durable document store: the state must outlive the session's Durable store and be human-readable |
| Usage / cost ledger | EXPOSABLE | `Harness.usage(context)` → `UsageState` (`models`, `tools` buckets with pi-ai `Usage`, including `cost`) | Summed into session input/output tokens, persisted in `metrics/metrics.json`, checked against limits |
| UI extension points | NATIVE | Page facets, tool cards, panes (`pi:ui-extension-points`) | Not built: operational status is the `status` tool, the prompt section and `STATE.md`/`TASKS.md`/`PLAN.md` (see limitations) |
| Approval boundaries for tools | NATIVE | Hooks (`beforeTool`) and the ask-next consent tool; Pi's own tool allowlists/switches | Conductor adds no new authority; subagents keep the session's approval rules; the skill forbids destructive/financial actions beyond the person's scope |

## What required new plugin functionality (EXTENSION)

- The whole deterministic control plane: task graph, ordering, leases, budgets, verification rules, checkpoint and
  journal layout, recovery reconciliation (`graph.ts`, `budget.ts`, `verify.ts`, `store.ts`, `layout.ts`).
- Token estimation for the context budget (chars/4) because Durable's `estimateContext` is internal to its compaction
  module and not exported through the plugin API.
- Compaction completion settlement by comparing the conversation's head marker before and after.
- The compact-as-transaction protocol (checkpoint → started event → Durable compaction → admitted summary → reconcile).
- The bounded prompt-section digest and the context-package builder.

## What would need a CORE CHANGE

- An `afterCompact` Durable hook to record completion in the same commit instead of at the next observation.
- An exported context-size estimator and effective context budget from Durable.
- A way to make a tool call await a blocking (generation-owned) compaction rather than a conversation-owned one.
- Per-tool/per-subagent token metering in `UsageState` (today `pi.usage` is per conversation, not per task/agent).

## Added in 1.0.0: settings surfaces

| Need | Pi Roam primitive used | Kind |
| --- | --- | --- |
| Place policy defaults/caps/guardrails | Thing value on `apo.conductor.tools` (kind v2/v3), `setPolicy`/`resetPolicy`, `thingHarness` policy source | NATIVE thing state |
| Project configuration v2 + clamping | `.conductor/config.json`, pure resolver, `Store.patchConfig` | EXTENSION (plugin-owned state) |
| Project settings panel | Worker-served `ConductorControl` (`admitBySessionAccess`), `useHeld`, `useAction` | NATIVE remote contract |
| Pill over composer | `composerPart` slot `below`, portal, Elanor tokens | NATIVE web extension point |
| Panel tabs and modals | Elanor/React components in panel, `RowSheet`-equivalent full sheet on phones | EXTENSION (panel UI) |
| Notices | Journal-derived `noticesFor`, `observability.notifyOn`, shown in status/pill/Overview | EXTENSION (no push toast API) |
| Localisation | `conductorPlugin.messages({ en, de })`, `useMessages` | NATIVE translations |
