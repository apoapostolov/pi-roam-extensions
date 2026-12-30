// What the prose keeps and what it masks: code fences, inline code, frontmatter, tables, headings, blockquotes, URLs
// and paths are blanked before a rule counts, and a Markdown link keeps its label.

import assert from "node:assert/strict";
import { it } from "node:test";
import { blank, prose, protectedSpans } from "../sanitize.ts";

it("blanks every character but the newline", () => {
	assert.equal(blank("ab\ncd"), "  \n  ");
});

it("masks fenced code and inline code", () => {
	const text = "```sh\nnpm run delve\n```\n\nUse `delve` sparingly.\n\nWe delve here.";
	const out = prose(text);
	assert.ok(!out.includes("npm run delve"), "the fence is masked");
	assert.ok(!out.includes("`delve`"), "the inline span is masked");
	assert.ok(out.includes("We delve here."), "the prose stays");
	const groups = protectedSpans(text);
	assert.equal(groups.fenced_code.length, 1);
	assert.deepEqual(groups.inline_code, ["`delve`"]);
});

it("cuts a Markdown link to its label and drops its destination", () => {
	const out = prose("See [the guide](https://example.com/page?utm_source=chatgpt) for details.");
	assert.equal(out, "See the guide for details.");
});

it("masks frontmatter, tables, headings and blockquotes", () => {
	const text =
		"---\ntitle: delve\n---\n\n# Delve In\n\n> a quote that delves\n\n| Field | Meaning |\n| --- | --- |\n| a | delve |\n\nBody text.";
	const out = prose(text);
	assert.ok(!out.includes("title: delve"), "frontmatter masked");
	assert.ok(!out.includes("Delve In"), "heading masked");
	assert.ok(!out.includes("a quote"), "blockquote masked");
	assert.ok(!out.includes("| a |"), "table masked");
	assert.ok(out.includes("Body text."), "the prose stays");

	const kept = prose(text, { keepHeadings: true, keepTables: true });
	assert.ok(kept.includes("Delve In"), "keepHeadings keeps the heading line");
	assert.ok(kept.includes("| a |"), "keepTables keeps the table row");
});

it("keeps the headings, as the title-case check reads them, and still masks code", () => {
	const out = prose("# Title Case `code` Heading\n\nBody with `code`.", { keepHeadings: true });
	assert.ok(out.includes("# Title Case"), "the heading line stays");
	assert.ok(!out.includes("`code`"), "the inline span is masked, in the heading too");
	assert.ok(out.includes("Body with"), "the prose stays, as it is what the rest of the scan reads");
});

it("keeps URLs only when asked, and never a path's text", () => {
	const text = "Visit https://example.com/x?utm_source=chatgpt or read ./docs/guide.md now.";
	assert.ok(!prose(text).includes("example.com"));
	assert.ok(prose(text, { keepUrls: true }).includes("utm_source=chatgpt"));
	assert.ok(!prose(text).includes("docs/guide.md"), "paths are masked as prose");
	assert.ok(protectedSpans(text).paths.includes("./docs/guide.md"), "the path is collected as a path");
});

it("collects the quotation spans of the prose", () => {
	const text = 'She said "delve into the tapestry" and left.\n\nThe end.';
	assert.deepEqual(protectedSpans(text).quotes, ['"delve into the tapestry"']);
});
