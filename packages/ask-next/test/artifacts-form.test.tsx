// The artifact choice card in a browser: 2 to 6 artifacts with their kind previews, Download on every preview and Copy
// beside it on images and text documents, one primary (the rest backups) or several ranked, and the sent answer.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { ArtifactsForm } from "../artifacts-form.tsx";
import type { ArtifactsAnswer, ArtifactsInput } from "../contract.ts";

type Props = RequestFormProps<ArtifactsInput, ArtifactsAnswer>;

const ARTIFACTS = [
	{ path: "/tmp/hero.png", title: "", description: "Release page hero." },
	{ path: "/tmp/teaser.mp4", title: "", description: "" },
	{ path: "/tmp/notes.pdf", title: "", description: "" },
	{ path: "/tmp/brief.md", title: "", description: "Launch checklist." },
];

function makeInput(over: Partial<ArtifactsInput> = {}): ArtifactsInput {
	return { title: "", artifacts: ARTIFACTS, mode: "one", max: 1, ...over };
}

function makeProps(workspace: Props["workspace"], input: ArtifactsInput, over: Partial<Props> = {}): Props {
	return {
		request: "r1",
		workspace,
		place: "Root",
		openSheet: () => undefined,
		input,
		why: "",
		asker: "Agent",
		mine: undefined,
		progress: { answered: 0, declined: 0, of: 1 },
		compact: false,
		status: "open",
		canAnswer: true,
		pending: false,
		failed: false,
		refreshing: false,
		draft: undefined,
		setDraft: () => undefined,
		answer: async () => undefined,
		decline: async () => undefined,
		...over,
	} as Props;
}

const tile = (index: number): HTMLElement => {
	const found = document.querySelector<HTMLElement>(`[data-artifacts-option="${index}"]`);
	assert.ok(found !== null, `artifact ${index} is drawn`);
	return found;
};

const bodyOf = (index: number): HTMLElement => {
	const found = tile(index).querySelector<HTMLElement>("[data-artifact-body]");
	assert.ok(found !== null, `artifact ${index} has a body to pick it`);
	return found;
};

const sendButton = (): HTMLButtonElement => {
	const found = document.querySelector<HTMLButtonElement>("[data-artifacts-send]");
	assert.ok(found !== null);
	return found;
};

it("draws every artifact with Download, and Copy only on images and text documents", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(<ArtifactsForm {...makeProps(page.team, makeInput())} />);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-artifacts-option]").length, 4));
	assert.equal(tile(0).dataset.kind, "image");
	assert.equal(tile(1).dataset.kind, "video");
	assert.equal(tile(2).dataset.kind, "pdf");
	assert.equal(tile(3).dataset.kind, "text");
	for (const index of [0, 1, 2, 3]) {
		assert.ok(tile(index).querySelector("[data-artifact-download]") !== null, `artifact ${index} has Download`);
	}
	// Every preview action icon sits at the center of its little square box.
	for (const button of document.querySelectorAll<HTMLElement>("[data-artifact-download], [data-artifact-copy]")) {
		const box = button.getBoundingClientRect();
		const icon = button.querySelector("svg")?.getBoundingClientRect();
		assert.ok(icon !== undefined && icon.width > 0, "the icon is drawn");
		assert.ok(Math.abs(box.left + box.width / 2 - (icon.left + icon.width / 2)) < 0.6, "centered across");
		assert.ok(Math.abs(box.top + box.height / 2 - (icon.top + icon.height / 2)) < 0.6, "centered down");
		const fill = getComputedStyle(button, "::before");
		const style = getComputedStyle(button);
		assert.ok(parseFloat(fill.width) <= parseFloat(style.width), "the square fill never overflows its target");
		assert.ok(parseFloat(fill.height) <= parseFloat(style.height), "the square fill never overflows its target");
	}
	assert.ok(tile(0).querySelector("[data-artifact-copy]") !== null, "an image can be copied");
	assert.ok(tile(3).querySelector("[data-artifact-copy]") !== null, "a text document can be copied");
	assert.equal(tile(1).querySelector("[data-artifact-copy]"), null, "a video has no Copy");
	assert.equal(tile(2).querySelector("[data-artifact-copy]"), null, "a PDF has no Copy");
	assert.ok(tile(1).querySelector("[data-artifact-play]") !== null, "a video has Play");
	assert.equal(sendButton().disabled, true, "nothing picked yet");
});

