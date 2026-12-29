# Caretaker

Small polishes for Pi Roam: it cleans up archived sessions that have grown old, and it gives the sessions without a
project a **Sessions** heading and a project's indentation in the sidebar.

## Screenshots

![Caretaker's Settings page in Global Settings: the Automatically Clean Archived Threads switch off, the archive age at 30 days, and the Enter and Option+Enter role dropdown](docs/screenshot-settings.png)

![The coding sidebar with a Sessions heading, a glyph and a + at its end, and three sessions without a project indented under it above Archive](docs/screenshot-sessions.png)

## What it does

### Automatically Clean Archived Threads

A switch in Global Settings deletes archived sessions older than a chosen number of days. It is **off by default**. The
age is a dropdown of 3, 7, 14, 30, 60 and 90 days, **30 days** until another is picked.

The setting is the plugin's seeded configuration thing (`apo.caretaker.settings`) in Pi, so it shows in **Global
Settings → Things → Caretaker** like any other plugin's settings; Edit turns the switch and changes the age and the send
keys, a reader sees them without an edit control.

While the switch is on and Pi's page is open, the page reads Pi's archive list, takes the archived **sessions** whose
archive is at least the chosen age old, and removes them through the live workspace above each (its parent's Move, as
the rail's Delete of an archived row does), as the person the page is signed in as. Only the main archived sessions
are deleted: archived projects and the sessions inside them are left alone. A deleted session cannot be restored.

The archive list is a remote Pi Roam serves to a person only (server code has no list of archived rows, only whether a
given workspace is archived), so the cleanup checks when the page mounts and once an hour after; it does not run while
no page is open, and a person without Move where an archived session lives cannot remove it.

### Enter and Option+Enter

A dropdown on the same settings thing reverts the roles of the composer's two send keys. Pi Roam's own has **Enter**
steer a working agent (the message reaches it at its next step) and **Option+Enter** — Alt+Enter on other keyboards —
queue the message until the run ends. Picked **swapped**, Enter queues and Option+Enter steers.

The choice is applied to the signed-in person's keys, the same `pi.commands.keys` preference the keys editor writes:
while swapped, the composer's Send is on `alt+enter` and Queue on `enter`; back to the default, those entries are taken
out again. Any other key the person changed (on these two commands or others) stays as it is. Cmd/Ctrl+Enter (chat
mode's other way) is unchanged. The swap takes effect at the next press; the keys editor shows the person's Send and
Queue keys as Yours while it applies.

The **Send menu** over the send button (a right click, or a long press on a touch screen) shows Pi Roam's own key
hints next to Steer and Queue. Pi Roam writes those hints as fixed words, so while the option is swapped Caretaker
crosses them with the keys: Steer on Option/Alt+Enter and Queue on Enter, and Pi Roam's own hints come back with the
default (the Send to Pi / Send to people hint is never changed). Pi Roam 1.12 draws no key hint on the send button
itself; its keys are shown in that menu.

Turning the plugin off while the option is swapped leaves the person's keys as they are (the keys editor shows Send
and Queue as Yours); picking the default first puts Pi Roam's own keys back.

### The Sessions heading in the sidebar

The coding app's sidebar draws the sessions without a project directly in its tree, at the tree's root, with no
heading of their own and no indentation. Caretaker adds a **Sessions** heading above them, styled as the rail's other
group labels ("Pinned", "Global") with a glyph in the rail's lead column, and indents those rows one level, exactly
as the sessions inside a project are indented. The heading shows only while a session at its root is really drawn in
the sidebar: no heading when there are none, none while the level loads, none for sessions that the Pinned section
lists instead, and none for rows another plugin hides in the tree (Project Orchestrator hides the sessions it lists as
projects there).

- **Click the heading** to fold its sessions closed and click it again to reveal them; the fold is kept per person on
this device (the heading carries no fold chevron, as the rail's other headings have none).
- **The + at the heading's end** opens the rail's own add sheet at the rail's root (the "+ New" section's New Thing…
sheet), to make a new session, document or other thing without a project: a session picked there opens the start
screen, a document its make form. It shows only while the reader may make something at the root.

The sidebar offers a plugin no hook into its tree, so the heading is a rail section just above Places, and the
indentation and the fold are adopted style rules over the tree's own rows (the page's content policy takes no style
element).

## What it runs, downloads and connects to

Nothing: no programs, no downloads, no network connections and no secrets. Its only data is the one settings thing in
Pi, which lives in Pi Roam's own things store.

## Install

```sh
pi-roam plugin install npm:@apoapostolov/pi-roam-caretaker
```

From this repository, add the repository as a plugin source and run Apply. Requires Pi Roam 1.12 or newer.
