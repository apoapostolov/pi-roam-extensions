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

**Session Highlight 1.1.0** — Six new looks and switches for highlighted sessions in the coding sidebar: **Icon Inside** (first on the second switch row; moves the Phosphor glyph inside Pill, colored Chip and Frame), **Underline**, real shaped **Glow** (layered drop-shadows; boxed labels glow inside so a Chip never grows or overflows), **Frame** (inset row outline), **Beam** (soft radial wash from the row's left) and **Dot** (colored bead with a soft ring). Look switches sit in aligned rows of thirds with column switches vertically aligned, all combinations are tested, color circles gained inner side padding, and preferences migrate automatically to version 5.

**Context Reminder 1.0.0** — The first release of Context Reminder under Apo's own plugins, adopted from `socaseinpoint/pi-roam-context-reminder` 0.2.0 (MIT; credits preserved) into this monorepo as `apo.context-reminder` (`@apoapostolov/pi-roam-context-reminder`) for Pi Roam 1.12. When an agent's context reaches a mark you set, it gets one short message: finish the current step, save where you stopped, and wrap up — the main agent asks you whether to hand off to a fresh context, a subagent hands in its report, or both hand off by themselves when an owner of the Pi allowed it. You set the first reminder and the step to the next ones for large (about 1M) and standard (about 250K) model windows on a bar per window that shows where Pi compacts and how many reminders come before that, with Early, Balanced and Late ready sets, "Asks me first" or "Hands off by itself" as the handoff, a switch, settings of its own for a project or a session (Override here; the nearest applies), and a preview of the exact words the agent reads. Below the first mark an agent's requests are unchanged (no tool, no system-prompt section, no message); a reminder is kept at the end of the conversation so the prompt cache holds, comes once per mark, is taken out once its context is gone (compacted, handed off, or read by another model), and never wakes an idle agent. The plugin id, its kind (`apo.context-reminder.reminder`), its chat entries and its package are renamed from `socaseinpoint.context-reminder`; stored data does not follow a plugin-name change, so a fresh install seeds its own reminder in Pi. The settings are covered by component tests on a real Pi in Chromium.

**Conversation Navigation 1.0.0** — The first release of Conversation Navigation under Apo's own plugins, adopted from `ruter/pi-roam-plugins` (MIT; credits preserved) into this monorepo as `apo.conversation-navigation` (`@apoapostolov/pi-roam-conversation-navigation`) for Pi Roam 1.12: a vertical timeline rail of a conversation's turns (one tick per user turn, a viewport-following window of 3–120 ticks, hover/focus preview and exact committed-entry highlight), full-text conversation search over paged history with multi-term AND matching, NFKC-normalized highlighting, `Tab` completion and a history of the last 40 searches, server-synced per-person bookmarks and search history, and composer shortcuts (`↑`/`↓` prompt recall, `Ctrl+S` a stashed draft restored on your next message, `Ctrl+U`/`Ctrl+W`/`Ctrl+Y` editing keys) with customizable bindings. New in this release: the rail's bottom tick lands on the conversation's newest message (its last reply) instead of the last user prompt, so the newest replies are in view, while every other tick still lands on its own prompt; the step line is centered on the same vertical axis as the search and settings buttons; the UI conforms to Elanor's semantic tokens and kit (Elanor buttons, icon buttons, inputs and error lines with semantic colours and the UI type family, the rail laid out invisible while history loads and fading in once, and 44px touch targets on phones); edited history entries refresh in place; and the store caps distinct conversation keys per person and session at 200 across bookmarks, search history and stashes.

**Project Orchestrator 1.0.4** — New Files and Skills tabs, structured project instructions and reliability hardening. A **Files** tab between Context and Machines gathers **Pinned Files** and **Files & artifacts** with a centered All/Files/Artifacts segmented switch over a hairline, row chips at the right end before the relative time, a **Copy path** button whose glyph becomes a checkmark for a moment, dimmed row actions (a pinned pin stays bright), and a borderless all-caps **+ Add files** action. **Project instructions** become four structured fields — **Main goal**, **Constraints**, **Review gates** and **Completion gates** — edited in a modal and shown as an editable card (legacy goals appear as Main goal and migrate on save), while the Context tab was polished: dim **+ Instructions** / **+ Knowledge** triggers, matched control heights, centered **Active / Archive** switch with bottom hairline and top padding, inline kind glyphs instead of chips, three-line clamped statements with an expand/close glyph, footer-aligned author/time meta, all-caps centered **Show all** and an inline **Always included** pill after the kind glyph. A new **Skills** tab lists every Pi skill found where the session works (local `pi.prompt.skills-list` contract) in two-line rows with an include checkbox, an always-include pin, a frozen filter header above a virtualized list that handles 1000+ skills, and persisted selections while Pi stays the source of truth; both the Skills header and filter stay frozen above the scrolling list. Reliability: verification is revision-bound and independent (self-passes refused, stale passes rejected, migrated v1 verdicts stale) and a passed verdict auto-archives a resting ready-for-review thread; reports use a durable outbox with sweep reconciliation, no quiet-project skip and CAS-checked question/refusal settlement; worktrees use canonical identity, provision/bind separation without moving the orchestrator, resumable create/remove and ownership checks; `ProjectKind` evolved to version 2 with `accepts` compatibility for version 1 holders; ready-for-review threads offer the row Resolve circle; and thread rows show a worktree glyph.

**Agent Profiles 1.0.2** — Reusable role presets with role prompts, models, thinking levels, switching policies, per-conversation snapshots and native subagent delegation (`list`, `get`, `resolve`, plus `create`, `update`, `delete` with `edit`), adopted from `ruter/pi-roam-plugins` (MIT; credits preserved) into this monorepo as `apo.agent-profiles` (`@apoapostolov/pi-roam-agent-profiles`) for Pi Roam 1.12. New in this release: profile rows in settings can be reordered with **Move up** / **Move down**; an **Order menu by usage** switch sorts the composer profile menu by how often each profile was bound, with usage counted server-side on successful binds and switches; the profile row's edit action now opens plugin settings instead of starting a session; the profile editor's **Fallback model** uses the same searchable model picker as the main model; and the composer profile chip's padding and the menu panel's width now match the model picker's spacing and width. Includes 1.0.1: optional fallback model on profiles, catalog export/import tools and tool allowlist validation on `resolve`; and 1.0.0: the composer-footer profile selector in the model selector's typography, Project Orchestrator thread roles, Elanor semantic tokens and localized messages.

**Coordinator 1.0.0** — The first release of Coordinator under Apo's own plugins: one conversation that coordinates your work, adopted from Mario Zechner's `badlogic/pi-roam-coordinator` 0.2.0 (MIT; credits preserved) and moved into this monorepo as `apo.coordinator` (`@apoapostolov/pi-roam-coordinator`). A coordinator is a place whose own session splits work into threads (each an ordinary session beside it) and keeps a list of what every thread needs from you — waiting for you, working, new for you, idle, resolved — with a thread's question answered in place, reports of finished runs carrying what people wrote and answered there plus links to the documents, widgets and boards made in the thread, a server-kept limit on how many threads work at once, a **Coordinator tools** switch per place, the Coordinator app on Home listing every coordinator you can open, and an agent tool (`apo__coordinator__workspace__make`) that makes one. New in this release: the Overview lays out its thread lines hidden until the whole list has rendered and fades them in once, showing lines that arrive later at once and skipping the fade under reduced motion. The plugin id and its kinds, app, tile, selection, report entry, remote and tools are renamed from `badlogic.coordinator` to `apo.coordinator`; stored data does not follow a plugin-name change, so a fresh install starts with new coordinator data.

**Caretaker 1.1.1** — Small polishes for Pi Roam. New: **Enter and Option+Enter**, a dropdown on Caretaker's settings that reverts the composer's two send keys — Pi Roam's own has Enter steer a working agent and Option+Enter (Alt+Enter elsewhere) queue the message until its run ends, swapped has Enter queue and Option+Enter steer — applied to the signed-in person's `pi.commands.keys` (other key changes kept; Cmd/Ctrl+Enter unchanged). Fixed in 1.1.1: the **Send menu** over the send button (right click or long press), whose Steer and Queue key hints Pi Roam writes as fixed words, now crosses those hints with the option (Steer on Option/Alt+Enter, Queue on Enter) and puts Pi Roam's own back at the default. Includes the 1.0.x releases: **Automatically Clean Archived Threads**, a Global Settings switch (off by default) on the seeded `apo.caretaker.settings` thing in Pi that, while on and Pi's page is open, deletes archived sessions whose archive is older than a dropdown-chosen age (3, 7, 14, 30, 60 or 90 days, 30 by default) through their parent's Move; and a foldable **Sessions** heading in the sidebar for the sessions without a project, with a glyph, a project's one-level indentation and a **+** opening the rail's add sheet at the root, shown only while a session at the rail's root is really drawn (no fold chevron; not over the Projects container when another plugin hides those rows).


**Routines 1.4.1** — The first release of Routines under Apo's own plugins, rebased onto this monorepo from `@howaboua/pi-roam-routines` 0.1.0 and published as `@apoapostolov/pi-roam-routines` (plugin `apo.routines`): things your agent does on a schedule, where a small script does the checking so a run that finds nothing costs no model turn. Six agent tools behind code mode (`save`, `list`, `pause`, `resume`, `run`, `remove`) on a seeded **Routines** tools kind, schedules in the routine's own time zone (intervals at most every 5 minutes, daily, weekdays, chosen days, once, "in 10 minutes"), an Inbox suggestion the agent may offer and you accept or decline for good, the **Routines** row in the sidebar opening the routines page beside the rail, the **Routines** side pane for one chat or everywhere, a failed run retried once after five minutes and then paused with the agent told why, and per-session storage removed with the session. The routines page draws every routine in a table (Routine · Schedule · Next) whose column titles and rows share one grid, pinned column titles with a single hairline under them and the first row starting right at it, names and chats on one line with normalized ellipsis, sentence-case type, a status glyph per row, pause/resume and run-now on the row — the runs shown in an opened routine are a window, a setting (**Runs shown (hours)**, 48 by default, 1–720, live on the page and the side pane); the opened routine is one card with bigger section headings (Recent runs, Script, Remembers) where each run is one of Pi Roam's own grey rows with its status (Posted green, Woke the agent blue, Failed red, Nothing new grey), date and cost, and a posted run's row opens the post it wrote in the chat. The rail's Routines row carries a red numbered badge counting the runs that posted, woke the agent or failed since the Routines page was last opened; opening the page clears it.


**Service Manager 1.0.1** — The preview proxy now serves the project's page in a sandboxed opaque origin (`sandbox allow-scripts allow-forms allow-modals allow-popups allow-downloads allow-pointer-lock` in the CSP, no `allow-same-origin`, with `Access-Control-Allow-Origin: *` and `Cross-Origin-Resource-Policy: cross-origin` so module scripts and fetches keep working), so framed app scripts can no longer call Pi as the signed-in person. Opening a Service artifact no longer starts its command by itself: a stopped service shows its command and a Start button, so a project that ships its own `.pi-service.json` is seen before anything runs.

**Decision 1.0.0** — The first release of Decision API: classifier (decision) providers (TypeSafe Jev, OpenRouter, OpenCode Go, OpenCode Zen, Gemini Decisions, OpenAI Decisions, Cloudflare Workers AI, Vercel AI Gateway, Baseten, and custom System One endpoints) with keys kept in Pi's vault, device-policy endpoint restrictions, Provider and Classifier model dropdowns with request timeout, a Provider Settings page with endpoint save, model refresh and a model test that shows its speed in green, and the `Classifiers` API (`models`, `selected`, `classify`) other plugins call from server facets and session workers.

**GenUI 1.1.3** — Presets replace tuning 68 switches by hand: **off, minimal, standard, infographic, full** at the top of the GenUI settings (switches fold under Show all N switches; hand-tuned reads Custom), new things starting at standard; an **advancedCharts** switch (only full) gating the 14 advanced chart kinds; **GenUI: Choose preset…** in the command menu (⌘K) for this session or the project, with Use project setting dropping the session override; a leaner guide pointing to block_guide; and typed /genui opening the same chooser from the composer. A preset keeps ideas off when it was switched off by hand.

**Todo 1.1.1** — The composer todo chip no longer stays stuck over a screen covering the session, such as Routines: it hides while its session content is hidden, detached or inert and returns when the session shows again. Includes Todo 1.1.0's per-conversation todo lists: subagent conversations (such as a Projects session's threads) no longer share or overwrite the main conversation's list; the todo tools, the composer pill and the important button act on the conversation they belong to. Adds the `TodoThreadBoard` remote (`apo.todo.thread-board`, version 1) keyed by session and conversation, a `threads` table removed with its session; the session's main list, `/todo` commands, the todo page and the `TODO.md` handoff stay on `TodoBoard`.

