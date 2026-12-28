# Markdown Editor

A Markdown document with a header, a View/Edit switch and a toolbar of Markdown controls over its source. Read it
rendered with Elanor's Markdown (headings, lists, tables, links, code blocks, TeX formulas, diagrams; raw HTML shows as
text), and switch to Edit to write the Markdown itself: the toolbar holds every control from heading levels and bold to
tables and horizontal rules, each acting on the selected words or lines. Every change is saved as you type, with no
Save button.

> **Work in progress — not released.** Parked in the monorepo and off by default (`"default": "off"` in
> `plugin.json`): not tagged, not on npm. It is a document kind of its own until Pi Roam lets a plugin add a view to
> another plugin's kind or wrap the Markdown documents view — [earendil-works/pi#13805](https://github.com/earendil-works/pi/issues/13805).

## What it adds

- **Markdown document** (kind `apo.markdown-editor.document`): one Markdown text as a value of the document,
  versioned and retired with it. Made from "+ New" in a project or a session (recommended there, beside Pi Roam's own
  document), named by you, and shared through its place like any content kind. Read sees the text; Write replaces it.
- **The editor view** (`apo.markdown-editor.document`):
  - **A header** at the top: the document's name (live, so a rename shows as it is made) with the **View/Edit switch**
    at its end — **Edit** for a writer, **View** in the editor. Without Write the view only reads.
  - **View mode** renders the Markdown in a reading measure with Elanor's prose. An empty document says so.
  - **Edit mode** adds the **toolbar**: the heading levels (1–3), the text marks (bold, italic, strikethrough, inline
    code), the blocks (quote, bulleted list, numbered list, task list, code block) and the insertions (link, image,
    table, horizontal rule). Each control acts on the editor's selection: an empty selection takes a placeholder to type
    over (or a list or quote mark on the line), words are wrapped or unwrapped (pressing bold again takes the marks
    off), selected lines take or lose the mark, and lines are numbered in order. The selection stays where the action
    left it, so you keep typing.
  - **The mode is kept** per document in the browser: switching tabs or reloading finds the editor open where it was.
  - **Autosave**: typing queues the newest draft, a short pause (300 ms) sends it, one call at a time; **View** sends
    what is queued and waits for it before it shows the rendered document. A refused save says why under the toolbar
    and keeps your draft in the editor.

## What it does not do

- It does not edit Pi Roam's own Markdown documents (`pi.markdown-documents`): Pi Roam 1.12 has no extension point
  for a plugin to add a view to another plugin's kind or to replace a component in its document view (its `thingPage`
  views are not extensible and its view is not a component token), so this is a document kind of its own with its own
  view. Tracked in [earendil-works/pi#13805](https://github.com/earendil-works/pi/issues/13805).
- No agent tools and no comments: this plugin is the editor and its document.
- Two tabs editing the same document at once keep their own drafts; the last save wins.

## Install

Not on npm yet: it is work in progress. Install from a checkout of this repository:

```sh
git clone https://github.com/apoapostolov/pi-roam-extensions.git
pi-roam plugin install ./pi-roam-extensions/packages/markdown-editor
```

It starts **off** (`"default": "off"`): switch **Markdown Editor** on in the Plugins page. After updating the source,
run Apply on the Plugins page (or call `pi__control__plugins__apply({})`). Requires Pi Roam `^1.12.0` (1.12.0 or
newer).

## Disclosures

- Network: nothing of its own; the page and the server are Pi Roam's.
- Runs and downloads: nothing.
- Reads and stores: the documents you make (their Markdown, at most 2 MiB each), in Pi Roam's store, and your edit/view
  mode per document in the browser's page storage.
