<!-- markdownlint-disable MD033 -->

<div align="center">
  <img src="docs/icon.png" width="112" alt="Pi Roam Extensions" />
</div>

<div align="center">

  <h1>Pi Roam Extensions</h1>

  <p>A public monorepo of extensions for Pi Roam: every extension is one Pi Roam plugin in its own npm workspace, and the repository itself is one Pi Roam plugin source. Contributor and agent rules live in <a href="AGENTS.md">AGENTS.md</a>.</p>

  <p>
    <a href="#readme"><img src="https://img.shields.io/badge/Type-Monorepo-555" alt="Type: Monorepo"></a>
    <a href="https://github.com/apoapostolov/pi-roam-extensions"><img src="https://img.shields.io/badge/Language-TypeScript-3178c6" alt="Language: TypeScript"></a>
    <a href="https://github.com/apoapostolov/pi-roam-extensions"><img src="https://img.shields.io/badge/Plugin%20source-Pi%20Roam-555" alt="Plugin source: Pi Roam"></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-green" alt="License: MIT"></a>
  </p>

</div>

<div align="center">
  <img src="docs/hero.png" width="100%" alt="Pi Roam Extensions: the Pi Roam blocks symbol and ROAM wordmark over a block grid" />
</div>

## What's new

**GenUI 0.3.0** — The first release: visual, interactive blocks drawn as a card under the reply — 31 block kinds, from charts (line, area, bar, stacked, horizontal bar, pie, donut), KPIs and sparklines, tables, lists, timelines, progress rings, callouts, steps, flash cards, quotes and sources to checklists, forms, a live calculator, photos (one image, or a strip or grid with captions and credits that opens full size), action buttons, suggestions and follow-ups. What the person sends from a card — a checklist's ticks, a form's fields, a pressed button — arrives in the conversation as their next message. The seeded `GenUI` agent-tools thing in Settings switches `show` and any of its 31 blocks on or off per project in four groups (Basics, Data and figures, Explainers, Interactive); a switched-off block is refused with the blocks still on and left out of the catalog the model reads. Four example panels in `packages/genui/examples/` — Kyoto, the Colosseum, the Webb telescope, coffee — with screenshots in `packages/genui/docs/panels/`.

**Todo 1.0.0** — The first release: the session's todo list for the agent and the people watching — six tools (`create`, `update`, `list`, `get`, `delete`, `clear`) over a per-session board with `pending`/`in_progress`/`completed`/`deleted` statuses, `blockedBy` dependencies and an `important` mark. A soft chip centered above the composer shows done/total and the active task; hovering expands a panel above it as wide as the composer, one line per task with ids when blocked, sublines after the subject or stacked under a long one, status colour on the circle glyph, a dim completed state, and a steer button in its own column that marks a task important and sends the agent a priority message. A Todo Settings page holds the six tool switches, and a lists table version 2 migration adds `important: false` to older tasks.

**Ask & Next 1.0.0** — The first release of Ask & Next Steps: questions with choices, own words, comments, rephrase and handoffs in an Ask card, and selectable next steps under a reply (recommended and risky marks with glyphs, subtitles, tags, alternates, a free-text row, and an Explain options button that asks the agent for a plain-language pros, cons and risks explanation and re-offers the same steps). Both tools wait for the person and return the answer as the tool result, both cards share one look with no outer border, and a single Ask & Next Steps Settings page under Agent tools holds the two tool switches plus Recommended/Risky, own answers, comments and rephrase settings.

**Idle Compact 1.0.0** — The first release: watches a conversation's prompt-cache lifetime and compacts an idle conversation before the cache expires, summarizing through the cached request prefix at cache-read rates. A durable timer wakes at the cache deadline; the idle gate is a configurable percentage of the model's context window (60% by default), and a Settings page turns automatic idle compaction on or off and sets that percentage. The composer footer's context figure popover gains idle status and saved-cost rows plus a full-width outline **Compact now** button.

**OpenCode Go Account Manager 1.0.0** — The first release: a pool of OpenCode Go API keys checked every 2 to 60 minutes (10 by default), rotating Pi's OpenCode Go model provider by priority (nearest renewal, least monthly left, most weekly left, then most 5-hour left) without switching back and forth; a title bar pill showing only the windows that matter; per-key name and account email editing, renewal days with square-segment period bars and pace warnings.

Install the repo as a source (below), then run Apply so the Plugins page picks up the new extensions.

## Extensions

| Extension | What you get | Install |
| --- | --- | --- |
| [Ask & Next Steps](packages/ask-next/README.md) | Questions with choices, your own words, comments and handoffs; and clickable next steps under a reply, sent as the next message. | `pi-roam plugin install npm:@apoapostolov/pi-roam-ask-next` |
| [GenUI](packages/genui/README.md) | Visual, interactive blocks under the reply: charts, tables, photos, checklists, forms and a calculator whose responses come back as the next message, with per-project switches for every block. | `pi-roam plugin install npm:@apoapostolov/pi-roam-genui` |
| [Idle Compact](packages/idle-compact/README.md) | Compacts an idle session before its prompt cache expires, summarizing through the cached conversation prefix at cache-read rates. | `pi-roam plugin install npm:@apoapostolov/pi-roam-idle-compact` |
| [OpenCode Go Account Manager](packages/opencode-go-account-manager/README.md) | Manages your OpenCode Go accounts: rotates API keys by remaining quota and shows the quota pill in the title bar, beside the account. | `pi-roam plugin install npm:@apoapostolov/pi-roam-opencode-go-account-manager` |
| [Service](packages/service/README.md) | Runs a project's web services from a session and previews them in a Service panel: a `.pi-service.json` the project declares, detection and agent tools, and a dropdown in the header for multiple services. | `pi-roam plugin install npm:@apoapostolov/pi-roam-service` |
| [Todo](packages/todo/README.md) | The agent's todo list for a session: tasks with statuses, dependencies and an important mark, in a pill above the composer that expands into a panel on hover. | `pi-roam plugin install npm:@apoapostolov/pi-roam-todo` |

