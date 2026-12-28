# How the pool reads quota and picks a key

The pool asks OpenCode Go for each key's usage, measures what is left, and moves Pi's OpenCode Go model provider to the
key with the most remaining quota when the active key should give way.

## Reading a key's usage

`GET https://opencode.ai/zen/go/v1/usage` with `Authorization: Bearer <key>` answers:

```json
{
  "usage": {
    "rolling": { "status": "ok", "percent": 4, "resetsAt": "2026-12-27T17:26:23.000Z" },
    "weekly": { "status": "ok", "percent": 33, "resetsAt": "2026-12-28T00:00:00.000Z" },
    "monthly": { "status": "ok", "percent": 68, "resetsAt": "2027-01-13T14:38:16.000Z" }
  }
}
```

`percent` is percent **used** (0–100). The pool reads `rolling` (5 hours), `weekly` and `monthly`; a window whose status
is not `ok` (for example `rate-limited`) counts as nothing left. The parser also accepts `quota`/`data` wrappers and the
alternate window names (`rollingUsage`, `window_weekly`, …) and treats a missing window as untouched.

- **Remaining** of a window: `100 - percent`, or 0 when its status is not `ok`.
- **Headroom** of a key: the least remaining quota of its three windows. A key whose last check failed (or was never
  made) has no headroom and is never chosen.

## When the key changes

Every check — ten minutes by default, set to 2, 5, 10, 30 or 60 minutes in Settings, and right after a key is added
or removed — the pool reads every key and decides:

- **Keep the active key** while its headroom (its least remaining window) is above the **threshold** (15% by default,
  set in the pool's Settings). A switch is never made just because another key ranks higher: two keys cannot trade the
  provider back and forth every check, and a switch is not undone unless the key switched to would hit a quota that
  cancels progress (its headroom drops to the threshold or its usage is unknown).
- **Switch** when there is no active key in the pool, its usage is unknown, or its headroom is at or below the
  threshold. The key switched to is the first of the keys whose headroom is above the threshold in the candidate
  order below.
- With no key above the threshold, the active key keeps the pool going as long as it has any quota left; only an
  exhausted or unknown active key gives way to the best key that still has some.

### The candidate order

Among the keys above the threshold (or, for a forced rotation, among those that still have quota), the pool tries:

1. **Nearest renewal first** — the account whose quota renews soonest (days from now to its own next renewal day; a
   key with no renewal day comes last): spend the oldest account before its renewal resets it.
2. **Least remaining monthly quota** — the month drained before it is renewed.
3. **Most remaining weekly quota** — tie-break.
4. **Most remaining 5-hour quota** — last tie-break, far weaker than the weekly one.
5. A stable order by key id.

"Rotate to best" in Settings checks every key and applies the same order (above-threshold keys first, else any key
with quota left) whatever the active key's state.

## Rotating the model provider

A rotation signs Pi's OpenCode Go model provider living in Pi (`pi.providers.opencode-go`) in again with the chosen key:
the pool holds a finished API-key sign-in for the owner (`CredentialSignIns.hold`) and calls the provider's
`signInAgain`, in a root scope acting as the machine's owner (a model provider takes a new key from a person only). The
provider's stored credential is replaced in Pi's vault; nothing about the key value is written to the pool's state.

If there is no OpenCode Go model provider in Pi, or the provider refuses the key, the pool records why in `lastError`
and retries on the next check or rotation.

## The manual choice

Pressing the key glyph at the start of a row that is not in use once turns it the warning colour and waits; pressing
it again forces that key as the active key (the glyph becomes the positive "in use" one) and remembers the choice as
manual (`selectKey`), held for the time set in
Settings ("Manual choice for": 1, 3, 7, 14 or 30 days; 3 by default). While the hold lasts the key stays active
whatever the threshold and the candidate order say (`manualKeyOf`); a rotation Pi refuses is tried again on the next
check. When the hold runs out, or the chosen key is removed, the pool goes back to its rules and switches to the best
key by the candidate order. "Rotate to best" ends the hold too.

## Quota period, days left and pace

Each key can carry a **renewal day** (1–31; UTC midnight, clamped to a short month's last day). Its quota period runs
from that renewal to the **next renewal day among the pool's keys** — whichever key renews next — rather than a full
month, so the pool's capacity is spent down steadily: when the next key renews, it is that key's turn. A lone key (or
one whose renewal day every other key shares) runs a full month, its own renewal to its next. Once a key's period ends
it rests until its own next renewal (`keyCycle`).

The row's ratio bar is a run of strictly square segments, as many as fit the longest usage line in the list (so every
bar has one length), filled up to whole squares — rounded up — by the share of days left to the end of that period;
a resting key's squares show the days left in its own month. The squares draw in one after another when the Settings
open. The **pace** compares the key's monthly use
with the elapsed share of the period, with the same thresholds the Hermes TUI usage widgets use
(`computePaceWarning` in `tui-widgets`): `overPp = used% − elapsed%`; `!` at 5pp over (or projected 112%+, headroom
< 0.8x), `!!` at 12pp (or 135%+, headroom < 0.55x), `!!!` at 25pp (or 175%+, 90% used with a quarter of the time left);
in the first tenth of a period use alone decides (15% `!`, 25% `!!`, 40% `!!!`). `!` tints the bar and text with the
soft warning colour, `!!` and `!!!` with the negative colour. Resting keys and keys without a renewal day have no
pace.
