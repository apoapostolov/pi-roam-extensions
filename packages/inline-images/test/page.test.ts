// Pictures in the whole page: Chrome on a real server with this device's files and a session's worker, a scripted
// model. The full page, as the pictures cross all of them: an answer's named file, a picture the agent only read, one
// pasted into the composer, and the full-screen viewer that Escape closes.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelId } from "@earendil-works/pi-roam/v1/providers";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	callAnswer,
	DESKTOP,
	openPage,
	owner,
	SHOTS,
	TEST_MODEL_PROVIDER,
	targetPath,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";

// The plugin's own files alone, in a folder of their own: beside its `node_modules`, the server's build would take the
// installed Pi Roam's contracts for files outside the plugin.
const SOURCE = fileURLToPath(new URL("../", import.meta.url));
const ROOT = realpathSync(mkdtempSync(join(tmpdir(), "inline-images-")));
after(() => rmSync(ROOT, { recursive: true, force: true }));
for (const name of readdirSync(SOURCE))
	if (/\.(ts|tsx|css|json)$/.test(name)) cpSync(join(SOURCE, name), join(ROOT, name));

const FIELD = "[data-message]";
const ANSWERS = `[...document.querySelectorAll("[data-transcript-answer] [data-inline-images]")]`;
const SENT = `[...document.querySelectorAll("[data-inline-images-message] [data-inline-images] img")]`;
const sizes = (within: string) =>
	`JSON.stringify(${within}.map((g) => [...g.querySelectorAll("img")].map((i) => [i.alt, i.naturalWidth, i.naturalHeight])))`;

