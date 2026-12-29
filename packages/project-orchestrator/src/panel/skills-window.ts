// The Skills tab's windowing arithmetic: a fixed-height row list shows only the rows its scroll viewport sees, plus a
// few above and below (overscan), while a spacer keeps the full scroll height. Pure so the unit tests can check the
// bounds exactly; the view supplies the scroll offset and viewport height measured in the browser.

/** The fixed height of one skill row in CSS pixels; the view's stylesheet uses the same value. */
export const SKILL_ROW_HEIGHT = 56;

/** How many rows above and below the viewport stay rendered. */
export const SKILL_OVERSCAN = 5;

/** What the scroll viewport asks the arithmetic. */
export type SkillWindowInput = {
	/** How many rows the filtered list has. */
	readonly count: number;
	/** The scroll container's scrollTop in CSS pixels. */
	readonly scrollTop: number;
	/** The scroll container's visible height in CSS pixels. */
	readonly viewportHeight: number;
	readonly rowHeight?: number;
	readonly overscan?: number;
};

/** The slice to render: [start, end) of the rows, their top offset and the full list's height. */
export type SkillWindow = {
	readonly start: number;
	readonly end: number;
	readonly offset: number;
	readonly totalHeight: number;
	/** end - start: how many rows are rendered. */
	readonly rendered: number;
};

function finiteNonNegative(value: number, fallback: number): number {
	return Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * The visible slice for `input`: rows from the first row at the viewport top minus `overscan`, to the row past the
 * viewport bottom plus `overscan`, clamped to [0, count]. Empty for count <= 0; every scalar is guarded against NaN,
 * negative values and scroll past the end. A row height <= 0 or non-finite falls back to the default; overscan is
 * clamped to a whole number >= 0.
 */
export function skillWindow(input: SkillWindowInput): SkillWindow {
	const rowHeight = finiteNonNegative(input.rowHeight ?? SKILL_ROW_HEIGHT, SKILL_ROW_HEIGHT);
	const overscan = Number.isFinite(input.overscan)
		? Math.max(0, Math.floor(input.overscan ?? SKILL_OVERSCAN))
		: SKILL_OVERSCAN;
	const count = Number.isFinite(input.count) ? Math.max(0, Math.floor(input.count)) : 0;
	if (count === 0) return { start: 0, end: 0, offset: 0, totalHeight: 0, rendered: 0 };
	const totalHeight = count * rowHeight;
	const scrollTop = Math.min(Math.max(Number.isFinite(input.scrollTop) ? input.scrollTop : 0, 0), totalHeight);
	const viewportHeight = Number.isFinite(input.viewportHeight) ? Math.max(0, input.viewportHeight) : 0;
	const first = Math.floor(scrollTop / rowHeight);
	const pastLast = Math.ceil((scrollTop + viewportHeight) / rowHeight);
	const start = Math.max(0, Math.min(first - overscan, count));
	const end = Math.max(start, Math.min(count, pastLast + overscan));
	return { start, end, offset: start * rowHeight, totalHeight, rendered: end - start };
}
