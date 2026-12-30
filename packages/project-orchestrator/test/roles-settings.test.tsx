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

/** Waits in real time for pointer-close timers and paint. */
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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

it("draws Pi's Project Orchestrator defaults page as semantic H2 sections with concise hints", async () => {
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
	const general = document.querySelector("[data-projects-general-settings]")!;
	const headings = [...general.querySelectorAll<HTMLHeadingElement>("h2")];
	assert.deepEqual(
		headings.map((heading) => heading.textContent),
		["Roles (Default Models)", "Classification of Worker Roles"],
		"both section titles are semantic H2 headings with the requested wording",
	);
	assert.equal(general.querySelectorAll("h3").length, 0, "the old small h3 row headings are gone");
	const text = document.body.textContent ?? "";
	for (const words of [
		"Roles (Default Models)",
		"Projects using Pi defaults follow these roles",
		"projects with their own roles are unaffected",
		"saved list empty: projects using Pi defaults use suggested roles",
		"Classification of Worker Roles",
	]) {
		assert.ok(text.toLowerCase().includes(words.toLowerCase()), `the page says "${words}"`);
	}
	const classifierHint = [...general.querySelectorAll("span")].find(
		(span) => span.textContent === "Needs the Decision API and a selected classifier model.",
	);
	assert.ok(classifierHint !== undefined, "the classifier hint is shortened to the exact sentence");
	const note = [...general.querySelectorAll("span")].find(
		(span) =>
			span.textContent ===
			"Projects using Pi defaults follow these roles; projects with their own roles are unaffected.",
	);
	assert.ok(note !== undefined);
	const headingSize = parseFloat(getComputedStyle(headings[0]!).fontSize);
	assert.ok(
		headingSize > parseFloat(getComputedStyle(note).fontSize),
		"the semantic H2 headings are larger than the row notes",
	);
	for (const stale of [
		"Default model roles",
		"Classifier routing for new projects",
		"Saved changes apply to projects using Pi defaults",
		"Default role",
		"otherwise routes normally",
		"Needs the Decision API plugin",
	]) {
		assert.ok(!text.toLowerCase().includes(stale.toLowerCase()), `the page no longer says "${stale}"`);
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

it("hides the default-role health line when asked and shows the short skill note override", async () => {
	const page = await componentPage({
		as: "owner",
		expectErrors: "the plugin wraps Pi's tool cards and parts in component pages",
	});
	const coding = role("coding", { default: true });
	const models = { kind: "ready" as const, rows: rowsWith("m-one") };
	page.render(<RolesEditor canEdit models={models} onSave={() => {}} pending={false} roles={[coding]} />);
	await page.loaded();
	const shown = document.body.textContent ?? "";
	assert.ok(
		shown.includes("Default role \u201ccoding\u201d: model offered."),
		"the shared editor keeps the health line",
	);
	assert.ok(
		shown.includes("Up to 12 exact names, matched where each thread runs"),
		"the project editor keeps the long note",
	);
	page.render(null);
	page.render(
		<RolesEditor
			canEdit
			key="global"
			models={models}
			onSave={() => {}}
			pending={false}
			roles={[coding]}
			showDefaultHealth={false}
			skillNote="Up to 12 skills."
		/>,
	);
	await page.loaded();
	const hidden = document.body.textContent ?? "";
	assert.ok(!hidden.includes("Default role"), "the default-role health hint is omitted");
	assert.ok(hidden.includes("Up to 12 skills."), "the short skill limit hint is shown");
	assert.ok(!hidden.includes("Up to 12 exact names, matched where"), "the long skill limit hint is replaced");
});

it("suggests skills on focus with filtering, arrow keys, Escape and a non-trapping Tab completion", async () => {
	const page = await componentPage({
		as: "owner",
		expectErrors: "the plugin wraps Pi's tool cards and parts in component pages",
	});
	const suggestions = [
		{ name: "review", description: "Review a change" },
		{ name: "requesting-code-review", description: "Request a review" },
		{ name: "systematic-debugging", description: "Debug systematically" },
		{ name: "review", description: "Duplicate names stay one suggestion" },
		{ name: "already-taken", description: "Already on this role" },
	];
	const coding = role("coding", { skills: ["already-taken"] });
	page.render(
		<RolesEditor
			canEdit
			models={{ kind: "ready", rows: rowsWith("m-one") }}
			onSave={() => {}}
			pending={false}
			roles={[coding]}
			skillSuggestions={suggestions}
		/>,
	);
	await page.loaded();
	const entry = field('[data-projects-role="coding"] input[aria-label^="Skill name"]');
	assert.equal(entry.getAttribute("role"), "combobox");
	assert.equal(entry.getAttribute("aria-autocomplete"), "list");
	assert.equal(entry.getAttribute("aria-expanded"), "false");
	const options = () =>
		[...document.querySelectorAll("[data-projects-role-skill-option]")].map((option) =>
			option.getAttribute("data-projects-role-skill-option"),
		);
	await page.user.click(entry);
	await page.loaded();
	assert.equal(entry.getAttribute("aria-expanded"), "true");
	const listbox = document.querySelector('[role="listbox"][aria-label="Suggested skills"]');
	assert.ok(listbox !== null, "the suggestion listbox is labelled");
	assert.deepEqual(options(), ["requesting-code-review", "review", "systematic-debugging"]);
	await page.user.type(entry, "r");
	await page.loaded();
	assert.deepEqual(options(), ["requesting-code-review", "review"], "typing filters suggestions");
	await page.user.keyboard("{ArrowDown}");
	await waitFor(() =>
		assert.equal(
			entry.getAttribute("aria-activedescendant"),
			document.querySelector('[data-projects-role-skill-option="requesting-code-review"]')?.id,
		),
	);
	assert.equal(
		document
			.querySelector('[data-projects-role-skill-option="requesting-code-review"]')
			?.getAttribute("aria-selected"),
		"true",
	);
	await page.user.keyboard("{ArrowDown}");
	await waitFor(() =>
		assert.equal(
			document.querySelector('[data-projects-role-skill-option="review"]')?.getAttribute("aria-selected"),
			"true",
		),
	);
	await page.user.keyboard("{ArrowUp}");
	await waitFor(() =>
		assert.equal(
			document
				.querySelector('[data-projects-role-skill-option="requesting-code-review"]')
				?.getAttribute("aria-selected"),
			"true",
		),
	);
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.equal(entry.getAttribute("aria-expanded"), "false"));
	assert.equal(document.querySelector('[role="listbox"]'), null, "Escape closes the suggestion list");
	await page.user.keyboard("{ArrowDown}");
	await waitFor(() => assert.equal(entry.getAttribute("aria-expanded"), "true"));
	assert.equal(entry.value, "r", "arrow keys reopen the list without changing the typed text");
	await page.user.keyboard("{Tab}");
	await waitFor(() => assert.equal(entry.value, "requesting-code-review"));
	assert.equal(document.activeElement, entry, "the first Tab completes the first visible match in place");
	await page.user.keyboard("{Enter}");
	await waitFor(() =>
		assert.ok(document.querySelector('[data-projects-role-skill="requesting-code-review"]') !== null),
	);
	assert.equal(entry.value, "", "Enter adds the completed skill and clears the field");
	await page.user.type(entry, "sys");
	await page.loaded();
	assert.deepEqual(options(), ["systematic-debugging"]);
	await page.user.keyboard("{Tab}");
	await waitFor(() => assert.equal(entry.value, "systematic-debugging"));
	assert.equal(document.activeElement, entry);
	await page.user.keyboard("{Tab}");
	await waitFor(() => assert.notEqual(document.activeElement, entry, "the next Tab navigates normally"));
	assert.equal(
		document.querySelector('[data-projects-role-skill="systematic-debugging"]'),
		null,
		"Tab completes only; Enter or the add button adds",
	);
});

it("shows skills on hover, adds by click, keeps exact manual names on no match and never duplicates", async () => {
	const page = await componentPage({
		as: "owner",
		expectErrors: "the plugin wraps Pi's tool cards and parts in component pages",
	});
	const suggestions = [
		{ name: "systematic-debugging", description: "Debug systematically" },
		{ name: "review", description: "Review a change" },
	];
	const coding = role("coding", { skills: ["review"] });
	page.render(
		<RolesEditor
			canEdit
			models={{ kind: "ready", rows: rowsWith("m-one") }}
			onSave={() => {}}
			pending={false}
			roles={[coding]}
			skillSuggestions={suggestions}
		/>,
	);
	await page.loaded();
	const entry = field('[data-projects-role="coding"] input[aria-label^="Skill name"]');
	const optionNames = () =>
		[...document.querySelectorAll("[data-projects-role-skill-option]")].map((option) =>
			option.getAttribute("data-projects-role-skill-option"),
		);
	await page.user.hover(entry);
	await page.loaded();
	assert.equal(entry.getAttribute("aria-expanded"), "true", "hover shows the suggestions");
	assert.deepEqual(optionNames(), ["systematic-debugging"], "already added skills are not suggested");
	await page.user.click(document.querySelector('[data-projects-role-skill-option="systematic-debugging"]')!);
	await waitFor(() => assert.ok(document.querySelector('[data-projects-role-skill="systematic-debugging"]') !== null));
	assert.equal(entry.value, "", "clicking a suggestion adds it and clears the field");
	await page.user.click(entry);
	await page.user.type(entry, "custom-manual");
	await page.loaded();
	assert.equal(document.querySelector('[role="listbox"]'), null, "a non-matching query shows no suggestions");
	assert.match(document.querySelector("[data-projects-role-skill-no-match]")?.textContent ?? "", /No matching skills/);
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.ok(document.querySelector('[data-projects-role-skill="custom-manual"]') !== null));
	await page.user.type(entry, "review");
	await page.loaded();
	await page.user.keyboard("{Enter}");
	await page.loaded();
	assert.equal(
		document.querySelectorAll('[data-projects-role-skill="review"]').length,
		1,
		"typing an existing skill does not add a duplicate",
	);
	assert.equal(document.querySelector("[data-roles-problem]"), null, "no duplicate validation problem appears");
	// Without inventory, the field still accepts an intentional exact name.
	page.render(null);
	page.render(
		<RolesEditor
			canEdit
			key="empty-inventory"
			models={{ kind: "ready", rows: rowsWith("m-one") }}
			onSave={() => {}}
			pending={false}
			roles={[role("plain")]}
			skillSuggestions={[]}
		/>,
	);
	await page.loaded();
	const plainEntry = field('[data-projects-role="plain"] input[aria-label^="Skill name"]');
	await page.user.click(plainEntry);
	await page.user.hover(plainEntry);
	await page.loaded();
	assert.equal(document.querySelector('[role="listbox"]'), null);
	assert.equal(document.querySelector("[data-projects-role-skill-no-match]"), null);
	await page.user.type(plainEntry, "manual-only");
	await page.user.keyboard("{Enter}");
	await waitFor(() =>
		assert.ok(
			document.querySelector('[data-projects-role="plain"] [data-projects-role-skill="manual-only"]') !== null,
		),
	);
});

it("enforces the skill max and hides suggestions once the limit is reached", async () => {
	const page = await componentPage({
		as: "owner",
		expectErrors: "the plugin wraps Pi's tool cards and parts in component pages",
	});
	const eleven = role("coding", {
		skills: Array.from({ length: ROLE_SKILLS_MAX - 1 }, (_, at) => `skill-${at}`),
	});
	page.render(
		<RolesEditor
			canEdit
			models={{ kind: "ready", rows: rowsWith("m-one") }}
			onSave={() => {}}
			pending={false}
			roles={[eleven]}
			skillSuggestions={[{ name: "twelfth", description: "The last allowed skill" }]}
		/>,
	);
	await page.loaded();
	const entry = field('[data-projects-role="coding"] input[aria-label^="Skill name"]');
	await page.user.click(entry);
	await page.loaded();
	assert.deepEqual(
		[...document.querySelectorAll("[data-projects-role-skill-option]")].map((option) =>
			option.getAttribute("data-projects-role-skill-option"),
		),
		["twelfth"],
	);
	await page.user.click(document.querySelector('[data-projects-role-skill-option="twelfth"]')!);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-projects-role-skill]").length, ROLE_SKILLS_MAX));
	assert.equal(entry.disabled, true, "the entry is disabled at the max");
	assert.equal(document.querySelector('[role="listbox"]'), null);
	assert.equal(document.querySelector("[data-projects-role-skill-no-match]"), null);
});

