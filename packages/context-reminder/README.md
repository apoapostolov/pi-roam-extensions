# Context Reminder

Asks agents, and the subagents you forgot about, to wrap up instead of growing their context forever. You set when.

![The settings: a bar for each size of model window, with a handle for the first reminder and one for the step](docs/settings.png)

A plugin for [Pi Roam](https://pi.dev), adopted from [socaseinpoint/pi-roam-context-reminder](https://github.com/socaseinpoint/pi-roam-context-reminder) (MIT; original credits preserved) as `apo.context-reminder` for Pi Roam 1.12. When an agent's context reaches a mark you set, it gets one short message: finish the current step, save where you stopped, and wrap up. [Why we made it](https://currentharness.com/blog/context-reminder).

## What it does

**It reaches the agents nobody watches.** A session's main agent is asked to answer what you still wait for, save where it stopped, and then ask you about a handoff to a fresh context. A subagent is asked to hand in its report, with what is left to do, and end. If you allowed "Hands off by itself", both hand off by themselves once their memory is saved; a subagent whose task is done just reports.

**It keeps out of the context.** Below the first mark an agent's requests are the same as without the plugin: no tool, no section in the system prompt, no message. At a mark comes one message, once for each mark. Reminders of a context that is gone (compacted, handed off, or read by another model) are taken out.

**You set it as you need it.**

- The first reminder and the step to the next ones, apart for large windows (about 1M) and standard ones (about 250K). Drag the handles or use the arrow keys. The bar shows where Pi compacts by itself, and the line under it how many reminders come before that.
- Ready sets: Early, Balanced, Late.
- The handoff: "Asks me first" or "Hands off by itself". It holds for subagents too.
- A switch to turn it off.
- Your own for a project or a session: in its Settings, **Override here**. The nearest one applies.

![A reminder of its own for a project](docs/project.png)

## What it doesn't do

- **It asks, it doesn't force.** An agent may go on. For a hard limit use a plugin that compacts early.
- **Its use isn't measured yet.** We have not tested whether agents work better with the reminders than without them.

## Install

Needs Pi Roam 1.12 or newer. From npm:

```sh
pi-roam plugin install npm:@apoapostolov/pi-roam-context-reminder
```

Or add this repository as a plugin source (`git:github.com/apoapostolov/pi-roam-extensions`, or the folder
`packages/context-reminder`), or add the plugin under **Add plugin** on the Plugins page. The settings are in Global Settings, under Context Reminder.

A plugin runs with the rights of Pi itself. This one reads the size of an agent's context and the agent's entries to tell what was said already, keeps its settings in Pi, and makes no network requests.

## Stored data

The plugin declares one kind of thing, `apo.context-reminder.reminder` (version 2), seeded once in Pi as **Context Reminder**, with two values of its own beside the thing (`kept` and `handoff`, each at version 1 so an older version of a thing can still be read). Each reminder leaves an entry of kind `apo.context-reminder.said` in its conversation; a stale one is omitted with an entry of kind `apo.context-reminder.said-cleared`.

The plugin id was renamed from `socaseinpoint.context-reminder` to `apo.context-reminder`. Stored data does not follow a plugin-name change: things, thing values and entries an earlier `socaseinpoint` copy kept are not read under the new name and stay with that plugin, so a fresh install starts with its own reminder. The version 1 to version 2 migration (0.1.0 and 0.1.1 data to the current kind) is unchanged and tested under the new name. See [Pi Roam's stored data rules](https://pi.dev/docs/data).

## When reminders come

| Model's window | First | Then every |
| --- | --- | --- |
| 800K and more | 250K | 50K |
| 240K to 320K | 190K | 15K |
| another, from 100K | 90% of where Pi compacts, at most the first of a large window | 6% of the window, at most the step of a large window |
| below 100K | none | |

The first two rows are the defaults, "Balanced". Pi compacts a window of 250K at about 201K, so there usually only the first comes.

A compaction, a handoff or another model begins the count again; a restart of Pi doesn't. A reminder never wakes an idle agent, and if it fails, the agent's turn goes on.

## The handoff

- "Hands off by itself" is a permission in your name, for that handoff alone. Only an owner of the Pi can give it; a new reminder begins with "Asks me first".
- Set it back, and an earlier permission is out of the next request. Of two choices at once, the last holds.
- If the fresh context begins past the first mark already, the permission isn't given again, so an agent doesn't hand off in a circle.

People with Editor and agents with Admin can change the marks and the switch. An agent with Editor in its own session can remove a reminder there; the one above then applies.

Want the agent to manage its own context with tools? See [Context control for Pi Roam](https://github.com/e4779/pi-etc/tree/main/packages/pi-roam-context-control).

## Develop

Requires Node `>=26.15.1` (Pi Roam's bundled Node 26). From the repository root:

```sh
npm install --ignore-scripts
npm run format --workspace packages/context-reminder
npm run check --workspace packages/context-reminder     # tsc, Biome and pi-roam plugin check
npm test --workspace packages/context-reminder           # server, worker and pure tests (a browser test skips unless PI_ROAM_BROWSER_TESTS=1)
npm run test:page --workspace packages/context-reminder  # the settings in a real Chromium (CHROMIUM_BIN names a browser)
```

`rules.ts` has the marks, `text.ts` the words for the agent, `reminder.ts` measures and writes. `contract.ts`, `server.ts` and `worker.ts` tie it to Pi; `screen.tsx` and `bar.tsx` draw the settings from properties alone, `settings.tsx` connects them. `test/places.test.ts` opens the whole app in a real browser with `PI_ROAM_BROWSER_TESTS=1`.

## Credits

Context Reminder was written by [socaseinpoint](https://github.com/socaseinpoint) and published as `socaseinpoint.context-reminder` in [socaseinpoint/pi-roam-context-reminder](https://github.com/socaseinpoint/pi-roam-context-reminder) 0.2.0 (commit `b997f31`). This release moves it into [pi-roam-extensions](https://github.com/apoapostolov/pi-roam-extensions) as `apo.context-reminder` (`@apoapostolov/pi-roam-context-reminder`) under the MIT License.

## License

MIT. See [LICENSE](LICENSE).
