// The profile selector's look in a real browser: its trigger matches the model selector's footer label,
// bolds the selected profile's name, and keeps the icon and chevron dim.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ProfilePicker } from "../picker.tsx";
import type { Profile } from "../profile.ts";

const developer: Profile = {
	id: "developer",
	name: "Developer",
	description: "Executes well-specified code changes",
	rolePrompt: "You are a developer.",
	main: true,
	subagent: true,
	context: "fresh",
	policy: "allow-switch",
	enabled: true,
};

it("matches the model selector's typography, bolds the selected profile name and keeps icon and chevron dim", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(
		<div data-footer="">
			<ProfilePicker workspace={page.pi} value={developer} model={null} onChange={() => {}} />
			<span
				data-model-label=""
				style={{
					font: "var(--semantic-typography-ui-secondary)",
					letterSpacing: "var(--semantic-typography-ui-secondary-letter-spacing)",
				}}
			>
				Model
			</span>
			<span data-primary="" style={{ color: "var(--semantic-color-text-primary)" }} />
			<span data-secondary="" style={{ color: "var(--semantic-color-text-secondary)" }} />
		</div>,
	);
	await page.loaded();
	const trigger = document.querySelector<HTMLElement>("[data-profile-trigger]");
	const name = trigger?.querySelector<HTMLElement>("span:first-of-type");
	const icons = [...(trigger?.querySelectorAll("svg") ?? [])];
	const model = document.querySelector<HTMLElement>("[data-model-label]");
	assert.ok(trigger && name && model, "trigger, name and model label render");
	assert.equal(icons.length, 2, "icon and chevron render");
	const style = getComputedStyle(trigger);
	const modelStyle = getComputedStyle(model);
	assert.equal(style.font, modelStyle.font, "trigger font matches the model selector label");
	assert.equal(style.letterSpacing, modelStyle.letterSpacing, "trigger letter spacing matches the model selector");
	assert.equal(style.backgroundColor, "rgba(0, 0, 0, 0)", "trigger has no chip background");
	assert.equal(
		getComputedStyle(name).fontWeight,
		getComputedStyle(document.documentElement).getPropertyValue("--semantic-font-weight-ui-selected").trim(),
		"selected profile name is bold",
	);
	const primary = getComputedStyle(document.querySelector("[data-primary]")!).color;
	const secondary = getComputedStyle(document.querySelector("[data-secondary]")!).color;
	assert.equal(getComputedStyle(name).color, primary, "selected profile name is primary text");
	for (const icon of icons) {
		assert.equal(getComputedStyle(icon).color, secondary, "icon and chevron stay dim");
	}
});
