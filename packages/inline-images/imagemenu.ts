// Right-click menu for a picture: save, save as, copy to clipboard, copy to prompt.

import { useSyncExternalStore } from "react";

export type ImageAction = "save" | "save-as" | "clipboard" | "prompt";

export interface MenuTarget {
	url: string;
	title: string;
}

interface OpenMenu {
	target: MenuTarget;
	x: number;
	y: number;
}

let current: OpenMenu | null = null;
const listeners = new Set<() => void>();
const emit = () => {
	listeners.forEach((cb) => {
		cb();
	});
};

export const openImageMenu = (target: MenuTarget, at: { x: number; y: number }) => {
	current = { target, x: at.x, y: at.y };
	emit();
};
export const closeImageMenu = () => {
	if (!current) return;
	current = null;
	emit();
};
export const imageMenuState = (): OpenMenu | null => current;
export const subscribeImageMenu = (cb: () => void) => {
	listeners.add(cb);
	return () => void listeners.delete(cb);
};
export const useImageMenu = () => useSyncExternalStore(subscribeImageMenu, imageMenuState, () => null);

export async function saveImage(url: string, title: string, saveAs = false) {
	const res = await fetch(url);
	const blob = await res.blob();
	const filename = title.replace(/[^a-z0-9._-]/gi, "_") || "image.png";
	if (saveAs && "showSaveFilePicker" in window) {
		try {
			const handle = await (
				window as unknown as {
					showSaveFilePicker: (o: { suggestedName: string }) => Promise<{
						createWritable: () => Promise<{ write: (b: Blob) => Promise<void>; close: () => Promise<void> }>;
					}>;
				}
			).showSaveFilePicker({ suggestedName: filename });
			const writable = await handle.createWritable();
			await writable.write(blob);
			await writable.close();
			return;
		} catch {
			// fall through to download
		}
	}
	const link = document.createElement("a");
	link.href = URL.createObjectURL(blob);
	link.download = filename;
	link.click();
	URL.revokeObjectURL(link.href);
}

export async function copyImageToClipboard(url: string) {
	const res = await fetch(url);
	const blob = await res.blob();
	await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
}

export async function copyImageToPrompt(url: string, title: string) {
	const res = await fetch(url);
	const blob = await res.blob();
	const file = new File([blob], title, { type: blob.type || "image/png" });

	// Focus composer input first.
	const input =
		document.querySelector<HTMLElement>(
			"[data-composer-field] [contenteditable='true'], [data-composer-field] [contenteditable='plaintext-only'], [data-composer-field] [contenteditable=''], [data-composer-field] textarea, [data-composer-field] [role='textbox']",
		) ??
		document.querySelector<HTMLElement>(
			"[contenteditable='true'], [contenteditable='plaintext-only'], textarea[aria-label], [role='textbox']",
		);
	if (input) input.focus();

	// Try synthetic paste with the image file.
	const dt = new DataTransfer();
	dt.items.add(file);
	const paste = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
	if (input) {
		input.dispatchEvent(paste);
	} else {
		document.dispatchEvent(paste);
	}

	// Also copy to clipboard so Cmd+V works if the synthetic paste wasn't handled.
	try {
		await navigator.clipboard.write([new ClipboardItem({ [blob.type || "image/png"]: blob })]);
	} catch {
		// ignore
	}
}