it("keeps hover-only suggestions open across the popup gap and preserves keyboard dismissal", async () => {
	const page = await componentPage({
		as: "owner",
		expectErrors: "the plugin wraps Pi's tool cards and parts in component pages",
	});
	const suggestions = [
		{ name: "review", description: "Review a change" },
		{ name: "systematic-debugging", description: "Debug systematically" },
	];
	page.render(
		<div>
			<button data-outside="" type="button">
				Outside
			</button>
			<RolesEditor
				canEdit
				models={{ kind: "ready", rows: rowsWith("m-one") }}
				onSave={() => {}}
				pending={false}
				roles={[role("coding")]}
				skillSuggestions={suggestions}
			/>
		</div>,
	);
	await page.loaded();
	const entry = field('[data-projects-role="coding"] input[aria-label^="Skill name"]');
	const outside = document.querySelector<HTMLElement>("[data-outside]")!;
	const popup = () => document.querySelector("[data-projects-role-skill-suggestions]") !== null;
	const option = () => document.querySelector<HTMLElement>('[data-projects-role-skill-option="systematic-debugging"]');
	await page.user.hover(entry);
	await page.loaded();
	assert.equal(entry.getAttribute("aria-expanded"), "true", "hover opens the popup");
	assert.ok(popup());
	const entryRect = entry.getBoundingClientRect();
	const optionRect = option()!.getBoundingClientRect();
	const gapPoint = {
		x: entryRect.left + entryRect.width / 2,
		y: entryRect.bottom + Math.max(1, (optionRect.top - entryRect.bottom) / 2),
	};
	await page.user.mouse.move(gapPoint);
	await pause(220);
	assert.ok(popup(), "the popup stays open while the pointer crosses the gap to it");
	assert.equal(entry.getAttribute("aria-expanded"), "true");
	await page.user.mouse.move(option()!);
	await pause(60);
	assert.ok(popup(), "the popup stays open when the pointer reaches an option");
	const outsideRect = outside.getBoundingClientRect();
	await page.user.mouse.move({ x: outsideRect.left + 2, y: outsideRect.top + 2 });
	await waitFor(() => assert.equal(entry.getAttribute("aria-expanded"), "false"));
	assert.ok(!popup(), "leaving the field closes the hover-only list");
	// Clicking an option adds it and focuses the field for keyboard use.
	await page.user.hover(entry);
	await page.loaded();
	await page.user.click(option()!);
	await waitFor(() => assert.ok(document.querySelector('[data-projects-role-skill="systematic-debugging"]') !== null));
	// Keyboard dismissal stays closed even when the pointer re-enters the field.
	assert.equal(entry.getAttribute("aria-expanded"), "true");
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.equal(entry.getAttribute("aria-expanded"), "false"));
	await page.user.mouse.move({ x: outsideRect.left + 2, y: outsideRect.top + 2 });
	await pause(40);
	await page.user.hover(entry);
	await pause(200);
	assert.equal(entry.getAttribute("aria-expanded"), "false", "hovering does not undo Escape");
	assert.ok(!popup());
});

