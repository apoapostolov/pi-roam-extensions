# Session Highlight

Highlight sessions in the coding sidebar of Pi Roam: right-click a session's name (or its ⋯ menu), pick a color from a theme and a Phosphor icon before the name, choose Bold, Pill or Chip looks, and let auto rules assign a saved look to sessions by keywords in their names. The plugin is `apo.session-highlight`; every highlight is a personal preference of the signed-in person, synced across their browsers.

## Screenshots

![The Session Highlight dialog over the coding app: a preview of Fix login in blue with a star icon, the Office theme's ten colors with New color and No color, the icon search set to star with the matching Phosphor glyphs, the Bold and look switches, an auto-rule field and Done](docs/screenshot-dialog.png)

![The Session Highlight section of Your settings: twenty theme cards of ten colors each with Office picked, and the Auto rules list with its New rule form](docs/screenshot-themes.png)

![The coding sidebar with Fix login highlighted in blue, bold, with a star icon before the name](docs/screenshot-sidebar.png)

## Install

- **Git source**: in Pi Roam, open **Plugins → Add plugin**, enter `git:github.com/apoapostolov/pi-roam-extensions`, click **Look up**, confirm **Session Highlight** (`apo.session-highlight`), then apply.
- **npm**: `pi-roam plugin install npm:@apoapostolov/pi-roam-session-highlight`.
- **Local development**: add the absolute path of `packages/session-highlight` as a local folder source.

Requires Pi Roam 1.12 with `pi.coding`, `pi.preferences` and `pi.sessions`.

## What you can do

- **Highlight… on a session's row menu**: right-click a session in the coding sidebar (or use its ⋯) and choose **Highlight…**. The dialog opens with a live preview of how the row will look.
- **Color**: pick a template from the dropdown beside **Color** — 20 themes of 10 colors each — then choose one of the 10 theme colors, **New color** for a custom color, or **No color**. The dialog shows 12 circles on two rows: the theme's 10 colors, then **New color** and **No color**. Colors are adapted for light and dark page schemes.
- **Icon**: choose from the searchable Phosphor Icons catalog (1,512 regular icons, MIT) or **No icon**. The icon is drawn as an SVG mask in the session name color and bleeds into the gutter left of the name so names stay aligned. The picker shows 120 icons at first and lazy-loads more as the grid scrolls; search by name.
- **Look switches** in aligned rows of thirds, each switch centered in the same slot so switches never drift with label width: **Bold**, **Pill** and **Chip** on the first row; **Icon Inside** (first), **Underline** and **Glow** on the second; **Frame**, **Beam** and **Dot** on the third. **Bold** makes the name bold while the session is not the one open (the selected session keeps the app's own style). **Pill** draws a same-color rounded border around the name; **Chip** fills the name as a solid chip in the selected color with black or white text by contrast and small rounded corners. Pill and chip carry 0.7em side padding in the label box itself, so the title shifts right and the border or fill never clips the label.
- **Icon Inside**: first switch on the second row; available for bordered shapes (**Pill**, a colored **Chip** and **Frame**) and disabled otherwise. It moves the Phosphor icon from the gutter into the label, inheriting the label’s contrast color. Turning off every bordered shape clears it.
- **Underline**, **Glow**, **Frame**, **Beam** and **Dot**: **Underline** draws a clean colored underline beneath the name; **Glow** is a real shaped bloom through layered drop-shadows around the label and icon (inside a pill or chip it lights the text and inner icon with a contained text-shadow instead, so the box never grows or overflows); **Frame** outlines the whole session row with a 1px inset line; **Beam** lays a soft radial wash from the left edge of the row; **Dot** puts a small colored bead with a soft ring before the name. They combine with each other and with the box looks.
- **Pinned sessions**: pinned rows get the indent and padding of a session inside a parent folder, so their icons, pills and chips line up with nested session rows.
- **Auto rules**: save the current color, icon and Bold/Pill/Chip flags as a template matched by keywords in the session name. A session gets the first rule whose every keyword appears in its name (ignoring case), unless the session has its own highlight. The dialog shows the matching rule and offers **Use rule** when a manual highlight overrides it; **Clear highlight** clears the session's look.
- **Settings**: **Me → Preferences** has a **Highlight theme** row under **Appearance** and a **Session Highlight** section under **Your preferences**. The section lists all 20 themes with their 10 colors (picking one sets the dialog's default palette) and edits or deletes auto rules: keywords, theme color, icon and Bold/Pill/Chip.

## Storage, access and privacy

All persistent data is stored by Pi Roam's `pi.preferences` plugin as the signed-in person's own preferences, synced across their browsers; the plugin writes no files, runs no programs and fetches nothing.

- `apo.session-highlight.theme`: the chosen default theme's id (Office by default).
- `apo.session-highlight.rules`: version 5 auto rules, each `{ id, keywords, color, glyph, bold, pill, chip, underline, glow, iconInside, frame, beam, dot }` (`glyph` is a Phosphor icon id or `null`).
- `apo.session-highlight.sessions`: version 5 manual highlights by session workspace id, each `{ color, glyph, bold, pill, chip, underline, glow, iconInside, frame, beam, dot }`.

Older preferences migrate automatically: version 1 Unicode glyphs become Phosphor icon ids, version 2 gains pill/chip off, version 3 gains underline, glow and iconInside off, version 4 gains frame and beam off, and versions before 5 gain dot off. The sidebar styling is one constructed stylesheet adopted by the page while the plugin is on, keyed by each row's stable `data-coding-row` attribute; sessions without a look get no rule.

## Compatibility

Pi Roam peer range `^1.12.0`; developed and tested against 1.12.0. The plugin uses the coding app's `CodingRailActions` registry for the row menu item, `pageHold` for the page-lifetime styles and dialog, and `preferenceSection` / `preferenceView` for the settings in the person's settings modal.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm run test:page` runs the component tests in a real browser: it needs Chrome or Chromium (`CHROMIUM_BIN` names one it doesn't find by itself).

## Credits

Icons are from [Phosphor Icons](https://phosphoricons.com) (`@phosphor-icons/core` 2.1.1, MIT).
