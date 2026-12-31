// The shared model roles editor and Pi's Project Orchestrator defaults page in a real browser: stable rows, skills
// chips and validation, default exclusivity, backup order, staged suggested roles, read-only rendering, unavailable
// model retention, a held draft on a failed save, conflict handling for an external edit, and the seeded page shell.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { ModelChoice, ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import type { ModelInfo, ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ThingPart } from "@earendil-works/pi-roam/v1/web";
import { fireEvent, waitFor } from "@testing-library/dom";
import { useState } from "react";
import { type ModelRole, ProjectSettingsKind, ROLE_SKILLS_MAX } from "../contract.ts";
import { RolesEditor } from "../src/panel/roles-editor.tsx";

const choice = (model: string, thinking: ThinkingLevel = "high"): ModelChoice =>
	({ provider: "prov", model, thinking }) as ModelChoice;

const modelInfo = (id: string, thinkingLevels: readonly ThinkingLevel[] = ["low", "high"]): ModelInfo => ({
	model: id as ModelInfo["model"],
	name: id,
	reasoning: thinkingLevels.some((level) => level !== "off"),
	thinkingLevels: [...thinkingLevels],
	contextWindow: 100_000,
	cost: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
});

const rowsWith = (...models: readonly string[]): readonly ProviderRows[] => [
	{
		provider: "prov" as ModelChoice["provider"],
		name: "Prov",
		providerName: "Prov",
		models: models.map((model) => modelInfo(model)),
	},
];

const role = (name: string, extra?: Partial<ModelRole>): ModelRole => ({
	name,
	description: `What ${name} is for`,
	model: choice("m-one"),
	...extra,
});

const field = (selector: string): HTMLInputElement => {
	const element = document.querySelector<HTMLInputElement>(selector);
	assert.ok(element !== null, `${selector} is drawn`);
	return element;
};

const press = async (page: Awaited<ReturnType<typeof componentPage>>, element: Element | null) => {
	assert.ok(element !== null, "the control is drawn");
	await page.user.click(element);
};

it("edits roles in the shared editor: stable rows, backup order, default exclusivity, skills chips and validation", async () => {
	const page = await componentPage({
		as: "owner",
		expectErrors: "the plugin wraps Pi's tool cards and parts in component pages",
	});
	const saved: ModelRole[][] = [];
	const coding = role("coding", {
		default: true,
		prompt: "Run the tests before you answer.",
		tools: ["read", "bash"],
		skills: ["requesting-code-review", "systematic-debugging"],
		fallbacks: [choice("m-one"), choice("m-two")],
	});
	const review = role("review");
	const models = { kind: "ready" as const, rows: rowsWith("m-one", "m-two", "m-three") };
	const render = (roles: readonly ModelRole[] = [coding, review]) =>
		page.render(
			<RolesEditor
				canEdit
				models={models}
				onSave={(next) => void saved.push([...next])}
				pending={false}
				roles={roles}
			/>,
		);
	render();
	await page.loaded();
	// Rows are stable per role and carry the saved skills as chips.
	assert.ok(document.querySelector('[data-projects-role="coding"]') !== null);
	assert.ok(document.querySelector('[data-projects-role="review"]') !== null);
	const chips = [...document.querySelectorAll("[data-projects-role-skill]")].map((element) =>
		element.getAttribute("data-projects-role-skill"),
	);
	assert.deepEqual(chips, ["requesting-code-review", "systematic-debugging"]);
	// Default is exclusive by name: ticking the other role untick the first.
	const checkbox = (name: string) =>
		document.querySelector<HTMLElement>(`[data-projects-role="${name}"] [role="checkbox"]`);
	assert.equal(checkbox("coding")?.getAttribute("aria-checked"), "true");
	assert.equal(checkbox("review")?.getAttribute("aria-checked"), "false");
	await press(page, checkbox("review"));
	await waitFor(() => assert.equal(checkbox("review")?.getAttribute("aria-checked"), "true"));
	assert.equal(checkbox("coding")?.getAttribute("aria-checked"), "false", "only one default");
	// Reorder backups with the accessible up/down controls: the saved list follows the row order.
	const codingRow = document.querySelector<HTMLElement>('[data-projects-role="coding"]')!;
	const down = codingRow.querySelector<HTMLElement>('[aria-label="Move backup down"]');
	await press(page, down);
	await waitFor(() =>
		assert.equal(
			document.querySelectorAll('[data-projects-role="coding"] [data-projects-role-backups] > div').length,
			2,
		),
	);
	// Add a skill chip with Enter, then a duplicate is a field error and blocks saving.
	const entry = () =>
		document.querySelector<HTMLInputElement>('[data-projects-role="coding"] input[aria-label^="Skill name"]');
	await page.user.type(entry()!, "team-conventions");
	await page.user.keyboard("{Enter}");
	await waitFor(() =>
		assert.equal(
			document.querySelector('[data-projects-role="coding"] [data-projects-role-skill="team-conventions"]') !== null,
			true,
		),
	);
	// Saving hands back the edited roles: swapped backups, the new default, the new skill and trimmed profile fields.
	const saveButton = () => document.querySelector<HTMLButtonElement>("[data-projects-roles-save]");
	await press(page, saveButton());
	assert.equal(saved.length, 1);
	const first = saved[0]!;
	assert.deepEqual(
		first.map((one) => one.name),
		["coding", "review"],
	);
	assert.equal(first[0]?.default, undefined, "the default moved to review");
	assert.equal(first[1]?.default, true);
	assert.deepEqual(first[0]?.fallbacks, [choice("m-two"), choice("m-one")], "backup order follows the rows");
	assert.deepEqual(first[0]?.skills, ["requesting-code-review", "systematic-debugging", "team-conventions"]);
	assert.deepEqual(first[0]?.tools, ["read", "bash"]);
	assert.equal(first[0]?.prompt, "Run the tests before you answer.");

	// A duplicate skill name is a field error: the problem is shown and Save is disabled.
	await page.user.click(entry()!);
	await page.user.type(entry()!, "team-conventions");
	await page.user.keyboard("{Enter}");
	await waitFor(() =>
		assert.match(
			document.querySelector("[data-roles-problem]")?.textContent ?? "",
			/names the skill "team-conventions" twice/,
		),
	);
	assert.equal(saveButton()?.disabled, true, "saving is blocked while invalid");
	// Removing the duplicate chip makes it valid again.
	const remove = document.querySelector<HTMLElement>('[aria-label="Remove skill team-conventions"]');
	await press(page, remove);
	await waitFor(() => assert.equal(document.querySelector("[data-roles-problem]"), null));
	assert.equal(saveButton()?.disabled, false);
});

