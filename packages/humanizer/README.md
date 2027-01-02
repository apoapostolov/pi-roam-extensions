# Humanizer

Checks the prose an agent writes for people (READMEs, CHANGELOGs, docs pages, release notes) and answers what a
reader would stumble on: stock phrases, inflated claims, repeated shapes and text left over from a draft. It is a
tool the agent calls, ported from Voice Gate in Apo's Hermes plugin pack; nothing checks your chat replies.

## What it adds

The agent has three tools behind code mode, each with its own switch on a seeded `Humanizer` tools kind:

| Tool | What it does |
| --- | --- |
| `apo__humanizer__tools__check` | Runs the editorial rules over `text` (with the file `name` it stands for) or over `paths` on the session's machine, and answers one entry per source: its words, its register, the families the settings or the file waive, and the findings. |
| `apo__humanizer__tools__plan` | The 110-pattern editorial catalog. With no arguments, every pattern's number and title; with `ids`, those patterns' Tell, Repair and Boundary text — the reader checks a rule cannot make. |
| `apo__humanizer__tools__rewrite` | One rewrite of one passage through the Hemmingway writing model (`hemmingway-1`, thinking off, the hemmingway skill's preservation pass). Answers the rewritten text, the model and the estimated cost in dollars. Works only once the owner saved a Hemmingway API key and turned rewriting on. |

Each finding carries its rule, a severity (`P0` publication residue such as placeholders, assistant chatter, tracking
parameters and inflated significance; `P1` wording; `P2` shape), how often it fired, the first samples, line and
column positions, whether a reader must judge it, and the repair text when the rule has one. One source answers at
most **20 findings**, worst first; `total` counts every finding the cap left out, and `suppressed` names the families
that were switched off or waived for that file.

**The agent is told when to look.** While the check tool is given, a one-line standing section sits in the prompt:
docs written for people get checked before they are finished, and findings get fixed or the reason for keeping them
gets said. Turn the tool off in Settings and the line goes with it. Nothing hooks a turn or re-reads a reply.

**The register follows the file.** A README, a CHANGELOG, `AGENTS.md` or anything under `docs/` reads as docs:
bold lead-in labels, em dashes in bullets and arrows are that register's convention, so the rules that flag them in
blog prose stay quiet there (`relaxed` in the answer says which). Bare text keeps the strict rules.

## Hemmingway rewriting

`rewrite` calls Hemmingway AI's OpenAI-compatible endpoint (`https://hemmingway.io/v1/chat/completions`) once per
text with the one fixed system prompt, and an answer capped at 1.6 tokens a word (4 when thinking, never past 8192).
With the default model and thinking off it is the preservation pass the **hemmingway** skill's `hemmingway-pass.js`
makes.

- **The key is a secret.** Settings, Plugins, Humanizer, Hemmingway saves it in Pi's vault, bound to that settings
  thing; only its last four characters are kept on the row to show back. It never sits in a value, a page or a log,
  and the request leaves from the server, never from a session's worker with the key in hand.
- **It spends money only when you say so.** Rewriting is off until the owner turns **Allow rewriting (billed per
  call)** on, on that same page; removing the key turns it off with it. While off, the tool answers why it did not run
  and nothing leaves the machine.
- **Model and thinking you choose.** Saving a key lists the account's models from `GET /v1/models` (with the key) as
  choices; a face opened with a key and no list yet fetches it by itself, and **Refresh models** fetches it again.
  **Thinking** is off (thinking off) or low, medium or extra high (a `reasoning_effort`).
- **What it spent is shown.** **Spent in the last 24 hours** and **Spent in the last 30 days** add up the cost of
  every rewrite this Pi made, estimated from the usage Hemmingway returns at its published rates ($0.72 per million
  input tokens, $0.072 cached, $2.70 output), which is also what the tool answers with each rewrite. Hemmingway's API
  has no endpoint for the remaining credit, so **Remaining credit** says so and its **Open portal** link goes to
  hemmingway.io/platform.
- One text unit per call: rewrite a passage, not a whole document. The rewrite is raw material; check it against the
  original before keeping it.

## Settings

Settings, Plugins, Humanizer. Three parts:

- **Agent tools** — one switch per tool and *Agents pick their own tools*, on the seeded Humanizer tools kind. A
  place can switch the tools off or hide them, as for any tools kind.
- **Humanizer** (the seeded settings thing, version 2) —
  - **Register**: Auto (reads the file name), Docs, Technical blog, Blog, Casual, LinkedIn or Investor email.
  - **Flag every prose em dash**: off by default, so prose em dashes read like any other punctuation until you ask
    for them; a bullet's label separator and an em dash in a table stay allowed either way.
  - **Words to flag**: your own avoid list, separated by commas.
  - **Families to skip**: family names this Pi never reports, separated by commas (for example `tier1a, hedges`).
  - **File exceptions**: rules waived for some files, separated by semicolons, as `rule: glob, glob` — for example
    `bold_lead_bullets: CHANGELOG.md; em_dashes: docs/**`. Write `all` for every rule. A glob matches the file's name,
    its whole path, or any folder suffix of it.

A version 1 settings value (before families to skip and file exceptions existed) migrates on read: its register, em
dash rule and words stay, and nothing is switched off or waived. The tools kind is at version 2 (the `rewrite`
switch): a version 1 thing keeps its stored switches and the new one starts on.

- **Hemmingway** (its own seeded settings thing) — **Allow rewriting (billed per call)**, the **Hemmingway API key**
  field (saved into Pi's vault, shown back as *Key saved, ending in 1234* with a Remove action), the **Model**
  choices with **Refresh models**, the **Thinking** level, the spend rows and **Open portal**.

## What it runs and connects to

The checks run in the worker process: a port of Voice Gate 1.5.0's rule engine (`sanitize.py`, `mechanics.py`,
`rules.py`). No program is started and nothing is downloaded; the files `check` reads with `paths` are read through the
session's own machine.

`rewrite` is the one thing that leaves the machine: when the owner saved a key and turned rewriting on, it POSTs to
`https://hemmingway.io/v1/chat/completions` from the server. The only other request is `GET https://hemmingway.io/v1/models`,
made when the key is saved, when the face opens with a key but no models listed yet, or when **Refresh models** is
pressed. No other network request is made.

## Keeping in step with Voice Gate

`words.ts`, `catalog.ts`, `specs.ts` and `test/voice-gate-1.5.0.json` are generated from a Voice Gate checkout, never
edited by hand:

```sh
python3 scripts/gen-from-voice-gate.py --voice-gate ~/git-public/hermes-agent-awesome-plugins/public/voice-gate --parity
npm run format
```

The script needs the checkout only on the machine doing the sync; nothing in the plugin runs Python or reads a
checkout. `--parity` runs the Python rules over `test/parity-samples.json` and writes what they answered, so
`test/parity.test.ts` fails the moment the TypeScript engine drifts from the lists, thresholds or messages upstream
ships.

## Development checks

From this folder: `npm run format`, `npm run check`, `npm test` and `npm run test:page` (the settings page in a
real Chromium; `CHROMIUM_BIN` names one it does not find). `test/parity.test.ts` holds the engine to Voice Gate
1.5.0 on the five samples in `test/parity-samples.json`; `test/migration.test.ts` opens a version 1 settings value.

## Credits

Adapted from **Voice Gate** 1.5.0 in [apoapostolov/hermes-agent-awesome-plugins](https://github.com/apoapostolov/hermes-agent-awesome-plugins)
(MIT), the same author's Hermes plugin. The rule families, thresholds, register relaxations, the 110-pattern catalog
and the ten reader checks are its work, ported to TypeScript with a Pi Roam tools kind, a settings thing and the
standing prompt line in place of the turn-time gate.

Requires Pi Roam `^1.12.0` (1.12.0 or newer).

## Install

```sh
pi-roam plugin install npm:@apoapostolov/pi-roam-humanizer
```
