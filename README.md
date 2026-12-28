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

**Routines 1.2.0** — The first release of Routines under Apo's own plugins, rebased onto this monorepo from `@howaboua/pi-roam-routines` 0.1.0 and published as `@apoapostolov/pi-roam-routines` (plugin `apo.routines`): things your agent does on a schedule, where a small script does the checking so a run that finds nothing costs no model turn. Six agent tools behind code mode (`save`, `list`, `pause`, `resume`, `run`, `remove`) on a seeded **Routines** tools kind, schedules in the routine's own time zone (intervals at most every 5 minutes, daily, weekdays, chosen days, once, "in 10 minutes"), an Inbox suggestion the agent may offer and you accept or decline for good, the **Routines** row in the sidebar opening the routines page beside the rail, the **Routines** side pane for one chat or everywhere, a failed run retried once after five minutes and then paused with the agent told why, and per-session storage removed with the session. The routines page draws every routine in a table (Routine · Schedule · Next) whose column titles and rows share one grid, pinned column titles with a single hairline under them, names and chats on one line with normalized ellipsis, sentence-case type, a status glyph per row, pause/resume and run-now on the row, and a line of the routine's runs from the last hours under each row — the window is a setting (**Runs shown (hours)**, 48 by default, 1–720, live on the page and the side pane); a posted run is a link with a chevron that opens the post it wrote in the chat.

**Conductor 1.0.0** — The first release of Conductor (formerly Orchestrator), published as `@apoapostolov/pi-roam-conductor`: durable, autonomous, multi-agent orchestration for Pi Roam. A persistent human-readable `.conductor/` state in the session's working folder (task graph, checkpoints, append-only journal, results, evidence and knowledge), 18 main-conversation tools (`init`, `status`, `task_add`, `task_update`, `task_list`, `next_tasks`, `task_invalidate`, `delegate`, `agents`, `agent_send`, `agent_stop`, `compact`, `checkpoint`, `recover`, `validate`, `knowledge`, `budget`, `configure`), bounded subagent delegation with a task context package, independent validation with evidence and deterministic policy-gated commands, transactional compaction with automatic prompt reinjection, recovery, and budgets with safe suspension. Adds deep customisable settings: v2 project configuration with place policy defaults/caps/guardrails, presets (Economy, Balanced, Thorough), clamping reports, a place-level Settings page (Basic/Advanced/Expert, raw policy JSON) and a session **Conductor pill and panel** (Overview, Plan, Settings, Journal, prompt preview, self-check, notices) with English/German UI messages.

**Service Manager 1.0.0** — The first release of Service Manager (the renamed Service extension, published as `@apoapostolov/pi-roam-service-manager`; the old package is deprecated): a project declares its web services in `.pi-service.json` (or gets them registered by detection — Vite, Next, Nuxt, Astro, SvelteKit, React, Vue, Angular, Remix, Gatsby, webpack-dev-server, Express/Fastify/Koa/Hono/http-server/serve, workspace monorepos and Django) and each service becomes a **Service artifact** in the session's "+" dropdown. Opening one starts the service in a kept terminal on the conversation's machine and renders it in a full-pane browser frame — directly on the machine, or through the same-origin preview proxy (root-absolute URLs rewritten, capability grant) for another browser or a page whose CSP blocks the direct address — with the header's status, name, version count, service dropdown and reload, start/restart, stop and open-in-a-new-tab controls. Three agent tools (`register`, `modify`, `list`) write and inspect the service file.

**Decision 1.0.0** — The first release of Decision API: classifier (decision) providers (TypeSafe Jev, OpenRouter, OpenCode Go, OpenCode Zen, Gemini Decisions, OpenAI Decisions, Cloudflare Workers AI, Vercel AI Gateway, Baseten, and custom System One endpoints) with keys kept in Pi's vault, device-policy endpoint restrictions, Provider and Classifier model dropdowns with request timeout, a Provider Settings page with endpoint save, model refresh and a model test that shows its speed in green, and the `Classifiers` API (`models`, `selected`, `classify`) other plugins call from server facets and session workers.