/** A plain picture as PNG. */
function png(width: number, height: number, rgb: readonly number[]): Buffer {
	const chunk = (type: string, data: Buffer) => {
		const body = Buffer.concat([Buffer.from(type), data]);
		const length = Buffer.alloc(4);
		length.writeUInt32BE(data.length);
		const sum = Buffer.alloc(4);
		sum.writeUInt32BE(crc32(body));
		return Buffer.concat([length, body, sum]);
	};
	const head = Buffer.alloc(13);
	head.writeUInt32BE(width, 0);
	head.writeUInt32BE(height, 4);
	head.set([8, 2], 8);
	const line = Buffer.from([0, ...Array.from({ length: width }, () => rgb).flat()]);
	const pixels = Buffer.concat(Array.from({ length: height }, () => line));
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk("IHDR", head),
		chunk("IDAT", deflateSync(pixels)),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

it("shows named, read and attached pictures in the chat", { skip: BROWSER_SKIP }, async () => {
	const folder = await mkdtemp(join(tmpdir(), "inline images-"));
	const one = join(folder, "chart one.png");
	const two = join(folder, "two.png");
	await writeFile(one, png(600, 300, [40, 110, 220]));
	await writeFile(two, png(200, 400, [230, 120, 40]));
	const page = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
	const { browser, server } = page;
	try {
		const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const script = [
			`Both charts: \`${one}\` and \`${two}\`. Not there: \`${join(folder, "gone.png")}\``,
			callAnswer("read", { path: two }),
			"I looked at it.",
			"Nothing to see.",
			"Thanks for the picture.",
		];
		const provider = await testModelProvider(server, { workspace: pi, by: page.as, script }, context);
		const session = await server.host.root(async (ctx) => {
			const input = { model: { provider, model: "faux-1" as ModelId, thinking: "off" as const }, location: null };
			const by = { kind: "person" as const, person: page.as.person };
			const make = { workspace: pi, name: "Charts", input, by };
			return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, make, ctx)).workspace as WorkspaceId;
		}, context);
		await page.open(targetPath([pi, session], { kind: "workspace", workspace: session }));
		await browser.wait(`document.querySelector("${FIELD}") !== null`);

		await browser.type(FIELD, "Draw the charts");
		await browser.enter();
		await browser.wait(`${ANSWERS}[0]?.dataset.inlineImages === "2"`);
		assert.deepEqual(JSON.parse(await browser.evaluate<string>(sizes(ANSWERS))), [
			[
				["chart one.png", 600, 300],
				["two.png", 200, 400],
			],
		]);
		await browser.screenshot(join(SHOTS, "inline-answer.png"));

		const historyBeforeViewer = await browser.evaluate<number>(`history.length`);
		const urlBeforeViewer = await browser.evaluate<string>(`location.href`);
		await browser.click(`[data-inline-images] button`);
		await browser.wait(`document.querySelector('[data-inline-viewer]') !== null`);
		// The existing darkroom does not push a navigation entry; browser Back is not a viewer close action.
		assert.equal(await browser.evaluate<number>(`history.length`), historyBeforeViewer);
		assert.equal(await browser.evaluate<string>(`location.href`), urlBeforeViewer);
		assert.equal(
			await browser.evaluate<string>(
				`document.querySelector('[data-inline-viewer] button[aria-label="Download original"]').title`,
			),
			"Download original",
		);
		const assertBarGeometry = async () => {
			await browser.wait(`(() => {
				const bar = document.querySelector('[data-floating-bar]').getBoundingClientRect();
				const image = document.querySelector('[role="application"] img').getBoundingClientRect();
				return Math.abs(innerHeight - bar.bottom - Math.max(8, (innerHeight - image.bottom - bar.height) / 2)) < 1;
			})()`);
			const geometry = await browser.evaluate<{ fits: boolean; centered: boolean }>(`(() => {
				const bar = document.querySelector('[data-floating-bar]').getBoundingClientRect();
				const image = document.querySelector('[role="application"] img').getBoundingClientRect();
				const expectedBottom = Math.max(8, (innerHeight - image.bottom - bar.height) / 2);
				return {
					fits: bar.left >= -0.5 && bar.right <= innerWidth + 0.5 && bar.top >= -0.5 && bar.bottom <= innerHeight + 0.5,
					centered: Math.abs(innerHeight - bar.bottom - expectedBottom) < 1,
				};
			})()`);
			assert.deepEqual(geometry, { fits: true, centered: true });
		};
		const assertModesKeepImage = async () => {
			const box = async (selector: string) =>
				browser.evaluate<number[]>(
					`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()`,
				);
			await assertBarGeometry();
			const text = await browser.evaluate<string>(`document.querySelector('[data-mode="normal"]').textContent`);
			assert.doesNotMatch(text, /chart one\.png|two\.png|\d+\s*\/\s*\d+/);
			const before = await box("[data-inline-viewer] img");
			await browser.click('[data-inline-viewer] button[aria-label="Annotate"]');
			await browser.wait(`document.querySelector('[aria-label="Annotation tools"]') !== null`);
			assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-floating-bar]').length`), 1);
			await assertBarGeometry();
			const during = await box("[data-inline-viewer] canvas");
			for (let i = 0; i < 4; i++) assert.ok(Math.abs(before[i]! - during[i]!) < 1, `${before} vs ${during}`);
			await browser.click('[aria-label="Exit annotation"]');
			await browser.wait(`document.querySelector('[data-mode="normal"]') !== null`);
			assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-floating-bar]').length`), 1);
			const after = await box("[data-inline-viewer] img");
			for (let i = 0; i < 4; i++) assert.ok(Math.abs(before[i]! - after[i]!) < 1, `${before} vs ${after}`);
		};
		await assertModesKeepImage();
		await browser.click('[aria-label="Zoom in"]');
		await assertModesKeepImage();
		assert.equal(
			await browser
				.evaluate<string>(`document.querySelector('[data-mode="normal"]').textContent`)
				.then((text) => text.includes("140%")),
			true,
		);
		await browser.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '0', bubbles: true }))`);
		await browser.click('[data-inline-viewer] button[aria-label="Annotate"]');
		await browser.wait(`document.querySelector('[data-inline-viewer] canvas') !== null`);
		const canvas = "[data-inline-viewer] canvas";
		const bounds = await browser.box(canvas);
		await browser.drag(canvas, bounds.x + bounds.width * 0.8, bounds.y + bounds.height * 0.8);
		await browser.wait(
			`!Array.from(document.querySelectorAll('[aria-label="Annotation tools"] button')).find(b => b.getAttribute('aria-label') === 'Undo').disabled`,
		);
		const pixels = `Array.from(document.querySelector('${canvas}').getContext('2d').getImageData(0, 0, document.querySelector('${canvas}').width, document.querySelector('${canvas}').height).data).filter((_, i) => i % 4 === 3 && _ > 0).length`;
		assert.ok((await browser.evaluate<number>(pixels)) > 0);
		await browser.evaluate(
			`Array.from(document.querySelectorAll('[aria-label="Annotation tools"] button')).find(b => b.getAttribute('aria-label') === 'Undo').click()`,
		);
		await browser.wait(`${pixels} === 0`);
		await browser.evaluate(
			`Array.from(document.querySelectorAll('[aria-label="Annotation tools"] button')).find(b => b.getAttribute('aria-label') === 'Redo').click()`,
		);
		await browser.wait(`${pixels} > 0`);
		// Select a stroke, then drag blank image space. Select must deselect, not create a crop.
		await browser.evaluate(
			`Array.from(document.querySelectorAll('[aria-label="Annotation tools"] button')).find(b => b.getAttribute('aria-label') === 'Select').click()`,
		);
		await browser.click(canvas);
		await browser.wait(`document.querySelector('[data-selection="mark"]') !== null`);
		await browser.click('[aria-label="Add or edit label"]');
		await browser.type('[aria-label="Annotation label"]', "stroke label");
		await browser.click('[data-label-editor] button[type="submit"]');
		await browser.click('[aria-label="Add or edit label"]');
		assert.equal(
			await browser.evaluate<string>(`document.querySelector('[aria-label="Annotation label"]').value`),
			"stroke label",
		);
		await browser.evaluate(
			`document.querySelector('[aria-label="Annotation label"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`,
		);
		await browser.wait(`!document.querySelector('[data-label-editor]')`);
		assert.equal(await browser.evaluate<boolean>(`!!document.querySelector('[data-inline-viewer]')`), true);
		await browser.click('[aria-label="Undo"]');
		await browser.click('[aria-label="Redo"]');
		await browser.swipe(
			bounds.x + bounds.width * 0.51,
			bounds.y + bounds.height * 0.44,
			bounds.x + bounds.width * 0.51,
			bounds.y + bounds.height * 0.44,
		);
		await browser.wait(`!!document.querySelector('[data-label-editor]')`);
		assert.equal(
			await browser.evaluate<string>(`document.querySelector('[aria-label="Annotation label"]').value`),
			"stroke label",
		);
		await browser.click('[data-label-editor] button[type="button"]');
		// A click edits a label in drawing modes; a drag beginning on it still draws.
		for (const tool of ["Pen", "Highlighter", "Arrow", "Rectangle", "Ellipse", "Text", "Pin", "Select area"]) {
			await browser.click(`[aria-label="${tool}"]`);
			await browser.swipe(
				bounds.x + bounds.width * 0.51,
				bounds.y + bounds.height * 0.44,
				bounds.x + bounds.width * 0.51,
				bounds.y + bounds.height * 0.44,
			);
			await browser.wait(`!!document.querySelector('[data-label-editor]')`);
			assert.equal(
				await browser.evaluate<string>(`document.querySelector('[aria-label="Annotation label"]').value`),
				"stroke label",
			);
			await browser.click('[data-label-editor] button[type="button"]');
		}
		await browser.click('[aria-label="Pen"]');
		const beforeDrawOverLabel = await browser.evaluate<number>(pixels);
		await browser.swipe(
			bounds.x + bounds.width * 0.51,
			bounds.y + bounds.height * 0.44,
			bounds.x + bounds.width * 0.25,
			bounds.y + bounds.height * 0.2,
		);
		assert.equal(await browser.evaluate<boolean>(`!!document.querySelector('[data-label-editor]')`), false);
		assert.ok((await browser.evaluate<number>(pixels)) > beforeDrawOverLabel);
		await browser.click('[aria-label="Undo"]');
		await browser.click('[aria-label="Select"]');

		await browser.swipe(
			bounds.x + bounds.width * 0.1,
			bounds.y + bounds.height * 0.1,
			bounds.x + bounds.width * 0.3,
			bounds.y + bounds.height * 0.3,
		);
		await browser.wait(`document.querySelector('[data-selection]') === null`);
		await browser.evaluate(
			`window.originalCreateObjectURL = URL.createObjectURL; URL.createObjectURL = function(blob) { window.exportedImage = createImageBitmap(blob).then(b => { const c = document.createElement("canvas"); c.width = b.width; c.height = b.height; const ctx = c.getContext("2d"); ctx.drawImage(b, 0, 0); const data = ctx.getImageData(0, 0, b.width, b.height).data; let changed = 0; for (let i = 0; i < data.length; i += 4) if (data[i] !== 40 || data[i+1] !== 110 || data[i+2] !== 220) changed++; return [b.width, b.height, changed]; }); return window.originalCreateObjectURL.call(this, blob); }; HTMLAnchorElement.prototype.click = function() {}`,
		);
		await browser.evaluate(
			`Array.from(document.querySelectorAll('[aria-label="Annotation tools"] button')).find(b => b.getAttribute('aria-label') === 'Download annotated PNG').click()`,
		);
		await browser.wait(`window.exportedImage !== undefined`);
		const exported = await browser.evaluate<number[]>(`window.exportedImage`);
		assert.deepEqual(exported.slice(0, 2), [600, 300], "blank Select drag does not crop the full-image export");
		assert.ok(exported[2]! > 0, "export contains the drawn stroke");
		await browser.evaluate(
			`Array.from(document.querySelectorAll('[aria-label="Annotation tools"] button')).find(b => b.getAttribute('aria-label') === 'Select area').click()`,
		);
		await browser.drag(canvas, bounds.x + bounds.width * 0.8, bounds.y + bounds.height * 0.8);
		await browser.evaluate(
			`window.exportedImage = undefined; Array.from(document.querySelectorAll('[aria-label="Annotation tools"] button')).find(b => b.getAttribute('aria-label') === 'Download annotated PNG').click()`,
		);
		await browser.wait(`window.exportedImage !== undefined`);
		const cropped = await browser.evaluate<number[]>(`window.exportedImage`);
		assert.deepEqual(cropped.slice(0, 2), [180, 90]);
		await browser.click('[aria-label="Exit annotation"]');
		await browser.click('[aria-label="Annotate"]');
		await browser.wait(`${pixels} > 0`);
		await browser.screenshot(join(SHOTS, "inline-viewer.png"));
		await browser.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
		await browser.wait(`document.querySelector('[data-inline-viewer]') === null`);

		await browser.type(FIELD, "Look at the second");
		await browser.enter();
		await browser.wait(`${ANSWERS}.length === 2`);
		assert.deepEqual(JSON.parse(await browser.evaluate<string>(sizes(ANSWERS)))[1], [["two.png", 200, 400]]);

		await browser.type(FIELD, "And?");
		await browser.enter();
		await browser.wait(`document.body.innerText.includes("Nothing to see.")`);

		const bytes = png(320, 240, [60, 170, 90]).toString("base64");
		await browser.evaluate(`(() => {
			const data = new DataTransfer();
			data.items.add(new File([Uint8Array.from(atob("${bytes}"), (c) => c.charCodeAt(0))], "pasted.png", { type: "image/png" }));
			const field = document.querySelector("${FIELD}");
			field.focus();
			field.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
		})()`);
		await browser.wait(`document.querySelector("${FIELD}").innerText.includes("pasted.png")`);
		await browser.enter();
		await browser.wait(`${SENT}.length === 1 && document.body.innerText.includes("Thanks for the picture.")`);
		assert.equal(await browser.evaluate<number>(`${SENT}[0].naturalWidth`), 320);
		// A turn without pictures shows none, nor another turn's.
		assert.equal(await browser.evaluate<number>(`${ANSWERS}.length`), 2);
		await browser.screenshot(join(SHOTS, "inline-attached.png"));

		// After a reload, all of them again.
		await browser.evaluate("location.reload()");
		await browser.wait(`${SENT}.length === 1`);
		await browser.wait(`${ANSWERS}.length === 2`);

		// Use the original gallery's own drop zone, not another conversation's zone on the page.
		await browser.type(FIELD, "Keep this draft");
		await browser.evaluate(`(() => {
			window.sentBeforeAttach = document.querySelectorAll('[data-transcript-user]').length;
			window.originZone = document.querySelector('[data-transcript-answer] [data-inline-images]').closest('[data-attach-drop]');
			window.dropCount = 0;
			window.otherDrops = 0;
			const other = document.createElement('div'); other.setAttribute('data-attach-drop', '');
			other.addEventListener('drop', () => window.otherDrops++); document.body.prepend(other);
			window.originZone.addEventListener('drop', e => {
				window.dropCount++;
				const f = e.dataTransfer.files[0];
				window.attachedFile = [f.name, f.type, f.size, e.dataTransfer.files.length];
				window.sidecarFile = e.dataTransfer.files[1];
				window.sidecarContents = window.sidecarFile.text().then(JSON.parse);
				window.attachedPixels = createImageBitmap(f).then(b => {
					const c = document.createElement('canvas'); c.width = b.width; c.height = b.height;
					const ctx = c.getContext('2d'); ctx.drawImage(b, 0, 0);
					const d = ctx.getImageData(0, 0, b.width, b.height).data;
					let changed = 0; for (let i = 0; i < d.length; i += 4) if (d[i] !== 40 || d[i+1] !== 110 || d[i+2] !== 220) changed++;
					return [b.width, b.height, changed];
				});
			}, true);
		})()`);
		await browser.click(`[data-transcript-answer] [data-inline-images] button`);
		await browser.click('[data-inline-viewer] button[aria-label="Annotate"]');
		await browser.wait(`document.querySelector('[data-inline-viewer] canvas') !== null`);
		const editorCanvas = "[data-inline-viewer] canvas";
		const attach = `Array.from(document.querySelectorAll('[aria-label="Annotation tools"] button')).find(b => b.getAttribute('aria-label') === 'Send to Prompt')`;
		assert.equal(await browser.evaluate<boolean>(`${attach}.disabled`), true);
		assert.equal(await browser.evaluate<string>(`getComputedStyle(${attach}).opacity`), "0.4");
		await browser.wait(`document.querySelector('${editorCanvas}') !== null`);
		const imageBounds = await browser.box(editorCanvas);
		await browser.drag(
			editorCanvas,
			imageBounds.x + imageBounds.width * 0.8,
			imageBounds.y + imageBounds.height * 0.8,
		);
		await browser.wait(`!${attach}.disabled`);
		assert.deepEqual(
			await browser.evaluate<string[]>(
				`(() => { const b = ${attach}; const s = getComputedStyle(b); return [s.backgroundColor, s.color, s.borderStyle, s.boxShadow, String(parseFloat(s.borderRadius) > 0), String(!!b.querySelector('svg'))]; })()`,
			),
			["rgb(255, 255, 255)", "rgb(24, 24, 26)", "none", "none", "true", "true"],
		);
		// Check the rendered surface, not just computed styles: another layer can cover the button.
		const shot = join(folder, "send-to-prompt.png");
		await browser.screenshot(shot);
		const screenshot = (await readFile(shot)).toString("base64");
		assert.deepEqual(
			await browser.evaluate<number[][]>(`(async () => {
				const image = new Image(); image.src = 'data:image/png;base64,${screenshot}'; await image.decode();
				const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
				const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0);
				const r = ${attach}.getBoundingClientRect(); const scale = image.width / innerWidth;
				return [r.left + 5, r.right - 5].map(x => Array.from(ctx.getImageData(Math.round(x * scale), Math.round((r.top + r.height / 2) * scale), 1, 1).data));
			})()`),
			[
				[255, 255, 255, 255],
				[255, 255, 255, 255],
			],
		);
		await browser.evaluate(
			`Array.from(document.querySelectorAll('[aria-label="Annotation tools"] button')).find(b => b.getAttribute('aria-label') === 'Select').click()`,
		);
		await browser.swipe(
			imageBounds.x + imageBounds.width * 0.1,
			imageBounds.y + imageBounds.height * 0.1,
			imageBounds.x + imageBounds.width * 0.3,
			imageBounds.y + imageBounds.height * 0.3,
		);
		assert.equal(await browser.evaluate<boolean>(`document.querySelector('[data-selection="area"]') === null`), true);

		// The mark and label are outside this crop: neither PNG nor JSON may be dispatched.
		await browser.click('[aria-label="Select"]');
		await browser.click(editorCanvas);
		await browser.click('[aria-label="Add or edit label"]');
		await browser.type('[aria-label="Annotation label"]', "off-crop private label");
		await browser.click('[data-label-editor] button[type="submit"]');
		assert.equal(await browser.evaluate<boolean>(`document.querySelector('[data-crop-notice]') === null`), true);
		await browser.click('[aria-label="Select area"]');
		assert.equal(
			await browser.evaluate<boolean>(`(() => {
				const notice = document.querySelector('[data-crop-notice]');
				const toolbar = document.querySelector('[aria-label="Annotation tools"]');
				return !!notice && !toolbar.contains(notice) && notice.getBoundingClientRect().bottom <= toolbar.getBoundingClientRect().top && parseFloat(getComputedStyle(notice).fontSize) < parseFloat(getComputedStyle(toolbar).fontSize);
			})()`),
			true,
		);
		await browser.swipe(
			imageBounds.x + imageBounds.width * 0.1,
			imageBounds.y + imageBounds.height * 0.1,
			imageBounds.x + imageBounds.width * 0.3,
			imageBounds.y + imageBounds.height * 0.3,
		);
		await browser.wait(`!!document.querySelector('[data-selection="area"]')`);
		assert.equal(await browser.evaluate<boolean>(`${attach}.disabled`), true);
		assert.match(
			await browser.evaluate<string>(`document.querySelector('[data-crop-notice]').textContent`),
			/Crop download only/,
		);
		assert.equal(
			await browser.evaluate<boolean>(
				`${attach}.getAttribute('aria-describedby') === document.querySelector('[data-crop-notice]').id`,
			),
			true,
		);
		await browser.evaluate(`${attach}.click()`);
		assert.equal(await browser.evaluate<number>(`window.dropCount`), 0);
		assert.equal(
			await browser.evaluate<boolean>(
				`document.querySelector("${FIELD}").innerText.includes('off-crop private label')`,
			),
			false,
		);
		await browser.click('[aria-label="Select"]');
		assert.equal(await browser.evaluate<boolean>(`document.querySelector('[data-crop-notice]') === null`), true);
		await browser.wait(`!${attach}.disabled`);

		// Reject oversized exports and encoder failures before a drop reaches any composer.
		await browser.evaluate(
			`window.realToBlob = HTMLCanvasElement.prototype.toBlob; HTMLCanvasElement.prototype.toBlob = cb => cb(new Blob([new Uint8Array(20 * 1024 * 1024 + 1)], {type:'image/png'}))`,
		);
		await browser.evaluate(`${attach}.click()`);
		await browser.wait(`document.querySelector('[role="alert"]')?.textContent.includes('20 MiB')`);
		assert.equal(await browser.evaluate<number>(`window.dropCount`), 0);
		await browser.evaluate(`HTMLCanvasElement.prototype.toBlob = cb => cb(null); ${attach}.click()`);
		await browser.wait(`document.querySelector('[role="alert"]')?.textContent.includes('Could not export')`);
		assert.equal(await browser.evaluate<number>(`window.dropCount`), 0);
		await browser.evaluate(
			`HTMLCanvasElement.prototype.toBlob = window.realToBlob; window.originZone.removeAttribute('data-attach-drop'); ${attach}.click()`,
		);
		await browser.wait(`document.querySelector('[role="alert"]')?.textContent.includes('can’t attach')`);
		await browser.evaluate(`window.originZone.setAttribute('data-attach-drop', '')`);
		assert.equal(
			await browser.evaluate<boolean>(
				`window.originZone === document.querySelector("${FIELD}").closest('[data-attach-drop]')`,
			),
			true,
		);
		// Nested zones can otherwise pass a refused file to an outer conversation.
		await browser.evaluate(`HTMLCanvasElement.prototype.toBlob = cb => cb(null); ${attach}.click()`);
		await browser.wait(`document.querySelector('[role="alert"]')?.textContent.includes('Could not export')`);
		await browser.evaluate(
			`HTMLCanvasElement.prototype.toBlob = window.realToBlob; window.outerZone = window.originZone.parentElement; window.outerZone.setAttribute('data-attach-drop', ''); ${attach}.click()`,
		);
		await browser.wait(`document.querySelector('[role="alert"]')?.textContent.includes('can’t attach')`);
		assert.equal(await browser.evaluate<number>(`window.dropCount`), 0);
		await browser.evaluate(
			`window.outerZone.removeAttribute('data-attach-drop'); HTMLCanvasElement.prototype.toBlob = cb => cb(null); ${attach}.click()`,
		);
		await browser.wait(`document.querySelector('[role="alert"]')?.textContent.includes('Could not export')`);
		// A destination removed while PNG encoding is pending must not receive the finished file.
		await browser.evaluate(
			`HTMLCanvasElement.prototype.toBlob = function(cb, ...args) { window.finishExport = () => window.realToBlob.call(this, cb, ...args); }; ${attach}.click()`,
		);
		await browser.wait(`typeof window.finishExport === 'function'`);
		await browser.evaluate(`window.originZone.removeAttribute('data-attach-drop'); window.finishExport()`);
		await browser.wait(`document.querySelector('[role="alert"]')?.textContent.includes('can’t attach')`);
		assert.equal(await browser.evaluate<number>(`window.dropCount`), 0);
		await browser.evaluate(
			`window.originZone.setAttribute('data-attach-drop', ''); HTMLCanvasElement.prototype.toBlob = window.realToBlob`,
		);
		// Cancellation during capture makes dispatchEvent return false, but the host does not attach it.
		await browser.evaluate(
			`window.cancelDrop = e => { e.preventDefault(); const mention = document.createElement('span'); mention.setAttribute('data-mention-type', 'pi.files.file'); mention.innerHTML = '<span data-file-chip="said"></span>'; mention.firstChild.textContent = '@' + e.dataTransfer.files[0].name; document.querySelector("${FIELD}").appendChild(mention); window.partialChip = mention; }; window.originZone.addEventListener('drop', window.cancelDrop, true); ${attach}.click()`,
		);
		await browser.wait(`document.querySelector('[role="alert"]')?.textContent.includes('Couldn’t confirm')`);
		assert.equal(await browser.evaluate<boolean>(`document.querySelector('[data-inline-viewer]') !== null`), true);
		assert.equal(await browser.evaluate<boolean>(`!!window.partialChip?.isConnected`), true);
		assert.match(
			await browser.evaluate<string>(`document.querySelector('[role="alert"]').textContent`),
			/partial attachments/,
		);
		await browser.evaluate(
			`window.partialChip.remove(); window.originZone.removeEventListener('drop', window.cancelDrop, true); window.dropCount = 0; ${attach}.click()`,
		);
		await browser.wait(`document.querySelector('[data-inline-viewer]') === null`);
		await browser.wait(`document.querySelector("${FIELD}").innerText.includes('chart one-annotated-')`);
		await browser.wait(`document.querySelector('${FIELD} [data-mention-type="pi.files.file"]') !== null`);
		const attached = await browser.evaluate<[string, string, number, number]>(`window.attachedFile`);
		assert.match(attached[0], /^chart one-annotated-[0-9a-f-]+\.png$/);
		assert.deepEqual([attached[1], attached[3]], ["image/png", 2]);
		assert.ok(
			await browser.evaluate<boolean>(
				`document.querySelector("${FIELD}").innerText.includes(window.attachedFile[0])`,
			),
		);
		assert.ok(attached[2] > 0);
		assert.equal(
			await browser.evaluate<string>(`window.sidecarFile.name`),
			attached[0].replace(/\.png$/, ".annotations.json"),
		);
		assert.equal(await browser.evaluate<string>(`window.sidecarContents.then(x => x.image)`), attached[0]);
		assert.equal(
			await browser.evaluate<boolean>(
				`document.querySelector("${FIELD}").innerText.includes(window.sidecarFile.name)`,
			),
			true,
		);
		const attachedPixels = await browser.evaluate<number[]>(`window.attachedPixels`);
		assert.deepEqual(attachedPixels.slice(0, 2), [600, 300], "blank Select drag does not crop the attachment");
		assert.ok(attachedPixels[2]! > 0, "attached PNG contains the annotation");
		assert.equal(await browser.evaluate<number>(`window.dropCount`), 1);
		assert.equal(await browser.evaluate<number>(`window.otherDrops`), 0);
		assert.equal(
			await browser.evaluate<number>(`document.querySelectorAll('[data-transcript-user]').length`),
			await browser.evaluate<number>(`window.sentBeforeAttach`),
		);
		assert.ok(
			await browser.evaluate<boolean>(`document.querySelector("${FIELD}").innerText.includes('Keep this draft')`),
		);
		// Both widths expose properly sized, styled controls; the editor remains scrollable on a phone.
		for (const viewport of [DESKTOP, { width: 390, height: 844, phone: true }]) {
			await browser.size(viewport);
			await browser.evaluate(`new Promise(resolve => setTimeout(resolve, 1000))`);
			if (!(await browser.evaluate<boolean>(`!!document.querySelector('[aria-label="Annotation tools"]')`))) {
				await browser.click(`[data-transcript-answer] [data-inline-images] button`);
				if (!(await browser.evaluate<boolean>(`!!document.querySelector('[aria-label="Annotation tools"]')`)))
					await browser.click('[data-inline-viewer] button[aria-label="Annotate"]');
				await browser.wait(`document.querySelector('[aria-label="Annotation tools"]') !== null`);
			}
			const layout = await browser.evaluate<{
				fits: boolean;
				sized: boolean;
				styled: boolean;
				topVisible: boolean;
				compact: boolean;
			}>(`(() => {
				const toolbar = document.querySelector('[aria-label="Annotation tools"]');
				const buttons = [...toolbar.querySelectorAll('button')];
				const top = document.querySelector('[data-inline-viewer] button[aria-label="Exit annotation"]');
				return {
					fits: buttons.every(b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }),
					sized: buttons.every(b => b.getBoundingClientRect().height >= 44),
					styled: getComputedStyle(toolbar).backgroundColor !== 'rgba(0, 0, 0, 0)',
					topVisible: !!top && top.getBoundingClientRect().top >= 0 && top.getBoundingClientRect().right <= innerWidth,
					compact: toolbar.querySelector('[aria-label="Annotation color"]').getBoundingClientRect().width <= 50,
				};
			})()`);
			assert.deepEqual(layout, {
				fits: true,
				sized: true,
				styled: true,
				topVisible: true,
				compact: true,
			});
			await browser.click('[aria-label="Annotation tools"] button[aria-pressed="false"]');
			assert.equal(
				await browser.evaluate<string>(
					`document.querySelector('[aria-label="Select"]').getAttribute('aria-pressed')`,
				),
				"true",
			);
			assert.equal(
				await browser.evaluate<boolean>(
					`(() => { const bar = document.querySelector('[aria-label="Annotation tools"]'); const r = bar.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && (hit === bar || bar.contains(hit)); })()`,
				),
				true,
				"floating toolbar stays visible after choosing a tool",
			);
			await browser.evaluate(`new Promise(resolve => setTimeout(resolve, 300))`);
			await browser.screenshot(
				join(SHOTS, viewport.phone ? "inline-annotation-phone.png" : "inline-annotation-desktop.png"),
			);
			await browser.click('[aria-label="Annotation color"]');
			await browser.wait(`document.querySelectorAll('[role="option"]').length === 8`);
			const colors = await browser.evaluate<{
				labels: string[];
				shades: string[];
				columns: number[];
				rows: number[];
				circles: boolean;
				selected: string[];
				selectedOutline: string;
			}>(`(() => {
				const options = [...document.querySelectorAll('[role="option"]')];
				return {
					labels: options.map(o => o.getAttribute('aria-label')),
					shades: options.map(o => getComputedStyle(o.firstElementChild).backgroundColor),
					columns: options.map(o => Math.round(o.getBoundingClientRect().left)),
					rows: options.map(o => Math.round(o.getBoundingClientRect().top)),
					circles: options.every(o => getComputedStyle(o.firstElementChild).borderRadius === '50%'),
					selected: options.filter(o => o.getAttribute('aria-selected') === 'true').map(o => o.getAttribute('aria-label')),
					selectedOutline: getComputedStyle(options.find(o => o.getAttribute('aria-selected') === 'true').firstElementChild).outlineStyle,
				};
			})()`);
			assert.deepEqual(colors.labels, ["red", "orange", "yellow", "green", "blue", "violet", "white", "black"]);
			assert.deepEqual(colors.shades, [
				"rgb(255, 64, 89)",
				"rgb(255, 146, 43)",
				"rgb(255, 223, 54)",
				"rgb(66, 214, 129)",
				"rgb(68, 154, 255)",
				"rgb(173, 120, 255)",
				"rgb(255, 255, 255)",
				"rgb(17, 17, 17)",
			]);
			assert.deepEqual(colors.columns.slice(0, 4), colors.columns.slice(4));
			assert.equal(new Set(colors.columns).size, 4);
			assert.equal(new Set(colors.rows).size, 2);
			assert.ok(colors.circles);
			assert.deepEqual(colors.selected, ["red"]);
			assert.equal(colors.selectedOutline, "solid");
			await browser.click('[role="option"][aria-label="blue"]');
			assert.equal(
				await browser.evaluate<string>(`document.querySelector('[aria-label="Annotation color"]').title`),
				"Color: blue",
			);
			await browser.click('[aria-label="Annotation color"]');
			await browser.wait(`document.querySelector('[role="option"][aria-selected="true"]') !== null`);
			assert.equal(
				await browser.evaluate<string>(
					`document.querySelector('[role="option"][aria-selected="true"]').getAttribute('aria-label')`,
				),
				"blue",
			);
			await browser.click('[role="option"][data-highlighted]');
			await browser.evaluate(
				`document.querySelector('[data-inline-viewer] canvas').scrollIntoView({block: 'center'})`,
			);
			assert.equal(
				await browser.evaluate<boolean>(`(() => {
				const canvas = document.querySelector('[data-inline-viewer] canvas').getBoundingClientRect();
				const stage = document.querySelector('[role="application"]').getBoundingClientRect();
				const y = (canvas.top + canvas.bottom) / 2;
				return y >= stage.top && y <= stage.bottom;
			})()`),
				true,
				"the image can be reached in the scrollable editor",
			);
			if (viewport.phone) {
				await browser.click('[data-inline-viewer] button[aria-label="Next image"]');
				await browser.wait(`document.querySelector('[data-inline-viewer] img')?.naturalWidth === 200`);
				await browser.click('[aria-label="Exit annotation"]');
				await assertModesKeepImage();
				await browser.click('[aria-label="Annotate"]');
				await browser.evaluate(`new Promise(resolve => setTimeout(resolve, 300))`);
				await browser.screenshot(join(SHOTS, "inline-annotation-phone-portrait.png"));
			}
		}
		await browser.click('[aria-label="Exit annotation"]');
		await browser.size({ width: 390, height: 400, phone: true });
		await assertModesKeepImage();
		await browser.click('[aria-label="Annotate"]');
		assert.equal(
			await browser.evaluate<boolean>(`(() => {
			const bar = document.querySelector('[aria-label="Annotation tools"]').getBoundingClientRect();
			return bar.top >= 0 && bar.bottom <= innerHeight;
		})()`),
			true,
			"annotation toolbar remains reachable in a short viewport",
		);
		assert.deepEqual([server.errors, server.pageErrors], [[], []]);
	} finally {
		if (server.errors.length + server.pageErrors.length > 0) console.error(server.errors, server.pageErrors);
		await browser.screenshot(join(SHOTS, "inline-last.png"));
		await page.close(context);
		await rm(folder, { recursive: true, force: true });
	}
});
