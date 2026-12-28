## [1.1.1]

Follow-up release after 1.1.0: the prompt ideas chip and the Today page, plus the setting to turn the chip off.

### Prompt ideas chip
- The ideas chip floats inside the composer's upper right corner (5px in from the right edge, 8px from the top) instead
  of sitting in the row below the footer; its panel is portaled to the page body at the top z-order so no chip (the
  todo chip included) can overlap it, opens upward under the chip (never downward), stays on screen, closes on a click
  outside or Escape, and scrolls its lists so the save form stays visible.

### General settings
- New "Prompt ideas button" switch in the GenUI settings next to "Draw boards": on by default, off hides the ideas chip
  and its menu; read per workspace from the nearest GenUI tools thing (switches schema v7, tools kind v4).

### Today page
- dashboard({ today: true, place?, symbols?, range? }) builds the Today page: the briefing block over the live feeds
  and the assistant's waiting items, then an include of every live saved board, saved as one live dashboard and
  answered with its HTML page. Refresh by calling it again.

### Already in 1.1.0 (cut before these commits; included here)
- Hermes-genui 0.6 parity: 53 block kinds and 14 tools (each switchable by group or individually), GenUI settings page
  with Unsplash Access Key and optional Openverse OAuth credentials, board store with versions / live / state,
  show({ id }) updates in place, include, feeds with a stale-while-revalidate cache, phone layout under 560px,
  token-only polish.

