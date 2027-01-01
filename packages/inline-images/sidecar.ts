import type { Mark } from "./annotation-types.ts";

export const SIDECAR_MAX = 50 * 1024;

export function sidecarFits(json: string): boolean {
	return new TextEncoder().encode(json).length <= SIDECAR_MAX;
}

// Sidecars accompany full-image exports only.
export function annotationSidecar(image: string, size: { width: number; height: number }, marks: Mark[]) {
	const pixels = { x: 0, y: 0, ...size };
	let pin = 0;
	const annotations = marks.map(({ id: _id, ...mark }) => ({
		...mark,
		...(mark.type === "pin" ? { number: ++pin } : {}),
	}));
	return JSON.stringify({
		version: 1,
		image,
		original: size,
		crop: pixels,
		coordinateBasis: "normalized to original image; PNG contains the full image",
		annotations,
	});
}
