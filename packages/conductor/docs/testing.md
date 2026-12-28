# Testing

How the specification's integration scenarios (A–J) and the invariants are covered, and what is mocked.

Run from `packages/conductor`:

```sh
npm run check   # tsc, Biome with --error-on-warnings, pi-roam plugin check .
npm test        # pure/store/tool tests and the real-worker testHarness integration tests
```

The tests are 48 `node:test` cases across 7 files (`npm test`: 42 pure/store/tool cases and 6 real-worker cases); the harness file runs a real session worker
(`testHarness` on a real `testServer` with the faux model provider) with a scripted model, a real `.conductor/`
folder in a temporary directory, and real Durable compaction.

## Files

| File | Kind | What it proves |
| --- | --- | --- |
| `test/graph.test.ts` | pure | Task ids and readiness, dependency/cycle refusal, explicit transitions and the completion guard, claims/attempts/leases, readiness reconciliation, downstream invalidation, scheduler order and concurrency slots, blocked reasons, artifact path validation, failure classification |
| `test/budget.test.ts` | pure | Effective context budget formula and model-limit interplay, soft/hard compaction urgency, token estimate, config merge and validation, every exhaustion reason, defaults |
| `test/verify.test.ts` | pure | PASS needs evidence and artifacts; missing artifact fails; no criteria downgrades; explicit FAIL/INSUFFICIENT_EVIDENCE; corrective task input; agent result parsing and task-id check; JSON Schema shape |
| `test/layout.test.ts` | pure | Task markdown round-trip and malformed refusals; knowledge parse round-trip; bounded deterministic prompt section (and the huge-graph case); task context package (references, decisions, constraints, contract, and no unrelated objectives); result doc; state view |
| `test/store.test.ts` | filesystem | Init layout, config, first checkpoint, journal; atomic task saves and corrupt-file skipping; lock contention, stale breaking and release on throw; journal sequence and truncated last line; checkpoint numbering and corrupt-newest skipping; knowledge and result files; every crash-recovery case; config validation |
| `test/tools.test.ts` | pure | One main-conversation code-mode tool per switch with a structured schema; usage ledger summing; compaction instruction composition |
| `test/harness.test.ts` | real worker (`testHarness`) | Tools through code mode on a real session worker (below) |

## Specification scenarios in `test/harness.test.ts`

| Spec | Test case | What is asserted |
| --- | --- | --- |
| Test A: Basic orchestration | "initialises the state, adds a dependent task graph…" | `init` writes state and checkpoint-0001; `task_add` assigns READY/PENDING by dependency; `next_tasks` orders by priority and excludes the dependent; the `conductor` prompt section carries the objective, constraints and tasks |
| Test B: Repeated compaction | "compacts three times during unfinished work…" | Three tool-triggered compactions with Durable's summarizer scripted; after each, the next request of the same run has the `conductor` section with the objective, constraints and both tasks; `compactions_completed` reaches 3; journal has 3 `compaction.started` and 3 `compaction.completed` with token sizes before/after |
| Test C: Concurrent agents | partially (see limitations) | Concurrency slots and active-agent counting are unit/worker tested; real subagent spawning is not run in `testHarness` because the subagents worker facet conflicts with the harness's own sessions holding; `delegate` refusal without subagents, budget checks, context package and result contract are covered |
| Test D: Crash recovery | "recovers from a restart…" + store recovery case | After `h.restart` the state is on disk; a claimed task whose lease expired is returned to READY with the attempt kept, a completed task stays COMPLETED, `recovery_count` increments; the store test additionally covers live lease kept, never-started reopened, finished-agent result moved to AWAITING_VALIDATION, interrupted compaction failed and orphan agent marked unknown |
| Test E: Validation failure | "enforces validation with evidence and artifacts…" | Missing artifact fails; PASS without evidence is INSUFFICIENT_EVIDENCE; retries are bounded; PASS with evidence and artifact completes and sets phase `complete`; the corrective-task path after attempts run out is covered in `verify.test.ts` and `graph.test.ts` |
| Test F: Resource exhaustion | "suspends safely when a budget is exhausted…" | `delegate` at the limit suspends (`phase: budget_exhausted`, reasons), `status` reports it, `budget({ change })` raises the limit and resumes, the task graph is intact, and the journal has `budget.exhausted` |
| Test G: Concurrent code modification | not implemented | Worktree isolation is not in this version (documented in limitations); leases and concurrency slots are tested |
| Test H: Dynamic replanning | "replans dynamically…" | A task added later is scheduled first by priority; invalidating an upstream task reopens its completed dependent with `invalidated_by`, which becomes READY again for rework |
| Test I: Security boundaries | `test/tools.test.ts` + design | Every conductor tool is declared `scope: "main"` (never granted to subagents); the subagents allowlist is passed through `delegate { tools }`; artifact paths refuse absolute paths and `..`; tool switches are the seeded `apo.conductor.tools` kind |
| Test J: Long-horizon execution | partially (Test B + session usage) | The repeated-compaction test proves the state survives compactions; context budget arithmetic and safe suspension at token/agent/time limits are tested; a scripted model cannot produce a meaningful multi-window semantic scenario, so long-horizon quality is not benchmarked here |

