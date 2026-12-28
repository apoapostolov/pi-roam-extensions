// The visual pointing tool's pure rules: parsing image annotation requests, validating normalized point, box,
// lasso and polygon marks with optional comments and crops, and building the returned summary text.

import type { PointAnswer, PointCoord, PointInput, PointMark, PointResult } from "./contract.ts";

export const POINT_USAGE =
	"point({ image: { path, label? }, mode?, title?, question?, maxMarks?, multiple?, crop? }) asks a person to mark " +
	"a screenshot or image in a card. `path` is a full PNG/JPEG/WebP/SVG path on the session's machine. Mode is " +
	'"point" (default), "box", "lasso" or "polygon". `multiple` allows several marks (default false); `maxMarks` is ' +
	"1–20; `crop: true` saves a PNG crop for each mark through Files. Returns normalized coordinates (0..1), natural " +
	"pixel dimensions and crop paths, or how the request ended.";

export const POINT_MODES = ["point", "box", "lasso", "polygon"] as const;
export const POINT_MARKS_MAX = 20;

/** Sixteen compatible semantic colours for mark borders and their matching comment boxes. */
export const POINT_MARK_COLORS = [
	"var(--semantic-color-text-message-sender-1)",
	"var(--semantic-color-text-message-sender-2)",
	"var(--semantic-color-text-message-sender-3)",
	"var(--semantic-color-text-message-sender-4)",
	"var(--semantic-color-text-message-sender-5)",
	"var(--semantic-color-text-message-sender-6)",
	"var(--semantic-color-background-fill-data-viz-100)",
	"var(--semantic-color-background-fill-data-viz-200)",
	"var(--semantic-color-background-fill-data-viz-300)",
	"var(--semantic-color-background-fill-data-viz-400)",
	"var(--semantic-color-background-fill-data-viz-500)",
	"var(--semantic-color-background-fill-data-viz-600)",
	"var(--semantic-color-background-fill-data-viz-700)",
	"var(--semantic-color-background-fill-data-viz-800)",
	"var(--semantic-color-background-fill-data-viz-900)",
	"var(--semantic-color-background-fill-data-viz-1000)",
] as const;

/** The colour for mark `index`, cycling through the 16-colour palette. */
export function pointMarkColor(index: number): string {
	return POINT_MARK_COLORS[
		((index % POINT_MARK_COLORS.length) + POINT_MARK_COLORS.length) % POINT_MARK_COLORS.length
	]!;
}
const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp", ".svg"] as const;

export type PointParse =
	| { readonly kind: "ok"; readonly input: PointInput }
	| { readonly kind: "usage" }
	| { readonly kind: "refused"; readonly problem: string };

function isFiniteNumber(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value);
}