it("caps skills at 12, stages suggested roles only on request and keeps unavailable stored models", async () => {
	const page = await componentPage({
		as: "owner",
		expectErrors: "the plugin wraps Pi's tool cards and parts in component pages",
	});
	const saved: ModelRole[][] = [];
	const twelve = role("coding", { skills: Array.from({ length: ROLE_SKILLS_MAX }, (_, at) => `skill-${at}`) });
	page.render(
		<RolesEditor
			canEdit
			key="twelve"
			models={{ kind: "ready", rows: rowsWith("m-one") }}
			onSave={(next) => void saved.push([...next])}
			pending={false}
			roles={[twelve]}
		/>,
	);
	await page.loaded();
	const entry = document.querySelector<HTMLInputElement>(
		'[data-projects-role="coding"] input[aria-label^="Skill name"]',
	);
	assert.equal(entry?.disabled, true, "the skill entry is disabled at the 12-name limit");
	assert.equal(document.querySelector('[data-projects-role-skill="skill-11"]') !== null, true);

	page.render(null);
	// Suggested roles: the offered models include the suggested set; empty roles stage them without saving.
	const suggestedModels = rowsWith(
		"deepseek-v4.1-flash",
		"gpt-5.6-luna",
		"deepseek-v4-pro",
		"hy4-flash",
		"qwen3.8-flash",
	);
	page.render(
		<RolesEditor
			canEdit
			key="suggest"
			models={{ kind: "ready", rows: suggestedModels }}
			onSave={(next) => void saved.push([...next])}
			pending={false}
			roles={[]}
		/>,
	);
	await page.loaded();
	assert.equal(saved.length, 0, "nothing is saved when the editor mounts");
	const suggest = [...document.querySelectorAll("button")].find((button) =>
		button.textContent?.includes("Use suggested roles"),
	);
	await press(page, suggest ?? null);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-projects-role]").length, 7));
	assert.equal(saved.length, 0, "suggested roles are staged in the draft, not saved");
	// A nonempty draft asks before replacing it.
	await press(page, suggest ?? null);
	await waitFor(() => assert.ok(document.querySelector("[data-roles-suggest-confirm]") !== null));
	assert.match(document.querySelector("[data-roles-suggest-confirm]")?.textContent ?? "", /replaces the draft/);
	const cancel = [...document.querySelectorAll("[data-roles-suggest-confirm] button")].find(
		(button) => button.textContent === "Cancel",
	);
	await press(page, cancel ?? null);
	await waitFor(() => assert.equal(document.querySelector("[data-roles-suggest-confirm]"), null));
	assert.equal(document.querySelectorAll("[data-projects-role]").length, 7, "Cancel keeps the draft");

	// No offered model matches the suggested set: the button is disabled with an explanation, never an arbitrary fallback.
	page.render(null);
	page.render(
		<RolesEditor
			canEdit
			key="other"
			models={{ kind: "ready", rows: rowsWith("other-model") }}
			onSave={(next) => void saved.push([...next])}
			pending={false}
			roles={[]}
		/>,
	);
	await page.loaded();
	const disabledSuggest = [...document.querySelectorAll("button")].find((button) =>
		button.textContent?.includes("Use suggested roles"),
	);
	assert.equal(disabledSuggest?.disabled, true);
	assert.match(document.body.textContent ?? "", /No suggested role's model is offered here/);

	// Stored model not offered: kept and shown, saved back unchanged while non-model fields can still be edited.
	page.render(null);
	const stored: ModelRole = {
		name: "legacy",
		description: "Old role",
		model: { provider: "gone", model: "vanished", thinking: "off" } as unknown as ModelChoice,
	};
	page.render(
		<RolesEditor
			canEdit
			key="legacy"
			models={{ kind: "ready", rows: rowsWith("other-model") }}
			onSave={(next) => void saved.push([...next])}
			pending={false}
			roles={[stored]}
		/>,
	);
	await page.loaded();
	const described = field('[data-projects-role="legacy"] input[aria-label="What the role is for"]');
	await page.user.clear(described);
	await page.user.type(described, "Renamed purpose");
	await press(page, document.querySelector("[data-projects-roles-save]"));
	assert.equal(saved.at(-1)?.[0]?.description, "Renamed purpose");
	assert.deepEqual(saved.at(-1)?.[0]?.model, stored.model, "the stored model is not cleared or substituted");
});

