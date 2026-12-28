# Changelog

## [1.0.0]

- First release: the Markdown Editor extension (plugin `apo.markdown-editor`, package
  `@apoapostolov/pi-roam-markdown-editor`).
- A Markdown document kind (`apo.markdown-editor.document`) with one view: a header naming the document and a
  View/Edit switch; view mode renders the Markdown with Elanor's prose; edit mode adds a toolbar with every Markdown
  control (heading levels 1–3, bold, italic, strikethrough, inline code, quote, bulleted, numbered and task lists,
  code block, link, image, table, horizontal rule), each acting on the selection and leaving it where the action left
  it.
- Autosave: drafts are saved 300 ms after typing stops, one call at a time; View flushes and waits; a refused save
  says why under the toolbar and keeps the draft.
- The edit/view mode is kept per document in the browser (a stored page slot), and a Markdown document is recommended
  in a project's and a session's "+ New".
