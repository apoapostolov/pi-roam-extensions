# Routines

Things your agent does on a schedule. Small scripts do the checking, so you only hear about it when there is something
to hear. A port of the Howaboua **Routines** plugin to Apo's own extension, published as
`@apoapostolov/pi-roam-routines`.

## What it adds

Ask in your own words:

> Check Hacker News every hour and tell me when somebody mentions Pi Roam.

The agent does the job once, saves the script that worked and sets the time. From then on **the script runs without the
agent**, so a check that finds nothing costs nothing.

| Ask for | What happens |
| --- | --- |
| "Tell me when Pi Roam is mentioned on Hacker News" | A script checks and posts what it finds. No model runs. |
| "Every Friday at 4, sum up what I shipped" | The agent does it at that time and posts its answer. |
| "When a new issue comes in, check if it's a duplicate" | A script looks for new issues. Only when there is one does the agent get to work. |

- **Six agent tools** behind code mode (one switch each on a seeded `Routines` tools kind): `save`, `list`,
  `pause`, `resume`, `run` and `remove`. `save` runs the script once first, so a broken script is never saved;
  a routine whose schedule is already past, or one whose script is done on its first run, is refused.
- **Content stays small.** The agent does scheduled work aside, in a fresh conversation each time, with the prompt,
  what the script found and its last few reports. Only the answer lands in the chat. People see every post, while the
  agent gets one short note about the posts it hasn't read and can look up the rest with `list`.
- **Scripts do the deciding.** A script returns nothing (quiet), `{ post }` (Markdown shown in the chat as is),
  `{ wake }` (starts the agent with the prompt plus this text), `{ memory }` (what the next run knows) or
  `{ done: true }` (never runs again). Words alone are done by the agent, in the chat or aside; with both, the
  script decides when the agent starts.
- **Suggestions wait in the Inbox.** The agent can offer a routine of its own (with `suggest`); it starts only when
  the person says yes, and a no counts for good.
- **Schedules** in the routine's time zone (or the machine's): `every 30m`, `every 2h`, `every 1d`,
  `daily 09:00`, `weekdays 09:00`, `mon,thu 17:30`, `in 10m` and `at 2027-01-05T09:00`; a script at most every
  5 minutes, words alone at most every 15.
- **The Routines row in the sidebar**, below Search, opens the routines page (`?modal=apo.routines.page`) drawn in
  the coding app's content area beside the rail: every routine of this Pi as one **table** ordered by state (needs a
  fix, suggested, active, paused, done), with column titles **Routine · Schedule · Next** pinned to the top while the
  page scrolls: a status glyph per row (the only colour), the routine's name and its chat, the schedule, the next run
  (a time, Paused, Done or Waiting in your Inbox) and compact pause/resume and run-now icon buttons.
