// Session Highlight's settings in the person's settings: the twelve themes with up to 8 colors each pick one and the
// theme row under Appearance follows; the auto rules editor saves, edits and deletes a rule template.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { HighlightThemeRow, SessionHighlightSettings } from "../settings.tsx";
import { THEMES } from "../themes.ts";

const settings = () => document.querySelector<HTMLElement>("[data-session-highlight-settings]");
const themeInput = (id: string) => document.querySelector<HTMLInputElement>(`[data-session-highlight-theme="${id}"]`);

it("shows every theme with its 10 colors and saves the picked theme for the theme row", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(
		<>
			<SessionHighlightSettings />
			<HighlightThemeRow description="The palette for highlighting sessions." label="Highlight theme" />
		</>,
	);
	await waitFor(() => assert.ok(settings() !== null, "the settings section is drawn"));

	const cards = [...document.querySelectorAll("[data-session-highlight-theme]")];
	assert.equal(cards.length, THEMES.length, "every theme is offered");
	assert.equal(cards.length, 20);
	for (const theme of THEMES) {
		const input = themeInput(theme.id);
		assert.ok(input !== null, `${theme.name} is offered`);
		const card = input.closest("label");
		assert.ok(card !== null, `${theme.name} is a card`);
		const swatches = card.querySelectorAll("[data-session-highlight-theme-color]");
		assert.equal(swatches.length, 10, `${theme.name} shows its 10 colors`);
		assert.match(card.textContent ?? "", new RegExp(theme.name));
	}
	assert.equal(themeInput("office")?.checked, true, "Office is the default theme");
	assert.equal(themeInput("grayscale")?.checked, false);
	const row = document.querySelector<HTMLElement>("[data-session-highlight-theme-choice]");
	assert.ok(row !== null, "the Highlight theme row is drawn");
	assert.match(row.textContent ?? "", /Office/);
	assert.match(row.textContent ?? "", /Highlight theme/);

	// Pick Grayscale from the theme cards: the card and the Appearance row both show it.
	const grayscale = themeInput("grayscale");
	const grayscaleCard = grayscale?.closest("label");
	assert.ok(grayscaleCard != null);
	await page.user.click(grayscaleCard);
	await waitFor(() => assert.equal(themeInput("grayscale")?.checked, true));
	assert.equal(themeInput("office")?.checked, false);
	await waitFor(() => assert.match(row.textContent ?? "", /Grayscale/));
	// The form's palette follows the active theme.
	const formSwatch = document.querySelector("[data-session-highlight-color]");
	assert.equal(
		formSwatch?.getAttribute("data-session-highlight-color"),
		"#1A1A1A",
		"the form shows the Grayscale palette",
	);

	// And pick Purple from the Appearance row's menu.
	await page.user.click(row);
	const option = await waitFor(() => {
		const found = document.querySelector<HTMLElement>('[data-pick-option="purple"]');
		assert.ok(found !== null, "the theme menu offers Purple");
		return found;
	});
	await page.user.click(option);
	await waitFor(() => assert.equal(themeInput("purple")?.checked, true));
	await waitFor(() => assert.match(row.textContent ?? "", /Purple/));
});

it("saves an auto rule template, edits its keywords and deletes it", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(<SessionHighlightSettings />);
	await waitFor(() => assert.ok(settings() !== null));
	assert.ok(document.querySelector("[data-session-highlight-no-rules]") !== null, "no rules yet");
	const rules = () => [...document.querySelectorAll<HTMLElement>("[data-session-highlight-rule]")];
	assert.equal(rules().length, 0);

	const keywords = document.querySelector<HTMLInputElement>("[data-session-highlight-form-keywords]");
	assert.ok(keywords !== null, "the rule form has keywords");
	const save = document.querySelector<HTMLButtonElement>("[data-session-highlight-rule-save]");
	assert.ok(save !== null);
	assert.equal(save.disabled, true, "Save waits for keywords");
	await page.user.type(keywords, "bug, urgent");
	await waitFor(() => assert.equal(save.disabled, false));
	await page.user.click(document.querySelector('[data-session-highlight-color="#4472C4"]') ?? document.body);
	const iconSearch = document.querySelector<HTMLInputElement>("[data-session-highlight-glyph-search]");
	assert.ok(iconSearch !== null, "the icon search is drawn");
	await page.user.type(iconSearch, "star");
	const starIcon = await waitFor(() => {
		const found = document.querySelector<HTMLElement>('[data-session-highlight-glyph="star"]');
		assert.ok(found !== null, "the search offers the star icon");
		return found;
	});
	await page.user.click(starIcon);
	await page.user.click(document.querySelector("[data-session-highlight-form-bold]") ?? document.body);
	await page.user.click(save);

	await waitFor(() => assert.equal(rules().length, 1, "the rule is listed"));
	const row = rules()[0] as HTMLElement;
	assert.match(row.textContent ?? "", /bug urgent/);
	assert.equal(
		row.querySelector("[data-session-highlight-rule-color]")?.getAttribute("data-session-highlight-rule-color"),
		"#4472C4",
	);
	const ruleGlyph = row.querySelector("[data-session-highlight-rule-glyph]");
	assert.equal(ruleGlyph?.getAttribute("data-session-highlight-rule-glyph"), "star");
	assert.ok(ruleGlyph?.querySelector("svg") !== null, "the rule shows its Phosphor icon");
	assert.ok(row.querySelector("[data-session-highlight-rule-bold]") !== null, "bold is marked on the rule");
	assert.match(document.body.textContent ?? "", /Saved rule for bug urgent\./);

	// Edit: the form loads the rule; change its keywords to "bug" and save.
	await page.user.click(row.querySelector("[data-session-highlight-rule-edit]") ?? row);
	await waitFor(() => assert.equal(keywords.value, "bug urgent"));
	assert.match(document.body.textContent ?? "", /Edit rule/);
	await page.user.clear(keywords);
	await page.user.type(keywords, "bug");
	await waitFor(() => assert.equal(save.disabled, false));
	await page.user.click(save);
	await waitFor(() =>
		assert.equal(rules()[0]?.querySelector("[data-session-highlight-rule-text]")?.textContent, "bug"),
	);
	assert.equal(rules().length, 1, "editing changes the rule, never adds one");
	assert.equal(
		rules()[0]
			?.querySelector("[data-session-highlight-rule-color]")
			?.getAttribute("data-session-highlight-rule-color"),
		"#4472C4",
		"the template stays",
	);

	// Delete: the rule goes and the empty note is back.
	await page.user.click(rules()[0]?.querySelector("[data-session-highlight-rule-delete]") ?? document.body);
	await waitFor(() => assert.equal(rules().length, 0));
	assert.ok(document.querySelector("[data-session-highlight-no-rules]") !== null, "the empty note returns");
});
