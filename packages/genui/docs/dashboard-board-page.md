# Dashboard and board page

Two ways a GenUI board outlives the reply it was drawn in.

## Board page (now)

`board_html(input)` renders a board as **one self-contained HTML document**: its title as an `<h1>`, every block
written through the text fallback (`boardMarkdown` in `blocks-text.ts`) and turned into small HTML (headings,
blockquotes, lists with check marks, pipe tables, rules, paragraphs), links cut to `http(s)` and `mailto`, every
piece of text escaped, a tiny built-in stylesheet with a dark-scheme variant, and a "Made with GenUI" footer.

The tool `apo__genui__tools__board_page` takes the same `{ blocks, title }` as `show` (parsed and validated by
`toShowInput`, so the same refusals and switches apply) and returns `{ html, text }`: the page and a one-line note
saying how many blocks it holds.

## Kept dashboard (the dashboard tool on the board store)

A dashboard is a **board saved as a Pi thing**:
- fields: `id`, `title`, `blocks` (canonical JSON), `version`, `live` (feeds refresh), `state` (what the person
  changed: draft, ticks, tabs), `created`, `updated`;
- placed in the workspace with `show`, re-shown or updated in place by its id (W4.2);
- the today page (W5.2) reads the saved boards marked live and draws them as sections;
- a board page is the same board rendered through `board_html`, shareable as a file.

## Why not sooner

Saving a dashboard needs the board store (W4.1) so a board has an identity, versions and a place in the workspace;
the store also unblocks `include` (a board placed by id).

## Today

`dashboard({ today: true, place?, symbols?, range? })` builds the Today page: a briefing section
(weather, stocks, waiting items, live boards, machine) from the live feeds and the assistant's items, followed
by an include of every live saved board, saved as one live dashboard (title Today) and answered with its page.
