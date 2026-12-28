// The visual pointing card in a browser: renders the image surface/fallback, hint, crop note, disabled submit
// without marks and the settled summary text.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { PointAnswer, PointInput } from "../contract.ts";
import { PointForm } from "../point-form.tsx";

type Props = RequestFormProps<PointInput, PointAnswer>;

const INPUT: PointInput = {
	title: "Point at the button",
	question: "Where should I click?",
	image: { path: "/tmp/shot.png", label: "Screenshot" },
	mode: "box",
	maxMarks: 2,
	multiple: true,
	crop: true,
};

function makeProps(over: Partial<Props> = {}): Props {
	return {
		request: "r1",
		workspace: "w1",
		place: "Root",
		openSheet: () => undefined,
		input: INPUT,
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

it("shows the pointing card hint, crop note and disabled submit until a mark exists", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(<PointForm {...makeProps()} />);
	await waitFor(() => assert.ok(document.querySelector("[data-point-form]") !== null));
	assert.match(document.body.textContent ?? "", /Where should I click\?/);
	assert.match(document.body.textContent ?? "", /Drag on the image to draw a box/);
	assert.match(document.body.textContent ?? "", /A PNG crop is saved for each mark/);
	assert.equal(document.querySelector<HTMLButtonElement>("[data-point-submit]")?.disabled, true);
	assert.equal(document.querySelector("[data-point-mark='0']"), null);
});

it("gives each mark and its comment row a different palette colour", async () => {
	const page = await componentPage({ as: "editor" });
	const draft: PointAnswer = {
		marks: [
			{ kind: "box", points: [], box: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 }, comment: "First" },
			{ kind: "box", points: [], box: { x: 0.5, y: 0.5, width: 0.2, height: 0.2 }, comment: "Second" },
		],
		crops: [],
		naturalWidth: 800,
		naturalHeight: 400,
	};
	page.render(<PointForm {...makeProps({ draft })} />);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-point-mark]").length, 2));
	const first = document.querySelector<HTMLElement>("[data-point-mark='0']");
	const second = document.querySelector<HTMLElement>("[data-point-mark='1']");
	assert.ok(first !== null && second !== null);
	const firstColor = first.style.getPropertyValue("--point-mark-color");
	const secondColor = second.style.getPropertyValue("--point-mark-color");
	assert.ok(firstColor !== "");
	assert.ok(secondColor !== "");
	assert.notEqual(firstColor, secondColor);
	assert.ok(document.querySelector("[data-point-comment='0']") !== null);
	assert.ok(document.querySelector("[data-point-comment='1']") !== null);
});

it("shows the settled pointing summary", async () => {
	const page = await componentPage({ as: "editor" });
	const answer: PointAnswer = {
		marks: [{ kind: "box", points: [], box: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 }, comment: "Header" }],
		crops: [{ mark: 0, path: "uploads/crop.png", width: 240, height: 160 }],
		naturalWidth: 800,
		naturalHeight: 400,
	};
	page.render(<PointForm {...makeProps({ status: "resolved", mine: answer })} />);
	await waitFor(() => assert.ok(document.querySelector("[data-point-settled]") !== null));
	assert.match(document.body.textContent ?? "", /Crop 1: uploads\/crop\.png/);
});