it("clears hover state when the field blurs within the hover-close grace", async () => {
	const page = await componentPage({
		as: "owner",
		expectErrors: "the plugin wraps Pi's tool cards and parts in component pages",
	});
	page.render(
		<div>
			<button data-outside="" type="button">
				Outside
			</button>
			<RolesEditor
				canEdit
				models={{ kind: "ready", rows: rowsWith("m-one") }}
				onSave={() => {}}
				pending={false}
				roles={[role("coding")]}
				skillSuggestions={[{ name: "review", description: "Review a change" }]}
			/>
		</div>,
	);
	await page.loaded();
	const entry = field('[data-projects-role="coding"] input[aria-label^="Skill name"]');
	const outside = document.querySelector<HTMLButtonElement>("[data-outside]")!;
	await page.user.click(entry);
	await page.loaded();
	assert.equal(entry.getAttribute("aria-expanded"), "true", "focus and hover open the popup");
	const outsideRect = outside.getBoundingClientRect();
	// Leave the field (starting the close grace) and blur to the outside control within that grace.
	await page.user.mouse.move({ x: outsideRect.left + 2, y: outsideRect.top + 2 });
	outside.focus();
	assert.notEqual(document.activeElement, entry, "the field is blurred");
	await pause(220);
	assert.equal(entry.getAttribute("aria-expanded"), "false", "the popup closes after the blur");
	assert.equal(document.querySelector("[data-projects-role-skill-suggestions]"), null);
});

