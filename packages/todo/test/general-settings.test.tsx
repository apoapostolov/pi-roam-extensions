// The Todo general Settings page in a real browser: the seeded settings thing, Row actions on and Markdown and
// Project Management off by default, switches that save their changes and stay after the page draws again, and the
// order Row actions before Markdown before Project Management.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { TodoSettingsKind } from "../contract.ts";

it("shows Row actions on and Markdown and Project Management off by default and saves them", async () => {
	const page = await componentPage({ as: "owner" });
	const places = await page.things.placesIn(page.pi);
	const seeded = places.find((place) => place.kind === TodoSettingsKind.name);
	assert.ok(seeded !== undefined, "the plugin seeds one thing of the general settings kind in Pi");
	const draw = () => page.render(<ThingPart part="Settings" thing={seeded.thing} workspace={page.pi} />);
	draw();
	await waitFor(() => assert.ok(document.querySelector("[data-todo-markdown]") !== null));
	const text = document.body.textContent ?? "";
	for (const words of ["General settings for Todo", "Row actions", "Markdown", "Project Management", "TODO.md"]) {
		assert.ok(text.includes(words), `the page says "${words}"`);
	}
	const rowActions = () => document.querySelector<HTMLElement>("[data-todo-row-actions]");
	const markdown = () => document.querySelector<HTMLElement>("[data-todo-markdown]");
	const projectManagement = () => document.querySelector<HTMLElement>("[data-todo-project-management]");
	assert.equal(rowActions()?.getAttribute("aria-checked"), "true", "Row actions starts on");
	assert.equal(markdown()?.getAttribute("aria-checked"), "false", "Markdown starts off");
	assert.equal(projectManagement()?.getAttribute("aria-checked"), "false", "Project Management starts off");
	assert.deepEqual(
		[
			...document.querySelectorAll("[data-todo-row-actions], [data-todo-markdown], [data-todo-project-management]"),
		].map((element) =>
			element.hasAttribute("data-todo-row-actions")
				? "rowActions"
				: element.hasAttribute("data-todo-markdown")
					? "markdown"
					: "projectManagement",
		),
		["rowActions", "markdown", "projectManagement"],
		"Row actions sits before Markdown before Project Management",
	);
	await page.user.click(rowActions() ?? document.body);
	await waitFor(() => assert.equal(rowActions()?.getAttribute("aria-checked"), "false"));
	await page.user.click(markdown() ?? document.body);
	await waitFor(() => assert.equal(markdown()?.getAttribute("aria-checked"), "true"));
	await page.user.click(projectManagement() ?? document.body);
	await waitFor(() => assert.equal(projectManagement()?.getAttribute("aria-checked"), "true"));
	page.render(null);
	draw();
	await waitFor(() =>
		assert.equal(document.querySelector("[data-todo-row-actions]")?.getAttribute("aria-checked"), "false"),
	);
	await waitFor(() =>
		assert.equal(document.querySelector("[data-todo-markdown]")?.getAttribute("aria-checked"), "true"),
	);
	await waitFor(() =>
		assert.equal(document.querySelector("[data-todo-project-management]")?.getAttribute("aria-checked"), "true"),
	);
});
