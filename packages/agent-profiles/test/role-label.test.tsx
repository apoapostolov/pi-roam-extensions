// The project role in the composer footer: a read-only label with the profile picker's typography, in both languages.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ProfilePicker } from "../picker.tsx";
import type { Profile } from "../profile.ts";
import { RoleLabel } from "../role-label.tsx";

it("shows the project role name in the picker's typography, bold and read-only, in English and Chinese", async () => {
	const page = await componentPage({ as: "owner" });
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
	page.render(
		<div data-footer="">
			<RoleLabel name="review" />
			<ProfilePicker workspace={page.pi} value={developer} model={null} onChange={() => {}} />
			<span data-primary="" style={{ color: "var(--semantic-color-text-primary)" }} />
			<span data-secondary="" style={{ color: "var(--semantic-color-text-secondary)" }} />
		</div>,
	);
	await page.loaded();
	const role = document.querySelector<HTMLElement>("[data-project-role='review']");
	const name = role?.querySelector<HTMLElement>("span:first-of-type");
	const trigger = document.querySelector<HTMLElement>("[data-profile-trigger]");
	assert.ok(role && name && trigger, "role label, its name and the profile trigger render");
	assert.equal(role.textContent, "review", "the role name is shown verbatim");
	assert.equal(role.getAttribute("title"), "Project role: review", "the title says it is a project role");
	assert.equal(role.querySelectorAll("svg").length, 1, "one icon, no picker chevron");
	assert.equal(getComputedStyle(role).cursor, "default", "the role label is not a button");
	const roleStyle = getComputedStyle(role);
	const triggerStyle = getComputedStyle(trigger);
	assert.equal(roleStyle.font, triggerStyle.font, "the role label matches the profile trigger's font");
	assert.equal(
		roleStyle.letterSpacing,
		triggerStyle.letterSpacing,
		"the role label matches the profile trigger's letter spacing",
	);
	assert.equal(
		getComputedStyle(name).fontWeight,
		getComputedStyle(document.documentElement).getPropertyValue("--semantic-font-weight-ui-selected").trim(),
		"the role name is bold",
	);
	assert.equal(
		getComputedStyle(name).color,
		getComputedStyle(document.querySelector("[data-primary]")!).color,
		"the role name is primary text",
	);
	assert.equal(
		getComputedStyle(role.querySelector("svg")!).color,
		getComputedStyle(document.querySelector("[data-secondary]")!).color,
		"the icon stays dim",
	);
	page.setLanguage("zh-Hans");
	await page.loaded();
	assert.equal(role.getAttribute("title"), "项目模型角色：review", "the title is translated");
});