it("renders read-only without Edit, shows model loading and failures distinctly and keeps a draft on a failed save", async () => {
	const page = await componentPage({
		as: "owner",
		expectErrors: "the plugin wraps Pi's tool cards and parts in component pages",
	});
	const coding = role("coding", { default: true, skills: ["requesting-code-review"] });
	page.render(
		<RolesEditor
			canEdit={false}
			models={{ kind: "ready", rows: rowsWith("m-one") }}
			onSave={() => {}}
			pending={false}
			roles={[coding]}
		/>,
	);
	await page.loaded();
	assert.match(document.body.textContent ?? "", /Only project editors can change roles/);
	assert.equal(document.querySelector("[data-projects-roles-save]"), null, "no Save without Edit");
	assert.equal(document.querySelector("[data-projects-role-add-backup]"), null, "no add controls without Edit");
	assert.equal(document.querySelector('[aria-label="Remove skill requesting-code-review"]'), null);
	assert.equal(field('[data-projects-role="coding"] input[aria-label="Role name"]').disabled, true);

	page.render(null);
	page.render(<RolesEditor canEdit models={{ kind: "loading" }} onSave={() => {}} pending={false} roles={[coding]} />);
	await page.loaded();
	assert.ok(document.querySelector('[data-roles-models="loading"]') !== null);
	assert.equal(document.querySelector("[data-projects-role-add-backup]")?.hasAttribute("disabled"), true);
	const snapshot = [...document.querySelectorAll("button")].find((button) => button.textContent === "Add role");
	assert.equal(snapshot?.disabled, true, "no new roles without model inventory");

	page.render(null);
	page.render(
		<RolesEditor
			canEdit
			models={{ kind: "failed", error: "providers unavailable" }}
			onSave={() => {}}
			pending={false}
			roles={[coding]}
		/>,
	);
	await page.loaded();
	assert.match(document.querySelector('[data-roles-models="failed"]')?.textContent ?? "", /providers unavailable/);

	// A failed save keeps the draft and shows the reason.
	page.render(null);
	page.render(
		<RolesEditor
			canEdit
			error="projects: the settings changed meanwhile"
			models={{ kind: "ready", rows: rowsWith("m-one") }}
			onSave={() => {}}
			pending={false}
			roles={[coding]}
		/>,
	);
	await page.loaded();
	const name = field('[data-projects-role="coding"] input[aria-label="Role name"]');
	await page.user.clear(name);
	await page.user.type(name, "coding-2");
	await page.loaded();
	assert.match(document.body.textContent ?? "", /the settings changed meanwhile/);
	assert.equal(name.value, "coding-2", "the typed draft stays after the failure");
});

