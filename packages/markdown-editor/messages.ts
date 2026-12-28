// The Markdown editor's texts people read: its ticks' labels, its kind's and view's titles, the switch and the
// toolbar's controls.

import { markdownEditorPlugin } from "./plugin.ts";

export const messages = markdownEditorPlugin.messages({
	en: {
		kindTitle: "Markdown document",
		viewTitle: "Editor",
		tickRead: "Read",
		tickWrite: "Write",
		edit: "Edit",
		viewMode: "View",
		source: "Markdown source",
		placeholder: "Write Markdown…",
		empty: "This document is empty.",
		emptyWrite: "Choose Edit to write it.",
		toolbar: "Markdown formatting",
		groupHeadings: "Headings",
		groupText: "Text",
		groupBlocks: "Blocks",
		groupInsert: "Insert",
		heading1: "Heading 1",
		heading2: "Heading 2",
		heading3: "Heading 3",
		bold: "Bold",
		italic: "Italic",
		strikethrough: "Strikethrough",
		code: "Inline code",
		codeBlock: "Code block",
		quote: "Quote",
		bullets: "Bulleted list",
		numbers: "Numbered list",
		tasks: "Task list",
		link: "Link",
		image: "Image",
		table: "Table",
		rule: "Horizontal rule",
	},
});