**GenUI 1.1.3** — Presets replace tuning 68 switches by hand: **off, minimal, standard, infographic, full** at the top of the GenUI settings (switches fold under Show all N switches; hand-tuned reads Custom), new things starting at standard; an **advancedCharts** switch (only full) gating the 14 advanced chart kinds; **GenUI: Choose preset…** in the command menu (⌘K) for this session or the project, with Use project setting dropping the session override; a leaner guide pointing to block_guide; and typed /genui opening the same chooser from the composer. A preset keeps ideas off when it was switched off by hand.

**Todo 1.0.8** — Ensures `/todo remove` clears every task (completed, pending, in-progress and cancelled) while `/todo clear` clears completed tasks only. Includes `/todo` / `/todo build` to ask the session agent to build the todo list of the non-completed planned parts from context, plus 1.0.6's weighted progress bar with clear air around it, **Row actions** setting before **Markdown** and **Project Management** (AI tags and story-point weights), and the optional `TODO.md` handoff.

**Ask & Next 1.2.1** — Clarifies the guidance every Ask & Next tool gives the AI: the on-demand catalog now lists all 13 tools with signatures, returns and when-to-use rules, with corrected routing between `ask`, `next_steps`, `proceed`, `consent`, `secret`, `artifacts`, `prefer`, `point`, `prioritize`, `grill` and `redline`, and stale vote/usage wording fixed.

**Idle Compact 1.0.2** — Automatic idle compaction now runs in conversations that already have a compaction summary in their history: when Durable moves the post-compaction baseline system prompt to the front of the next request, the warm-summary coverage check recognizes it instead of declining the compaction. Context crossing the auto-compact percentage still triggers compaction right after the answering run, while the prompt cache is still warm.

**OpenCode Go Account Manager 1.0.3** — Selecting a manual key moved to the key glyph at the start of the row: a first press on the glyph turns it the warning colour awaiting confirmation, a second forces the key active (the glyph becomes the positive "in use" one) and holds the manual choice for its set time; the name is no longer a button.

Install the repo as a source (below), then run Apply so the Plugins page picks up the new extensions.

## Extensions

| Extension | What you get | Install |
| --- | --- | --- |
| [Ask & Next Steps](packages/ask-next/README.md) | Questions with choices, your own words, comments and handoffs; clickable next steps, artifact choices, voting, secrets, consent, target pickers, redlines, branching interviews, pairwise preferences, priorities and image pointing under a reply; and a minimal Proceed approval row. | `pi-roam plugin install npm:@apoapostolov/pi-roam-ask-next` |
| [Decision API](packages/decision/README.md) | Adds classifier (decision) providers (TypeSafe Jev, OpenRouter, OpenCode Go, OpenCode Zen, Gemini Decisions, OpenAI Decisions, Cloudflare Workers AI, Vercel AI Gateway, Baseten, custom System One endpoints), selects the classifier model other plugins use, and gives plugins one API to call it — classifier models only. | `pi-roam plugin install npm:@apoapostolov/pi-roam-decision` |
| [GenUI](packages/genui/README.md) | Visual, interactive blocks under the reply — charts, tables, photos, checklists, forms, a calculator — with per-project switches for every block, a photo search (Wikimedia, Openverse, Unsplash with your key) and responses that come back as the next message. | `pi-roam plugin install npm:@apoapostolov/pi-roam-genui` |
| [Idle Compact](packages/idle-compact/README.md) | Compacts an idle session before its prompt cache expires, summarizing through the cached conversation prefix at cache-read rates. | `pi-roam plugin install npm:@apoapostolov/pi-roam-idle-compact` |
| [OpenCode Go Account Manager](packages/opencode-go-account-manager/README.md) | Manages your OpenCode Go accounts: rotates API keys by remaining quota and shows the quota pill in the title bar, beside the account. | `pi-roam plugin install npm:@apoapostolov/pi-roam-opencode-go-account-manager` |
| [Conductor](packages/conductor/README.md) | Durable, autonomous, multi-agent orchestration: a persistent task graph in `.conductor`, bounded subagent delegation, verified validation, transactional compaction with automatic reinjection, recovery and budgets. | `pi-roam plugin install npm:@apoapostolov/pi-roam-conductor` |
| [Routines](packages/routines/README.md) | Things your agent does on a schedule: scripts that check without a model and post only when there is something to say, prompts the agent does, suggestions that wait in the Inbox, the Routines page in the sidebar and the Routines side pane. | `pi-roam plugin install npm:@apoapostolov/pi-roam-routines` |
| [Service Manager](packages/service-manager/README.md) | Registers a project's web services as artifacts in the session's "+" dropdown that start the service and render it in a browser, from a `.pi-service.json` the project declares (with detection, agent tools, and a header dropdown for multiple services). | `pi-roam plugin install npm:@apoapostolov/pi-roam-service-manager` |
| [Todo](packages/todo/README.md) | The agent's ordered todo list for a session: tasks with statuses, cancellation, cleanup, dependencies and an important mark, in a pill above the composer that expands into a panel on hover with inline actions. | `pi-roam plugin install npm:@apoapostolov/pi-roam-todo` |

