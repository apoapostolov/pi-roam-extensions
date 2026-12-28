# Changelog

## [0.1.0] — work in progress (not released)

Parked in the monorepo as work in progress, off by default (`"default": "off"` in `plugin.json`), not tagged and not
on npm. It is a document kind of its own until Pi Roam lets a plugin add a view to another plugin's kind or wrap the
Markdown documents view: [earendil-works/pi#13805](https://github.com/earendil-works/pi/issues/13805).

- A Markdown document kind (`apo.markdown-editor.document`) with one view: a header naming the document and a
  View/Edit switch; view mode renders the Markdown with Elanor's prose; edit mode adds a toolbar with every Markdown
  control (heading levels 1–3, bold, italic, strikethrough, inline code, quote, bulleted, numbered and task lists,
  code block, link, image, table, horizontal rule), each acting on the selection and leaving it where the action left
  it.
- Autosave: drafts are saved 300 ms after typing stops, one call at a time; View flushes and waits; a refused save
  says why under the toolbar and keeps the draft.
- The edit/view mode is kept per document in the browser (a stored page slot), and a Markdown document is recommended
  in a project's and a session's "+ New".
