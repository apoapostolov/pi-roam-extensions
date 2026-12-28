# OpenCode Go Account Manager

Manages your OpenCode Go accounts: rotates your OpenCode Go API keys by remaining quota and shows the quota in the
title bar. Add any number of keys to the pool's Settings. Every ten minutes by default (2, 5, 10, 30 or 60 minutes,
set in the Settings) the server reads each key's usage from OpenCode Go's usage API
(`https://opencode.ai/zen/go/v1/usage`), keeps Pi's OpenCode Go model provider on the chosen key by priority, and
rotates away from the active key when any of its windows (5 hours, weekly, monthly) is close to a limit. A pill beside the account in the window's title bar shows the active key's remaining quota and opens
the pool's Settings.

## Screenshots

![The pool's Settings page](docs/screenshot-settings.png)

![The quota chip in the window's title bar](docs/screenshot-chip.png)

## What it adds

- **The key pool** (kind `apo.opencode-go-account-manager.pool`): one seeded configuration thing in Pi, `OpenCode Go
  Account Manager`, with no limit on keys. Each key's value goes to Pi's vault (Secrets), bound to the pool thing; the
  pool's state keeps only the key's label, its account email, an id and a hint of its last four characters. Read shows
  keys and their usage; Manage (Participant) removes keys, edits a key's name and account email, sets its renewal
  day, the threshold, the check interval, the pill's windows and the manual hold, and asks for a check now. **Only
  the Pi's owner (Admin) adds keys, picks a manual key or forces a rotation** (the owner-only `own` tick): those
  change what the owner's Pi signs in with, so a participant cannot add their own key and make it the owner's.
- **The check and rotation**: on start and then every check interval (10 minutes by default; 2, 5, 10, 30 or 60
  minutes, set in Settings) and right after a key is added or removed, the server reads every key's usage, saves it on the pool's state, and keeps the active key while its least remaining window is
  above the threshold (15% by default). A switch is made only off a key at or below the threshold, missing or unknown,
  to the first key above the threshold by priority: nearest renewal first (spend the oldest account before it renews),
  then least remaining monthly quota, then most remaining weekly quota, then most remaining 5-hour quota; the active
  key is never traded back merely because another ranks higher, so keys cannot ping-pong every check. A rotation signs
  Pi's OpenCode Go model provider
  (`pi.providers.opencode-go` in Pi) in again with the chosen key through its own `signInAgain`, so the next request is
  authorized with that key. No model provider in Pi: the pool says so in `lastError` and picks the key up as soon as one
  is made.
- **The title bar pill** (`TitleBarView` replaced): a full-radius pill before the account at the bar's end, as tall as
  the bar's other controls (2.5rem, the height of the settings sidebar's selector tile) and filled with a soft gradient
  wash of the logo's colours, a ring around the gauge mark for the least remaining quota, and (a space apart) only the windows that matter: the 5-hour window while its
  remaining quota is under its threshold, the week window while under its threshold (both picked in Settings: Always,
  below 50%, 20% or 10%; default 50%), and the month always. Neutral on pace, warning near the threshold or ahead of
  pace, negative when exhausted, failed or far over pace. A press opens the pool's Settings; a press while they already show closes them again.
- **Each key's row**: its name and account email (the email dim, to remember which account to open in a browser),
  renamed in place — a dim pencil turns name and email into borderless fields; Enter or the check mark saves, Escape
  cancels. Its usage line keeps the percentages bright and the labels dim. A menu sets the day of the month (1st–31st)
  its quota renews, and the key in use carries a green key glyph with a small caps `IN USE` line under it.
- **The manual choice**: press the key glyph at the start of a row that is not in use once and it turns the warning
  colour, awaiting confirmation; press it again and the pool forces that key active (the glyph becomes the positive
  "in use" one) and remembers the choice for a set time —
  "Manual choice for": 1, 3 (default), 7, 14 or 30 days. While the hold lasts the key stays active whatever the
  threshold and the candidate order say; when it runs out the pool goes back to the rules and switches to the best key
  by the candidate order. Removing the chosen key or "Rotate to best" ends the hold too.
- **Quota period and pace**: each key's row carries a bar of strictly square segments, as many as fit the row's
  longest usage line (so every bar has one length), filled up to whole squares by the days left — from its renewal day
  to the next key's renewal day (its own next renewal, a full month, when alone), or, while resting after its turn,
  the days left in its own month. The squares draw in one after another when the Settings open. Pace compares monthly
  use against elapsed time, with the Hermes TUI usage widgets' thresholds (`!` watch, `!!` too fast, `!!!` far over;
  soft warning colour ahead of pace, negative far over).

## Install

Install from npm:

```sh
pi-roam plugin install npm:@apoapostolov/pi-roam-opencode-go-account-manager
```

Or install from a checkout of this repository:

```sh
git clone https://github.com/apoapostolov/pi-roam-extensions.git
pi-roam plugin install ./pi-roam-extensions/packages/opencode-go-account-manager
```

After updating the source, run Apply on the Plugins page (or call `pi__control__plugins__apply({})`).

Requires Pi Roam `^1.12.0` (1.12.0 or newer).

## Setup

1. Install this extension (see [Install](#install)).
2. Open Settings → Things → **OpenCode Go Account Manager** (or press the pill), and add your keys with a label, an
   optional account email and the key value.
3. Have an **OpenCode Go** model provider in Pi (Settings → [place] → + New → Model provider → OpenCode Go); the pool
   rotates its key. It needs `pi.providers`, `pi.secrets` and `pi.auth`, which it requires.

## What it connects to

- `GET https://opencode.ai/zen/go/v1/usage` with `Authorization: Bearer <key>` for each key, every ten minutes and on
  demand. Nothing else leaves the machine. Keys are read from Pi's vault on the server only and never reach a page, a
  log or the pool's state.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm test` includes `test/pill.test.ts`, a full-page test in Chrome or Chromium (`CHROMIUM_BIN` names a browser it does
not find by itself); `npm run test:page` runs the component tests (`*.test.tsx`).
