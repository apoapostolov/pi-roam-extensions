import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { AddThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { VideoTargetKind, VideoVimeoKind, VideoYoutubeKind } from "../connection-contract.ts";

for (const { kind, title, url } of [
	{ kind: VideoYoutubeKind, title: "GenUI YouTube metadata connection", url: "https://www.youtube.com/oembed" },
	{ kind: VideoVimeoKind, title: "GenUI Vimeo metadata connection", url: "https://vimeo.com/api/oembed.json" },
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
it("provisions a canonical public video target and rejects unlisted videos", async () => {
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
	await page.user.click(await waitFor(() => page.screen.getByText("GenUI video target connection", { exact: true })));
	const input = page.screen.getByLabelText("Public video URL");
	await page.user.type(input, "https://vimeo.com/76979871/8272103f6e");
	assert.equal(page.screen.getByRole("button", { name: /^(make|create)$/i }).hasAttribute("disabled"), true);
	await page.user.clear(input);
	await page.user.type(input, "https://www.youtube.com/watch?v=aqz-KE-bpKQ");
	await waitFor(() => assert.match(document.body.textContent ?? "", /https:\/\/youtu.be\/aqz-KE-bpKQ/));
	const button = page.screen.getByRole("button", { name: /^(make|create)$/i });
	await waitFor(() => assert.equal(button.hasAttribute("disabled"), false));
	await page.user.click(button);
	await waitFor(() => assert.equal(added, true));
	assert.equal((await page.things.placesIn(page.team)).filter((row) => row.kind === VideoTargetKind.name).length, 1);
});