Each extension lives in `packages/<extension>/` and carries its own `README.md`: what it does, what it runs, downloads or connects to, and how to set it up.

## See the Plugins

Captures of the extensions' own surfaces from the running app: Idle Compact's context popover and Settings page, the OpenCode Go pool's Settings page and quota chip in the window's title bar, Ask & Next Steps' two cards, and Todo's panel above the composer and Settings page, and GenUI's four example panels — Kyoto, the Colosseum, the Webb telescope and coffee — drawn by the plugin's board on Elanor tokens with Wikimedia Commons photos.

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
    <td align="center" valign="top" width="33%"><a href="packages/todo/README.md"><img src="packages/todo/docs/screenshot-pill.png" width="260" alt="The Todo panel above the composer: one line per task with status glyphs, inline sublines, steer and status actions and aligned state words" /></a><br /><sub><a href="packages/todo/README.md"><strong>Todo</strong></a><br />The panel above the composer: inline actions and aligned states</sub></td>
    <td align="center" valign="top" width="33%"><a href="packages/todo/README.md"><img src="packages/todo/docs/screenshot-settings.png" width="260" alt="The Todo Settings page with its ten tool switches and Agents pick their own tools" /></a><br /><sub><a href="packages/todo/README.md"><strong>Todo</strong></a><br />The Settings: one switch per tool and Agents pick their own tools</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%"><a href="packages/genui/README.md"><img src="packages/genui/docs/panels/01-kyoto.jpg" width="300" alt="Kyoto in autumn: a photo grid, a temperature line and a four-day timeline" /></a><br /><sub><a href="packages/genui/README.md"><strong>GenUI</strong></a><br />Kyoto — four days in autumn: KPIs, a photo grid, a monthly high chart, a four-day timeline and a when-to-go table</sub></td>
    <td align="center" valign="top" width="50%"><a href="packages/genui/README.md"><img src="packages/genui/docs/panels/02-colosseum.jpg" width="300" alt="The Colosseum panel: photos, dimensions table, timeline and quote" /></a><br /><sub><a href="packages/genui/README.md"><strong>GenUI</strong></a><br />The Colosseum — Rome, AD 80: KPIs, photos, dimensions, a timeline and a quote</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%"><a href="packages/genui/README.md"><img src="packages/genui/docs/panels/03-webb.jpg" width="300" alt="The Webb panel: deep-field photos, Hubble comparison table and launch timeline" /></a><br /><sub><a href="packages/genui/README.md"><strong>GenUI</strong></a><br />Webb — the first year of pictures: KPIs, photos from the telescope, a Hubble comparison and a launch timeline</sub></td>
    <td align="center" valign="top" width="50%"><a href="packages/genui/README.md"><img src="packages/genui/docs/panels/04-coffee.jpg" width="300" alt="The coffee panel: harvest bar chart, steps and a live calculator" /></a><br /><sub><a href="packages/genui/README.md"><strong>GenUI</strong></a><br />Coffee — from cherry to cup: KPIs, photos, a harvest bar chart, steps and a live yearly-cost calculator</sub></td>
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