## Mocked pieces

- The model is the test faux provider (`h.respond`, `fauxToolCall("codemode", …)`, `fauxText`), including the
  compaction summarizer's response.
- The working folder is a fresh temporary directory per test, removed afterwards.
- Subagent spawning is not mocked into success: `delegate` is tested for its refusals and budgets, and the agent
  result contract/validation/ingestion rules are tested as pure functions. No test claims a successful real subagent
  spawn.

## Not benchmarked

No comparative benchmarks against a baseline workflow are included: benchmarks need real models and measured
objectives, which the deterministic test suite cannot supply. The plugin records the metrics a benchmark would need
(`metrics/metrics.json` counters, `metrics/usage.jsonl` token and compaction sizes, the journal) and the capability
matrix and limitations report the tradeoffs qualitatively.

## Settings, panel and notices coverage (1.0.0)

- Pure: `test/config.test.ts` (v2 schema/defaults/validation, v1→v2 migration, newer-version refusal, policy clamps),
  `test/presets.test.ts` (preset bundles/diffs/new-project defaults), `test/budget.test.ts` (cost/compactions/soft
  warnings/context overrides), `test/verify.test.ts` (evidence minimums, independent verifier, artifact checks),
  `test/graph.test.ts` (priority order, critical path weight, lease renewal, role concurrency), `test/layout.test.ts`
  (prompt blocks/bounds/assumption count, context package switches), `test/notices.test.ts` (notice derivation and
  `observability.notifyOn` filtering), `test/tools.test.ts` (compaction instructions/topics defaults, routing, role
  templates, clamp helpers).
- Store: `test/store.test.ts` covers `patchConfig` (lock, requested vs effective, clamp report, journal
  `config.updated`, checkpoint on settings change, newer-version refusal), recovery lease policies, journal level and
  retention, checkpoint keep.
- Real session worker: `test/harness.test.ts` runs settings-driven behaviour through the orchestration tools (planning
  refusals, scheduler order, prompt blocks, validation evidence/commands/independent verifier, auto recovery,
  delegation/policy clamping); `test/control.test.ts` exercises `ConductorControl` through the test server root
  against a real session worker (view, validate, patch, applyPreset, resets, previewPrompt, selfCheck, journal,
  policy clamp).
- Component (real Chromium): `test/settings-page.test.tsx` (place policy page: switches, Basic/Advanced/Expert, save,
  reset confirmation); `test/panel.test.tsx` (pill geometry and text, opening, four tabs, prompt preview and self-check
  modals, project settings search/levels/clamping/save/undo/raw import/export/preset/reset confirmations, phone sheet
  layout).
