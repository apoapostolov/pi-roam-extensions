// The four real-world example panels in examples/: each reads clean through the board reader and through the show
// tool's input (so the model could draw it as it stands), has photos in a grid with https links and credits, and
// keeps to the board limits.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";
import { describeBoard, readBoard } from "../blocks.ts";
import { toShowInput } from "../parse.ts";

const DIR = join(import.meta.dirname, "..", "examples");
const FILES = readdirSync(DIR)
	.filter((f) => f.endsWith(".json"))
	.sort();

it("carries four example panels", () => {
	assert.deepEqual(FILES, ["01-kyoto.json", "02-colosseum.json", "03-webb.json", "04-coffee.json"]);
});

for (const file of FILES) {
	it(`${file} reads clean through show and holds a credited photo grid`, () => {
		const raw = JSON.parse(readFileSync(join(DIR, file), "utf8")) as { title?: unknown; blocks?: unknown };
		assert.equal(typeof raw.title, "string");
		const parsed = toShowInput(raw);
		assert.equal(parsed.kind, "ok", parsed.kind === "refused" ? parsed.problem : `${file} was ${parsed.kind}`);
		if (parsed.kind !== "ok") return;
		assert.deepEqual(readBoard(raw.blocks).problems, []);
		assert.equal(parsed.input.title, raw.title);
		assert.match(describeBoard(parsed.input.blocks as never), /\d+ blocks/);
		// At least one images block with 4 photos — four is where the block draws as a grid.
		const grids = (raw.blocks as { type?: string; images?: { url: string; source: string }[] }[]).filter(
			(b) => b.type === "images",
		);
		assert.equal(grids.length, 1, file);
		const photos = grids[0]?.images ?? [];
		assert.ok(photos.length >= 4, file);
		for (const photo of photos) {
			assert.ok(photo.url.startsWith("https://"), photo.url);
			assert.ok(photo.source.length > 0, photo.url);
		}
	});
}
