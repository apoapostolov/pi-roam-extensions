## [1.1.3]

Fix: a preset no longer turns the ideas chip back on when someone had switched it off by hand.

### Presets keep ideas off by hand
- `presetKeptOff(current, preset)` in `presets.ts`: applying a preset keeps `ideas` in the switches off when
  `current` has it off and is not exactly the off preset (every other preset leaves ideas on, so ideas off there was
  a manual pick or Custom; the off preset's own ideas off is not manual and a preset after it turns ideas on again).
- Used by the server's `setPreset` (Settings preset picker and the command menu / /genui page's edits), by the
  command page's `makeIn` when the place only inherits the preset from above, and by the make form's preset rows.
- No schema or contract change. Covered by unit tests and the live harness test (ideas off survives a preset; the
  off preset does not count as manual).

## [1.1.2]

Presets replace tuning 68 switches by hand: pick a named preset, with one command in the command menu to set it for
this session or the project. Plus an `advancedCharts` switch and a much shorter guide for the model.

### Presets
- Five named presets over the switches — **off**, **minimal**, **standard**, **infographic**, **full** — with exact
  masks in `presets.ts`: off turns everything off; minimal keeps 11 basic blocks and the 4 core tools (show,
  find_photos, check_render_capability, block_guide); standard is 41 blocks (basics, data, explainers and the six
  interactive blocks) with show and the 6 tools; infographic is a sibling profile of 35 blocks (basics, data, the
  explainers including flow, layers, story, drawing) with the same 6 tools; full is all 53 blocks and the 12 tools
  except standin_photos. `ideas` is on everywhere except off; `advancedCharts` is on only in full;
  `standin_photos` is on in no preset (Custom can turn it on).
- There is no stored preset: the active preset is the one whose mask equals the thing's `disabled` switches, else
  **Custom** (the line says some switches were changed by hand).
- Settings: the preset picker sits at the top (the active preset on, a press writes the exact mask through the new
  `setPreset` method); the 65 switches stay folded under "Show all N switches" unless a switch was hand-tuned.
- New things start from **standard** (the seeded Pi thing and the make form); existing things keep their switches
  untouched (no silent migration). Making an override starts from the thing it overrides.
- Switches value version 8 (adds advancedCharts); genui tools kind version 6 (setPreset and inherit).

### advancedCharts
- New general switch `advancedCharts`, off in every preset except full; off refuses the 14 advanced chart kinds
  (combo, scatter, waterfall, histogram, range, gauge, bullet, funnel, pareto, radar, control, bubble, box, treemap)
  with a message naming the 7 common ones (line, bar, hbar, area, pie, donut, stacked), and the guide and
  `block_guide` say the same.

### Command menu: GenUI: Choose preset… and typed /genui
- A command in ⌘K (handled while a composer is mounted): its page lists the five presets with block and tool counts
  and the one in effect checked.
- **This session** writes an override at the session's place (made there from the picked mask when the session only
  inherits the project's), and **Use project setting** deletes that override through the new `inherit` method so the
  project's applies again. **Project** edits the project's own GenUI thing, or makes one there when the project only
  inherits Pi's seed (Pi's seed is never edited by the command).
- When the reader cannot change the preset at a place the choices are shown disabled with a note (or a read-only
  line naming where a project's preset comes from).
- **Typed /genui**: offered in the composer's / completion list (beside prompt templates and /compact), inserting '/genui '. On Enter, a message that is exactly '/genui' (optionally a preset and 'project' or 'session', in any order) is not sent: the composer part clears the field and opens the same preset page in the command menu, the named preset listed first in each group. Anything else is sent as typed.

### Leaner guide
- `genuiInstructions` no longer embeds the ~26 kB catalog: it lists the tools callable here, the names of the block
  kinds on here (with the advanced-charts note when off), and points to `block_guide({})` for the menu and
  `block_guide({ kind })` for a kind's fields and JSON example (both now offered while block_guide is on).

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

