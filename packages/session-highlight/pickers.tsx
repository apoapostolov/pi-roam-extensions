// The pickers the highlight dialog and the Session Highlight settings share: the template's color circles (10 colors
// on two rows, a New color picker circle and a No color circle), the searchable Phosphor icon grid (lazy-loading more
// as it scrolls), and a live preview of a session's look.

import { Switch } from "@earendil-works/elanor-react";
import { AddIcon, CheckIcon, InkEraserIcon, SearchField } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import type { HighlightStyle } from "./contract.ts";
import { type GlyphEntry, glyphOf, searchGlyphs } from "./glyphs.ts";
import { allowsIconInside, labelBoxStyle } from "./rules.ts";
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

/**
 * The look switches: Bold, Pill and Chip on the first row; Icon Inside (first), Underline and Glow on the second;
 * Frame, Beam and Dot on the third.
 */
const SWITCH_ROWS = [
	["bold", "pill", "chip"],
	["iconInside", "underline", "glow"],
	["frame", "beam", "dot"],
] as const;

type SwitchKey = (typeof SWITCH_ROWS)[number][number];

export function StyleSwitches({
	dataAttributes,
	labels,
	onChange,
	style,
}: {
	readonly style: HighlightStyle;
	readonly onChange: (change: Partial<HighlightStyle>) => void;
	readonly labels: Readonly<Record<SwitchKey, string>>;
	readonly dataAttributes: Readonly<Record<SwitchKey, string>>;
}) {
	const boxed = allowsIconInside(style);
	return (
		<div className={styles.switchRows} data-session-highlight-switches="">
			{SWITCH_ROWS.map((row, at) => (
				<div className={styles.switchRow} key={at === 0 ? "looks" : at === 1 ? "effects" : "more"}>
					{row.map((key) => {
						const disabled = key === "iconInside" && !boxed;
						return (
							<div className={styles.switchCell} key={key}>
								<span className={styles.switchLabel}>{labels[key]}</span>
								<Switch.Root
									aria-label={labels[key]}
									checked={key === "iconInside" ? style.iconInside && boxed : style[key]}
									className={styles.switchControl}
									disabled={disabled}
									onCheckedChange={(checked) => onChange({ [key]: checked })}
									{...{ [dataAttributes[key]]: "" }}
								>
									<Switch.Thumb />
								</Switch.Root>
							</div>
						);
					})}
				</div>
			))}
		</div>
	);
}

/**
 * A session name as it would look in the rail: the icon (in the gutter, or inside a pill or chip when Icon Inside is
 * on), its color, underline, glow, pill or chip, and its weight.
 */
export function StylePreview({ name, style }: { readonly name: string; readonly style: HighlightStyle }) {
	const icon = style.glyph === null ? undefined : glyphOf(style.glyph);
	const colorCss = style.color === null ? undefined : lightDarkColor(style.color);
	const chip = style.chip && style.color !== null;
	const boxed = labelBoxStyle(style);
	const inside = style.iconInside && allowsIconInside(style) && icon !== undefined;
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
	const glyphClass = inside
		? style.glow && boxed
			? `${styles.previewInsideGlyph} ${styles.previewGlyphGlow}`
			: styles.previewInsideGlyph
		: style.glow
			? `${styles.previewGlyph} ${styles.previewGlyphGlow}`
			: styles.previewGlyph;
	const glyph =
		icon === undefined ? null : (
			<span
				aria-hidden
				className={glyphClass}
				style={inside || colorCss === undefined ? undefined : { color: colorCss }}
			>
				<PhosphorIcon className={styles.previewSvg} d={icon.d} />
			</span>
		);
	const nameClasses = [styles.previewName];
	if (style.bold) nameClasses.push(styles.previewBold);
	if (style.underline) nameClasses.push(styles.previewUnderline);
	if (style.glow) nameClasses.push(boxed ? styles.previewGlowText : styles.previewGlow);
	const beadColor = colorCss ?? "currentColor";
	const bead = style.dot ? (
		<span
			aria-hidden
			className={styles.previewBead}
			style={{
				backgroundColor: beadColor,
				boxShadow: `0 0 0 0.16em color-mix(in srgb, ${beadColor} 22%, transparent)`,
			}}
		/>
	) : null;
	const previewStyle: CSSProperties = {};
	if (style.frame) {
		previewStyle.boxShadow = `inset 0 0 0 1px ${style.color === null ? "currentColor" : (colorCss ?? "currentColor")}`;
	}
	if (style.beam) {
		const beamColor = colorCss ?? "currentColor";
		previewStyle.backgroundImage = `radial-gradient(130% 180% at 0% 50%, color-mix(in srgb, ${beamColor} 24%, transparent), transparent 68%)`;
	}
	return (
		<div className={styles.preview} data-session-highlight-preview="" style={previewStyle}>
			{inside ? null : glyph}
			<span className={nameClasses.join(" ")} style={nameStyle}>
				{bead}
				{inside ? glyph : null}
				{name}
			</span>
		</div>
	);
}
