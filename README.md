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

**Inline Images 1.0.0** — Shows images right in the chat: the ones an answer names, the ones the agent read, generated or got from a tool, and the ones you attach or name with `@`. Two or more images render as an album with one large image on the left and a grid on the right, and a single image stays centered. Click any image to open a darkroom with zoom and pan, or right-click for Save, Save as, Copy to clipboard and Copy to prompt.

**Humanizer 0.3.0** — A new `rewrite` tool runs one passage through the Hemmingway writing model and answers the rewritten text with what it cost in dollars. Save a Hemmingway API key (kept in Pi's vault) and turn on Allow rewriting on the new Hemmingway page: it lists your models, offers off/low/medium/extra-high thinking, and shows what you spent in the last 24 hours and 30 days. Off by default.

**Session Highlight 1.1.0** — Six new looks for highlighted sessions in the sidebar: Icon Inside, Underline, Glow, Frame, Beam, and Dot. Each one works with the Bold, Pill, and Chip shapes. The switches are now lined up in rows of thirds, and any saved highlights automatically migrate over.

**Context Reminder 1.0.0** — This is the first release under Apo's plugins, renamed from `socaseinpoint.context-reminder`. A fresh install seeds its own reminder. When an agent's context reaches a mark you set, it gets one short message to save where it stopped and wrap up, and the main agent checks with you before handing off. You set the first reminder and step for large and standard windows, choose Early, Balanced or Late, and override per project or session.

**Conversation Navigation 1.0.0** — First release under Apo's plugins. It's a timeline rail for conversation turns, full-text search across paged history with `Tab` completion, synced bookmarks and search history, and composer shortcuts (`↑`/`↓` for prompt recall, `Ctrl+S` to stash a draft, `Ctrl+U`/`Ctrl+W`/`Ctrl+Y` for editing) with customizable keys. The rail's bottom tick now lands on the conversation's newest reply.

**Project Orchestrator 1.2.0** — New projects get suggested default roles automatically. You can also toggle whether worker-role classification is on by default in Global Settings, which has a cleaner layout now with bigger section headings, shorter hints, and autocomplete for skill names. Also fixed an issue where the UI would freeze and crash with a React error after long sessions, triggered when workers started or reported.

**Agent Profiles 1.0.2** — You can reorder profiles in settings using the Move up and Move down buttons, and there's a new Order menu by usage switch that sorts the composer's profile menu by usage. Clicking the edit action on a profile row now opens settings, the Fallback model uses the searchable model picker, and the composer chip and menu spacing now matches the model picker. This also includes the optional fallback model feature from 1.0.1.

**Coordinator 1.0.0** — First release under Apo's plugins, moved from `badlogic/pi-roam-coordinator`; a fresh install starts with new data. One conversation splits your work into threads beside it and lists what each needs from you: questions to answer in place, reports linking to what a thread made, and a limit on working threads. Comes with the Coordinator app on Home and the `apo__coordinator__workspace__make` tool.

**Caretaker 1.1.1** — New Enter and Option+Enter setting that swaps the composer's send keys for you, with Enter queueing and Option+Enter steering, and the Send menu's key hints follow that choice. Also includes the Global Settings switch for deleting archived sessions older than the chosen age, and a foldable Sessions heading with a + button for sidebar sessions that don't have a project.

**Routines 1.4.1** — First release under Apo's plugins (`apo.routines`). Schedule agent work with a small script that checks first, so runs that find nothing cost no model turn. You get six agent tools, intervals and time-zone-aware schedules, Inbox suggestions, a Routines page with a side pane, and automatic retry and pause for failed runs. The Routines row shows a badge for unread posts, wakes and failures.

**Service Manager 1.0.1** — Service previews now run inside a sandboxed frame, so a proxied app can't impersonate the signed-in person. When you open a Service artifact, its service no longer starts automatically. If the service is stopped, you'll see its command and a Start button instead, so a project's `.pi-service.json` is seen before anything runs.

**Decision 1.0.0** — This is the first release of the Decision API. You can add classifier providers using nine presets or point it at a custom System One endpoint, with keys stored in Pi's vault and endpoint limits from device policy. Pick a provider and a classifier model with a request timeout. You can also edit a provider's endpoint, refresh its catalog, or test a model's speed. Other plugins can call classifiers through the `Classifiers` API.

**GenUI 1.1.3** — Instead of tuning 68 switches by hand, presets do the work for you: off, minimal, standard, infographic, and full sit at the top of the settings, with an `advancedCharts` switch gating the 14 advanced chart kinds. To jump to GenUI, pick Choose preset… from the command menu (⌘K) for this session or the project, or just type /genui in the composer.

**Todo 1.1.3** — Fixes the subtask tree so that one continuous hairline runs per ancestor depth, connecting rows even across gaps. A parent's subtitle now stays inline after the subject and wraps above the progress bar instead. Also includes 1.1.2's subtask tree features: parent progress bars, cascade delete, nested TODO.md support, and aligned columns.

**Ask & Next 1.2.3** — macOS alerts now show a Tilted Bubble icon and Glass sound for every pending Ask & Next request. Titles and content are specific to each card — questions, approvals, next steps, votes, secrets, reviews, interviews, priorities, image marks and more — and alerts stay quiet while the page has focus.

**Idle Compact 1.0.2** — Idle compaction now also kicks in when a conversation already has a compaction summary in its history. When context crosses the auto-compact percentage, it still compacts right after the answering run, while the prompt cache is warm.

**OpenCode Go Account Manager 1.0.4** — Now only the Pi's owner can add keys, pick a manual key, or force a rotation. Participants can still remove and rename keys, and adjust renewal days, thresholds, intervals, pill windows, and the manual-hold length.

Install the repo as a source (below), then run Apply so the Plugins page picks up the new extensions.
## Extensions

| Extension | What you get | Install |
| --- | --- | --- |
| [Humanizer](packages/humanizer/README.md) | Checks the prose an agent writes for people — READMEs, CHANGELOGs, docs — for stock phrases, inflated claims, repeated shapes and leftover template text, with a 110-pattern catalog and reader checks behind a tool the agent calls, its own standing prompt line, a seeded settings thing for the register, em dash rule, own words, skipped families and file exceptions, a tools switches page, and an optional Hemmingway rewrite tool with the key in Pi's vault. | `pi-roam plugin install npm:@apoapostolov/pi-roam-humanizer` |
| [Ask & Next Steps](packages/ask-next/README.md) | Questions with choices, your own words, comments and handoffs; clickable next steps, artifact choices, voting, secrets, consent, target pickers, redlines, branching interviews, pairwise preferences, priorities and image pointing under a reply; and a minimal Proceed approval row. | `pi-roam plugin install npm:@apoapostolov/pi-roam-ask-next` |
| [Caretaker](packages/caretaker/README.md) | Small polishes for Pi Roam: a Global Settings switch (off by default) that deletes archived sessions older than a chosen age (3, 7, 14, 30, 60 or 90 days; 30 by default), an **Enter and Option+Enter** dropdown reverting which key steers a working agent and which queues the message, and a foldable **Sessions** heading with a glyph, a + to make a new thing without a project, and a project's indentation for the sessions without a project in the sidebar. | `pi-roam plugin install npm:@apoapostolov/pi-roam-caretaker` |
| [Decision API](packages/decision/README.md) | Adds classifier (decision) providers (TypeSafe Jev, OpenRouter, OpenCode Go, OpenCode Zen, Gemini Decisions, OpenAI Decisions, Cloudflare Workers AI, Vercel AI Gateway, Baseten, custom System One endpoints), selects the classifier model other plugins use, and gives plugins one API to call it — classifier models only. | `pi-roam plugin install npm:@apoapostolov/pi-roam-decision` |
| [Drag to Move](packages/drag-to-move/README.md) | Drag a session in the coding sidebar to move it between projects, out to the top level, or into a nested workspace, with spring-loaded folders, a live drop badge, a what-if review before anything is lost, and the row's mention drag still intact. | `pi-roam plugin install npm:@apoapostolov/pi-roam-drag-to-move` |
| [GenUI](packages/genui/README.md) | Visual, interactive blocks under the reply — charts, tables, photos, checklists, forms, a calculator — with per-project switches for every block, a photo search (Wikimedia, Openverse, Unsplash with your key) and responses that come back as the next message. | `pi-roam plugin install npm:@apoapostolov/pi-roam-genui` |
| [Idle Compact](packages/idle-compact/README.md) | Compacts an idle session before its prompt cache expires, summarizing through the cached conversation prefix at cache-read rates. | `pi-roam plugin install npm:@apoapostolov/pi-roam-idle-compact` |
| [Inline Images](packages/inline-images/README.md) | Shows images right in the chat: the ones an answer names, the ones the agent read, generated or got from a tool in that turn, and the ones you attach, paste or name with `@`, with a full-screen viewer, zoom and download. | `pi-roam plugin install npm:@apoapostolov/pi-roam-inline-images` |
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

Captures of the extensions' own surfaces from the running app, with scripted agents: panels, dialogs, sidebars and Settings pages. They show the Coordinator beside its threads, Project Orchestrator's Project panel, the Routines table, Context Reminder's settings and project override, the Agent Profiles picker and Settings, Caretaker's Sessions heading and Settings, the Session Highlight dialog, themes and highlighted row, Conversation Navigation's search and settings, Decision API's Settings and Add provider sheet, Service Manager's Service panel and artifacts menu, plus Idle Compact's context popover and Settings, the OpenCode Go pool's quota chip and Settings, Ask & Next Steps' two cards, Todo's panel and Settings, and GenUI's four example panels — Kyoto, the Colosseum, the Webb telescope and coffee — drawn by the plugin's board on Elanor tokens with Wikimedia Commons photos.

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
  <tr>
    <td align="center" valign="top" width="50%"><a href="packages/coordinator/README.md"><img src="packages/coordinator/docs/coordinator-still.png" width="260" alt="The Coordinator beside the chat: green and black tea notes and shop prices reported by threads, with the Shop prices document open on the right" /></a><br /><sub><a href="packages/coordinator/README.md"><strong>Coordinator</strong></a><br />The chat and its threads, with the document a thread made open beside them</sub></td>
    <td align="center" valign="top" width="50%"><a href="packages/project-orchestrator/README.md"><img src="packages/project-orchestrator/docs/images/hero-light.png" width="320" alt="A project in Pi Roam: a conversation with four threads on offline maps, faster search and a landing page, and the Project panel beside it with the Ridge loop and Battery artifacts, Waiting on you, Ready for review and Working thread groups" /></a><br /><sub><a href="packages/project-orchestrator/README.md"><strong>Project Orchestrator</strong></a><br />One agent talking, four threads working in the Project panel</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%"><a href="packages/routines/README.md"><img src="packages/routines/docs/screenshot-routines.png" width="260" alt="The Routines page as a table: Broken feed, Weekly digest of everything I shipped to the repositories, Hacker News mentions of Pi Roam and Deploy watcher, with schedules, next runs, pause and run actions" /></a><br /><sub><a href="packages/routines/README.md"><strong>Routines</strong></a><br />Scheduled runs as a table: needs a fix, suggested, active, paused</sub></td>
    <td align="center" valign="top" width="50%"><a href="packages/context-reminder/README.md"><img src="packages/context-reminder/docs/settings.png" width="260" alt="The Context Reminder Settings page: Remind agents on, When Balanced, the Large models and Standard models sliders with a handle for the first reminder and one for the step, the Main agent dropdown and What the agent reads" /></a><br /><sub><a href="packages/context-reminder/README.md"><strong>Context Reminder</strong></a><br />The reminder marks for each model window</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%"><a href="packages/context-reminder/README.md"><img src="packages/context-reminder/docs/project.png" width="260" alt="The New in Site sheet with Context Reminder's own settings for the project: Early picked, Large models first at 150K and Standard models first at 100K, and the Make button" /></a><br /><sub><a href="packages/context-reminder/README.md"><strong>Context Reminder</strong></a><br />A reminder override of its own for a project</sub></td>
    <td align="center" valign="top" width="50%"><a href="packages/agent-profiles/README.md"><img src="packages/agent-profiles/docs/screenshot-picker.png" width="230" alt="The Agent Profile picker open above the start screen's composer: a search field, No profile, the Orchestrator, Architect and Developer profiles with their descriptions, and Manage profiles… at the bottom" /></a><br /><sub><a href="packages/agent-profiles/README.md"><strong>Agent Profiles</strong></a><br />The profile picker on the start screen: search, presets and Manage profiles</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%"><a href="packages/agent-profiles/README.md"><img src="packages/agent-profiles/docs/screenshot-session.png" width="300" alt="A conversation's composer footer: the Developer profile selector beside the faux-thinking (Faux) model and the high thinking level" /></a><br /><sub><a href="packages/agent-profiles/README.md"><strong>Agent Profiles</strong></a><br />The active profile, its model and thinking level in the composer footer</sub></td>
    <td align="center" valign="top" width="50%"><a href="packages/agent-profiles/README.md"><img src="packages/agent-profiles/docs/screenshot-settings.png" width="240" alt="The Agent Profiles Settings page: New session default profile, Order menu by usage, four profiles with their descriptions and scope, and Add profile" /></a><br /><sub><a href="packages/agent-profiles/README.md"><strong>Agent Profiles</strong></a><br />The Settings page: defaults, order and the four profiles</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%"><a href="packages/caretaker/README.md"><img src="packages/caretaker/docs/screenshot-sessions.png" width="190" alt="The coding sidebar: a Sessions heading with a glyph and a +, three sessions indented under it, and Archive below" /></a><br /><sub><a href="packages/caretaker/README.md"><strong>Caretaker</strong></a><br />The Sessions heading and indented sessions without a project</sub></td>
    <td align="center" valign="top" width="50%"><a href="packages/caretaker/README.md"><img src="packages/caretaker/docs/screenshot-settings.png" width="260" alt="Caretaker's Settings page: the Automatically Clean Archived Threads switch, the archive age dropdown at 30 days, and the Enter and Option+Enter role dropdown" /></a><br /><sub><a href="packages/caretaker/README.md"><strong>Caretaker</strong></a><br />The cleanup switch, archive age and send-key roles in Global Settings</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%"><a href="packages/session-highlight/README.md"><img src="packages/session-highlight/docs/screenshot-dialog.png" width="230" alt="The Session Highlight dialog: the Fix login preview in blue with a star icon, the Office palette's ten colors, the icon search for star, the Bold and look switches, an auto-rule field and Done" /></a><br /><sub><a href="packages/session-highlight/README.md"><strong>Session Highlight</strong></a><br />The dialog: color, icon, looks and auto rules</sub></td>
    <td align="center" valign="top" width="50%"><a href="packages/session-highlight/README.md"><img src="packages/session-highlight/docs/screenshot-themes.png" width="260" alt="Session Highlight's section in Your settings: twenty theme cards of ten colors each with Office picked, and the Auto rules list with its New rule form" /></a><br /><sub><a href="packages/session-highlight/README.md"><strong>Session Highlight</strong></a><br />The twenty themes and auto rules in Your settings</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%"><a href="packages/session-highlight/README.md"><img src="packages/session-highlight/docs/screenshot-sidebar.png" width="190" alt="The coding sidebar with Fix login highlighted in blue, bold, with a star icon before the name" /></a><br /><sub><a href="packages/session-highlight/README.md"><strong>Session Highlight</strong></a><br />A highlighted session row in the sidebar</sub></td>
    <td align="center" valign="top" width="50%"><a href="packages/conversation-navigation/README.md"><img src="packages/conversation-navigation/docs/screenshot-search.png" width="260" alt="The conversation search dialog over a five-turn session: the query tomato with a tomatoes suggestion, two matching turns with tomato highlighted and bookmark pins, and the bookmark, history and settings buttons" /></a><br /><sub><a href="packages/conversation-navigation/README.md"><strong>Conversation Navigation</strong></a><br />Search across the conversation, with matches and bookmarks</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%"><a href="packages/conversation-navigation/README.md"><img src="packages/conversation-navigation/docs/screenshot-settings.png" width="250" alt="The conversation navigator's settings dialog: prompt history on, the Navigation window with Minimum nodes 10 and Maximum nodes 40, Reset defaults and Saved" /></a><br /><sub><a href="packages/conversation-navigation/README.md"><strong>Conversation Navigation</strong></a><br />Prompt history and the navigation window settings</sub></td>
    <td align="center" valign="top" width="50%"><a href="packages/decision/README.md"><img src="packages/decision/docs/screenshot-settings.png" width="250" alt="Decision API Settings: the Classifier model row noting there is no classifier model yet, Request timeout 10000 ms with Save, and the Providers list with Add provider" /></a><br /><sub><a href="packages/decision/README.md"><strong>Decision API</strong></a><br />The Settings page: classifier model, request timeout and providers</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%"><a href="packages/decision/README.md"><img src="packages/decision/docs/screenshot-add-provider.png" width="230" alt="The Add provider sheet: TypeSafe Jev, the Provider dropdown, a masked API key, the endpoint https://api.typesafe.ai/v1/ and the Add button" /></a><br /><sub><a href="packages/decision/README.md"><strong>Decision API</strong></a><br />The Add provider sheet: preset, key and endpoint</sub></td>
    <td align="center" valign="top" width="50%"><a href="packages/service-manager/README.md"><img src="packages/service-manager/docs/screenshot-panel.png" width="190" alt="A Service panel in a session: the Web Version 1 header with its service dropdown and controls, and below it the running Waymark page with two hero cards and Ridge loop and Lake trail rows" /></a><br /><sub><a href="packages/service-manager/README.md"><strong>Service Manager</strong></a><br />A running service previewed in its Service panel</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%"><a href="packages/service-manager/README.md"><img src="packages/service-manager/docs/screenshot-artifacts.png" width="150" alt="The session's + tab menu: Session info, Files, Terminals and Changes, then the Web and API service artifacts and New…" /></a><br /><sub><a href="packages/service-manager/README.md"><strong>Service Manager</strong></a><br />The project's services as artifacts in the session's + menu</sub></td>
    <td align="center" valign="top" width="50%"><a href="packages/service-manager/README.md"><img src="packages/service-manager/docs/screenshot-stopped.png" width="190" alt="A stopped Service panel: the Web Version 1 header, the command npm run dev and the Start service button" /></a><br /><sub><a href="packages/service-manager/README.md"><strong>Service Manager</strong></a><br />A stopped service shows its command and Start</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%"><a href="packages/inline-images/README.md"><img src="packages/inline-images/docs/inline-images.png" width="260" alt="Inline image gallery in chat: one large image on the left and a grid of smaller images on the right" /></a><br /><sub><a href="packages/inline-images/README.md"><strong>Inline Images</strong></a><br />Image gallery in chat with darkroom viewer</sub></td>
    <td align="center" valign="top" width="50%"></td>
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