it("picks one primary, marks the rest backups, and sends the primary with the backups kept", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: ArtifactsAnswer[] = [];
	page.render(
		<ArtifactsForm {...makeProps(page.team, makeInput(), { answer: async (value) => void sent.push(value) })} />,
	);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-artifacts-option]").length, 4));
	await page.user.click(bodyOf(0));
	await waitFor(() => assert.equal(tile(0).getAttribute("aria-checked"), "true"));
	assert.equal(tile(0).dataset.selected, "");
	assert.equal(tile(1).querySelector("[data-artifact-status]")?.textContent, "Backup");
	assert.equal(sendButton().disabled, false);
	await page.user.click(bodyOf(2));
	await waitFor(() => assert.equal(tile(2).getAttribute("aria-checked"), "true"));
	assert.equal(tile(0).getAttribute("aria-checked"), "false", "one choice replaces the previous pick");
	await page.user.click(sendButton());
	await waitFor(() => assert.equal(sent.length, 1));
	assert.equal(
		sent[0]?.text,
		"Primary artifact: notes.pdf (/tmp/notes.pdf)\nBackups kept (3):\n- hero.png (/tmp/hero.png)\n- teaser.mp4 (/tmp/teaser.mp4)\n- brief.md (/tmp/brief.md)",
	);
});

