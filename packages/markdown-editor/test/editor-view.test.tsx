// The Markdown editor's view in a page of a real browser on a real Pi (`componentPage`): the header names the
// document and its switch opens the editor; view mode renders the Markdown; in edit mode the toolbar holds every
// Markdown control, wraps the selected words and saves the source as it is typed; View renders what was saved; a
// Viewer reads it with no Edit; a refused save says why and stays in the editor. Needs Chrome or Chromium
// (`CHROMIUM_BIN` names one it doesn't find by itself).

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { DocumentKind, DocumentView } from "../contract.ts";

/** The header's document name. */
const name = (): string | null | undefined => document.querySelector("[data-markdown-editor-name]")?.textContent;

/** The Markdown source's textarea, in edit mode. */
const source = (): HTMLTextAreaElement | null => document.querySelector("[data-markdown-editor-source]");

/** The toolbar, in edit mode. */
const toolbar = (): Element | null => document.querySelector("[data-markdown-editor-toolbar]");

/** A toolbar control by its action. */
const tool = (action: string): Element | null => document.querySelector(`[data-markdown-editor-tool="${action}"]`);

/** What view mode renders. */
const rendered = (): string => document.querySelector("[data-markdown-editor-text]")?.textContent ?? "";

/** Every control of the toolbar, by its name, in the order they show. */
const CONTROLS = [
	"Heading 1",
	"Heading 2",
	"Heading 3",
	"Bold",
	"Italic",
	"Strikethrough",
	"Inline code",
	"Quote",
	"Bulleted list",
	"Numbered list",
	"Task list",
	"Code block",
	"Link",
	"Image",
	"Table",
	"Horizontal rule",
] as const;

it("shows the document rendered under its name, and Edit opens the toolbar of every Markdown control", async () => {
	const page = await componentPage({ as: "participant" });
	const doc = await page.make(DocumentKind, {
		name: "Plan",
		input: { markdown: "# Plan\n\nSome **bold** words.\n" },
	});
	page.show(doc, DocumentView);
	await waitFor(() => assert.equal(name(), "Plan"));
	await page.screen.findByRole("heading", { level: 1, name: "Plan" });
	await page.screen.findByText("bold");
	assert.ok(toolbar() === null, "no toolbar in view mode");
	await page.user.click(await page.screen.findByRole("button", { name: "Edit" }));
	await waitFor(() => assert.ok(toolbar() !== null, "the toolbar shows in edit mode"));
	assert.equal(source()?.value, "# Plan\n\nSome **bold** words.\n");
	const controls = [...document.querySelectorAll("[data-markdown-editor-tool]")].map((button) =>
		button.getAttribute("aria-label"),
	);
	assert.deepEqual(controls, [...CONTROLS], "every Markdown control, in order");
	await page.screen.findByRole("button", { name: "View" });
});

it("wraps the selected words, saves the source as it is typed, and View renders what was saved", async () => {
	const page = await componentPage({ as: "participant" });
	const doc = await page.make(DocumentKind, { name: "Notes", input: { markdown: "hello world\n" } });
	page.show(doc, DocumentView);
	await waitFor(() => assert.equal(name(), "Notes"));
	await page.user.click(await page.screen.findByRole("button", { name: "Edit" }));
	await waitFor(() => assert.ok(source() !== null, "the editor is open"));
	const box = source()!;
	// Select "world" and wrap it: the toolbar keeps the selection and leaves the words selected inside the marks.
	box.focus();
	box.setSelectionRange(6, 11);
	await page.user.click(tool("bold")!);
	await waitFor(() => assert.equal(source()?.value, "hello **world**\n"));
	assert.deepEqual([box.selectionStart, box.selectionEnd], [8, 13], "the words stay selected inside the marks");
	// Typing at the end is saved after the pause, with no Save pressed.
	box.setSelectionRange(box.value.length, box.value.length);
	await page.user.keyboard("More text");
	const typed = "hello **world**\nMore text";
	await waitFor(
		() =>
			assert.ok(
				page.calls.log.some(
					(call) => call.method === "writeText" && (call.args[0] as { markdown?: string }).markdown === typed,
				),
				"the draft was saved",
			),
		{ timeout: 5000 },
	);
	// View saves anything left and renders the Markdown.
	await page.user.click(await page.screen.findByRole("button", { name: "View" }));
	await waitFor(() => assert.ok(toolbar() === null, "the editor closed"));
	await page.screen.findByText("world");
	assert.match(rendered(), /More text/);
	assert.ok(!rendered().includes("**"), "the marks are rendered, not shown");
});

it("lets a Viewer read the document, with no Edit switch", async () => {
	const page = await componentPage({ as: "viewer" });
	const doc = await page.make(DocumentKind, {
		name: "Shared",
		input: { markdown: "# Shared\n\nRead **only**.\n" },
	});
	page.show(doc, DocumentView);
	await waitFor(() => assert.equal(name(), "Shared"));
	await page.screen.findByRole("heading", { level: 1, name: "Shared" });
	await page.screen.findByText("only");
	await page.loaded();
	assert.ok(page.screen.queryByRole("button", { name: "Edit" }) === null, "no Edit without Write");
});

it("says why a save was refused, keeping the draft in the editor until it saves", async () => {
	const page = await componentPage({ as: "participant" });
	const doc = await page.make(DocumentKind, { name: "Draft" });
	page.show(doc, DocumentView);
	await page.screen.findByText("This document is empty.");
	await page.screen.findByText("Choose Edit to write it.");
	await page.user.click(await page.screen.findByRole("button", { name: "Edit" }));
	await waitFor(() => assert.ok(source() !== null, "the editor is open"));
	page.calls.refuse(DocumentKind, "writeText", new Error("The document is too big."));
	const box = source()!;
	box.focus();
	await page.user.keyboard("hello");
	await waitFor(
		() =>
			assert.match(
				document.querySelector("[data-error-line]")?.textContent ?? "",
				/The document is too big\./,
				"the refusal's words",
			),
		{ timeout: 5000 },
	);
	assert.equal(source()?.value, "hello", "the draft stays");
	assert.ok(toolbar() !== null, "still in the editor");
	// View tries the save again, and the kept draft renders.
	await page.user.click(await page.screen.findByRole("button", { name: "View" }));
	await waitFor(() => assert.ok(toolbar() === null, "the editor closed"));
	await page.screen.findByText("hello");
});
