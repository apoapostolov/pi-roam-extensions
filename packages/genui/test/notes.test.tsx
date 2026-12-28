import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { paragraphsOf, readBoard, withMarks, withoutNumbers } from "../blocks.ts";
import { Board, type BoardProps } from "../board.tsx";
import type { GenuiInput } from "../contract.ts";

const NOTES = {
	type: "notes",
	title: "How pumps work",
	by: "A field note",
	look: "book",
	intro: "Short intro &ldquo;here&rdquo;",
	sections: [
		{
			title: "1. Two pumps",
			text: "A pump moves fluid.\n\nTwo kinds do the work.",
			rule: "Pressure flows from high to low.",
		},
		{
			title: "2. One trip",
			text: "The valve opens on the first stroke.",
			figures: [{ type: "callout", text: "Figure note" }],
		},
	],
};

it("notes helpers: marks, numbering, paragraphs", () => {
	assert.equal(withMarks("\u201cQuoted\u201d &amp; more"), "\u201cQuoted\u201d & more");
	assert.equal(withMarks("&unknown; stays"), "&unknown; stays");
	assert.deepEqual(withoutNumbers(["1. One", "2. Two"]), ["One", "Two"]);
	assert.deepEqual(withoutNumbers(["1. One", "Second"]), ["1. One", "Second"]);
	assert.deepEqual(paragraphsOf("One.\n\nTwo\nstill two.  "), ["One.", "Two still two."]);
	const many = paragraphsOf(Array.from({ length: 8 }, (_, i) => `P${i + 1}`).join("\n\n"));
	assert.equal(many.length, 6);
	assert.equal(many[5], "P6 P7 P8");
});

it("reads notes: look, sections, rule, figures, marks; refusals; canonical", () => {
	const read = readBoard([NOTES]);
	assert.deepEqual(read.problems, []);
	const notes = read.blocks[0] as Extract<(typeof read.blocks)[number], { type: "notes" }>;
	assert.equal(notes.look, "book");
	assert.equal(notes.intro, "Short intro \u201chere\u201d");
	assert.deepEqual(notes.sections[0]?.paragraphs, ["A pump moves fluid.", "Two kinds do the work."]);
	assert.equal(notes.sections[1]?.figures[0]?.type, "callout");
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	assert.match(readBoard([{ ...NOTES, title: "" }]).problems[0] ?? "", /notes needs a title/);
	assert.match(readBoard([{ ...NOTES, sections: [NOTES.sections[0]] }]).problems[0] ?? "", /notes needs 2-8 sections/);
	assert.match(
		readBoard([{ ...NOTES, sections: [{ title: "Empty" }, NOTES.sections[1]] }]).problems[0] ?? "",
		/section needs prose/,
	);
});

it("draws notes, drops doubled numbering and switches looks", async () => {
	const read = readBoard([NOTES]);
	assert.deepEqual(read.problems, []);
	const input: GenuiInput = { title: "", blocks: [NOTES] as never, follow_ups: [] };
	const props: BoardProps = {
		input,
		blocks: read.blocks,
		draft: undefined,
		onDraft: () => undefined,
		active: true,
		pending: false,
		failed: false,
		closed: false,
		mine: null,
		onSend: () => undefined,
		onDismiss: () => undefined,
	};
	const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
	const page = await componentPage({ as: "editor" });
	page.render(<Board {...props} />);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-notes]") !== null));
	const root = document.querySelector("[data-genui-notes]") as HTMLElement;
	assert.equal(root.getAttribute("data-look"), "book");
	assert.match(root.textContent ?? "", /How pumps work/);
	assert.match(root.textContent ?? "", /1\u2002Two pumps/);
	assert.ok(!(root.textContent ?? "").includes("1. Two pumps"));
	assert.match(root.textContent ?? "", /Pressure flows from high to low/);
	assert.match(root.textContent ?? "", /Figure note/);
	await page.user.click(
		[...root.querySelectorAll("button")].find((b) => b.textContent === "Newspaper") as HTMLElement,
	);
	await pause(250);
	assert.equal(root.getAttribute("data-look"), "newspaper");
	await page.user.click([...root.querySelectorAll("button")].find((b) => b.textContent === "Magazine") as HTMLElement);
	await pause(250);
	assert.equal(root.getAttribute("data-look"), "magazine");
});
