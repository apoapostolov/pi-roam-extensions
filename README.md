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

**Decision 1.0.0** — The first release of Decision API: classifier (decision) providers (TypeSafe Jev, OpenRouter, OpenCode Go, OpenCode Zen, Gemini Decisions, OpenAI Decisions, Cloudflare Workers AI, Vercel AI Gateway, Baseten, and custom System One endpoints) with keys kept in Pi's vault, device-policy endpoint restrictions, Provider and Classifier model dropdowns with request timeout, a Provider Settings page with endpoint save, model refresh and a model test that shows its speed in green, and the `Classifiers` API (`models`, `selected`, `classify`) other plugins call from server facets and session workers.

**GenUI 1.1.1** — Hermes-genui 0.6 parity for GenUI: **53 block kinds** (adds calendar and calendar_add, person, streak and heatmap, flow and layers, tiles and cards, tasks and result, upnext and weather, simulate, widget, story slides, notes in book/newspaper/magazine looks, motion films, sanitised SVG drawings, video with a poster, briefing, include of a saved board, and 14 more chart kinds from combo, scatter and waterfall to gauge, funnel, radar and treemap) with shared alignment, 31 icons and ⓘ info peeks, and **14 agent tools** — show, find_photos, check_render_capability, block_guide, market_history (Yahoo Finance), videos (oEmbed), recipes and save_recipe, boards, board_page, prompt_ideas, assistant, dashboard and standin_photos — each with its own switch and two group switches in the GenUI settings, beside a new **"Prompt ideas button"** switch (on by default) for the ✦ ideas chip in the composer. The settings page is renamed **GenUI** and holds both the Unsplash Access Key and optional Openverse OAuth client credentials (all kept in Pi's vault). New: saved boards with versions, live flag and card state (`show({ id })` updates one in place; `dashboard({ today: true })` builds the Today page from live feeds — Open-Meteo weather, stock quotes, waiting items — and the live boards), stale-while-revalidate feed cache, the ✦ prompt ideas chip with the 15 shipped templates and a saved-prompt store whose menu portals above chips and opens upward, and a phone layout under 560px. 1.1.1 is the first 1.1.x published to npm (1.1.0 was tagged and then superseded before publish).

**Todo 1.0.4** — Removes the panel's manual reorder handle, drag-and-drop and ArrowUp/ArrowDown reordering; ordering stays with the agent's `reorder` tool. The panel's icon buttons now carry native hover titles, so steer, start, complete, cancel and reopen are easy to tell apart. Keeps 1.0.2's ordering tools, cancellation, cleanup, timestamps and inline status actions, and 1.0.3's migration fix.

**Ask & Next 1.0.2** — Ask & Next Steps adds the **artifact choice** tool: at the end of a reply the agent offers 2 to 6 artifacts (documents, images, videos, files) in a card — images as thumbnails, videos with their first frame and Play, text/PDF papers, ZIP archives with their top files, audio with a centred waveform and in-place Play/Pause — every preview with Download and (for images and text) Copy as bare glyphs, one **Primary** with the rest kept as **Backups** or `mode: "ranked"` up to `max` in click order; the card sits flush in the transcript with no outer border. Since 1.0.1: a finished reply that offers one action in words gets the unfilled, rounded **Proceed** and quieter monochrome **Propose alternative** buttons (Approved / Alternative proposed, remembered per answer), and the Ask & Next Steps Settings page holds the three tool switches (`ask`, `next_steps`, `artifacts`) plus Recommended/Risky, the Proceed button, own answers, comments and rephrase settings. Questions with choices, own words, comments, rephrase and handoffs live in the Ask card; selectable next steps with recommended/risky glyphs, subtitles, tags, alternates, a free-text row and **Explain options** live in the Next steps card; every tool waits for the person and returns the answer as the tool result.

**Idle Compact 1.0.2** — Automatic idle compaction now runs in conversations that already have a compaction summary in their history: when Durable moves the post-compaction baseline system prompt to the front of the next request, the warm-summary coverage check recognizes it instead of declining the compaction. Context crossing the auto-compact percentage still triggers compaction right after the answering run, while the prompt cache is still warm.

**OpenCode Go Account Manager 1.0.3** — Selecting a manual key moved to the key glyph at the start of the row: a first press on the glyph turns it the warning colour awaiting confirmation, a second forces the key active (the glyph becomes the positive "in use" one) and holds the manual choice for its set time; the name is no longer a button.

Install the repo as a source (below), then run Apply so the Plugins page picks up the new extensions.

## Extensions

| Extension | What you get | Install |
| --- | --- | --- |
| [Ask & Next Steps](packages/ask-next/README.md) | Questions with choices, your own words, comments and handoffs; clickable next steps and artifact choices under a reply; and one-click Proceed buttons. | `pi-roam plugin install npm:@apoapostolov/pi-roam-ask-next` |
| [Decision API](packages/decision/README.md) | Adds classifier (decision) providers (TypeSafe Jev, OpenRouter, OpenCode Go, OpenCode Zen, Gemini Decisions, OpenAI Decisions, Cloudflare Workers AI, Vercel AI Gateway, Baseten, custom System One endpoints), selects the classifier model other plugins use, and gives plugins one API to call it — classifier models only. | `pi-roam plugin install npm:@apoapostolov/pi-roam-decision` |
| [GenUI](packages/genui/README.md) | Visual, interactive blocks under the reply — charts, tables, photos, checklists, forms, a calculator — with per-project switches for every block, a photo search (Wikimedia, Openverse, Unsplash with your key) and responses that come back as the next message. | `pi-roam plugin install npm:@apoapostolov/pi-roam-genui` |
| [Idle Compact](packages/idle-compact/README.md) | Compacts an idle session before its prompt cache expires, summarizing through the cached conversation prefix at cache-read rates. | `pi-roam plugin install npm:@apoapostolov/pi-roam-idle-compact` |
| [OpenCode Go Account Manager](packages/opencode-go-account-manager/README.md) | Manages your OpenCode Go accounts: rotates API keys by remaining quota and shows the quota pill in the title bar, beside the account. | `pi-roam plugin install npm:@apoapostolov/pi-roam-opencode-go-account-manager` |
| [Service](packages/service/README.md) | Runs a project's web services from a session and previews them in a Service panel: a `.pi-service.json` the project declares, detection and agent tools, and a dropdown in the header for multiple services. | `pi-roam plugin install npm:@apoapostolov/pi-roam-service` |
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

