# Idle Compact

Cache-warm compaction for idle Pi Roam sessions: before a conversation's prompt cache expires, it compacts the
conversation in the background using the cached conversation prefix, so the summary is billed at cache-read rates
instead of a cold full-price compaction.

## Screenshots

![The compact status and Compact now button in the context figure's popover](docs/screenshot-context.png)

![The Idle Compact Settings page, with automatic idle compaction and the auto-compact percentage](docs/screenshot-settings.png)

## What it does

Pi Roam's Durable harness already compacts when a conversation nears its context limit. Its stock summary request is a
fresh two-message transcript sent with `cacheRetention: "none"`, so the provider reads the whole conversation cold.
This plugin adds the missing piece: after a run answers, it arms a durable sleep a little before the prompt cache
expires. When the sleep wakes, it checks that the conversation is still idle, over the idle gate, and still within the
cache's lifetime. If so, it starts a normal Pi Roam compaction task and answers its `beforeCompact` hook with a summary
made by repeating the conversation's last real request — the exact cached prefix — plus a summary instruction at the
end. The provider reads the prefix from its prompt cache; only the instruction and the summary are fresh. If the cache
is no longer warm, or the captured prefix no longer covers what is being compacted, the idle compaction stands down
and leaves the context alone.

The stock compaction still owns everything else: choosing the cut, protecting the recent tail, placing the summary
entry, cancellation, and retries. The plugin swaps only the summary request. Compactions started by Pi Roam itself
(manual `/compact`, a threshold, an overflow) also get the warm summary when the cache is warm.

## How the timer is chosen

The idle gate is a percentage of the model's context window, set in the plugin's Settings page (default **60%**, range
10–95). After each answered run in a top-level conversation (never a subagent's), the plugin compares the conversation's
context size with that gate. At or over the gate, the check runs at once while the prompt cache is still warm. Below
the gate, it computes the model's prompt-cache lifetime — pi-ai's `model.promptCache.short` / `.long` when known,
otherwise the measured model-name table from Hermes idle-compact (`deepseek` 85m, `hy4` 60m, `muse-spark` 10m,
Claude/GPT/Gemini/Qwen/Kimi/GLM/Mistral/Grok 5–10m, unknown 24h) — and sleeps until 30 seconds before it expires,
never sooner than 60 seconds and never longer than an hour. A below-gate conversation when that timer fires is left for
Pi Roam's own compaction at the limit. The sleep is a Durable task, so it does not hold a process open by itself (the
harness counts a sleeping task as a wake and keeps the session's worker available until it fires) and a new message
cancels it. The same Settings page turns automatic idle compaction on or off.

## Settings and the context popover

The plugin contributes a seeded configuration kind (`apo.idle-compact.settings`) and a **Settings** part:

- **Automatic idle compaction** — on by default; off leaves idle conversations to Pi Roam's own threshold compaction.
- **Auto-compact at (% of context window)** — a whole percentage of the model's context window, default 60.

In a session's composer footer the plugin places its compact status inside the existing context figure's popover: its
status and saved amount are added as two rows of the existing context section (no heading of its own), and a full-width
outline **Compact now** button with the compress glyph sits below them for a reader with Configure. The other built-in
figures (cache hit rate, session cost) are unchanged.

## What is stored and what is measured

The plugin writes its own conversation document (`apo.idle-compact.state`) in Durable: the timer epoch and task id,
the pending compaction it started, the latest warm summary's token usage and estimated price, and cumulative
`compactions`, `spentUsd` and `savedUsd`. The warm summary's usage is also recorded in the conversation's normal
`pi.usage` ledger, so it appears in the session's cost figure. A completed idle compaction logs one line with the
before → after token sizes, the estimated warm and cold costs, the saving and the cache-read token count.

Savings are estimated from the model's catalog rates (`model.cost`, including tiers): the cold baseline is the same
summary output over the `before` tokens all billed as fresh input; the warm cost is the actual request's usage through
`calculateCost`.

## Requirements and compatibility

- Pi Roam 1.12.0 or newer (`@earendil-works/pi-roam` peer).
- The conversation's model provider must be held with Use as usual; no credentials are stored or read by the plugin
  itself.
- Writes nothing outside the session's own Durable store. No networks besides the model request the summary itself
  sends through the session's held model provider.
- The captured prefix is in memory only (as in Hermes idle-compact): a worker or Pi restart drops it, so a sleeping
  timer that wakes after a restart finds nothing to repeat and skips until the conversation's next turn.
- Subagent conversations, non-idle conversations, conversations below the gate, and conversations whose cache is
  already cold are never touched.

## Install

Install from npm:

```sh
pi-roam plugin install npm:@apoapostolov/pi-roam-idle-compact
```

Or install from a checkout of this repository:

```sh
git clone https://github.com/apoapostolov/pi-roam-extensions.git
pi-roam plugin install ./pi-roam-extensions/packages/idle-compact
```

After updating the source, run Apply on the Plugins page (or call `pi__control__plugins__apply({})`).

## Migrated from Hermes idle-compact

| Hermes idle-compact | Here |
| --- | --- |
| `on_session_end` / `post_api_request` timer | `GenerationTask` hooks capture the request and response; `afterRunEnd` schedules a durable timer |
| `_pending` JSON and watchdog thread | one sleeping Durable task per conversation |
| `idle_warm` context engine overriding `_call_summary_llm` | `CompactionTask.beforeCompact` returning the warm summary |
| `llm_execution` capture of the full request body | captured model messages from `GenerationTask.beforeRequest` |
| `model_ttl.py` table | `model-ttl.ts` fallback when `model.promptCache` has no tier |
| `idle_gate_ratio`, gate settings | `apo.idle-compact.settings` configuration kind with a Settings page: automatic compaction on/off and the auto-compact percentage of the model's context window (default 60%) |
| savings ledger JSONL | `IdleCompactDoc` ledger + `pi.usage` record + one `[idle-compact]` log line per compaction |
| `/idle-compact` command and desktop chip | folded into the context figure's popover: compact status and saved amount as rows of its existing context section, plus a Compact now button; `IdleCompactDoc` keeps the per-conversation ledger |

## Disclosures

- Network: the warm summary goes to the same model provider and model the conversation already uses.
- Reads: the conversation's transient request/response and its Durable state; the harness's model selection and
  provider auth happen in-process as for any request.
- Background work: one durable sleeping timer per idle top-level conversation; a sleeping timer keeps that session's
  worker available until it fires (at most one hour).
- No telemetry and no third-party services.
