# Migrating hermes-genui 0.6

The full port of `sagarmainkar/hermes-genui` 0.6.0 on top of the 1.0.0 board core. Each wave lands with its reader, its
drawing, its tests and its catalog entries; the looks pass comes last.

## Done

- **W0 — the shared envelope.** Every block reads `align` and `text_align` (left | center | right) and the board
  takes defaults for both (`show({ align, text_align })`); `icon` on list rows, timeline stops and figures (the 31
  hermes-genui icon names, drawn as inline SVG by `icon.tsx`); `info` / `info_title` on blocks and on list rows,
  timeline stops, checklist items, figures and photos — up to six blocks of the kinds that may sit in details, with
  no nesting; the ⓘ opens them under the block or item and Escape closes them (`test/extras.test.ts`,
  `test/extras.test.tsx`).

## Waves still open (see the session task list)

- **W1 — charts:** 14 more kinds (combo, scatter, waterfall, histogram, range, gauge, bullet, funnel, pareto, radar,
  control, bubble, box, treemap) and the extras (stepped, sortDesc, tone, second axis, `point_info`).
- **W2 — the 21 block kinds hermes-genui 0.6 adds:** calendar, calendar_add, person, streak, heatmap, flow, layers,
  tiles, cards, tasks, result, upnext, weather, simulate, include, widget, story (slides), notes, motion, drawing,
  video.
- **W3 — tools and capabilities:** text fallback (Markdown for every block), check_render_capability, block_guide,
  market_history, standin_photos, save_recipe + recipes, videos, dashboard + board_page, prompt ideas, the assistant
  tools.
- **W4 — living boards (0.4.0):** a board store as Pi things, state that survives reopens, update in place with
  versions, board links and `include`; the card restoring saved ticks/forms/sliders.
- **W5 — Today and dashboards (0.3.0):** live feeds with cache, the briefing block and a kept dashboard page.
- **W6 — phone:** narrow-screen layout, details opening in place, slides full screen, the board data contract.
- **W7 — polish and release:** catalog, switches, messages for every kind; the looks pass in dark and light; docs,
  examples, screenshots, CHANGELOG and 2.0.0.
