# GenUI

Visual, interactive blocks drawn as a card under the reply — charts, KPIs, tables, lists, timelines, progress, callouts,
steps, flash cards, a calculator, photos with captions and credits — plus blocks the person answers with: a checklist to tick, a form to fill in, action
buttons, suggestions and follow-up prompts. What the person sends from the board arrives in the conversation as their
next message.



## What's new in 1.2.0

**Presets** instead of tuning 68 switches by hand: **off**, **minimal**, **standard**, **infographic** and **full**,
picked at the top of the GenUI settings (the 65 switches fold away under "Show all N switches" unless hand-tuned,
which reads **Custom**). New things start at standard; existing things stay as they are. A new **advancedCharts**
switch (on only in full) gates the 14 advanced chart kinds. **GenUI: Choose preset…** in the command menu (⌘K) sets it
for this session or the project, and Use project setting drops a session's override. The guide the model reads is
much shorter: it lists what is on and calls `block_guide` for fields and examples.

## What's new in 1.1.1

The ideas chip floats in the composer's upper right with its menu portaled above chips, a Prompt ideas button switch in the GenUI settings (on by default) turns it off, and dashboard({ today: true }) builds the Today page. See CHANGELOG.md.

## What's new in 1.1.0

Hermes-genui 0.6 parity: **53 block kinds** (37 new: calendar, person, streak, heatmap, flow, layers, tiles, cards, tasks, result, upnext, weather, simulate, widget, story, notes, motion, drawing, video, briefing, include, plus all 21 chart kinds) and **13 tools** (show, find_photos, check_render_capability, block_guide, market_history, videos, recipes, save_recipe, boards, board_page, prompt_ideas, assistant, standin_photos). Saved boards with versions and state, live feeds for Today, a phone layout under 560px, and an audit test over the catalog, settings, messages and tools. See [CHANGELOG.md](CHANGELOG.md).

## What it adds

- **The show tool** (`apo__genui__tools__show`, behind code mode, switched on a `GenUI` agent-tools thing): the agent
  hands over `blocks` (a list of block objects, at most 40, containers nested at most 6 deep), an optional `title`
  and up to 4 `follow_ups` (`{ label, run }`). Every block is checked before the board is raised; a wrong block is
  refused with the reason and how to write the block, so the model can fix it in the same turn. The tool returns a
  receipt at once.
- **The block catalog** reads on demand: `api("apo__genui__tools")` lists every block kind with its fields and an
  example (31 kinds: `chart`, `kpis`, `stat`, `table`, `list`, `timeline`, `progress`, `callout`, `steps`,
  `flip`, `quote`, `source`, `checklist`, `form`, `calculator`, `actions`, `suggestions`, the containers `row`,
  `grid`, `columns`, `section`, `tabs`, and the atoms `heading`, `text`, `badge`, `divider`, `link`, `button`,
  `bar`, `image`, `images`).
- **The board card** (`apo.genui.board`, a session request): the blocks drawn with Pi Roam's own components and
  tokens — an SVG chart for each chart kind (line, area, bar, stacked, horizontal bar, pie, donut), tables, lists,
  timings, rings and bars, a live calculator whose outputs follow its sliders through a formula reader (arithmetic,
  comparisons, `if`, loan and savings helpers), tabs, Back/Next steps and flash cards that turn over.
- **Blocks that take a response**: a checklist's ticks and a form's fields (select, radio, checkbox, slider, text) —
  the card's Send composes them into one message (`Pack:\n- Passport`, `Trip:\n- Where: Beach`) and clears the
  required fields first; action buttons, suggestion buttons, list rows with a run, run buttons and follow-up prompts
  send their message at once.
- **The response as the next message**: the form submits the composed message into the asking conversation through
  the session's agent conversation, as the person's own message (the same way the composer sends), so the agent reads
  it with the person's sender block; the request is then answered and the card shows the response. No status notice is
  placed on settlement (`notice: false`), so the agent hears the person alone.
- **Prompt section**: a short section asks for a board when a reply reads better drawn than written, only while the
  show tool is callable; it names `find_photos` for real photos while a photo block is on.
- **Photo search** (`find_photos`, `apo__genui__tools__find_photos`): real photos for an `images` or `image`
  block — offered while a photo block is switched on with `show`. It asks Wikimedia Commons and Openverse (no key)
  and Unsplash (a free Access Key set in **Settings → GenUI Photos**), mixes what they answer (a named place puts
  Wikimedia first, a mood or theme Unsplash first, providers taken in turns, each picture once, stock previews left
  out), checks every photo loads (https only, a public address, an image, a few redirects at most; a provider's own
  image host is trusted without the check) and answers `{ photos: [{ url, caption, source, licence }], text }`.