it("surfaces an external edit to a dirty draft before replacing it, and reloads on request", async () => {
	const page = await componentPage({
		as: "owner",
		expectErrors: "the plugin wraps Pi's tool cards and parts in component pages",
	});
	const first = [role("coding", { default: true })];
	const second = [role("writing", { default: true })];
	let stage = first;
	function Harness() {
		const [roles, setRoles] = useState(first);
		return (
			<div>
				<button data-swap="" onClick={() => setRoles(second)} type="button">
					Swap
				</button>
				<RolesEditor
					canEdit
					models={{ kind: "ready", rows: rowsWith("m-one", "m-two") }}
					onSave={() => {
						stage = roles;
					}}
					pending={false}
					roles={roles}
				/>
			</div>
		);
	}
	page.render(<Harness />);
	await page.loaded();
	const name = field('[data-projects-role="coding"] input[aria-label="Role name"]');
	await page.user.clear(name);
	await page.user.type(name, "coding-draft");
	await page.loaded();
	// An external edit arrives while the draft is dirty: it is kept and the conflict is shown.
	await page.user.click(document.querySelector("[data-swap]")!);
	await waitFor(() => assert.ok(document.querySelector("[data-roles-conflict]") !== null));
	assert.equal(field('[data-projects-role="coding-draft"] input[aria-label="Role name"]').value, "coding-draft");
	const reload = [...document.querySelectorAll("[data-roles-conflict] button")].find(
		(button) => button.textContent === "Reload",
	);
	await press(page, reload ?? null);
	await waitFor(() => assert.equal(document.querySelector("[data-roles-conflict]"), null));
	assert.equal(document.querySelector('[data-projects-role="coding"]'), null, "Reload shows the external roles");
	assert.equal(document.querySelector('[data-projects-role="writing"]') !== null, true);
	void stage;
});

it("draws Pi's Project Orchestrator defaults page from its seeded settings thing, without an open session", async () => {
	const page = await componentPage({
		as: "owner",
		expectErrors: "the plugin wraps Pi's tool cards and parts in component pages",
	});
	const places = await page.things.placesIn(page.pi);
	const seeded = places.find((place) => place.kind === ProjectSettingsKind.name);
	assert.ok(seeded !== undefined, "the plugin seeds one settings thing in Pi");
	const draw = () => page.render(<ThingPart part="Settings" thing={seeded.thing} workspace={page.pi} />);
	draw();
	await waitFor(() => assert.ok(document.querySelector("[data-projects-general-settings]") !== null));
	assert.ok(document.querySelector("[data-roles-editor]") !== null, "the shared roles editor is drawn on the page");
	const text = document.body.textContent ?? "";
	for (const words of [
		"Default model roles",
		"Projects using Pi defaults follow these roles",
		"projects with their own roles are unaffected",
		"saved list empty: projects using Pi defaults use suggested roles",
		"Saved changes apply to projects using Pi defaults from their next routing decision",
		"Classifier routing for new projects",
		"Needs the Decision API plugin and a selected classifier model",
		"otherwise routes normally",
	]) {
		assert.ok(text.toLowerCase().includes(words.toLowerCase()), `the page says "${words}"`);
	}
	assert.equal(document.querySelectorAll("[data-projects-role]").length, 0, "Pi's defaults start empty");
	assert.ok(
		document.querySelector("[data-projects-auto-roles-preview]") !== null,
		"the page previews the automatic roles state (or why none can be shown)",
	);
	assert.ok(
		document.querySelector('[data-projects-general-settings] [role="checkbox"]') !== null,
		"the page draws the classifier routing switch",
	);
});