export function pointImageSupported(path: string): boolean {
	const clean = path.split(/[?#]/)[0]?.toLowerCase() ?? "";
	return IMAGE_EXTENSIONS.some((extension) => clean.endsWith(extension));
}

function basename(path: string): string {
	const part = path.split(/[\\/]/).pop() ?? path;
	return part === "" ? "Image" : part;
}

export function toPointInput(args: unknown): PointParse {
	if (typeof args !== "object" || args === null || Array.isArray(args)) {
		return { kind: "refused", problem: "expected an object" };
	}
	const record = args as Record<string, unknown>;
	if (record.image === undefined && record.title === undefined && record.question === undefined) {
		return { kind: "usage" };
	}
	if (typeof record.image !== "object" || record.image === null || Array.isArray(record.image)) {
		return { kind: "refused", problem: "image is required as { path, label? }" };
	}
	const rawImage = record.image as Record<string, unknown>;
	const path = typeof rawImage.path === "string" ? rawImage.path.trim() : "";
	if (path === "" || path.length > 2048)
		return { kind: "refused", problem: "image.path is required (1–2048 characters)" };
	if (!pointImageSupported(path)) {
		return { kind: "refused", problem: "image.path must be a PNG, JPEG, WebP or SVG file" };
	}
	const rawLabel = typeof rawImage.label === "string" ? rawImage.label.trim() : "";
	if (rawLabel.length > 200) return { kind: "refused", problem: "image.label is at most 200 characters" };
	const title = (typeof record.title === "string" ? record.title.trim() : "") || "Point at the image";
	if (title.length > 200) return { kind: "refused", problem: "title is at most 200 characters" };
	const question = typeof record.question === "string" ? record.question.trim() : "";
	if (question.length > 1000) return { kind: "refused", problem: "question is at most 1000 characters" };
	const rawMode = record.mode === undefined ? "point" : record.mode;
	if (typeof rawMode !== "string" || !POINT_MODES.includes(rawMode as (typeof POINT_MODES)[number])) {
		return { kind: "refused", problem: `mode must be one of ${POINT_MODES.join(", ")}` };
	}
	if (record.multiple !== undefined && typeof record.multiple !== "boolean") {
		return { kind: "refused", problem: "multiple must be true or false" };
	}
	if (record.crop !== undefined && typeof record.crop !== "boolean") {
		return { kind: "refused", problem: "crop must be true or false" };
	}
	const multiple = record.multiple === true;
	const crop = record.crop === true;
	let maxMarks = multiple ? 4 : 1;
	if (record.maxMarks !== undefined) {
		if (
			!Number.isInteger(record.maxMarks) ||
			(record.maxMarks as number) < 1 ||
			(record.maxMarks as number) > POINT_MARKS_MAX
		) {
			return { kind: "refused", problem: `maxMarks must be an integer 1–${POINT_MARKS_MAX}` };
		}
		maxMarks = record.maxMarks as number;
	}
	if (!multiple) maxMarks = 1;
	return {
		kind: "ok",
		input: {
			title,
			question,
			image: { path, label: rawLabel === "" ? basename(path) : rawLabel },
			mode: rawMode as PointInput["mode"],
			maxMarks,
			multiple,
			crop,
		},
	};
}

function clamp01(value: number): number {
	return Math.min(1, Math.max(0, value));
}

/** Normalizes and clamps a coordinate pair to 0..1. */
export function normalizePoint(x: number, y: number): PointCoord {
	return { x: Math.round(clamp01(x) * 10000) / 10000, y: Math.round(clamp01(y) * 10000) / 10000 };
}

/** Converts normalized coordinates to natural image pixels (rounded, clamped). */
export function pointPixels(
	point: PointCoord,
	width: number,
	height: number,
): { readonly x: number; readonly y: number } {
	return { x: Math.round(clamp01(point.x) * width), y: Math.round(clamp01(point.y) * height) };
}

function validCoord(point: PointCoord): boolean {
	return (
		isFiniteNumber(point.x) && isFiniteNumber(point.y) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1
	);
}

/** Checks a point annotation answer: marks match the mode and bounds; crops match marks when requested. */
export function validatePointAnswer(input: PointInput, answer: PointAnswer): void {
	if (answer.marks.length === 0) throw new Error("point: add at least one mark");
	if (answer.marks.length > input.maxMarks) throw new Error(`point: at most ${input.maxMarks} mark(s) allowed`);
	for (const mark of answer.marks) {
		if (mark.kind !== input.mode) throw new Error("point: a mark does not match the requested mode");
		if (mark.comment.length > 600) throw new Error("point: a comment is too long");
		if (mark.kind === "point") {
			if (mark.points.length !== 1 || !validCoord(mark.points[0]!)) throw new Error("point: invalid point mark");
		} else if (mark.kind === "box") {
			const box = mark.box;
			if (
				box === undefined ||
				!isFiniteNumber(box.x) ||
				!isFiniteNumber(box.y) ||
				!isFiniteNumber(box.width) ||
				!isFiniteNumber(box.height)
			) {
				throw new Error("point: invalid box mark");
			}
			if (
				box.x < 0 ||
				box.y < 0 ||
				box.width <= 0 ||
				box.height <= 0 ||
				box.x + box.width > 1.0001 ||
				box.y + box.height > 1.0001
			) {
				throw new Error("point: box is outside the image");
			}
		} else if (
			mark.points.length < 3 ||
			mark.points.length > 200 ||
			mark.points.some((point) => !validCoord(point))
		) {
			throw new Error("point: a lasso or polygon needs 3–200 valid points");
		}
	}
	if (!input.crop && answer.crops.length > 0) throw new Error("point: crops were not requested");
	const seen = new Set<number>();
	for (const crop of answer.crops) {
		if (!Number.isInteger(crop.mark) || crop.mark < 0 || crop.mark >= answer.marks.length || seen.has(crop.mark)) {
			throw new Error("point: invalid crop mark");
		}
		seen.add(crop.mark);
		if (crop.path.length === 0 || crop.path.length > 2048) throw new Error("point: invalid crop path");
		if (!Number.isInteger(crop.width) || crop.width < 1 || !Number.isInteger(crop.height) || crop.height < 1) {
			throw new Error("point: invalid crop dimensions");
		}
	}
	if (input.crop && answer.crops.length !== answer.marks.length) {
		throw new Error("point: every mark needs a crop when crop is requested");
	}
	if (answer.naturalWidth !== undefined && (!Number.isInteger(answer.naturalWidth) || answer.naturalWidth < 1)) {
		throw new Error("point: invalid naturalWidth");
	}
	if (answer.naturalHeight !== undefined && (!Number.isInteger(answer.naturalHeight) || answer.naturalHeight < 1)) {
		throw new Error("point: invalid naturalHeight");
	}
}

/** Bounding box of a normalized mark. */
export function markBounds(mark: PointMark): {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
} {
	if (mark.kind === "box" && mark.box !== undefined) return mark.box;
	if (mark.kind === "point") {
		const point = mark.points[0] ?? { x: 0, y: 0 };
		return { x: point.x, y: point.y, width: 0, height: 0 };
	}
	const xs = mark.points.map((point) => point.x);
	const ys = mark.points.map((point) => point.y);
	const minX = Math.min(...xs);
	const minY = Math.min(...ys);
	const maxX = Math.max(...xs);
	const maxY = Math.max(...ys);
	return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function round3(value: number): string {
	return String(Math.round(value * 1000) / 1000);
}

function markText(mark: PointMark): string {
	if (mark.kind === "point") {
		const point = mark.points[0] ?? { x: 0, y: 0 };
		return `point (${round3(point.x)}, ${round3(point.y)})`;
	}
	if (mark.kind === "box" && mark.box !== undefined) {
		const box = mark.box;
		return `box (${round3(box.x)}, ${round3(box.y)}, ${round3(box.width)}, ${round3(box.height)})`;
	}
	return `${mark.kind} (${mark.points.length} points)`;
}

/** Builds the result text and structured fields for a validated annotation answer. */
export function buildPointResult(input: PointInput, answer: PointAnswer): PointResult {
	const lines: string[] = [`Pointing: ${input.title}`, `Image: ${input.image.label} (${input.image.path})`];
	if (answer.naturalWidth !== undefined && answer.naturalHeight !== undefined) {
		lines.push(`Dimensions: ${answer.naturalWidth} × ${answer.naturalHeight}`);
	}
	if (input.question !== "") lines.push(`Question: ${input.question}`);
	answer.marks.forEach((mark, index) => {
		const comment = mark.comment.trim() === "" ? "" : ` — ${mark.comment.trim()}`;
		lines.push(`${index + 1}. ${markText(mark)}${comment}`);
	});
	if (answer.crops.length > 0) {
		for (const crop of [...answer.crops].sort((a, b) => a.mark - b.mark)) {
			lines.push(`Crop ${crop.mark + 1}: ${crop.path} (${crop.width} × ${crop.height})`);
		}
	}
	return {
		text: lines.join("\n"),
		image: input.image,
		marks: answer.marks,
		crops: answer.crops,
		...(answer.naturalWidth === undefined ? {} : { naturalWidth: answer.naturalWidth }),
		...(answer.naturalHeight === undefined ? {} : { naturalHeight: answer.naturalHeight }),
	};
}

/** The result text for a settled answer, or "" when unreadable. */
export function pointSummaryText(input: PointInput, answer: PointAnswer): string {
	try {
		validatePointAnswer(input, answer);
		return buildPointResult(input, answer).text;
	} catch {
		return "";
	}
}
