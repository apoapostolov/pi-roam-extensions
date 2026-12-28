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
	page.render(
		<div style={{ position: "absolute", right: 40, top: 400 }}>
			<PromptIdeasButton {...props} />
		</div>,
	);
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

it("floats the pill inside the composer's upper right corner and opens its panel upward", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(
		<div>
			<div
				data-test-composer=""
				style={{ position: "absolute", left: 160, top: 120, width: 480, height: 170, background: "#eef" }}
			>
				<textarea aria-label="Message" style={{ position: "absolute", left: 8, top: 8, width: 440, height: 110 }} />
				<button style={{ position: "absolute", right: 8, bottom: 8 }} type="button">
					Send
				</button>
			</div>
			{/* The composer slot draws the pill in its own row under the frame. */}
			<div data-test-below="" style={{ position: "absolute", left: 160, top: 300 }}>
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
	const wrapper = document.querySelector("[data-genui-prompt-ideas]") as HTMLElement;
	const pill = wrapper.querySelector("button") as HTMLElement;
	await waitFor(() => assert.equal(getComputedStyle(wrapper).position, "fixed"));
	const c = composer.getBoundingClientRect();
	const w = wrapper.getBoundingClientRect();
	// The pill floats over the composer box, 8px in from its top and right edges (not in the row below it).
	assert.ok(Math.abs(w.top - (c.top + 8)) <= 2, `pill top ${w.top} vs ${c.top + 8}`);
	assert.ok(Math.abs(c.right - w.right - 5) <= 1, `pill right gap ${c.right - w.right}`);
	assert.ok(w.bottom <= c.bottom, "pill inside the composer box");
	const rowTop = (document.querySelector("[data-test-below]") as HTMLElement).getBoundingClientRect().top;
	assert.ok(w.bottom < rowTop, "pill not left in the row below");
	await page.user.click(pill);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-prompt-panel]") !== null));
	const panel = document.querySelector("[data-genui-prompt-panel]") as HTMLElement;
	const p = panel.getBoundingClientRect();
	// The panel opens upward, never downward: its bottom sits just above the pill, right-aligned with it.
	assert.ok(Math.abs(p.right - w.right) <= 1, `panel right ${p.right} vs ${w.right}`);
	assert.ok(p.bottom <= w.top + 0.5, `panel above the pill (${p.bottom} vs ${w.top})`);
	assert.ok(p.bottom >= w.top - 10, "panel close to the pill");
	assert.ok(p.top >= 0, "panel on screen");
	assert.equal(panel.parentElement, document.body, "panel is portaled to the body, above chips");
	const z = Number(getComputedStyle(panel).zIndex);
	assert.ok(z >= 1000000, `panel z-order high: ${z}`);
	assert.equal(getComputedStyle(panel).position, "fixed");
});