it("offers Save for an unchanged or empty project copy only when allowUnchangedSave is set", async () => {
	const page = await componentPage({
		as: "owner",
		expectErrors: "the plugin wraps Pi's tool cards and parts in component pages",
	});
	const saved: (readonly ModelRole[])[] = [];
	const roles = [role("coding", { default: true, skills: ["requesting-code-review"] })];
	const models = { kind: "ready" as const, rows: rowsWith("m-one") };
	// Ordinary editing: an unchanged draft has nothing to save.
	page.render(
		<RolesEditor
			canEdit
			models={models}
			onSave={(next) => void saved.push([...next])}
			pending={false}
			roles={roles}
		/>,
	);
	await page.loaded();
	const saveButton = () => document.querySelector<HTMLButtonElement>("[data-projects-roles-save]");
	assert.equal(saveButton()?.disabled, true, "no Save without a change");
	// A project copy may be saved as-is: the same roles become the project's own list.
	page.render(null);
	page.render(
		<RolesEditor
			allowUnchangedSave
			canEdit
			key="copy"
			models={models}
			onSave={(next) => void saved.push([...next])}
			pending={false}
			roles={roles}
		/>,
	);
	await page.loaded();
	assert.equal(saveButton()?.disabled, false, "Save is offered for the unchanged copy");
	await press(page, saveButton() ?? null);
	assert.equal(saved.length, 1);
	assert.deepEqual(
		saved[0],
		roles.map((one) => ({ ...one, level: "standard" })),
	);
	// An empty copy can be saved while Pi's defaults are empty: it selects an intentionally empty project list.
	page.render(null);
	page.render(
		<RolesEditor
			allowUnchangedSave
			canEdit
			key="empty-copy"
			models={models}
			onSave={(next) => void saved.push([...next])}
			pending={false}
			roles={[]}
		/>,
	);
	await page.loaded();
	assert.equal(saveButton()?.disabled, false, "Save is offered for an empty copy");
	await press(page, saveButton() ?? null);
	assert.equal(saved.length, 2);
	assert.deepEqual(saved[1], []);
});

it("edits role complexity levels: a level picker per role, grouped by family then level, adding levels for one base name", async () => {
	const page = await componentPage({
		as: "owner",
		expectErrors: "the plugin wraps Pi's tool cards and parts in component pages",
	});
	const saved: ModelRole[][] = [];
	const codingHigh = role("coding", { level: "high", default: true });
	const codingStandard = role("coding", { level: "standard" });
	const review = role("review", { level: "standard" });
	page.render(
		<RolesEditor
			canEdit
			models={{ kind: "ready", rows: rowsWith("m-one", "m-two") }}
			onSave={(next) => void saved.push([...next])}
			pending={false}
			roles={[codingHigh, review, codingStandard]}
		/>,
	);
	await page.loaded();
	const rows = () =>
		[...document.querySelectorAll("[data-projects-role]")].map((row) => [
			row.getAttribute("data-projects-role"),
			row.getAttribute("data-projects-role-level"),
		]);
	assert.deepEqual(
		rows(),
		[
			["coding", "standard"],
			["coding", "high"],
			["review", "standard"],
		],
		"rows are grouped by family and ordered by level",
	);
	const highRow = () =>
		document.querySelector<HTMLElement>('[data-projects-role="coding"][data-projects-role-level="high"]');
	const reviewRow = () =>
		document.querySelector<HTMLElement>('[data-projects-role="review"][data-projects-role-level="standard"]');
	const highSelect = highRow()?.querySelector<HTMLSelectElement>('select[aria-label="Complexity level"]');
	const reviewSelect = reviewRow()?.querySelector<HTMLSelectElement>('select[aria-label="Complexity level"]');
	assert.equal(highSelect?.value, "high");
	assert.equal(reviewSelect?.value, "standard");
	// Add another level for the same base name: the next unused level is added and the save keeps each level.
	await press(page, highRow()?.querySelector<HTMLElement>("[data-projects-role-add-level]") ?? null);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-projects-role]").length, 4));
	assert.deepEqual(rows(), [
		["coding", "minimal"],
		["coding", "standard"],
		["coding", "high"],
		["review", "standard"],
	]);
	// Changing a row's level picker updates that entry only.
	fireEvent.change(reviewRow()!.querySelector<HTMLSelectElement>('select[aria-label="Complexity level"]')!, {
		target: { value: "high" },
	});
	await waitFor(() =>
		assert.ok(document.querySelector('[data-projects-role="review"][data-projects-role-level="high"]') !== null),
	);
	await press(page, document.querySelector("[data-projects-roles-save]"));
	assert.equal(saved.length, 1);
	assert.deepEqual(
		saved[0]!.map((one) => [one.name, one.level ?? "standard"]),
		[
			["coding", "high"],
			["review", "high"],
			["coding", "standard"],
			["coding", "minimal"],
		],
	);
	const defaults = saved[0]!.filter((one) => one.default === true);
	assert.equal(defaults.length, 1, "only one role is the default across all levels");
	assert.equal(defaults[0]?.name, "coding");
	assert.equal(defaults[0]?.level, "high");
});
