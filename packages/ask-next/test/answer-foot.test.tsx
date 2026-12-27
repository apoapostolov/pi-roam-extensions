// The Proceed row in a browser: unfilled rounded Proceed and Propose alternative buttons, the check glyph on
// Proceed, each click choosing its side, and the disabled Approved / Alternative proposed state afterwards.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { ProceedActions, type ProceedChoice } from "../answer-foot.tsx";

it("draws unfilled rounded Proceed and Propose alternative buttons and shows the chosen state", async () => {
	const page = await componentPage({ as: "editor" });
	const chosen: ProceedChoice[] = [];
	const onChoose = (choice: ProceedChoice) => {
		chosen.push(choice);
	};
	page.render(<ProceedActions choice={null} onChoose={onChoose} />);
	await waitFor(() => assert.ok(document.querySelector("[data-proceed-button]") !== null));
	const proceed = document.querySelector<HTMLButtonElement>("[data-proceed-button]");
	const alternative = document.querySelector<HTMLButtonElement>("[data-propose-alternative]");
	assert.ok(proceed !== null);
	assert.ok(alternative !== null, "the Propose alternative button is beside Proceed");
	assert.equal(proceed.textContent, "Proceed");
	assert.equal(proceed.getAttribute("aria-label"), "Approve the proposed next step");
	assert.ok(proceed.querySelector("svg") !== null, "the check glyph is drawn");
	assert.equal(proceed.dataset.hierarchy, "secondary", "Proceed is the unfilled hierarchy");
	assert.equal(getComputedStyle(proceed).borderRadius, "12px", "Proceed has rounded corners");
	assert.equal(alternative.textContent, "Propose alternative");
	assert.equal(alternative.getAttribute("aria-label"), "Propose an alternative solution");
	assert.equal(alternative.dataset.hierarchy, "tertiary", "Propose alternative is the quieter monochrome hierarchy");
	assert.equal(getComputedStyle(alternative).borderRadius, "12px");
	const proceedStyle = getComputedStyle(proceed);
	const alternativeStyle = getComputedStyle(alternative);
	assert.ok(
		parseFloat(alternativeStyle.fontSize) < parseFloat(proceedStyle.fontSize),
		"Propose alternative uses a smaller font than Proceed",
	);
	assert.ok(
		parseFloat(alternativeStyle.paddingTop) < parseFloat(proceedStyle.paddingTop),
		"Propose alternative is smaller than Proceed",
	);
	assert.equal(alternativeStyle.boxShadow, "none", "Propose alternative is monochrome with no outline");
	await page.user.click(proceed);
	await page.user.click(alternative);
	assert.deepEqual(chosen, ["proceed", "alternative"]);

	page.render(<ProceedActions choice="proceed" onChoose={onChoose} />);
	await waitFor(() => assert.equal(document.querySelector("[data-proceed-button]")?.textContent, "Approved"));
	const approved = document.querySelector<HTMLButtonElement>("[data-proceed-button]");
	assert.equal(approved?.disabled, true);
	assert.equal(approved?.dataset.proceedChoice, "proceed");
	assert.ok(approved?.querySelector("svg") !== null, "the Approved state keeps the check glyph");
	assert.equal(document.querySelector("[data-propose-alternative]"), null);

	page.render(<ProceedActions choice="alternative" onChoose={onChoose} />);
	await waitFor(() =>
		assert.equal(document.querySelector("[data-proceed-button]")?.textContent, "Alternative proposed"),
	);
	const proposed = document.querySelector<HTMLButtonElement>("[data-proceed-button]");
	assert.equal(proposed?.disabled, true);
	assert.equal(proposed?.dataset.proceedChoice, "alternative");
	assert.equal(document.querySelector("[data-propose-alternative]"), null);
});
