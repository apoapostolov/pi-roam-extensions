// The Service panel's drawing in a real Chromium: the header row with its version count, the service dropdown
// switching between services, the preview frame (direct on the machine, proxied elsewhere), and the file states.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import type { ServiceEntry, ServiceFileState, ServiceRun, ServiceView } from "../contract.ts";
import { ServicePanel, type ServicePanelProps } from "../service-pane.tsx";

const WEB: ServiceEntry = { id: "web", name: "Web", folder: ".", command: "npm run dev", port: 5173, open: "/" };
const API: ServiceEntry = { id: "api", name: "API", folder: "api", command: "npm run start", port: 3000, open: "/" };

const RUN = (id: string, phase: ServiceRun["phase"], extra: Partial<ServiceRun> = {}): ServiceRun => ({
	id,
	phase,
	pid: null,
	exitCode: null,
	problem: null,
	log: "",
	direct: null,
	proxy: "",
	...extra,
});

function makeProps(view: ServiceView, over: Partial<ServicePanelProps> = {}): ServicePanelProps {
	return {
		view,
		chosenId: undefined,
		registerTried: false,
		error: undefined,
		onPick: () => undefined,
		onRefresh: () => undefined,
		onStart: () => undefined,
		onStop: () => undefined,
		onRestart: () => undefined,
		onRegister: () => undefined,
		...over,
	};
}

const el = <T extends HTMLElement>(selector: string): T => {
	const found = document.querySelector<T>(selector);
	assert.ok(found !== null, `${selector} is drawn`);
	return found;
};

it("draws the header with the version count and switches services with the dropdown", async () => {
	const page = await componentPage({ as: "editor" });
	const file: ServiceFileState = { kind: "ready", version: 1, services: [WEB, API] };
	function Controlled() {
		const [chosenId, setChosenId] = useState<string | undefined>(undefined);
		return (
			<ServicePanel
				{...makeProps(
					{ file, runs: [RUN("web", "stopped"), RUN("api", "stopped")] },
					{ chosenId, onPick: setChosenId },
				)}
			/>
		);
	}
	page.render(<Controlled />);
	await page.loaded();
	assert.equal(el("[data-service-head] [data-service-name]").textContent, "Web");
	assert.equal(el("[data-service-version]").textContent, "Version 1");
	assert.equal(el("[data-service-choice]").getAttribute("data-service-choice"), "web");
	await page.user.click(el("[data-service-choice]"));
	await waitFor(() => assert.ok(document.querySelector("[data-service-menu]") !== null));
	assert.equal(el('[data-service-item="api"]').textContent?.includes("API"), true);
	assert.equal(el('[data-service-item="api"]').textContent?.includes("Stopped · Port 3000"), true);
	await page.user.click(el('[data-service-item="api"]'));
	await waitFor(() => assert.equal(el("[data-service-choice]").getAttribute("data-service-choice"), "api"));
	assert.equal(el("[data-service-head] [data-service-name]").textContent, "API");
});

it("highlights the header controls on hover", async () => {
	const page = await componentPage({ as: "editor" });
	const file: ServiceFileState = { kind: "ready", version: 1, services: [WEB] };
	page.render(
		<ServicePanel
			{...makeProps({
				file,
				runs: [
					RUN("web", "running", {
						direct: "http://127.0.0.1:5173/",
						proxy: "/x/apo.service-manager/preview/grant/",
					}),
				],
			})}
		/>,
	);
	await page.loaded();
	const reload = el<HTMLButtonElement>('button[aria-label="Reload the service file"]');
	const before = getComputedStyle(reload, "::before").backgroundColor;
	const ownBefore = getComputedStyle(reload).backgroundColor;
	await page.user.hover(reload);
	await waitFor(() => {
		const pseudo = getComputedStyle(reload, "::before").backgroundColor;
		const own = getComputedStyle(reload).backgroundColor;
		assert.ok(
			pseudo !== before || own !== ownBefore,
			`no hover fill: before=${before} pseudo=${pseudo} ownBefore=${ownBefore} own=${own}`,
		);
	});
	const link = el<HTMLAnchorElement>('a[aria-label="Open in a new tab"]');
	const linkBefore = getComputedStyle(link).backgroundColor;
	await page.user.hover(link);
	await waitFor(() => assert.notEqual(getComputedStyle(link).backgroundColor, linkBefore));
});

it("takes the whole session pane: no inset around the view and no gap above the frame", async () => {
	const page = await componentPage({ as: "editor" });
	const style = document.createElement("style");
	style.textContent = ".areaView { padding: 8px; }";
	document.head.append(style);
	const file: ServiceFileState = { kind: "ready", version: 1, services: [WEB] };
	page.render(
		<div className="areaView" data-coding-view="pane">
			<ServicePanel
				{...makeProps({
					file,
					runs: [RUN("web", "running", { direct: "http://127.0.0.1:5173/", proxy: "/grant/" })],
				})}
			/>
		</div>,
	);
	await page.loaded();
	const view = el("[data-coding-view]");
	assert.equal(getComputedStyle(view).paddingTop, "0px");
	assert.equal(getComputedStyle(view).paddingLeft, "0px");
	const frame = el<HTMLIFrameElement>('[data-service-frame="web"]');
	assert.equal(frame.parentElement?.children.length, 1, "the frame is the body's only child (no empty error slot)");
	style.remove();
});

