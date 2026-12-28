import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { PromptIdeasButton } from "../prompt-button.tsx";
import { PROMPTS_KEY, SHIPPED_PROMPTS } from "../prompts.ts";

it("the ✦ button opens the ideas panel, inserts a template's text at the caret, keeps the focus and saves a prompt", async () => {
	localStorage.removeItem(PROMPTS_KEY);
	const page = await componentPage({ as: "editor" });
	const inserted: string[] = [];
	let focuses = 0;
	const props = {
		where: {},
		insert: (value: string | readonly unknown[]) => void inserted.push(String(value)),
		focus: () => {
			focuses += 1;
		},
	} as unknown as ComposerButtonProps;
	page.render(<PromptIdeasButton {...props} />);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-prompt-ideas]") !== null));
	const root = document.querySelector("[data-genui-prompt-ideas]") as HTMLElement;
	assert.match(root.textContent ?? "", /Ideas/);
	assert.equal(document.querySelector("[data-genui-prompt-panel]"), null);
	await page.user.click(root.querySelector("button") as HTMLElement);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-prompt-panel]") !== null));
	const panel = document.querySelector("[data-genui-prompt-panel]") as HTMLElement;
	for (const template of SHIPPED_PROMPTS) assert.ok(panel.textContent?.includes(template.title), template.title);
	// Pick the first template: its text (with its [blanks]) goes into the message, the panel closes, focus returns.
	const trip = [...panel.querySelectorAll("button")].find((b) =>
		b.textContent?.includes("Trip planner"),
	) as HTMLElement;
	await page.user.click(trip);
	await waitFor(() => assert.equal(inserted.length, 1));
	assert.equal(inserted[0], SHIPPED_PROMPTS[0]?.text);
	assert.equal(focuses, 1);
	await waitFor(() => assert.equal(document.querySelector("[data-genui-prompt-panel]"), null));
	// Save a prompt of one's own: it lands in the saved list and the store.
	await page.user.click(root.querySelector("button") as HTMLElement);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-prompt-panel]") !== null));
	const panel2 = document.querySelector("[data-genui-prompt-panel]") as HTMLElement;
	const input = panel2.querySelector("input") as HTMLInputElement;
	await page.user.type(input, "Chart my week");
	const saveButton = [...panel2.querySelectorAll("button")].find((b) => b.textContent === "Save") as HTMLElement;
	await page.user.click(saveButton);
	await waitFor(() =>
		assert.ok((document.querySelector("[data-genui-prompt-panel]")?.textContent ?? "").includes("Chart my week")),
	);
	assert.match(localStorage.getItem(PROMPTS_KEY) ?? "", /Chart my week/);
	localStorage.removeItem(PROMPTS_KEY);
});

it("opens its panel in the upper right corner inside the composer container", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(
		<div data-test-composer="" style={{ position: "absolute", left: 160, top: 120, width: 480, height: 240 }}>
			<textarea aria-label="Message" style={{ width: "100%", height: 120 }} />
			<div style={{ display: "flex", justifyContent: "flex-end" }}>
				<PromptIdeasButton
					{...({
						where: {},
						insert: () => undefined,
						focus: () => undefined,
					} as unknown as ComposerButtonProps)}
				/>
			</div>
		</div>,
	);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-prompt-ideas]") !== null));
	const composer = document.querySelector("[data-test-composer]") as HTMLElement;
	const pill = document.querySelector("[data-genui-prompt-ideas] button") as HTMLElement;
	await page.user.click(pill);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-prompt-panel]") !== null));
	const panel = document.querySelector("[data-genui-prompt-panel]") as HTMLElement;
	const c = composer.getBoundingClientRect();
	const p = panel.getBoundingClientRect();
	// Upper right corner inside the container: 8px in from the top and the right edge.
	assert.ok(Math.abs(p.top - (c.top + 8)) <= 2, `top ${p.top} vs ${c.top + 8}`);
	assert.ok(Math.abs(c.right - p.right - 8) <= 2, `right gap ${c.right - p.right}`);
	assert.ok(p.left >= c.left && p.bottom <= c.bottom + 1, "panel inside the container");
	assert.equal(getComputedStyle(panel).position, "fixed");
});
