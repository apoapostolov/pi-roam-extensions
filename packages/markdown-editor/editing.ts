// Whether a person has a document open in its editor, per document: a stored page slot, so a switch of tabs or a
// reload finds the editor open where it was. The text itself is the document's Markdown on the server: nothing of it
// is kept here.

import { bool } from "@earendil-works/pi-roam/v1";
import { markdownEditorWeb } from "./web-plugin.ts";

/** Each document's mode, by the document's id: `true` while it is open in the editor. */
export const DocumentEditing = markdownEditorWeb.pageSlot<boolean>("editing", {
	initial: false,
	stored: { version: 1, schema: bool() },
});