it("ranks several artifacts up to max, in click order, and removes one to requeue", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: ArtifactsAnswer[] = [];
	const input = makeInput({ mode: "ranked", max: 2 });
	page.render(<ArtifactsForm {...makeProps(page.team, input, { answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-artifacts-option]").length, 4));
	await page.user.click(bodyOf(2));
	await page.user.click(bodyOf(0));
	await waitFor(() => assert.equal(tile(0).getAttribute("aria-checked"), "true"));
	await page.user.click(bodyOf(3));
	await waitFor(() => assert.equal(tile(3).getAttribute("aria-checked"), "false")); // max reached: no third rank
	assert.equal(tile(2).querySelector("[data-artifact-status]")?.textContent, "Rank 1");
	assert.equal(tile(0).querySelector("[data-artifact-status]")?.textContent, "Rank 2");
	await page.user.click(bodyOf(2));
	await waitFor(() => assert.equal(tile(2).getAttribute("aria-checked"), "false"));
	assert.equal(
		tile(0).querySelector("[data-artifact-status]")?.textContent,
		"Rank 1",
		"removing rank 1 moves rank 2 up",
	);
	await page.user.click(sendButton());
	await waitFor(() => assert.equal(sent.length, 1));
	assert.equal(
		sent[0]?.text,
		"Primary artifact (rank 1): hero.png (/tmp/hero.png)\nUnranked backups kept (3):\n- teaser.mp4 (/tmp/teaser.mp4)\n- notes.pdf (/tmp/notes.pdf)\n- brief.md (/tmp/brief.md)",
	);
});

it("opens an image in the 90% darkroom overlay and closes it by button, Escape and backdrop", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(<ArtifactsForm {...makeProps(page.team, makeInput())} />);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-artifacts-option]").length, 4));
	const media = document.querySelector<HTMLButtonElement>("[data-artifact-darkroom='0']");
	assert.ok(media !== null, "the image preview is clickable in detail");
	assert.match(media.getAttribute("aria-label") ?? "", /Open hero\.png in detail/);
	await page.user.click(media);
	await waitFor(() => assert.ok(document.querySelector("[data-artifact-darkroom-dialog]") !== null));
	const dialog = document.querySelector<HTMLElement>("[data-artifact-darkroom-dialog]");
	assert.equal(dialog?.getAttribute("role"), "dialog");
	assert.equal(dialog?.getAttribute("aria-modal"), "true");
	assert.equal(dialog?.getAttribute("data-flavor"), "image");
	assert.equal(tile(0).getAttribute("aria-checked"), "false", "opening detail does not pick the artifact");
	const panel = document.querySelector<HTMLElement>("[data-artifact-darkroom-panel]");
	assert.ok(panel !== null);
	const box = panel.getBoundingClientRect();
	assert.ok(Math.abs(box.width - window.innerWidth * 0.9) < 2, `panel width ${box.width} is 90% of viewport`);
	assert.ok(Math.abs(box.height - window.innerHeight * 0.9) < 2, `panel height ${box.height} is 90% of viewport`);
	// Clicking the detail content (image, video or panel) must not close the overlay.
	await page.user.click(panel);
	await waitFor(() => assert.ok(document.querySelector("[data-artifact-darkroom-dialog]") !== null));
	const mediaBody = document.querySelector<HTMLElement>("[data-artifact-darkroom-media]");
	assert.ok(mediaBody !== null);
	mediaBody.click();
	await waitFor(() => assert.ok(document.querySelector("[data-artifact-darkroom-dialog]") !== null));
	await page.user.click(document.querySelector("[data-artifact-darkroom-close]") ?? document.body);
	await waitFor(() => assert.equal(document.querySelector("[data-artifact-darkroom-dialog]"), null));
	await page.user.click(media);
	await waitFor(() => assert.ok(document.querySelector("[data-artifact-darkroom-dialog]") !== null));
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.equal(document.querySelector("[data-artifact-darkroom-dialog]"), null));
	await page.user.click(media);
	await waitFor(() => assert.ok(document.querySelector("[data-artifact-darkroom-dialog]") !== null));
	const backdrop = document.querySelector<HTMLElement>("[data-artifact-darkroom-dialog]");
	assert.ok(backdrop !== null);
	backdrop.click();
	await waitFor(() => assert.equal(document.querySelector("[data-artifact-darkroom-dialog]"), null));
});

it("opens a video in the darkroom by clicking its thumbnail outside Play, while Play keeps inline playback", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(<ArtifactsForm {...makeProps(page.team, makeInput())} />);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-artifacts-option]").length, 4));
	const media = document.querySelector<HTMLButtonElement>("[data-artifact-darkroom='1']");
	const play = document.querySelector<HTMLButtonElement>("[data-artifact-play]");
	assert.ok(media !== null, "the video thumbnail outside Play opens detail");
	assert.ok(play !== null, "the Play button stays on the video");
	assert.equal(tile(1).querySelector("[data-artifact-play]"), play);
	// Click the thumbnail area itself (the center of the media button is covered by the Play button).
	media.click();
	await waitFor(() => assert.ok(document.querySelector("[data-artifact-darkroom-dialog]") !== null));
	assert.equal(document.querySelector("[data-artifact-darkroom-dialog]")?.getAttribute("data-flavor"), "video");
	assert.ok(document.querySelector("[data-artifact-darkroom-media='video']") !== null);
	assert.equal(tile(1).getAttribute("aria-checked"), "false", "opening detail does not pick the video");
	await page.user.click(document.querySelector("[data-artifact-darkroom-close]") ?? document.body);
	await waitFor(() => assert.equal(document.querySelector("[data-artifact-darkroom-dialog]"), null));

	await page.user.click(play);
	await waitFor(() => assert.ok(document.querySelector("[data-artifact-viewer]") !== null));
	assert.equal(document.querySelector("[data-artifact-darkroom-dialog]"), null, "Play does not open the darkroom");
});