it("keeps a keyboard highlight selected when hover closes after the pointer leaves", async () => {
	const page = await componentPage({
		as: "owner",
		expectErrors: "the plugin wraps Pi's tool cards and parts in component pages",
	});
	page.render(
		<div>
			<button data-outside="" type="button">
				Outside
			</button>
			<RolesEditor
				canEdit
				models={{ kind: "ready", rows: rowsWith("m-one") }}
				onSave={() => {}}
				pending={false}
				roles={[role("coding")]}
				skillSuggestions={[
					{ name: "review", description: "Review a change" },
					{ name: "requesting-code-review", description: "Request a review" },
				]}
			/>
		</div>,
	);
	await page.loaded();
	const entry = field('[data-projects-role="coding"] input[aria-label^="Skill name"]');
	const outside = document.querySelector<HTMLButtonElement>("[data-outside]")!;
	await page.user.click(entry);
	await page.user.type(entry, "rev");
	await page.loaded();
	const options = () =>
		[...document.querySelectorAll("[data-projects-role-skill-option]")].map((option) =>
			option.getAttribute("data-projects-role-skill-option"),
		);
	assert.deepEqual(options(), ["review", "requesting-code-review"]);
	const outsideRect = outside.getBoundingClientRect();
	// Pointer leaves (grace starts), then ArrowDown within the grace highlights review while focus remains.
	await page.user.mouse.move({ x: outsideRect.left + 2, y: outsideRect.top + 2 });
	await page.user.keyboard("{ArrowDown}");
	await pause(220);
	assert.equal(document.activeElement, entry, "the field remains focused");
	const review = document.querySelector<HTMLElement>('[data-projects-role-skill-option="review"]');
	assert.equal(review?.getAttribute("aria-selected"), "true", "the keyboard highlight survives the hover timeout");
	assert.equal(entry.getAttribute("aria-activedescendant"), review?.id);
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.ok(document.querySelector('[data-projects-role-skill="review"]') !== null));
	assert.equal(entry.value, "", "Enter adds the highlighted option, not the raw typed prefix");
	assert.equal(document.querySelector('[data-projects-role-skill="rev"]'), null);
	assert.equal(entry.getAttribute("aria-expanded"), "true", "focus keeps the remaining suggestions open");
});

