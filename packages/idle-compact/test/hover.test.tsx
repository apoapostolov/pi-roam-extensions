// The idle-compact UI in the page: the rows added to the context section's dl, the full-width outline Compact now
// button with its glyph, the popover injector that follows the context trigger, and the footer target helper.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { createElement, Fragment, useRef, useState } from "react";
import { emptyIdleCompactState } from "../contract.ts";
import { ContextPopoverInjector, idleFooterTarget } from "../hover.tsx";
import { IdleCompactAction, IdleCompactRows } from "../panel.tsx";

const find = (selector: string): HTMLElement => {
	const found = document.querySelector<HTMLElement>(selector);
	assert.ok(found !== null, `${selector} is drawn`);
	return found;
};

const maybe = (selector: string): HTMLElement | null => document.querySelector<HTMLElement>(selector);

it("adds the idle status and saved rows to the existing context rows without a heading", async () => {
	const page = await componentPage({ as: "editor" });
	const info = {
		...emptyIdleCompactState(),
		timerTaskId: 4,
		deadline: 1_000_000 + 5 * 60_000 + 10_000,
		compactions: 2,
		savedUsd: 0.42,
	};
	page.render(
		<dl data-existing-rows="">
			<IdleCompactRows info={info} liveCompacting={false} now={1_000_000} />
		</dl>,
	);
	await waitFor(() => assert.ok(maybe('[data-idle-compact-row="idle"]') !== null));
	assert.equal(document.querySelector("h2, h3"), null);
	const status = find('[data-idle-compact-row="idle"]');
	assert.equal(status.querySelector("dt")?.textContent, "Idle compact");
	assert.equal(status.querySelector("dd")?.textContent, "in ~5 min");
	assert.equal(status.querySelector("dd")?.getAttribute("data-idle-compact-status"), "armed");
	const saved = find('[data-idle-compact-row="saved"]');
	assert.equal(saved.querySelector("dt")?.textContent, "Saved idle compact");
	assert.equal(saved.querySelector("dd")?.textContent, "+$0.42");
});

it("omits the saved row and shows a short status without compactions", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(
		<dl>
			<IdleCompactRows
				info={{ ...emptyIdleCompactState(), lastSkipReason: "below-gate" }}
				liveCompacting={false}
				now={1_000}
			/>
		</dl>,
	);
	await waitFor(() => assert.ok(maybe('[data-idle-compact-row="idle"]') !== null));
	assert.equal(maybe('[data-idle-compact-row="saved"]'), null);
	assert.equal(find('[data-idle-compact-row="idle"] dd').textContent, "below gate");
});

it("draws the Compact now button full width, outline, with its glyph and disabled while compacting", async () => {
	const page = await componentPage({ as: "editor" });
	let clicks = 0;
	page.render(
		<div style={{ inlineSize: "260px" }}>
			<IdleCompactAction
				canCompact
				compacting={false}
				error={undefined}
				onCompact={() => {
					clicks += 1;
				}}
				pending={false}
			/>
		</div>,
	);
	await waitFor(() => assert.ok(maybe("[data-idle-compact-now]") !== null));
	const action = find("[data-idle-compact-action]");
	const button = find("[data-idle-compact-now]");
	assert.ok(button.querySelector("svg") !== null, "the glyph is drawn");
	assert.match(button.textContent ?? "", /Compact now/);
	assert.equal(button.getAttribute("data-hierarchy"), "secondary");
	assert.equal(Math.round(button.getBoundingClientRect().width), Math.round(action.getBoundingClientRect().width));
	const justify = getComputedStyle(button).justifyContent;
	assert.equal(justify, "center");
	await page.user.click(button);
	assert.equal(clicks, 1);
});

it("disables Compact now while compacting and shows the refusal", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(
		<IdleCompactAction
			canCompact
			compacting
			error="A compaction is already running"
			onCompact={() => undefined}
			pending={false}
		/>,
	);
	await waitFor(() => assert.ok(maybe("[data-idle-compact-now]") !== null));
	assert.equal(find("[data-idle-compact-now]").hasAttribute("disabled"), true);
	assert.equal(find('[role="alert"]').textContent, "A compaction is already running");
});

it("portals the injector's content into the open context popup and removes it when the popup closes", async () => {
	const page = await componentPage({ as: "editor" });
	function Case() {
		const carrier = useRef<HTMLDivElement>(null);
		const [open, setOpen] = useState(false);
		return (
			<div>
				<div ref={carrier}>
					<button
						aria-controls="test-context-popup"
						aria-expanded={open}
						aria-haspopup="dialog"
						data-figure="context"
						data-popup-open={open ? "" : undefined}
						onClick={() => setOpen(true)}
						type="button"
					>
						Context
					</button>
				</div>
				{open ? (
					<div data-figure-detail="context" id="test-context-popup">
						<section>
							<span>Built-in context detail</span>
							<dl>
								<div>
									<dt>Used</dt>
									<dd>10K</dd>
								</div>
							</dl>
						</section>
					</div>
				) : null}
				<button data-test-close="" onClick={() => setOpen(false)} type="button">
					Close
				</button>
				<ContextPopoverInjector carrier={carrier}>
					{(popup) => (
						<span data-injected="" data-popup-found={popup.getAttribute("id") ?? ""}>
							Idle compact rows
						</span>
					)}
				</ContextPopoverInjector>
			</div>
		);
	}
	page.render(<Case />);
	await waitFor(() => assert.ok(maybe('[data-figure="context"]') !== null));
	assert.equal(maybe("[data-injected]"), null);
	await page.user.click(find('[data-figure="context"]'));
	await waitFor(() => assert.ok(maybe("#test-context-popup [data-injected]") !== null));
	assert.equal(find("[data-injected]").getAttribute("data-popup-found"), "test-context-popup");
	assert.match(find("#test-context-popup").textContent ?? "", /Built-in context detail/);
	await page.user.click(find("[data-test-close]"));
	await waitFor(() => assert.equal(maybe("#test-context-popup [data-injected]"), null));
});

it("reads the session and conversation off a built-in figures element only", () => {
	function Figures(_props: { readonly session: string; readonly conversation: string }) {
		return createElement(Fragment, null);
	}
	assert.deepEqual(idleFooterTarget(createElement(Figures, { session: "s1", conversation: "7" })), {
		session: "s1",
		conversation: "7",
	});
	assert.equal(idleFooterTarget(createElement("div", null, "figures")), undefined);
	assert.equal(idleFooterTarget(null), undefined);
});
