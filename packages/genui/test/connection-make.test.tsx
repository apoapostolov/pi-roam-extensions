import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { AddThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import {
	GenuiConnectionKind,
	UnsplashConnectionKind,
	WeatherForecastKind,
	WeatherGeocodingKind,
} from "../connection-contract.ts";

const cases = [
	{ kind: GenuiConnectionKind, title: "GenUI Wikimedia connection", url: "https://commons.wikimedia.org/w/api.php" },
	{ kind: UnsplashConnectionKind, title: "GenUI Unsplash connection", url: "https://api.unsplash.com/search/photos" },
	{
		kind: WeatherGeocodingKind,
		title: "GenUI weather geocoding connection",
		url: "https://geocoding-api.open-meteo.com/v1/search",
	},
	{
		kind: WeatherForecastKind,
		title: "GenUI weather forecast connection",
		url: "https://api.open-meteo.com/v1/forecast",
	},
] as const;

for (const { kind, title, url } of cases) {
	it(`provisions ${title} through its registered make form`, async () => {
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
		const option = await waitFor(() => page.screen.getByText(title, { exact: true }));
		await page.user.click(option);
		await waitFor(() => assert.ok((document.body.textContent ?? "").includes(url)));
		assert.match(document.body.textContent ?? "", /fixed endpoint cannot be changed/);
		const button = await waitFor(() => {
			const found = page.screen.getByRole("button", { name: /^(make|create)$/i });
			assert.equal(found.hasAttribute("disabled"), false);
			return found;
		});
		await page.user.click(button);
		await waitFor(() => assert.equal(added, true));
		const rows = await page.things.placesIn(page.team);
		assert.equal(rows.filter((row) => row.kind === kind.name).length, 1);
	});
}

it("lists all four connection kinds in the New sheet", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(<AddThing workspace={page.team} onAdded={() => {}} onClose={() => {}} />);
	await waitFor(() => {
		const text = document.body.textContent ?? "";
		for (const { title } of cases) assert.ok(text.includes(title), `${title} is listed`);
	});
});
