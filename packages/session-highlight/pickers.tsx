// The pickers the highlight dialog and the Session Highlight settings share: the template's color circles (10 colors
// on two rows, a New color picker circle and a No color circle), the searchable Phosphor icon grid (lazy-loading more
// as it scrolls), and a live preview of a session's look.

import { Switch } from "@earendil-works/elanor-react";
import { AddIcon, CheckIcon, InkEraserIcon, SearchField } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import type { HighlightStyle } from "./contract.ts";
import { type GlyphEntry, glyphOf, searchGlyphs } from "./glyphs.ts";
import styles from "./session-highlight.module.css";
import { type ColorTheme, contrastText, lightDarkColor } from "./themes.ts";

/** How many icons the picker shows at first and adds as its grid scrolls near the end. */
const INITIAL_ICONS = 120;
const MORE_ICONS = 240;

/** One Phosphor icon, drawn inline as SVG with the current text color. */
export function PhosphorIcon({ className, d }: { readonly d: string; readonly className?: string }) {
	return (
		<svg
			aria-hidden="true"
			className={className}
			fill="currentColor"
			focusable="false"
			role="presentation"
			viewBox="0 0 256 256"
		>
			<path d={d} />
		</svg>
	);
}

/**
 * The active template's colors as circles on two rows, then a New color circle (a native color picker) and a No color
 * circle at the end: 12 circles in all. The chosen color is ringed, and a custom color ahead of the template's wears
 * the ring and the check on the New color circle.
 */
export function ColorPalette({
	colorLabel,
	newColor,
	noColor,
	onPick,
	theme,
	value,
}: {
	readonly theme: ColorTheme;
	readonly value: string | null;
	readonly onPick: (color: string | null) => void;
	/** The accessible name of the swatch at `index` (1-based). */
	readonly colorLabel: (index: number) => string;
	readonly newColor: string;
	readonly noColor: string;
}) {
	const chosen = value?.toUpperCase() ?? null;
	const custom = chosen !== null && !theme.colors.some((color) => color.toUpperCase() === chosen) ? chosen : null;
	const pickerValue = custom ?? theme.colors[0] ?? "#4472C4";
	return (
		<div className={styles.palette}>
			<div className={styles.swatches}>
				{theme.colors.map((color, at) => {
					const selected = chosen === color.toUpperCase();
					return (
						<button
							aria-label={colorLabel(at + 1)}
							aria-pressed={selected}
							className={styles.swatch}
							data-session-highlight-color={color}
							key={color}
							onClick={() => onPick(color)}
							style={{ backgroundColor: color }}
							title={color}
							type="button"
						>
							{selected ? <CheckIcon aria-hidden className={styles.swatchCheck} /> : null}
						</button>
					);
				})}
				<label
					className={custom === null ? styles.swatchAdd : `${styles.swatchAdd} ${styles.swatchAddActive}`}
					data-session-highlight-new-color-circle=""
					style={custom === null ? undefined : { backgroundColor: custom }}
					title={newColor}
				>
					<input
						aria-label={newColor}
						className={styles.colorInput}
						data-session-highlight-new-color=""
						onChange={(event) => onPick(event.currentTarget.value.toUpperCase())}
						type="color"
						value={pickerValue}
					/>
					{custom === null ? (
						<AddIcon aria-hidden className={styles.swatchAddIcon} />
					) : (
						<CheckIcon aria-hidden className={styles.swatchCheck} />
					)}
				</label>
				<button
					aria-label={noColor}
					aria-pressed={value === null}
					className={styles.noneCircle}
					data-session-highlight-no-color=""
					onClick={() => onPick(null)}
					title={noColor}
					type="button"
				>
					<InkEraserIcon aria-hidden className={styles.noneIcon} />
				</button>
			</div>
		</div>
	);
}

/**
 * The searchable grid of Phosphor icons (with a No icon button first): every word of the query must match an icon's
 * name. It shows the first icons and keeps loading more quietly as its grid scrolls to the end.
 */
