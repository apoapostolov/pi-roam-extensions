# Phone layout (under 560px)

One breakpoint governs how a board reads on a phone: **`@media (max-width: 560px)`** at the end of
`genui.module.css`. It is the same board (no alternate renderer), with these rules:

- **One column everywhere.** `row`, `row[2]`, `row[3]`, `grid`, `columns`, `cardsGrid`, `.wgRow` and `.wgGrid` all
  become a single `minmax(0, 1fr)` column with `grid-auto-flow: row` (`!important` where an inline
  `grid-template-columns` sets the desktop count).
- **Tables scroll sideways inside their frame** (`.tableWrap` overflow-x, momentum scrolling) rather than squeezing
  columns to unreadable widths; **tab strips scroll** horizontally instead of wrapping tall.
- **Peeks open in place**, nearly the full width (`min(92vw, 320px)`).
- **Story Present covers the screen**: stage stretches, the slide loses its desktop min-height, titles drop one type
  step, the bar wraps; the deck still works by arrow keys, clicker, Play and Exit.
- Smaller padding on notes pages, slides, covers and the drawing/video/tile frames; magazine titles drop to the
  app-3 heading; motion SVGs and the donut shrink; briefing rows wrap (kind on top, line beneath, source last);
  the video footer wraps; buttons and links get a 32px minimum touch height.

What is *not* changed here: the block contract (every block validates the same), the state keys (ticks, fields,
sliders, tabs) and the CSP. A board on a phone keeps everything it shows on the desktop — it only stacks.
