## [0.3.0]

### Added

- The pill shows only the windows that matter: the 5-hour window while its remaining quota is under a threshold and the
  week window while its remaining quota is under a threshold (each picked in Settings: Always, below 50%, 20% or 10%,
  defaults 50% for both); the month is always shown. Settings rows "Show 5h below" and "Show week below"
  (`setRollingBelow`, `setWeeklyBelow`).
- A priority order for choosing the key to switch to (`compareCandidates`): the account whose quota renews soonest
  first (spend the oldest account before it renews), then the least remaining monthly quota, then the most remaining
  weekly quota, then the most remaining 5-hour quota (a far weaker tie-break), then a stable order by id.

### Changed

- The pill is as tall as the bar's other controls at the settings sidebar's selector height (2.5rem), its gauge mark
  and icon scaled with it; its rim is the neutral wash of that selector's tile, not the ring's tint. A press opens the
  pool's Settings, and a press while they already show closes them again (one step back, as the app's own Settings
  button closes).
- The "Show 5h below" and "Show week below" rows carry a short hint under their labels, as the "Rotate below" row does.
- Rotation audited: the active key stays while its headroom is above the threshold — a switch is never made just
  because another key ranks higher, so two keys cannot trade the provider back and forth every check. A switch is due
  only when the active key is missing, unknown or at or below the threshold, and goes to the first key above the
  threshold in the new order; with no key that comfortable, an active key that still has quota stays and only an
  exhausted one gives way. "Rotate to best" picks in the same order.
- The pool store (`pools` table, version 4) and the pool kind (version 4): older stored pools migrate on read
  (`migratePoolDataV3`), gaining the two window thresholds.

## [0.2.0]

### Added

- Each key's name is editable in place from its Settings row: a dim pencil turns name and account email into
  borderless fields (the name focused at once); Enter or the check mark saves, Escape cancels (`renameKey`).
- A key's account email, shown dim beside its name: the same field sits between the name and the key value in the add
  key form (`addKey`).
- A renewal day of the month (1st–31st) for each key (`setRenewDay`), picked from the row's day menu.
- A quota period bar on each key's row: strictly square segments, as many as fit the longest usage line of the keys
  (so every bar has one length), filled up to whole squares by the days left — from the key's renewal day to the next
  key's renewal day (its own next renewal, a full month, when alone), or, while resting after its turn, the days left
  in its own month. The squares draw in one after another when the Settings open. Pace warning from the Hermes usage
  widgets (`overPp`, projected, remaining headroom): the soft warning colour ahead of pace, the negative colour far
  over it.
- The key in use wears a green key glyph in its row, with a small caps `IN USE` line under it.
- The title bar pill redrawn: as tall as the bar's other controls (2rem), a soft gradient wash of the logo's colours
  inside, a ring around the gauge mark for the least remaining quota with a wider gap to the percentages, and the
  warning/negative tints by state and pace.

### Changed

- Renamed to **OpenCode Go Account Manager**: plugin `apo.opencode-go-account-manager`, package
  `@apoapostolov/pi-roam-opencode-go-account-manager`.
- The usage line dims its labels so the percentages stand out; the `In use` note moved out of it.
- The renewal day control has one width on every row, so the calendar and date line up left.
- The pool store (`pools` table, version 3) and the pool kind (version 3): older stored pools migrate on read
  (`migratePoolData`, `migratePoolDataV2`), each key gaining its renewal day and account email in turn.
- A check no longer overwrites a key's label, account email or renewal day changed while its request ran.

## [0.1.0]

### Added

- The OpenCode Go key pool (`apo.opencode-go-account-manager.pool`): one seeded configuration thing in Pi with any
  number of keys. Each key's value lives in Pi's vault (Secrets); the state keeps its label, id and last-four hint.
- The check every ten minutes (and after adding or removing a key): reads each key's usage from
  `https://opencode.ai/zen/go/v1/usage`, saves it, and rotates Pi's OpenCode Go model provider to the key with the most
  remaining quota when the active key is at or below the threshold (15% default) or another key beats it by 10 points.
- The quota pill in the window's title bar, beside the account: remaining quota in the 5-hour, weekly and monthly
  windows, a progress bar, warning and negative states, and a press opening the pool's Settings.
- The pool's Settings part: keys with their quota, add and remove, the threshold picker, Check now and Rotate to best.