- **GenUI Photos settings** (`apo.genui.photos`, seeded in Pi in Settings, owners only): the Unsplash Access Key is
  entered once and kept encrypted in Pi's vault (Secrets), never in the thing's state — only whether a key is set and
  its last 4 characters show. `find_photos` reads the key on the server for each call (the `apo.genui.photo-search`
  remote the worker holds); without a key it searches Wikimedia Commons and Openverse alone.

- **Photos**: the `image` atom (one photo with a caption) and the `images` block (a strip of two or three, or a
  2-column grid from four, up to 12 photos with captions and credits). A photo is an https url; a press opens it full
  size over the page (Escape or a press closes it); a photo that fails to load hides itself. The server facet
  contributes `img-src https:` to the page's CSP through `Http` so the app shows photos from their hosts.
- **Per-project switches (economic use)**: the `GenUI` settings thing (seeded in Pi, overridable at any project or
  place — *Override here* in that place's Settings) carries `show` plus a switch for each of the 31 block kinds,
  grouped in four sections: **Basics** (layout, text, links, photos — 12), **Data and figures** (chart, kpis, stat,
  table, list, bar, progress, calculator — 8), **Explainers** (callout, timeline, steps, flip, quote, source — 6) and
  **Interactive** (checklist, form, actions, suggestions, button — 5). Each section has one switch for the whole
  group (its label says how many of its blocks are on: "All 12 on", "7 of 8 on", "None on"); each block has its own
  switch and a one-line description in plain words. Turned off, a block is refused by `show` (naming the blocks
  still on) and left out of the catalog the model reads, so a project pays only for the blocks it uses; `show` off
  takes the tool and its prompt section away. The settings live in the kind's value (migrated from the earlier
  one-switch value) and follow the nearest thing: Pi's, or a project's override.


## Install

Install from npm:

```sh
pi-roam plugin install npm:@apoapostolov/pi-roam-genui
```

Or install from a checkout of this repository:

```sh
git clone https://github.com/apoapostolov/pi-roam-extensions.git
pi-roam plugin install ./pi-roam-extensions/packages/genui
```

After updating the source, run Apply on the Plugins page (or call `pi__control__plugins__apply({})`).

## Setup

Install the extension (see [Install](#install)). It requires Pi Roam's built-in
`pi.sessions` (the conversation it sends the response through). Nothing else: the tools kind is seeded in Pi with
every switch on, and the board is drawn in any session's transcript.

To shape a project (economic use), open its Settings → **Agent tools** → **GenUI** (or Global Settings for everywhere):
switch a whole group off with its section switch, or single blocks with theirs; **Override here** makes a project's
own list starting from the one above. Hidden at a place, GenUI is gone there and below.

## Example panels

Four real-world boards in `examples/`, each an ordinary `show` input (the tests read them through the tool's parser
and the block reader) with photos from Wikimedia Commons, captioned and credited. Screenshots in `docs/panels/` are
the board drawn by the plugin's own `Board` on Elanor tokens (dark), 640 px wide.

### Kyoto — four days in autumn · `examples/01-kyoto.json`
![Kyoto panel](docs/panels/01-kyoto.jpg)

### The Colosseum — Rome, AD 80 · `examples/02-colosseum.json`
![Colosseum panel](docs/panels/02-colosseum.jpg)

### Webb — the first year of pictures · `examples/03-webb.json`
![Webb panel](docs/panels/03-webb.jpg)

### Coffee — from cherry to cup · `examples/04-coffee.json`
![Coffee panel](docs/panels/04-coffee.jpg)

## What it runs, downloads and connects to

No programs. When a board shows a photo block, the person's browser loads the photo's https url directly (the
server facet's `Http` csp adds `https:` to the page's `img-src`); a board without photos loads nothing.

When the agent calls `find_photos`, the **server** (not the page, not the worker) asks the photo providers over
https: Wikimedia Commons (`commons.wikimedia.org`), Openverse (`api.openverse.org`), and Unsplash
(`api.unsplash.com`, with the key saved in GenUI Photos) — 6 s per provider, a failing provider skipped — and
checks each photo it would return loads (HEAD, or a one-byte GET when HEAD is refused; 3 s each; only https
addresses whose host resolves to public IPs, at most 3 redirects). Nothing else is fetched.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm test` covers the block reader, the formula reader, the tool's parsing and composition rules, the switches, the
photo search (its pure parts, its network checks against a stand-in fetch, the settings thing with Pi's vault and
`find_photos` end to end through the server's remote), the example panels and the tool with an agent on a faux model
(`testHarness`); `npm run test:page` runs the board's component tests in Chrome or Chromium
(`CHROMIUM_BIN` names a browser it does not find by itself).
