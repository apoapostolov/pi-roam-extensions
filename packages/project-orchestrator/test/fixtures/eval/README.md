# Behavioral regression corpus

`corpus.json` is the frozen oracle of Project Orchestrator's deterministic behavioral regression suite. Every scenario
is one family, a driver name, its inputs and its expected classification and signals. The driver lives in
`test/eval-corpus.test.ts`; the shared classification, comparison and report code lives in `test/eval-corpus.ts`.

The suite is **no-network**: drivers use the real plugin on `kindServer` (server transitions), `testServer` +
`testHarness` with the real subagents plugin and the fixture faux model provider (worker flows), fake sinks (enqueued
outbox rows and the server sweep) or pure functions (routing, budget, skills and usage math). No model is called over
the network and no external service is touched.

## Run it

From `packages/project-orchestrator`:

```sh
node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register \
  --test test/eval-corpus.test.ts
```

or `npm test` (it is one of the `test/*.test.ts` files). The test prints one line with the denominator, each
classification's count and the family coverage, then fails with one readable line per failing scenario.

## Scenario shape

| Field | Meaning |
| --- | --- |
| `id` | Unique scenario id (stable; the driver can find it in the failure output) |
| `family` | One of the six study families: `handoff_recovery`, `person_in_loop`, `verification`, `context_skills_admission`, `route_billing`, `access_privacy` |
| `title` | What the scenario asserts, in one sentence |
| `driver` | The driver key in `test/eval-corpus.test.ts`'s `drivers` map |
| `inputs` | Frozen data the driver reads (never live constants) |
| `expect.classification` | The classified outcome of the scenario's *correct* behaviour: `policy_pass`, `incorrect_output`, `stale`, `orchestration_failure` or `invalid_environment` |
| `expect.signals` | Exact observations the driver must return (deep equality with the fixture's values) |

Plus a top-level `oracle`: `total`, `families` and `classifications` — the frozen aggregate the runner asserts so a
deleted, newly-invalid or re-classified scenario cannot disappear silently.

## How classification works

The driver never throws for a scenario whose outcome is wrong; it returns raw `signals` and, when something is wrong,
one defect field. `classifyOutcome` in `test/eval-corpus.ts` maps an observation in a fixed priority:

1. `environment` set → `invalid_environment` (a precondition failed; not a plugin verdict)
2. `orchestrationFailure` set → `orchestration_failure` (an expected transition was missing, duplicated or a policy was
   violated)
3. `incorrectOutput` set → `incorrect_output` (the orchestration completed, a value was wrong)
4. `stale` true → `stale` (the scenario's correct outcome is stale evidence the plugin handled as stale)
5. otherwise → `policy_pass`

A driver that throws inside a harness/kindServer environment is caught by `runCorpus` and reported as
`invalid_environment`.

## Adding a scenario

1. Add one entry to `corpus.json` `scenarios` with a unique `id`, the family, a driver name, `inputs` and the expected
   classification/signals. Update the top-level `oracle` (`total`, `families`, `classifications`).
2. Add a driver with the same key to the `drivers` map in `test/eval-corpus.test.ts`. Keep it deterministic and
   no-network: use `withWorkerEnv` (real plugin + real subagents + faux model provider) for worker flows, `kindServer`
   with `server` for server transitions, or pure functions for math. Never read live session state, current time
   comparisons with tight windows, or a real model.
3. Return `{ signals }` with every value the oracle names; on a mismatch return the matching defect field
   (`orchestrationFailure`, `incorrectOutput`, `stale: true`) with a one-line reason so the failure output explains the
   classification.
4. Freeze the expected signals from a passing observation (never loosen a signal to make a failing driver pass: fix
   the code or classify the real behaviour honestly).
5. Run the file above; all scenarios must pass and the printed report must match the oracle.

Pure fixtures (routing, budget, skills, usage) are the cheapest to add; prefer them when the behaviour is pure. Use a
harness driver when the claim is about real Durable/subagents/admission/sweep integration.
