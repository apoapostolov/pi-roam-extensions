// The profile selector's look in a real browser: its trigger matches the model selector's footer label,
// bolds the selected profile's name, and keeps the icon and chevron dim.

import assert from "node:assert/strict";
import { it } from "node:test";
import { formatTime } from "@earendil-works/pi-roam/v1";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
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

it("fits the phone viewport and gives every picker control a focus halo and a 44px touch target", async () => {
	const page = await componentPage({ as: "owner", viewport: PHONE });
	page.render(
		<div data-footer="">
			<ProfilePicker
				workspace={page.pi}
				value={developer}
				model={null}
				onChange={() => {}}
				onNew={async () => {}}
				state={{ started: true, running: 1 }}
				history={[{ at: 1767225600000, name: "Developer" }]}
			/>
		</div>,
	);
	await page.loaded();
	assert.equal(window.matchMedia("(pointer: coarse)").matches, true, "phone uses a coarse pointer");
	const probe = document.createElement("span");
	probe.style.outline = "var(--semantic-dimension-border-width-focus-halo) solid var(--semantic-color-focus-halo)";
	document.body.append(probe);
	const expected = getComputedStyle(probe);
	const halo = expected.outlineWidth;
	const haloColor = expected.outlineColor;
	assert.ok(halo !== "0px" && haloColor !== "rgba(0, 0, 0, 0)", "focus halo tokens are defined");
	const trigger = document.querySelector<HTMLElement>("[data-profile-trigger]");
	assert.ok(trigger, "trigger renders on a phone");
	const box = trigger.getBoundingClientRect();
	assert.ok(box.height >= 44, `trigger is ${box.height}px tall (44px least)`);
	assert.ok(box.right <= window.innerWidth, "trigger fits the phone viewport");
	trigger.focus();
	assert.ok(trigger.matches(":focus-visible"), "trigger takes the focus ring");
	assert.equal(getComputedStyle(trigger).outlineWidth, halo, "trigger has the halo outline");
	assert.equal(getComputedStyle(trigger).outlineStyle, "solid");
	assert.equal(getComputedStyle(trigger).outlineColor, haloColor, "trigger halo uses the focus halo colour");

	await page.user.click(trigger);
	await page.loaded();
	const controls = [
		...document.querySelectorAll<HTMLElement>(
			"input[type=search], [data-profile-option], [data-profile-edit], button",
		),
	].filter((el) => !el.closest("[data-profile-trigger]"));
	assert.ok(controls.length >= 3, "picker controls render");
	for (const control of controls) {
		const rect = control.getBoundingClientRect();
		assert.ok(
			rect.height >= 44,
			`${control.textContent?.trim() || control.getAttribute("aria-label")} is ${rect.height}px tall`,
		);
	}

	const historyToggle = [...document.querySelectorAll<HTMLElement>("button[aria-expanded]")].find((button) =>
		button.textContent?.includes("Switch history"),
	);
	assert.ok(historyToggle, "switch history toggle renders");
	assert.equal(historyToggle.getAttribute("aria-expanded"), "false");
	await page.user.click(historyToggle);
	await page.loaded();
	assert.equal(historyToggle.getAttribute("aria-expanded"), "true", "switch history expands");
	const entry = [...document.querySelectorAll("small")].find((el) => el.textContent?.includes("Developer"));
	assert.ok(
		entry,
		`switch history entry renders (found: ${document.querySelectorAll("small").length} small elements)`,
	);
	assert.equal(
		entry.textContent?.trim(),
		`${formatTime(1767225600000, { dateStyle: "medium", timeStyle: "short" })} · Developer`,
		"switch history uses the app's formatted time",
	);

	// With a running subagent, choosing the default profile opens the confirmation buttons.
	const reset = document.querySelector<HTMLElement>('[data-profile-option="default"]');
	assert.ok(reset, "default option renders");
	await page.user.click(reset);
	await page.loaded();
	const confirm = document.querySelector<HTMLElement>("[data-profile-confirm]")?.parentElement;
	assert.ok(confirm, "confirmation buttons render");
	const buttons = [...confirm.querySelectorAll<HTMLElement>("button")];
	assert.ok(buttons.length >= 2, "cancel and switch buttons render");
	for (const button of buttons) {
		const rect = button.getBoundingClientRect();
		assert.ok(rect.height >= 44, `confirmation button ${button.textContent} is ${rect.height}px tall`);
	}
	let focused = document.activeElement;
	for (let step = 0; step < 12 && !(focused instanceof HTMLElement && confirm.contains(focused)); step++) {
		await page.user.tab();
		focused = document.activeElement;
	}
	assert.ok(focused instanceof HTMLElement && confirm.contains(focused), "Tab reaches a confirmation button");
	assert.ok(focused.matches(":focus-visible"), "confirmation button takes the focus ring");
	assert.equal(getComputedStyle(focused).outlineWidth, halo, "confirmation button has the halo outline");
	assert.equal(getComputedStyle(focused).outlineStyle, "solid");
	assert.equal(
		getComputedStyle(focused).outlineColor,
		haloColor,
		"confirmation button halo uses the focus halo colour",
	);
});
