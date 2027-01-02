import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { AddThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { OpenverseSearchKind, OpenverseTokenKind } from "../connection-contract.ts";

for (const { kind, title, url } of [
	{
		kind: OpenverseSearchKind,
		title: "GenUI Openverse search connection",
		url: "https://api.openverse.org/v1/images/",
	},
	{
		kind: OpenverseTokenKind,
		title: "GenUI Openverse token connection",
		url: "https://api.openverse.org/v1/auth_tokens/token/",
	},
] as const) {
	it(`provisions ${title} through its registered form`, async () => {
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
		await page.user.click(await waitFor(() => page.screen.getByText(title, { exact: true })));
		await waitFor(() => assert.ok((document.body.textContent ?? "").includes(url)));
		const button = page.screen.getByRole("button", { name: /^(make|create)$/i });
		await waitFor(() => assert.equal(button.hasAttribute("disabled"), false));
		await page.user.click(button);
		await waitFor(() => assert.equal(added, true));
		assert.equal((await page.things.placesIn(page.team)).filter((row) => row.kind === kind.name).length, 1);
	});
}
