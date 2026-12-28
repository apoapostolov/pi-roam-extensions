// The artifact choice's pure rules: preview kinds by extension, the arguments checked into the request input, the one
// and ranked picks, and the answer naming the primary and the backups kept.

import assert from "node:assert/strict";
import { it } from "node:test";
import {
	artifactKind,
	artifactTitle,
	composeAnswerText,
	pickArtifact,
	picksFromText,
	toArtifactsInput,
} from "../artifacts.ts";
import type { ArtifactsInput } from "../contract.ts";

const A = { path: "/tmp/hero.png", title: "", description: "" };
const B = { path: "/tmp/teaser.mp4", title: "", description: "" };
const C = { path: "/tmp/notes.pdf", title: "", description: "" };
const D = { path: "/tmp/brief.md", title: "", description: "" };
const E = { path: "/tmp/archive.zip", title: "", description: "" };

function inputOf(over: Partial<ArtifactsInput> = {}): ArtifactsInput {
	return { title: "", artifacts: [A, B, C, D], mode: "one", max: 1, ...over };
}

it("tells the preview kind by the file's extension", () => {
	assert.equal(artifactKind("/a/hero.PNG"), "image");
	assert.equal(artifactKind("/a/clip.mp4"), "video");
	assert.equal(artifactKind("/a/notes.pdf"), "pdf");
	assert.equal(artifactKind("/a/brief.md"), "text");
	assert.equal(artifactKind("/a/archive.zip"), "file");
	assert.equal(artifactTitle(A), "hero.png", "a title left empty is the file name");
	assert.equal(artifactTitle({ ...A, title: " Hero shot " }), "Hero shot");
});

it("checks the artifacts into the request input and defaults the mode", () => {
	const parsed = toArtifactsInput({
		artifacts: [
			{ path: " /tmp/hero.png ", title: " Hero " },
			{ path: "/tmp/teaser.mp4", description: " Teaser clip " },
		],
	});
	assert.equal(parsed.kind, "ok");
	if (parsed.kind !== "ok") return;
	assert.equal(parsed.input.mode, "one");
	assert.equal(parsed.input.max, 1);
	assert.equal(parsed.input.artifacts[0]?.path, "/tmp/hero.png");
	assert.equal(parsed.input.artifacts[0]?.title, "Hero");
	assert.equal(parsed.input.artifacts[1]?.description, "Teaser clip");
});

it("refuses fewer than two, more than six, relative or repeated paths and a bad ranked max", () => {
	assert.equal(toArtifactsInput({ artifacts: [A] }).kind, "refused");
	assert.equal(toArtifactsInput({ artifacts: [A, B, C, D, E, A, B] }).kind, "refused");
	assert.equal(toArtifactsInput({ artifacts: [A, { ...B, path: "teaser.mp4" }] }).kind, "refused");
	assert.equal(toArtifactsInput({ artifacts: [A, { ...B, path: A.path }] }).kind, "refused");
	assert.equal(toArtifactsInput({ artifacts: [A, B], mode: "ranked", max: 1 }).kind, "refused");
	assert.equal(toArtifactsInput({ artifacts: [A, B], mode: "ranked", max: 7 }).kind, "refused");
});

it("caps a ranked choice at three by default and at the artifacts listed", () => {
	const ranked = toArtifactsInput({ artifacts: [A, B, C, D], mode: "ranked" });
	assert.equal(ranked.kind, "ok");
	if (ranked.kind === "ok") assert.equal(ranked.input.max, 3);
	const capped = toArtifactsInput({ artifacts: [A, B], mode: "ranked", max: 5 });
	assert.equal(capped.kind, "ok");
	if (capped.kind === "ok") assert.equal(capped.input.max, 2, "never more ranks than artifacts");
});

it("picks one primary and keeps the others as backups", () => {
	const input = inputOf();
	assert.deepEqual(pickArtifact(input, [], 2), [2]);
	assert.deepEqual(pickArtifact(input, [2], 0), [0], "one choice replaces the previous pick");
	assert.equal(
		composeAnswerText(input, [0]),
		"Primary artifact: hero.png (/tmp/hero.png)\nBackups kept (3):\n- teaser.mp4 (/tmp/teaser.mp4)\n- notes.pdf (/tmp/notes.pdf)\n- brief.md (/tmp/brief.md)",
	);
});

it("ranks up to max in click order and compacts lower ranks when one is removed", () => {
	const input = inputOf({ mode: "ranked", max: 3 });
	let picked: number[] = [];
	picked = pickArtifact(input, picked, 2);
	picked = pickArtifact(input, picked, 0);
	picked = pickArtifact(input, picked, 3);
	assert.deepEqual(picked, [2, 0, 3]);
	assert.deepEqual(pickArtifact(input, picked, 1), [2, 0, 3], "no fourth rank past max");
	assert.deepEqual(pickArtifact(input, picked, 0), [2, 3], "removing rank 2 moves rank 3 up");
	assert.equal(
		composeAnswerText(input, [2, 0, 3]),
		"Primary artifact (rank 1): notes.pdf (/tmp/notes.pdf)\nRanked backups:\n2. hero.png (/tmp/hero.png)\n3. brief.md (/tmp/brief.md)\nUnranked backups kept (1):\n- teaser.mp4 (/tmp/teaser.mp4)",
	);
});

it("restores the picks from a draft's text in the order it names them", () => {
	const one = inputOf();
	assert.deepEqual(picksFromText(one, composeAnswerText(one, [2])), [2]);
	const ranked = inputOf({ mode: "ranked", max: 3 });
	assert.deepEqual(picksFromText(ranked, composeAnswerText(ranked, [2, 0, 3])), [2, 0, 3]);
	assert.deepEqual(picksFromText(one, ""), []);
});