- **An opened routine** (a press on a row or its toggle): a compact card of its most important material, in sections
  with clear headings — **Recent runs**, what the agent is told, **Script** and **Remembers** (and, for a suggestion,
  **Why it was suggested**), with Delete at the foot. Each run is one of Pi Roam's own **grey rows**: a coloured dot
  and status word (Posted green, Woke the agent blue, Failed red, Nothing new grey), the date and time of the run and
  what it cost; a posted run's whole row is a **link to the message it wrote** in the chat (a chevron says so, and the
  row takes the ghost fill on hover and press), other runs are plain rows.
  The runs are those of the last hours (48 by default, set in the plugin's settings; the section says "No runs in the
  last N h" when there are none); run text is not previewed. Prompt and suggestion reason render as **Markdown**; long
  prompt and code blocks scroll in place.
- **Unread badge on the rail's Routines row**: a red numbered circle at the row's end counts the runs that posted,
  woke the agent or failed since the Routines page was last opened (quiet runs never count; over 99 reads "99+").
  Opening the page marks them read and the badge disappears; a run arriving while the page stays open is seen at once.
- **The Routines pane** beside a conversation (`+ → Routines`): the same list in compact rows for that chat or
  everywhere (name and actions, schedule and next run together), under its group heading (Active, Paused, Needs a
  fix, Suggested, Done) with the count, with the same opened details and actions.
- **General Settings page**: a seeded configuration thing (`Routines`) opens its own Settings page with **Runs shown
  **(hours)**, 48 by default (a whole number from 1 to 720): how many hours of runs an opened routine lists. The page
  and the pane read it live.
- **Retries and failure.** A failed run retries once after five minutes; a second failure in a row pauses the routine
  and tells the agent why, so a broken routine never just goes quiet.
- **Storage**: per-session routines with their recent runs and memory, a clock that runs the due ones on the session's
  worker, and the runs removed when the session is removed. A routine's conversation is its own, owned by no one.

## Screenshots

![The routines page as a table: column titles Routine, Schedule and Next, grouped by needs a fix, suggested, active and paused, each row with its status glyph and pause and run actions](docs/screenshot-routines.png)

## Install

Install from npm:

```sh
pi-roam plugin install npm:@apoapostolov/pi-roam-routines
```

Or install from a checkout of this repository:

```sh
git clone https://github.com/apoapostolov/pi-roam-extensions.git
pi-roam plugin install ./pi-roam-extensions/packages/routines
```

After updating the source, run Apply on the Plugins page (or call `pi__control__plugins__apply({})`).

Requires Pi Roam `^1.12.0` (1.12.0 or newer).

## Setup

Install the extension (see [Install](#install)). It needs Code Mode (and works with or without PCC). To keep routines
away from agents somewhere, turn off **Routines** under Agent tools there. The runs window is set on the seeded
**Routines** Settings page (Settings → Things → Routines): **Runs shown (hours)**, 48 by default. Routines belong to
their conversation: removing it removes them, and while it is archived they don't run.

## What it runs, downloads and connects to

Nothing of its own. It has no network access, downloads nothing and declares no gated runs. A routine's script runs
through the session's own tool task, so it reaches whatever tools that session's agent has, with the same permissions,
also while the person is away.

## Limits

- At most 50 routines per session and at most 3 unanswered suggestions at once. A suggestion can't be changed, run or
  deleted until the person answers it in the Inbox.
- A script runs at most every 5 minutes; a prompt without a script at most every 15. A run times out after 5 minutes
  and a routine's memory holds at most 64 KB.
- A routine keeps its last 10 runs, each text cut at 4,000 characters; the line under its row lists those within the
  configured hours (48 by default, at most 720), so never more than the last 10. A failed run's error is cut at 4,000.
- If Roam was off at a due time, a routine runs once when it is back. An interval counts from when the routine was
  saved.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm test` covers the schedules (`test/schedule.test.ts`), the script cell and its result (`test/script.test.ts`),
the stored rows (`test/rows.test.ts`), the clock (`test/timer.test.ts`), the store and its admission
(`test/store.test.ts`), the tools and the server end to end (`test/harness.test.ts`), and the copy the agent reads
(`test/tool-copy.test.ts`). `npm run test:page` runs the pane, the post and the suggestion form in real Chromium
(`test/ui.test.tsx`).

### How a run works

- `run/run-script.ts` runs a script without a model: it writes the tool call down and lets Durable's own `ToolTask`
  run it, so permissions and hooks see it like any other call. Never call a tool's `execute` directly.
- Test a changed run with PCC (`exec`) and without (`codemode`). Their languages and tool names differ, and a script
  stays with the tool it was saved with.
- `SWITCHES` is stored. Adding or removing one needs a new kind version, or Roam refuses the plugin's server side.
- Memory is saved only after the whole run, so a failed one sees the same items again. Keep posts and work under the
  run's `request` id.
- A post carries the note for the agent and omits the one before while no answer came in between. Never edit entries
  older than the agent's last message: that breaks its prompt cache.
- Agent-facing text lives in `tool-copy.ts`. Check what the agent's voices tools print, not the source.

Scheduling follows the approach of Mario Zechner's
[pi-roam-automation](https://github.com/badlogic/pi-roam-automation).