export function GlyphPicker({
	empty,
	none,
	onPick,
	search,
	searchClear,
	value,
}: {
	readonly value: string | null;
	readonly onPick: (icon: string | null) => void;
	readonly search: string;
	readonly searchClear: string;
	readonly none: string;
	readonly empty: string;
}) {
	const [query, setQuery] = useState("");
	const [limit, setLimit] = useState(INITIAL_ICONS);
	const gridRef = useRef<HTMLDivElement>(null);
	const sentinelRef = useRef<HTMLDivElement>(null);
	const matches: readonly GlyphEntry[] = searchGlyphs(query);
	const total = matches.length;
	const totalRef = useRef(total);
	totalRef.current = total;
	const shown = matches.slice(0, limit);
	// The chosen icon stays in view even when it sorts past the first page (it comes first, beside No icon).
	const selected = value === null ? undefined : glyphOf(value);
	const chosen =
		selected !== undefined &&
		matches.some((entry) => entry.id === selected.id) &&
		!shown.some((entry) => entry.id === selected.id)
			? [selected]
			: [];
	const gridIcons = [...chosen, ...shown];

	useEffect(() => {
		const root = gridRef.current;
		const target = sentinelRef.current;
		if (root === null || target === null || typeof IntersectionObserver === "undefined") return;
		const observer = new IntersectionObserver(
			(entries) => {
				if (!entries.some((entry) => entry.isIntersecting)) return;
				setLimit((previous) => {
					const cap = totalRef.current;
					if (previous >= cap) return previous;
					return Math.min(previous + MORE_ICONS, cap);
				});
			},
			{ root, rootMargin: "0px 0px 80px 0px" },
		);
		observer.observe(target);
		return () => observer.disconnect();
	}, []);

	return (
		<div className={styles.glyphPicker}>
			<SearchField
				autoFocus={false}
				clearLabel={searchClear}
				data={{ "data-session-highlight-glyph-search": "" }}
				onChange={(next) => {
					setQuery(next);
					setLimit(INITIAL_ICONS);
					gridRef.current?.scrollTo({ top: 0 });
				}}
				placeholder={search}
				value={query}
			/>
			<div className={styles.glyphGrid} data-session-highlight-glyph-grid="" ref={gridRef}>
				<button
					aria-label={none}
					aria-pressed={value === null}
					className={styles.glyphButton}
					data-session-highlight-no-glyph=""
					onClick={() => onPick(null)}
					title={none}
					type="button"
				>
					<InkEraserIcon aria-hidden className={styles.glyphIcon} />
				</button>
				{gridIcons.map((entry) => (
					<button
						aria-label={entry.name}
						aria-pressed={value === entry.id}
						className={styles.glyphButton}
						data-session-highlight-glyph={entry.id}
						key={entry.id}
						onClick={() => onPick(entry.id)}
						title={entry.name}
						type="button"
					>
						<PhosphorIcon className={styles.glyphSvg} d={entry.d} />
					</button>
				))}
				<div aria-hidden className={styles.glyphSentinel} ref={sentinelRef} />
			</div>
			{matches.length === 0 ? <output className={styles.glyphEmpty}>{empty}</output> : null}
		</div>
	);
}

/** The three look switches (Bold, Pill, Chip) in one row, each a third of the width. */
export function StyleSwitches({
	dataAttributes,
	labels,
	onChange,
	style,
}: {
	readonly style: HighlightStyle;
	readonly onChange: (change: Partial<HighlightStyle>) => void;
	readonly labels: { readonly bold: string; readonly pill: string; readonly chip: string };
	readonly dataAttributes: { readonly bold: string; readonly pill: string; readonly chip: string };
}) {
	return (
		<div className={styles.switchRow} data-session-highlight-switches="">
			{(["bold", "pill", "chip"] as const).map((key) => (
				<div className={styles.switchCell} key={key}>
					<span className={styles.switchLabel}>{labels[key]}</span>
					<Switch.Root
						aria-label={labels[key]}
						checked={style[key]}
						className={styles.switchControl}
						onCheckedChange={(checked) => onChange({ [key]: checked })}
						{...{ [dataAttributes[key]]: "" }}
					>
						<Switch.Thumb />
					</Switch.Root>
				</div>
			))}
		</div>
	);
}

/** A session name as it would look in the rail: the icon left of the name, its color, pill or chip, and its weight. */
export function StylePreview({ name, style }: { readonly name: string; readonly style: HighlightStyle }) {
	const icon = style.glyph === null ? undefined : glyphOf(style.glyph);
	const colorCss = style.color === null ? undefined : lightDarkColor(style.color);
	const chip = style.chip && style.color !== null;
	const boxed = style.pill || chip;
	const nameStyle: CSSProperties | undefined = boxed
		? {
				color: chip ? contrastText(style.color as string) : colorCss,
				backgroundColor: chip ? (style.color as string) : undefined,
				border: style.pill
					? `1px solid ${chip ? (style.color as string) : (colorCss ?? "currentColor")}`
					: undefined,
				borderRadius: style.pill ? "999px" : "0.45em",
				paddingInline: "0.7em",
				paddingBlock: "0.08em",
			}
		: colorCss
			? { color: colorCss }
			: undefined;
	return (
		<div className={styles.preview} data-session-highlight-preview="">
			{icon === undefined ? null : (
				<span
					aria-hidden
					className={styles.previewGlyph}
					style={colorCss === undefined ? undefined : { color: colorCss }}
				>
					<PhosphorIcon className={styles.previewSvg} d={icon.d} />
				</span>
			)}
			<span
				className={style.bold ? `${styles.previewName} ${styles.previewBold}` : styles.previewName}
				style={nameStyle}
			>
				{name}
			</span>
		</div>
	);
}
