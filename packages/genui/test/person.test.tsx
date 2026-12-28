// person: what the reader keeps (a name, role, https photo and page; other links refused) and how the card draws —
// the photo when one loads, the initials in its place, the name as a link when a page is given.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { type Block, readBoard } from "../blocks.ts";
import { Board, type BoardProps, initialsOf } from "../board.tsx";
import type { GenuiInput } from "../contract.ts";

it("reads a person: name required, role and subtitle, https photo and page", () => {
	const read = readBoard([
		{
			type: "person",
			name: "Ada Lovelace",
			subtitle: "Speaker",
			photo: "https://example.org/ada.jpg",
			url: "https://example.org/ada",
		},
	]);
	assert.deepEqual(read.problems, []);
	const person = read.blocks[0] as Extract<Block, { type: "person" }>;
	assert.deepEqual(person, {
		type: "person",
		name: "Ada Lovelace",
		role: "Speaker",
		image: "https://example.org/ada.jpg",
		url: "https://example.org/ada",
	});
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	assert.match(readBoard([{ type: "person", role: "Host" }]).problems[0] ?? "", /person needs a name/);
	assert.match(
		readBoard([{ type: "person", name: "A", photo: "http://x.example/a.jpg" }]).problems[0] ?? "",
		/image must be an https url/,
	);
	assert.deepEqual(initialsOf("Ada Lovelace"), "AL");
	assert.deepEqual(initialsOf("Cher"), "C");
});

it("draws the initials without a photo and a link when a page is given", async () => {
	const RAW = [
		{ type: "person", name: "Ada Lovelace", role: "Speaker", url: "https://example.org/ada" },
		{ type: "person", name: "Grace Hopper", role: "Host" },
	];
	const read = readBoard(RAW);
	assert.deepEqual(read.problems, []);
	// The second person gets a data-url photo (the reader takes https only; a data url draws without the network).
	const blocks = read.blocks.map((block, i) =>
		i === 1 && block.type === "person" ? { ...block, image: dataUrl() } : block,
	);
	const input: GenuiInput = { title: "", blocks: RAW as never, follow_ups: [] };
	const props: BoardProps = {
		input,
		blocks,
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
	const page = await componentPage({ as: "editor" });
	page.render(<Board {...props} />);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-genui-person]").length, 2));
	const cards = document.querySelectorAll("[data-genui-person]");
	assert.match(cards[0]?.textContent ?? "", /AL/);
	assert.match(cards[0]?.textContent ?? "", /Speaker/);
	assert.equal(cards[0]?.querySelector("a")?.getAttribute("href"), "https://example.org/ada");
	assert.equal(cards[1]?.querySelector("img")?.getAttribute("src")?.startsWith("data:image/svg+xml"), true);
	assert.equal(cards[1]?.querySelector("a"), null);
});

/** A tiny picture as a data url (the page draws it without the network; the reader takes https only). */
function dataUrl(): string {
	return "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='40' height='40'><rect width='40' height='40' fill='teal'/></svg>";
}
