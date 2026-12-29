## [1.1.0]

### Added

- **Icon Inside** switch (first on the second row): moves the glyph inside Pill, a colored Chip and Frame; disabled for other styles and cleared when none of those bordered shapes is on.
- **Underline** look: a clean 2px colored underline under the name.
- **Glow** look: a real shaped bloom through layered `filter: drop-shadow()` on the label and icon — never a clipped text-shadow box. Inside a pill or chip it becomes a contained text-shadow plus inner-glyph glow, so the box keeps its size and never overflows (the Glow + Chip combination is fixed and covered by tests).
- **Frame** look: a 1px inset outline around the whole session row, targeted structurally with `:has(> [data-coding-row])` so it shows in the live rail.
- **Beam** look: a soft 32% radial wash of the highlight color from the left edge of the row.
- **Dot** look: a small colored bead with a soft ring before the name (inside a boxed label too) — the last new mode.
- Look switches now sit in aligned rows of thirds: Bold/Pill/Chip, Icon Inside/Underline/Glow and Frame/Beam/Dot. Every cell reserves the same label track so column switches stay vertically aligned across rows regardless of label length.

### Changed

- Preference rules and sessions move to **version 5**; migration adds `underline`, `glow`, `iconInside`, `frame`, `beam` (v4) and `dot` (v5) off for older data, keeping every existing flag.
- Color circles get inner left and right padding in the dialog and rule editor so they breathe away from the edges.

## [1.0.0]

### Added

- **Session Highlight plugin** (`apo.session-highlight`): right-click a session's name in the coding sidebar (or use its ⋯ menu) and choose **Highlight…** for a dialog with a live preview of the row.
- **Colors from a theme**: the dialog has a template dropdown of 20 themes (each 10 colors, including Office, Office Classic, Blue Warm, Blue, Blue Green, Green, Green Yellow, Orange Warm, Red, Red Warm, Purple, Grayscale, Trello, GitHub, Linear, Jira, Tailwind, Material, Nord and Dracula) and 12 circles on two rows: the theme's 10 colors, **New color** (custom color picker) and **No color**. Colors are adapted for light and dark page schemes. Pick a default theme under **Me → Preferences → Appearance → Highlight theme**; the **Session Highlight** section lists all 20 themes with their colors.
- **Icon before the name** (Phosphor Icons, MIT): 1,512 regular icons in a searchable grid that shows 120 at first and lazy-loads 240 more as it scrolls, plus **No icon**. The icon is a CSS SVG mask in the name color, bleeding into the gutter left of the name so session names stay aligned. Preferences rules and sessions are version 3; version 1 Unicode glyphs migrate to Phosphor icon ids (`★` → `star`, `✓` → `check`, `⚡` → `lightning`, unknown glyphs clear) and version 2 styles gain `pill: false` and `chip: false`.
- **Bold / Pill / Chip**: three switches in one row, each a third of the width with the switch centered after its label. **Bold** makes the name bold while the session is not selected (the selected session keeps the app's style); **Pill** draws a same-color rounded border with 0.7em side padding and 0.08em block padding; **Chip** fills the name in the selected color with black or white contrast text (WCAG luminance), 0.7em side padding and small rounded corners. The label box itself extends for pill and chip so the title shifts right and nothing is clipped.
- **Pinned sessions** get the indent of a session inside a parent folder (rail depth 1), so their padding and highlighted labels line up with nested sessions.
- **Auto rules (saved templates)**: save the current color, icon, Bold/Pill/Chip as a rule matched by keywords in the session name (every keyword must appear, ignoring case; the first matching rule wins); manage and delete rules in the Session Highlight settings; **Use rule** and **Clear highlight** in the dialog.
- **Personal preferences** in Pi Roam's own `pi.preferences`: `apo.session-highlight.theme`, `.rules` and `.sessions`.