**Ask & Next 1.2.2** — Adds a darkroom detail overlay to artifact choices: click an image, or a video thumbnail outside its Play button, to open it at 90% viewport size with full image detail or video controls; Close, Escape or clicking the scrim dismisses it, while clicks inside the panel stay open.

**Idle Compact 1.0.2** — Automatic idle compaction now runs in conversations that already have a compaction summary in their history: when Durable moves the post-compaction baseline system prompt to the front of the next request, the warm-summary coverage check recognizes it instead of declining the compaction. Context crossing the auto-compact percentage still triggers compaction right after the answering run, while the prompt cache is still warm.

**OpenCode Go Account Manager 1.0.4** — Adding keys, picking a manual key and forcing a rotation are now the Pi owner's alone (an owner-only `own` tick on pool kind version 7, Admin); Manage (Participant) keeps removing and renaming keys, renewal days, thresholds, the check interval, pill windows, the manual-hold length and Check now. A participant can no longer add their own key and make it the owner's. The README states the roles.

Install the repo as a source (below), then run Apply so the Plugins page picks up the new extensions.

## Extensions

| Extension | What you get | Install |
| --- | --- | --- |
| [Ask & Next Steps](packages/ask-next/README.md) | Questions with choices, your own words, comments and handoffs; clickable next steps, artifact choices, voting, secrets, consent, target pickers, redlines, branching interviews, pairwise preferences, priorities and image pointing under a reply; and a minimal Proceed approval row. | `pi-roam plugin install npm:@apoapostolov/pi-roam-ask-next` |
| [Caretaker](packages/caretaker/README.md) | Small polishes for Pi Roam: a Global Settings switch (off by default) that deletes archived sessions older than a chosen age (3, 7, 14, 30, 60 or 90 days; 30 by default), an **Enter and Option+Enter** dropdown reverting which key steers a working agent and which queues the message, and a foldable **Sessions** heading with a glyph, a + to make a new thing without a project, and a project's indentation for the sessions without a project in the sidebar. | `pi-roam plugin install npm:@apoapostolov/pi-roam-caretaker` |
| [Decision API](packages/decision/README.md) | Adds classifier (decision) providers (TypeSafe Jev, OpenRouter, OpenCode Go, OpenCode Zen, Gemini Decisions, OpenAI Decisions, Cloudflare Workers AI, Vercel AI Gateway, Baseten, custom System One endpoints), selects the classifier model other plugins use, and gives plugins one API to call it — classifier models only. | `pi-roam plugin install npm:@apoapostolov/pi-roam-decision` |
| [Drag to Move](packages/drag-to-move/README.md) | Drag a session in the coding sidebar to move it between projects, out to the top level, or into a nested workspace, with spring-loaded folders, a live drop badge, a what-if review before anything is lost, and the row's mention drag still intact. | `pi-roam plugin install npm:@apoapostolov/pi-roam-drag-to-move` |
| [GenUI](packages/genui/README.md) | Visual, interactive blocks under the reply — charts, tables, photos, checklists, forms, a calculator — with per-project switches for every block, a photo search (Wikimedia, Openverse, Unsplash with your key) and responses that come back as the next message. | `pi-roam plugin install npm:@apoapostolov/pi-roam-genui` |
| [Idle Compact](packages/idle-compact/README.md) | Compacts an idle session before its prompt cache expires, summarizing through the cached conversation prefix at cache-read rates. | `pi-roam plugin install npm:@apoapostolov/pi-roam-idle-compact` |
| [OpenCode Go Account Manager](packages/opencode-go-account-manager/README.md) | Manages your OpenCode Go accounts: rotates API keys by remaining quota and shows the quota pill in the title bar, beside the account. | `pi-roam plugin install npm:@apoapostolov/pi-roam-opencode-go-account-manager` |
| [Coordinator](packages/coordinator/README.md) | One conversation that coordinates your work: it splits it into threads, each a session of its own, with a list of what every thread needs from you, questions answered in place, reports of finished runs with links to what threads made, a server-kept limit on working threads, and an agent tool that makes a coordinator. | `pi-roam plugin install npm:@apoapostolov/pi-roam-coordinator` |
| [Project Orchestrator](packages/project-orchestrator/README.md) | One long-running session splits its work into threads (subagents) that run at the same time, each changing code in its own git worktree, in a Project panel beside the conversation; the sidebar lists your projects and which need you, and threads report progress, stalls and problems back to the orchestrator. | `pi-roam plugin install npm:@apoapostolov/pi-roam-project-orchestrator` |
| [Routines](packages/routines/README.md) | Things your agent does on a schedule: scripts that check without a model and post only when there is something to say, prompts the agent does, suggestions that wait in the Inbox, the Routines page in the sidebar and the Routines side pane. | `pi-roam plugin install npm:@apoapostolov/pi-roam-routines` |
| [Service Manager](packages/service-manager/README.md) | Registers a project's web services as artifacts in the session's "+" dropdown that start the service and render it in a browser, from a `.pi-service.json` the project declares (with detection, agent tools, and a header dropdown for multiple services). | `pi-roam plugin install npm:@apoapostolov/pi-roam-service-manager` |
| [Session Highlight](packages/session-highlight/README.md) | Highlight sessions in the coding sidebar: right-click a session for a dialog with 20 themes of 10 colors plus New color and No color, a Phosphor icon (outside or inside), Bold, Pill, Chip, Underline, Glow, Frame, Beam and Dot looks, and auto rules that assign a saved template by keywords in the session name. | `pi-roam plugin install npm:@apoapostolov/pi-roam-session-highlight` |
| [Todo](packages/todo/README.md) | The agent's ordered todo list for a session: tasks with statuses, cancellation, cleanup, dependencies and an important mark, in a pill above the composer that expands into a panel on hover with inline actions. | `pi-roam plugin install npm:@apoapostolov/pi-roam-todo` |
| [Agent Profiles](packages/agent-profiles/README.md) | Reusable role presets with role prompts, models, thinking levels, switching policies, per-conversation snapshots and native subagent delegation; in a working session the profile selector sits in the composer's footer before the model picker. | `pi-roam plugin install npm:@apoapostolov/pi-roam-agent-profiles` |
| [Conversation Navigation](packages/conversation-navigation/README.md) | A vertical timeline rail of conversation turns with centered steps, full-text search, synced bookmarks and search history, composer shortcuts and a synced prompt stash. | `pi-roam plugin install npm:@apoapostolov/pi-roam-conversation-navigation` |
| [Context Reminder](packages/context-reminder/README.md) | Asks agents, and subagents you forgot about, to wrap up when their context reaches a mark you set: one short message that asks the main agent about a handoff to a fresh context, has a subagent hand in its report, or hands off by itself when an owner allows it — with first-reminder and step bars per model window, Early/Balanced/Late sets, the handoff choice, a switch and per-project or per-session overrides. | `pi-roam plugin install npm:@apoapostolov/pi-roam-context-reminder` |

