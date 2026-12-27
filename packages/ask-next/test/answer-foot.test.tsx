// The Proceed button in a browser: a primary button with a check glyph, its accessible name, a click, and the
// disabled Approved state afterwards.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { ProceedButton } from "../answer-foot.tsx";

it("draws the Proceed button and shows Approved once chosen", async () => {
	const page = await componentPage({ as: "editor" });
	let clicks = 0;
	page.render(
		<ProceedButton
			done={false}
			onApprove={() => {
				clicks += 1;
			}}
		/>,
	);
	await waitFor(() => assert.ok(document.querySelector("[data-proceed-button]") !== null));
	const button = document.querySelector<HTMLButtonElement>("[data-proceed-button]");
	assert.ok(button !== null);
	assert.equal(button.textContent?.includes("Proceed"), true);
	assert.equal(button.getAttribute("aria-label"), "Approve the proposed next step");
	assert.ok(button.querySelector("svg") !== null, "the check glyph is drawn");
	await page.user.click(button);
	assert.equal(clicks, 1);
	page.render(<ProceedButton done onApprove={() => undefined} />);
	await waitFor(() => assert.equal(document.querySelector("[data-proceed-button]")?.textContent, "Approved"));
	assert.equal(document.querySelector<HTMLButtonElement>("[data-proceed-button]")?.disabled, true);
});
