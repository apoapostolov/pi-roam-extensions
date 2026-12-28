// The Markdown editor's document kind (`apo.markdown-editor.document`): one Markdown text, read rendered with a
// header and a View/Edit switch, and edited in its source under a toolbar of Markdown controls (editor.tsx). Its
// Markdown is a value of each document, stored by the base, versioned and retired with the document. Data only:
// every facet imports it.

import { editor, type IdOf, method, nul, obj, opt, participant, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { markdownEditorPlugin } from "./plugin.ts";

/**
 * The largest document, in UTF-16 code units (2 MiB): far above what a person writes, and a stop for a pasted file
 * before it fills the store. The schema refuses a larger save (`write`, a make's first text) before anything is
 * written.
 */
export const DOCUMENT_MAX = 2 * 1024 * 1024;

/** A document's Markdown, empty allowed (a new document). */
export const DocumentMarkdown = str({ max: DOCUMENT_MAX });

/** A document's one view (`apo.markdown-editor.document`). */
export const DocumentView = markdownEditorPlugin.view("document");

/** A Markdown document: its Markdown source, which Write replaces whole. */
export const DocumentKind = markdownEditorPlugin.thing("document", {
	version: 1,
	make: { atLeast: editor },
	state: { markdown: DocumentMarkdown },
	methods: {
		/** Replaces the whole Markdown source. */
		writeText: method(obj({ markdown: DocumentMarkdown }), nul()),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["markdown"], atLeast: viewer },
		write: { label: messages.message("tickWrite"), gives: ["read", "writeText"], atLeast: participant },
	},
	/** The first text (empty when left out). */
	input: obj({ markdown: opt(DocumentMarkdown) }),
});

/** A document's id: a thing of `DocumentKind`. */
export type DocumentId = IdOf<typeof DocumentKind>;