Each extension lives in `packages/<extension>/` and carries its own `README.md`: what it does, what it runs, downloads or connects to, and how to set it up.

## Retired plugins

Extensions retired from this monorepo: they are no longer loaded, built or released from `packages/`. Their code stays in git history and published packages stay on npm (deprecated, not removed).

| Plugin | What it was | Status |
| --- | --- | --- |
| Conductor | Durable, autonomous, multi-agent orchestration: a persistent task graph in `.conductor`, bounded subagent delegation, verified validation, transactional compaction with automatic reinjection, recovery and budgets. | Retired, superseded by [Project Orchestrator](packages/project-orchestrator/README.md); npm `@apoapostolov/pi-roam-conductor` deprecated |
| Markdown Editor | A Markdown document with a header, a View/Edit switch and a toolbar of every Markdown control over its source, saved as you type (work in progress, never released). | Retired, unreleased |

## Skills

Agent skills that pair with the extensions live in [`skills/`](skills/README.md). Copy or symlink a skill folder into Pi's skills folder (`~/.config/pi/skills/`) to use it.

| Skill | What it does |
| --- | --- |
| [Grill Me](skills/grill-me/SKILL.md) | Matt Pocock's official `grill-me` interview, adapted for Pi Roam's Ask & Next Steps plugin: design-tree/frontier rounds run through the `grill` and `ask` cards, follow-ups and confirmations through `next_steps`, `proceed`, `consent`, `redline` and the other Ask & Next cards. |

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

