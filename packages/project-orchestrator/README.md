# Project Orchestrator

**Talk to one agent. It runs the others.**

<p><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.png">
  <img src="docs/images/hero-light.png" alt="A project in Pi Roam. On the left, a conversation: someone asks for offline maps, faster search and a landing page, and the agent answers that four threads are on it. On the right, the Project panel lists the threads: one waits for a decision, one is ready for review with a pull request, three are working.">
</picture></p>

Tell it what has to happen. It splits the work into threads that run at the same time, and the ones that touch code get a git worktree of their own. The panel shows where each of them stands. Open one and talk to it directly, or leave it alone until it has a question.

## Install

From this monorepo — add the repo folder as a plugin source and the Plugins page lists every extension in it — or from
npm once published:

```sh
pi-roam plugin install npm:@apoapostolov/pi-roam-project-orchestrator
```

Then press **+** next to Project Orchestrator in the sidebar. You need Pi Roam 1.12 or newer, `git`, and [`gh`](https://cli.github.com) if you want pull requests. Requirements and access: threads run on the machines you allow, with the access those machines give them.

## Keep typing

<p><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/card-dark.png">
  <img src="docs/images/card-light.png" width="560" alt="The line for four threads, with a card that lists them: one is waiting on you, three are working, each with a sentence on where it stands. Under it the person has already asked for the next thing.">
</picture></p>

The agent you talk to never sits waiting for a thread. When it tries, the plugin refuses the call. So if you think of something else halfway through, just say it. That usually becomes a thread too.

Threads started together take up one line in the chat. Point at it to see how each is doing.

## It asks when it's your call

<p><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/question-dark.png">
  <img src="docs/images/question-light.png" alt="A thread opened in the panel. It asks whether to ship a search index that makes the app 18 MB larger, with two answers to choose from.">
</picture></p>

A question puts an amber dot on the project and moves the thread to the top of the list. Failed checks, merge conflicts and a maintainer's review don't come to you first. They go back to the thread that opened the pull request, and it carries on from there.

## Use the other computer too

<p><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/machines-dark.png">
  <img src="docs/images/machines-light.png" alt="Two halves of the panel: threads marked with the machine they run on, and the list of machines threads may use.">
</picture></p>

Tick the machines threads may run on. Any machine you've added to Pi will do. The agents themselves stay in your Pi, so leave it running.

## Ask for a dashboard

Or a checklist, or a map. Pi makes it in the project: it shows among the project's artifacts in the Project panel and
opens as a normal Pi document tab.

## What's new in 1.1.6

Resolve failed threads from the thread list. Click the red status circle once to arm **Resolve**, then click it again to confirm. The thread never opens.

## Pulse

In the Project panel, open **Pulse** to schedule checks on the pull requests your project tracks.
Choose Repeat, Cron, or Once. Smart cadence checks less often after a series of Silent results
and returns to the original schedule when a check finds something that needs attention.

Each pulse has a goal and a condition Pi can check. Review gates can block a notification, and
completion gates pause a pulse once they all pass. Pulse reads the project's saved pull request
observations. It does not interpret the instructions as a prompt or fetch fresh data on its own.
Stale or missing evidence shows up as **Needs input** in **History**.

New pulses start as drafts, and Pulse is off by default. Turn it on and start a schedule when
ready. **Preview check** on a draft or paused pulse records a result without waking the
orchestrator. To let Active results reach an idle orchestrator, select **Notify the orchestrator
on Active results** when saving the pulse. Silent results stay in History.

## The rest

Durable knowledge, project instructions, pinned files, limits and the tools agents get (among them a thread's `report` to the orchestrator, and
the todo count beside it when the Todo plugin is installed) are in the [reference](docs/reference.md). What changed is in
the [changelog](CHANGELOG.md).

The screenshots show the real plugin with a made-up app and scripted agents.

[MIT](LICENSE)