Each extension lives in `packages/<extension>/` and carries its own `README.md`: what it does, what it runs, downloads or connects to, and how to set it up.

## See the Plugins

Captures of the extensions' own surfaces from the running app: Idle Compact's context popover and Settings page, the OpenCode Go pool's Settings page and quota chip in the window's title bar, Ask & Next Steps' two cards, and Todo's panel above the composer and Settings page.

<div align="center">
<table>
  <tr>
    <td align="center" valign="top" width="33%"><a href="packages/idle-compact/README.md"><img src="packages/idle-compact/docs/screenshot-context.png" width="240" alt="The context figure popover with Used and Free rows, an Idle compact in ~58 min row, and a full-width outline Compact now button" /></a><br /><sub><a href="packages/idle-compact/README.md"><strong>Idle Compact</strong></a><br />The context popover: idle status, savings and Compact now</sub></td>
    <td align="center" valign="top" width="33%"><a href="packages/idle-compact/README.md"><img src="packages/idle-compact/docs/screenshot-settings.png" width="260" alt="The Idle Compact Settings page with Automatic idle compaction on and Auto-compact at 60% of the context window" /></a><br /><sub><a href="packages/idle-compact/README.md"><strong>Idle Compact</strong></a><br />The Settings: automatic compaction and the auto-compact percentage</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top" width="33%"><a href="packages/opencode-go-account-manager/README.md"><img src="packages/opencode-go-account-manager/docs/screenshot-settings.png" width="260" alt="OpenCode Go Account Manager settings page with three keys, square-segment period bars, and the check interval, rotate-below and show-below rows" /></a><br /><sub><a href="packages/opencode-go-account-manager/README.md"><strong>OpenCode Go Account Manager</strong></a><br />The pool's Settings: keys, period bars, check interval, threshold and pill windows</sub></td>
    <td align="center" valign="top" width="33%"><a href="packages/opencode-go-account-manager/README.md"><img src="packages/opencode-go-account-manager/docs/screenshot-chip.png" width="260" alt="The quota chip in the window's title bar: a ring gauge and the remaining quota in the 5h, week and month windows" /></a><br /><sub><a href="packages/opencode-go-account-manager/README.md"><strong>OpenCode Go Account Manager</strong></a><br />The title bar chip: a ring gauge and the remaining quota, only the windows that matter</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top" width="33%"><a href="packages/ask-next/README.md"><img src="packages/ask-next/docs/screenshot-ask.png" width="260" alt="The Ask card: numbered question tabs with Review, choice rows, the Other field as a two-line frame, and Rephrase left of the underlined Comment beside Not now and Send answers" /></a><br /><sub><a href="packages/ask-next/README.md"><strong>Ask &amp; Next Steps</strong></a><br />The Ask card: tabs, choices, Other and Rephrase beside the Comment</sub></td>
    <td align="center" valign="top" width="33%"><a href="packages/ask-next/README.md"><img src="packages/ask-next/docs/screenshot-next-steps.png" width="260" alt="The Next steps card: option rows with a star Recommended pill and a warning-glyph Risky pill, the Something else field, and Explain options left of right-aligned Not now and Send" /></a><br /><sub><a href="packages/ask-next/README.md"><strong>Ask &amp; Next Steps</strong></a><br />The Next steps card: options, Recommended / Risky pills and Explain options</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top" width="33%"><a href="packages/todo/README.md"><img src="packages/todo/docs/screenshot-pill.png" width="260" alt="The Todo panel above the composer: one line per task with status glyphs, inline sublines, a steer button column and aligned state words" /></a><br /><sub><a href="packages/todo/README.md"><strong>Todo</strong></a><br />The panel above the composer: one line per task, steer buttons and states aligned</sub></td>
    <td align="center" valign="top" width="33%"><a href="packages/todo/README.md"><img src="packages/todo/docs/screenshot-settings.png" width="260" alt="The Todo Settings page with its six tool switches and Agents pick their own tools" /></a><br /><sub><a href="packages/todo/README.md"><strong>Todo</strong></a><br />The Settings: one switch per tool and Agents pick their own tools</sub></td>
  </tr>
</table>
</div>

## Install

Clone the repo and add the folder as a Pi Roam plugin source; the Plugins page then lists every extension in it, each switched on and off on its own:

```sh
git clone https://github.com/apoapostolov/pi-roam-extensions.git
pi-roam plugin install ./pi-roam-extensions
```

An extension also installs alone from npm, once published:

```sh
pi-roam plugin install npm:@apoapostolov/pi-roam-<extension>
```

After a change to the source folder (a `git pull`), run Apply on the Plugins page or call `pi__control__plugins__apply({})`.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

The root scripts run in every workspace (`--workspaces --if-present`). A single extension's checks run inside `packages/<extension>` with the same commands. `npm run test:page` needs Chrome or Chromium (`CHROMIUM_BIN` names a browser it does not find by itself). New extensions start from Pi Roam's own scaffold: `pi-roam plugin new packages/<extension> --name apo.<extension> --description "…"`, then follow [AGENTS.md](AGENTS.md).

