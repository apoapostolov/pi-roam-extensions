# Humanizer

Checks the prose an agent writes for people (READMEs, CHANGELOGs, docs pages, release notes) and answers what a
reader would stumble on: stock phrases, inflated claims, repeated shapes and text left over from a draft. It is a
tool the agent calls, ported from Voice Gate in Apo's Hermes plugin pack; nothing checks your chat replies.

## What it adds

The agent has two tools behind code mode, each with its own switch on a seeded `Humanizer` tools kind:

| Tool | What it does |
| --- | --- |
| `apo__humanizer__tools__check` | Runs the editorial rules over `text` (with the file `name` it stands for) or over `paths` on the session's machine, and answers one entry per source: its words, its register, the families that register relaxes, and the findings. |
| `apo__humanizer__tools__plan` | The 110-pattern editorial catalog. With no arguments, every pattern's number and title; with `ids`, those patterns' Tell, Repair and Boundary text — the reader checks a rule cannot make. |

Each finding carries its rule, a severity (`P0` publication residue such as placeholders, assistant chatter, tracking
parameters and inflated significance; `P1` wording; `P2` shape), how often it fired, the first samples, line and
column positions, whether a reader must judge it, and the repair text when the rule has one.

**The agent is told when to look.** While the check tool is given, a one-line standing section sits in the prompt:
docs written for people get checked before they are finished, and findings get fixed or the reason for keeping them
gets said. Turn the tool off in Settings and the line goes with it. Nothing hooks a turn or re-reads a reply.

**The register follows the file.** A README, a CHANGELOG, `AGENTS.md` or anything under `docs/` reads as docs:
bold lead-in labels, em dashes in bullets and arrows are that register's convention, so the rules that flag them in
blog prose stay quiet there (`relaxed` in the answer says which). Bare text keeps the strict rules.

## Settings

Settings, Plugins, Humanizer. Two parts:

- **Agent tools** — one switch per tool and *Agents pick their own tools*, on the seeded Humanizer tools kind. A
  place can switch the tools off or hide them, as for any tools kind.
- **Humanizer** (the seeded settings thing) — **Register** (Auto, which reads the file name, or Docs, Technical
  blog, Blog, Casual, LinkedIn, Investor email), **Flag every prose em dash** (on by default; a bullet's label
  separator and an em dash in a table stay allowed) and **Words to flag**, your own avoid list separated by commas.

## What it runs

Nothing. The checks are a port of Voice Gate 1.5.0's rule engine (`sanitize.py`, `mechanics.py`, `rules.py`) and
run in the worker process. No program is started, nothing is downloaded, and no network request is made; the files
`check` reads with `paths` are read through the session's own machine.

## Development checks

From this folder: `npm run format`, `npm run check`, `npm test` and `npm run test:page` (the settings page in a
real Chromium; `CHROMIUM_BIN` names one it does not find). `test/parity.test.ts` compares the engine against
`test/voice-gate-1.5.0.json`, what the Python implementation answered on five samples.

## Credits

Adapted from **Voice Gate** 1.5.0 in [apoapostolov/hermes-agent-awesome-plugins](https://github.com/apoapostolov/hermes-agent-awesome-plugins)
(MIT), the same author's Hermes plugin. The rule families, thresholds, register relaxations, the 110-pattern catalog
and the ten reader checks are its work, ported to TypeScript with a Pi Roam tools kind, a settings thing and the
standing prompt line in place of the turn-time gate.

## Install

```sh
pi-roam plugin install npm:@apoapostolov/pi-roam-humanizer
```
