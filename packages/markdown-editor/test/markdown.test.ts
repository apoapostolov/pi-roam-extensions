// The toolbar's transformations of the source (`markdown.ts`), pure: each control on an empty selection, a
// selection, lines, and its own toggle; the selection it leaves (the typed text and where the caret goes) asserted
// whole.

import assert from "node:assert/strict";
import { it } from "node:test";
import { act, type Source } from "../markdown.ts";

/** `act` over `source`. */
const on = (action: Parameters<typeof act>[0], source: Source) => act(action, source);

/** The selection's slice of the result. */
const picked = (result: Source): string => result.text.slice(result.start, result.end);

it("sets a heading level on the line, takes it off again, and replaces another level", () => {
	assert.deepEqual(on("heading1", { text: "Title", start: 0, end: 0 }), { text: "# Title", start: 0, end: 7 });
	assert.deepEqual(on("heading1", { text: "# Title", start: 0, end: 7 }), { text: "Title", start: 0, end: 5 });
	assert.deepEqual(on("heading2", { text: "# Title", start: 0, end: 5 }), { text: "## Title", start: 0, end: 8 });
	assert.deepEqual(on("heading3", { text: "## Title", start: 0, end: 8 }), { text: "### Title", start: 0, end: 9 });
});

it("sets a heading on every selected line, leaving blank lines alone", () => {
	const result = on("heading2", { text: "one\n\ntwo", start: 0, end: 8 });
	assert.equal(result.text, "## one\n\n## two");
	assert.deepEqual([result.start, result.end], [0, result.text.length]);
});

it("wraps and unwraps bold, with a placeholder for an empty selection", () => {
	assert.deepEqual(on("bold", { text: "", start: 0, end: 0 }), { text: "**bold**", start: 2, end: 6 });
	const wrapped = on("bold", { text: "say hi now", start: 4, end: 6 });
	assert.deepEqual(wrapped, { text: "say **hi** now", start: 6, end: 8 });
	// Pressed again with the words selected inside the marks: taken off.
	assert.deepEqual(on("bold", wrapped), { text: "say hi now", start: 4, end: 6 });
	// Selected with the marks: taken off too.
	assert.deepEqual(on("bold", { text: "**bold**", start: 0, end: 8 }), { text: "bold", start: 0, end: 4 });
});

it("wraps italic, strikethrough and inline code, and an italic leaves a bold's marks whole", () => {
	assert.deepEqual(on("italic", { text: "", start: 0, end: 0 }), { text: "*italic*", start: 1, end: 7 });
	assert.deepEqual(on("strikethrough", { text: "old", start: 0, end: 3 }), { text: "~~old~~", start: 2, end: 5 });
	assert.deepEqual(on("code", { text: "call now", start: 5, end: 8 }), { text: "call `now`", start: 6, end: 9 });
	// Inside bold: italic adds its star rather than taking half of the bold's.
	const both = on("italic", { text: "**word**", start: 2, end: 6 });
	assert.deepEqual(both, { text: "***word***", start: 3, end: 7 });
});

it("fences a code block on lines of its own, selecting the code", () => {
	assert.deepEqual(on("codeBlock", { text: "", start: 0, end: 0 }), {
		text: "```\ncode\n```",
		start: 4,
		end: 8,
	});
	const line = on("codeBlock", { text: "let x = 1", start: 0, end: 9 });
	assert.equal(line.text, "```\nlet x = 1\n```");
	assert.equal(picked(line), "let x = 1");
	const mid = on("codeBlock", { text: "text here", start: 5, end: 9 });
	assert.equal(mid.text, "text \n```\nhere\n```");
	assert.equal(picked(mid), "here");
});

it("quotes and lists selected lines, numbering them, and takes the mark off when all carry it", () => {
	const quoted = on("quote", { text: "a\nb", start: 0, end: 3 });
	assert.equal(quoted.text, "> a\n> b");
	assert.equal(on("quote", quoted).text, "a\nb");
	const bullets = on("bullets", { text: "one\ntwo", start: 0, end: 7 });
	assert.equal(bullets.text, "- one\n- two");
	assert.equal(on("bullets", bullets).text, "one\ntwo");
	assert.equal(on("numbers", { text: "one\ntwo\nthree", start: 0, end: 13 }).text, "1. one\n2. two\n3. three");
	const tasks = on("tasks", { text: "one\ntwo", start: 0, end: 7 });
	assert.equal(tasks.text, "- [ ] one\n- [ ] two");
	assert.equal(on("tasks", tasks).text, "one\ntwo");
});

it("replaces another list's mark with the one pressed, a task's bullet included", () => {
	assert.equal(on("bullets", { text: "1. one\n2. two", start: 0, end: 13 }).text, "- one\n- two");
	assert.equal(on("tasks", { text: "- one\n- two", start: 0, end: 11 }).text, "- [ ] one\n- [ ] two");
	assert.equal(on("bullets", { text: "- [ ] one\n- [ ] two", start: 0, end: 19 }).text, "- one\n- two");
	// A checked task comes off with the rest.
	assert.equal(on("tasks", { text: "- [x] one\n- [ ] two", start: 0, end: 19 }).text, "one\ntwo");
	// One line of a list alone: its own mark replaced, the rest of the text untouched.
	assert.equal(on("numbers", { text: "- one\ntwo", start: 0, end: 3 }).text, "1. one\ntwo");
});

it("links and images: a placeholder for an empty selection, the address selected after words", () => {
	const link = on("link", { text: "see ", start: 4, end: 4 });
	assert.deepEqual(link, { text: "see [link](url)", start: 5, end: 9 });
	const linked = on("link", { text: "read docs", start: 5, end: 9 });
	assert.equal(linked.text, "read [docs](url)");
	assert.equal(picked(linked), "url");
	const image = on("image", { text: "", start: 0, end: 0 });
	assert.equal(image.text, "![alt](url)");
	assert.equal(picked(image), "alt");
});

it("writes a table with its first column title selected, and a rule on lines of its own", () => {
	const table = on("table", { text: "", start: 0, end: 0 });
	assert.equal(table.text, "| Column | Column |\n| --- | --- |\n| Cell | Cell |\n");
	assert.equal(picked(table), "Column");
	assert.equal(
		on("table", { text: "before", start: 6, end: 6 }).text,
		"before\n| Column | Column |\n| --- | --- |\n| Cell | Cell |\n",
	);
	assert.deepEqual(on("rule", { text: "", start: 0, end: 0 }), { text: "---\n", start: 4, end: 4 });
	assert.deepEqual(on("rule", { text: "para\n", start: 5, end: 5 }), { text: "para\n\n---\n", start: 10, end: 10 });
	assert.deepEqual(on("rule", { text: "a", start: 1, end: 1 }), { text: "a\n\n---\n", start: 7, end: 7 });
	assert.deepEqual(on("rule", { text: "b", start: 0, end: 0 }), { text: "---\n\nb", start: 4, end: 4 });
});

it("clamps a selection outside the text to its end", () => {
	const result = on("bold", { text: "hi", start: 99, end: 99 });
	assert.deepEqual(result, { text: "hi**bold**", start: 4, end: 8 });
});