it("scrolls the highlighted option into view in an overflowing list without moving the document", async () => {
	const page = await componentPage({
		as: "owner",
		expectErrors: "the plugin wraps Pi's tool cards and parts in component pages",
	});
	const suggestions = Array.from({ length: 24 }, (_, at) => ({
		name: `skill-${String(at).padStart(2, "0")}`,
		description: `Description for skill number ${at}`,
	}));
	page.render(
		<div style={{ height: "2200px", paddingBlockStart: "300px" }}>
			<RolesEditor
				canEdit
				models={{ kind: "ready", rows: rowsWith("m-one") }}
				onSave={() => {}}
				pending={false}
				roles={[role("coding")]}
				skillSuggestions={suggestions}
			/>
		</div>,
	);
	await page.loaded();
	const entry = field('[data-projects-role="coding"] input[aria-label^="Skill name"]');
	await page.user.click(entry);
	await page.loaded();
	const panel = document.querySelector<HTMLElement>("[data-projects-role-skill-panel]");
	assert.ok(panel !== null, "the suggestions draw inside a capped panel");
	assert.ok(panel.scrollHeight > panel.clientHeight, "the clipped list overflows its panel");
	// Park the pointer away from the list so only the keyboard drives the active option.
	await page.user.mouse.move({ x: 1, y: 1 });
	await pause(180);
	window.scrollTo(0, 180);
	await pause(40);
	const documentBefore = window.scrollY;
	assert.equal(documentBefore, 180);
	for (let at = 0; at < 19; at += 1) await page.user.keyboard("{ArrowDown}");
	await pause(50);
	const selected = [...document.querySelectorAll('[data-projects-role-skill-option][aria-selected="true"]')].map(
		(option) => option.getAttribute("data-projects-role-skill-option"),
	);
	assert.deepEqual(selected, ["skill-18"], `selected option after 19 ArrowDown: ${selected.join(",")}`);
	const active = document.querySelector<HTMLElement>('[data-projects-role-skill-option="skill-18"]')!;
	const panelRect = panel.getBoundingClientRect();
	const activeRect = active.getBoundingClientRect();
	assert.ok(panel.scrollTop > 0, "the panel scrolled to reveal the highlighted option");
	assert.ok(
		activeRect.top >= panelRect.top - 1 && activeRect.bottom <= panelRect.bottom + 1,
		"the highlighted option is visible inside the capped panel",
	);
	assert.equal(window.scrollY, documentBefore, "highlighting suggestions leaves the document scroll untouched");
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
