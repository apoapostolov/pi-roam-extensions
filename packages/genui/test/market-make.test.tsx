import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { AddThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { MarketConnectionKind } from "../connection-contract.ts";

it("makes a ticker-specific connection from the New sheet", async () => {
	const page = await componentPage({ as: "editor" });
	let added = false;
	page.render(
		<AddThing
			workspace={page.team}
			onAdded={() => {
				added = true;
			}}
			onClose={() => {}}
		/>,
	);
	await page.user.click(await waitFor(() => page.screen.getByText("GenUI market connection", { exact: true })));
	const symbol = await waitFor(() => page.screen.getByLabelText("Ticker"));
	await page.user.type(symbol, "../bad");
	assert.equal(page.screen.getByRole("button", { name: /^(make|create)$/i }).hasAttribute("disabled"), true);
	await page.user.clear(symbol);
	await page.user.type(symbol, "aapl");
	await waitFor(() =>
		assert.match(document.body.textContent ?? "", /query1\.finance\.yahoo\.com\/v8\/finance\/chart\/AAPL/),
	);
	const button = page.screen.getByRole("button", { name: /^(make|create)$/i });
	await waitFor(() => assert.equal(button.hasAttribute("disabled"), false));
	await page.user.click(button);
	await waitFor(() => assert.equal(added, true));
	assert.equal(
		(await page.things.placesIn(page.team)).filter((row) => row.kind === MarketConnectionKind.name).length,
		1,
	);
});