it("shows a running service directly on the machine and through the proxy elsewhere", async () => {
	const page = await componentPage({ as: "editor" });
	const file: ServiceFileState = { kind: "ready", version: 1, services: [WEB] };
	const direct = "http://127.0.0.1:5173/";
	const proxy = "/x/apo.service-manager/preview/grant/";
	page.render(<ServicePanel {...makeProps({ file, runs: [RUN("web", "running", { direct, proxy })] })} />);
	await page.loaded();
	const frame = el<HTMLIFrameElement>('[data-service-frame="web"]');
	assert.equal(frame.getAttribute("src"), direct);
	assert.equal(frame.getAttribute("title"), "Web preview");
	assert.equal(el('a[aria-label="Open in a new tab"]').getAttribute("href"), direct);

	page.render(<ServicePanel {...makeProps({ file, runs: [RUN("web", "running", { direct: null, proxy })] })} />);
	await waitFor(() => assert.equal(el<HTMLIFrameElement>('[data-service-frame="web"]').getAttribute("src"), proxy));
});

it("falls back to the preview proxy when the page's CSP blocks the direct frame", async () => {
	const page = await componentPage({ as: "editor" });
	const file: ServiceFileState = { kind: "ready", version: 1, services: [WEB] };
	const direct = "http://127.0.0.1:5173/";
	const proxy = "/x/apo.service-manager/preview/grant/";
	page.render(<ServicePanel {...makeProps({ file, runs: [RUN("web", "running", { direct, proxy })] })} />);
	await page.loaded();
	const frame = () => el<HTMLIFrameElement>('[data-service-frame="web"]');
	assert.equal(frame().getAttribute("src"), direct);
	const violate = (blockedURI: string, effectiveDirective = "frame-src") => {
		const event = new Event("securitypolicyviolation");
		Object.assign(event, { blockedURI, effectiveDirective, violatedDirective: effectiveDirective });
		window.dispatchEvent(event);
	};
	// A violation for another origin or directive does not switch it.
	violate("http://127.0.0.1:9999");
	violate("http://127.0.0.1:5173", "script-src");
	await new Promise((resolve) => setTimeout(resolve, 50));
	assert.equal(frame().getAttribute("src"), direct);
	violate("http://127.0.0.1:5173");
	await waitFor(() => assert.equal(frame().getAttribute("src"), proxy));
});

it("shows the missing file with Register, and a failed run with its problem and log", async () => {
	const page = await componentPage({ as: "editor" });
	let registered = 0;
	page.render(
		<ServicePanel
			{...makeProps(
				{ file: { kind: "missing" }, runs: [] },
				{
					onRegister: () => {
						registered += 1;
					},
				},
			)}
		/>,
	);
	await page.loaded();
	assert.equal(el("[data-service-missing]").textContent?.includes("No service file in this project."), true);
	await page.user.click(el("[data-service-missing] button"));
	await waitFor(() => assert.equal(registered, 1));

	const started: string[] = [];
	page.render(
		<ServicePanel
			{...makeProps(
				{
					file: { kind: "ready", version: 1, services: [WEB] },
					runs: [RUN("web", "failed", { problem: "exited with code 1", log: "boom" })],
				},
				{ onStart: (id) => void started.push(id) },
			)}
		/>,
	);
	await waitFor(() => assert.equal(el("[data-service-failed]") !== null, true));
	assert.equal(el("[data-service-failed]").textContent?.includes("exited with code 1"), true);
	assert.equal(el("[data-service-log]").textContent, "boom");
	await page.user.click(el('button[aria-label="Start service"]'));
	await waitFor(() => assert.deepEqual(started, ["web"]));

	// A stopped service shows its command before it runs, and starts only when the person presses Start.
	started.length = 0;
	page.render(
		<ServicePanel
			{...makeProps(
				{ file: { kind: "ready", version: 1, services: [WEB] }, runs: [RUN("web", "stopped")] },
				{ onStart: (id) => void started.push(id) },
			)}
		/>,
	);
	await waitFor(() => assert.equal(el("[data-service-stopped]") !== null, true));
	assert.equal(el("[data-service-command]").textContent, WEB.command);
	await new Promise((resolve) => setTimeout(resolve, 50));
	assert.deepEqual(started, [], "a stopped service does not start on its own");
	await page.user.click(el("[data-service-stopped] button"));
	await waitFor(() => assert.deepEqual(started, ["web"]));
});
