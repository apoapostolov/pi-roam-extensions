## [1.0.4]

### Changed

- **Adding, picking and forcing keys is the owner's alone.** The pool kind is version 7: a new `own` tick
  (Admin, the Pi's owner) gives `addKey`, `selectKey` and `rotateNow`; `manage` (Participant) keeps removing
  and renaming keys, renewal days, thresholds, check interval, pill windows, manual-hold days and `checkNow`.
  A participant can no longer add their own key and make it the owner's. The README notes the roles.

## [1.0.3]

### Changed

- Selecting a key by hand moved from the key's name to the key glyph at the start of its row: a first press on the
  glyph turns it the warning colour awaiting confirmation, a second forces the key active (the glyph becomes the
  positive "in use" one) and remembers the manual choice. The name is no longer a button.

## [1.0.2]

### Added

- A manual key choice: pressing a key that is not in use once marks it in the warning colour awaiting confirmation;
  pressing it again forces it as the active key and remembers the choice as manual (`selectKey`). While its hold lasts
  the key stays active whatever the threshold and the candidate order say; when the hold runs out the pool goes back to
  its rules and switches to the best key by the candidate order. Removing the chosen key or "Rotate to best" ends the
  hold too.
- "Manual choice for" in Settings (`setManualDays`): 1, 3, 7, 14 or 30 days, 3 by default. A "Manual choice" status row
  shows the key and until when it holds.
- The pool store (`pools` table, version 6) and the pool kind (version 6): older stored pools migrate on read
  (`migratePoolDataV5`), gaining no manual choice and the default hold.

## [1.0.1]

### Changed

- The edit pencil beside a saved key's name stays out of sight until the key's row is hovered, or something in the row
  is focused from the keyboard; it shows while renaming (the check mark stays visible too), and on touch screens, where
  nothing hovers, it stays quietly visible. The pill's key attribute is now `data-quota-active-key`, apart from a row's
  `data-quota-key`.

## [1.0.0]

The first release.

### Added

- **The key pool** (`apo.opencode-go-account-manager.pool`): one seeded configuration thing in Pi holding any
  number of OpenCode Go API keys. Each key's value lives in Pi's vault (Secrets), bound to the pool thing; the state
  keeps only its label, its account email, an id, its renewal day and a hint of its last four characters. Read shows
  keys and their usage; Manage (Participant) adds and removes keys, edits a key's name and account email, sets its
  renewal day, the rotation threshold and the pill's windows, and asks for a check or a rotation now.
- **The check every ten minutes** (on start and right after a key is added or removed): reads each key's usage from
  `https://opencode.ai/zen/go/v1/usage`, saves it on the pool's state, and rotates Pi's OpenCode Go model provider
  (`pi.providers.opencode-go`) to the chosen key through its own `signInAgain` in an owner root scope. No model
  provider or a refused key is recorded in `lastError` and retried on the next check.
- **Priority-ordered, race-free rotation**: the active key stays while its least remaining window is above the
  threshold (15% by default); a switch is made only off a key at or below the threshold, missing or unknown, to the
  first key above the threshold in candidate order — nearest renewal first (spend the oldest account before it
  renews), then least remaining monthly quota, then most remaining weekly quota, then most remaining 5-hour quota (a
  far weaker tie-break), then a stable order by id. The active key is never traded back just because another ranks
  higher, so two keys cannot switch back and forth every check. "Rotate to best" uses the same order.
- **The title bar pill** (`TitleBarView` replaced): a full-radius pill before the account at the bar's end, as tall as
  the settings sidebar's selector tile (2.5rem) with that tile's neutral wash as its rim (never the ring's tint),
  a soft gradient wash of the logo's colours inside and a ring around the gauge mark for the least remaining quota.
  It shows only the windows that matter: the 5-hour window while under its threshold and the week window while under
  its threshold (Each picked in Settings: Always, below 50%, 20% or 10%; defaults 50% for both), the month always.
  Neutral on pace, warning near the threshold or ahead of pace, negative when exhausted, failed or far over pace.
  A press opens the pool's Settings; a press while they already show closes them again.
- **Each key's row**: its name and account email (the email dim, to remember which account to open in a browser),
  renamed in place — a dim pencil turns name and email into borderless fields; Enter or the check mark saves, Escape
  cancels. Its usage line keeps the percentages bright and the labels dim. A menu sets the day of the month (1st–31st)
  its quota renews, one control width so calendar and day line up left on every row, and the key in use wears a green
  key glyph with a small caps `IN USE` line under it.
- **Quota period and pace**: each key's row carries a bar of strictly square segments, as many as fit the longest
  usage line of the keys (so every bar has one length), filled up to whole squares by the days left — from its
  renewal day to the next key's renewal day (its own next renewal, a full month, when alone), or, while resting after
  its turn, the days left in its own month. The squares draw in one after another when the Settings open. Pace
  compares monthly use against elapsed time with the Hermes TUI usage widgets' thresholds (`!` watch, `!!` too fast,
  `!!!` far over; soft warning colour ahead of pace, negative far over).
- **Settings rows**: "Check every" (2, 5, 10, 30 or 60 minutes; 10 by default) ahead of the threshold picker
  ("Rotate below"), "Show 5h below" and "Show week below" with a short hint under each, the active key, the last check
  and last rotation, Check now and Rotate to best. A changed interval applies at once to the running check loop.
- English and German texts.

### Changed

- The pool store (`pools` table, version 4) and the pool kind (version 4): stored pools from earlier drafts migrate on
  read (`migratePoolData`, `migratePoolDataV2`, `migratePoolDataV3`), gaining a key's renewal day and account email
  and the pill's window thresholds in turn. A check no longer overwrites a key's label, account email or renewal day
  changed while its request ran.
