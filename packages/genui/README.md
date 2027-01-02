# GenUI

Visual, interactive blocks drawn as a card under the reply — charts, KPIs, tables, lists, timelines, progress, callouts,
steps, flash cards, a calculator, photos with captions and credits — plus blocks the person answers with: a checklist to tick, a form to fill in, action
buttons, suggestions and follow-up prompts. What the person sends from the board arrives in the conversation as their
next message.



## Upstream baseline

This Pi Roam adaptation is based on [hermes-genui](https://github.com/sagarmainkar/hermes-genui) 0.6.0 and has been
reviewed against 0.6.1 (tag commit `8aade1d5a9aa9b19f6b6b8b78803383c5f0d9d72`). Applicable changes were adapted
selectively; Hermes-specific phone routing and generated-page handling do not apply to Pi Roam. For future upstream
audits, compare from the `v0.6.1` tag and assess changes against this port rather than assuming exact parity.

## What's new in 1.2.0 — scoped provider connections

Photo search supports Openverse again alongside Wikimedia and Unsplash, with workspace-scoped connections and device
policy controls. Today weather, market history and video metadata also use scoped connections. Set up the connections
for the providers you want to use as described below. Board exports now include scatter coordinates and range bounds.

## What's new in 1.1.3 — presets and /genui

**Presets** instead of tuning 68 switches by hand: **off**, **minimal**, **standard**, **infographic** and **full**,
picked at the top of the GenUI settings (the 65 switches fold away under "Show all N switches" unless hand-tuned,
which reads **Custom**). New things start at standard; existing things stay as they are. A new **advancedCharts**
switch (on only in full) gates the 14 advanced chart kinds. **GenUI: Choose preset…** in the command menu (⌘K) or typed **/genui** in the composer sets it
for this session or the project, and Use project setting drops a session's override. The guide the model reads is
much shorter: it lists what is on and calls `block_guide` for fields and examples. A preset never turns ideas back on when it was switched off by hand (only the off preset leaves it off; a preset after off turns it on again).

## What's new in 1.1.0

Hermes-genui 0.6 parity: **53 block kinds** (37 new: calendar, person, streak, heatmap, flow, layers, tiles, cards, tasks, result, upnext, weather, simulate, widget, story, notes, motion, drawing, video, briefing, include, plus all 21 chart kinds) and **13 tools** (show, find_photos, check_render_capability, block_guide, market_history, videos, recipes, save_recipe, boards, board_page, prompt_ideas, assistant, standin_photos). Saved boards with versions and state, live feeds for Today, a phone layout under 560px, and an audit test over the catalog, settings, messages and tools. See [CHANGELOG.md](CHANGELOG.md).

## Restricted connection building block

GenUI includes unseeded `apo.genui.connection` and `apo.genui.unsplash-connection` kinds for the fixed Wikimedia
Commons and Unsplash API endpoints. Pi's device policy can restrict making and using them; a policy change also cancels
an active request. Photo search requires a Wikimedia connection at the session or an ancestor; when an Unsplash key
is set it also requires an Unsplash connection. An Openverse search connection enables anonymous Openverse search;
if Openverse credentials are saved, a separate token connection is also required. Without a search connection Openverse
is skipped. Policy can block each endpoint independently. For each provider the nearest connection wins; a blocked
nearest connection or multiple connections at the nearest level refuse its use. Today weather
requires both `apo.genui.weather-geocoding` and `apo.genui.weather-forecast` connections at the session or an
ancestor, one for each Open-Meteo endpoint. Each uses the same nearest, blocked and ambiguity rules; a missing or
blocked connection refuses the weather request before contacting either endpoint. Today shows weather as unavailable
and still includes its other sections. Yahoo Finance market history and Today stocks require a connection for each
ticker. Device policy judges the exact ticker's Yahoo URL; a missing, blocked or ambiguous ticker makes no request for
that ticker. YouTube and Vimeo metadata lookup requires both a provider connection and a connection for each public
video. Policy judges the fixed oEmbed endpoint and the canonical video URL separately before the server sends that URL
to the provider. Unlisted Vimeo links with access keys cannot be used for metadata lookup. Video playback still connects
the person's browser to video hosts. Other tools' requests are not covered.

### Set up provider connections

Connections are not created automatically. In Pi Roam, open the workspace where you want them to apply (Pi for
all sessions, or a project or session for a narrower scope), then choose **+ New**. In the list, open
**Configuration** if it is folded, or search for the connection name. Select it, review its fixed endpoint and
choose **Make**. You need permission to make things in that workspace; an administrator's device policy can still
refuse the connection or its use.

- For photo search, make **GenUI Wikimedia connection**. To also use Unsplash, make **GenUI Unsplash connection**
  and save an Unsplash Access Key in **Settings → GenUI** (the photo search settings).
- To include Openverse, make **GenUI Openverse search connection**. It searches anonymously unless Openverse app
  credentials are saved in **Settings → GenUI**. With credentials, also make **GenUI Openverse token connection**;
  the server exchanges the saved credentials for a token through that separately restricted endpoint.
- For Today weather, make both **GenUI weather geocoding connection** and **GenUI weather forecast connection**.
- For market history or Today stocks, make a **GenUI market connection** for each ticker, entering the ticker and
  reviewing its fixed Yahoo URL. For example, make separate connections for `AAPL` and `MSFT`.
- For video metadata, make **GenUI YouTube metadata connection** and/or **GenUI Vimeo metadata connection** for the
  providers you use. Then make a **GenUI video target connection** for each public video, entering its URL and
  reviewing the canonical URL shown before making it. YouTube links become `https://youtu.be/<video-id>`; Vimeo links
  become `https://vimeo.com/<video-id>`. Those canonical URLs are the targets judged by policy and sent to the provider.

Make only one connection of each needed kind at a given level; market connections are distinguished by ticker and
video target connections by canonical URL, so different tickers or videos at the same level are fine. A session uses the nearest matching connection; a blocked nearer connection
does not fall back to an older one, and two matches at the nearest level make the request ambiguous. A
connection applies in its own workspace and below it, unless hidden there. A session's **Configuration** list may be
folded because settings are usually made on a place above.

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
  block — offered while a photo block is switched on with `show`. It asks Wikimedia Commons, configured Openverse
  and Unsplash (with a free Access Key), mixes what they answer and returns `{ photos: [{ url, caption, source,
  licence }], text }`. Only images on approved Wikimedia and Unsplash image hosts are returned. Openverse results
  must also identify a supported raster format; most use other hosts and are omitted. URLs are not probed, so a returned
  image may not load.
- **GenUI photo settings** (`apo.genui.photos`, shown as **GenUI** in Settings, seeded in Pi, owners only): the Unsplash Access Key is
  entered once and kept encrypted in Pi's vault (Secrets), never in the thing's state — only whether a key is set and
  its last 4 characters show. `find_photos` reads the key on the server for each call (the `apo.genui.photo-search`
  remote the worker holds). The optional Openverse client ID and secret are also kept in Pi's vault; without them a
  configured Openverse search runs anonymously.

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

Requires Pi Roam `^1.12.0` (1.12.0 or newer).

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

When the agent calls `find_photos`, the **server** (not the page or worker) asks Wikimedia Commons
(`commons.wikimedia.org`), configured Openverse (`api.openverse.org`) and Unsplash (`api.unsplash.com`, with a saved
key). After policy checks, configured providers run concurrently; if one is unavailable, the others can still return
results. A Wikimedia policy refusal is not treated as an outage. A saved Unsplash credential that cannot be read is reported instead of silently skipped. Openverse uses
separate policy-gated search and, when credentials are set, OAuth token endpoints; a failed token exchange does not
fall back to anonymous search. Requests do not follow redirects.
The server never probes returned image URLs; browsers load them directly.

When Today requests weather, the server contacts Open-Meteo's geocoding API (`geocoding-api.open-meteo.com`) and
forecast API (`api.open-meteo.com`) through those connections; neither request follows redirects. Market history and
Today stocks use `query1.finance.yahoo.com` through the selected ticker's restricted connection, without redirects.
Video metadata uses `www.youtube.com/oembed` or `vimeo.com/api/oembed.json`, also without redirects, after both the
provider endpoint and the exact canonical video URL pass their connection policies.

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
