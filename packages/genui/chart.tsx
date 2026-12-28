// The chart block: an SVG chart drawn to the width of its card — line, area, bar, stacked bar, horizontal bar and
// pie/donut — with a legend and a value axis whose ticks are rounded numbers. Colours come from Pi's data-viz tokens
// (the `--viz-N` custom properties the CSS module defines from them).

// biome-ignore-all lint/suspicious/noArrayIndexKey: a chart's series and x labels are its own static order (never reordered)
import { InfoIcon } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, type RefObject, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Block, ChartBlock, ChartSeries } from "./blocks.ts";
import {
	BoxChart,
	BubbleChart,
	BulletChart,
	ComboChart,
	ControlChart,
	FunnelChart,
	GaugeChart,
	HistogramChart,
	ParetoChart,
	RadarChart,
	RangeChart,
	ScatterChart,
	TreemapChart,
	WaterfallChart,
} from "./chart-more.tsx";
import styles from "./genui.module.css";

/** The fill/stroke of series `index` (0-5), by CSS custom property. */
export function viz(index: number): string {
	return `var(--viz-${(index % 6) + 1})`;
}

/** The width of an element, following resizes (0 until measured). */
function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
	const ref = useRef<T | null>(null);
	const [width, setWidth] = useState(0);
	useLayoutEffect(() => {
		const element = ref.current;
		if (element === null) return;
		const measure = () => {
			const next = element.clientWidth;
			if (next > 0) setWidth(next);
		};
		measure();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);
	return [ref, width];
}

/** A round axis step near `rough`: 1, 2 or 5 times a power of ten. */
function niceStep(rough: number): number {
	if (!(rough > 0)) return 1;
	const power = 10 ** Math.floor(Math.log10(rough));
	const scaled = rough / power;
	if (scaled <= 1) return power;
	if (scaled <= 2) return 2 * power;
	if (scaled <= 5) return 5 * power;
	return 10 * power;
}

/** A value as an axis or a label writes it: thousands as k, millions as M. */
export function shortNumber(value: number): string {
	const abs = Math.abs(value);
	if (abs >= 1_000_000_000) return `${round(value / 1_000_000_000, 1)}B`;
	if (abs >= 1_000_000) return `${round(value / 1_000_000, 1)}M`;
	if (abs >= 10_000) return `${round(value / 1_000, 1)}k`;
	if (abs > 0 && abs < 0.01) return String(Number(value.toPrecision(2)));
	return String(round(value, 2));
}

export function round(value: number, digits: number): number {
	const scale = 10 ** digits;
	return Math.round(value * scale) / scale;
}

export type Domain = { readonly min: number; readonly max: number; readonly ticks: number[] };

/** The value axis: the data's lowest and highest, rounded out to whole steps (0 kept for bars and areas). */
export function domainOf(series: readonly ChartSeries[], includeZero: boolean): Domain {
	let low = Number.POSITIVE_INFINITY;
	let high = Number.NEGATIVE_INFINITY;
	for (const one of series) {
		for (const value of one.data) {
			if (value === null) continue;
			low = Math.min(low, value);
			high = Math.max(high, value);
		}
	}
	if (!Number.isFinite(low) || !Number.isFinite(high)) return { min: 0, max: 1, ticks: [0, 1] };
	if (includeZero) {
		low = Math.min(low, 0);
		high = Math.max(high, 0);
	}
	if (low === high) {
		if (low === 0) high = 1;
		else {
			low = Math.min(0, low);
			high = Math.max(0, high);
			if (low === high) high = low + 1;
		}
	}
	const step = niceStep((high - low) / 4);
	const min = Math.floor(low / step) * step;
	const max = Math.ceil(high / step) * step;
	const ticks: number[] = [];
	for (let at = min, guard = 0; at <= max + step * 0.001 && guard < 12; at += step, guard += 1)
		ticks.push(round(at, 6));
	return { min, max: max === min ? min + step : max, ticks };
}

/** The x label indexes shown under a chart: all when few, else evenly spaced (first and last kept). */
export function labelIndexes(count: number, room: number): Set<number> {
	const shown = new Set<number>();
	if (count <= 0) return shown;
	if (count <= room) {
		for (let i = 0; i < count; i += 1) shown.add(i);
		return shown;
	}
	const step = Math.ceil(count / room);
	for (let i = 0; i < count; i += step) shown.add(i);
	shown.add(count - 1);
	return shown;
}

export const PAD = { left: 50, right: 12, top: 12, bottom: 24 } as const;

/** The value axis: horizontal hairlines with their rounded numbers on the left. */
export function ValueAxis({
	domain,
	yAt,
	width,
	pad,
}: {
	readonly domain: Domain;
	readonly yAt: (value: number) => number;
	readonly width: number;
	readonly pad: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };
}) {
	return (
		<g>
			{domain.ticks.map((tick) => (
				<g key={tick}>
					<line
						className={tick === 0 ? styles.chartZero : styles.chartGrid}
						x1={pad.left}
						x2={width - pad.right}
						y1={yAt(tick)}
						y2={yAt(tick)}
					/>
					<text className={styles.chartTick} textAnchor="end" x={pad.left - 8} y={yAt(tick)}>
						{shortNumber(tick)}
					</text>
				</g>
			))}
		</g>
	);
}

/** A line or area chart: series as paths (gaps in the data break the line), optional gradient area below. */
function LineChart({
	block,
	width,
	area,
}: {
	readonly block: ChartBlock;
	readonly width: number;
	readonly area: boolean;
}) {
	const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
	const height = block.height;
	const plotW = Math.max(10, width - PAD.left - PAD.right);
	const plotH = Math.max(10, height - PAD.top - PAD.bottom);
	const domain = useMemo(() => domainOf(block.series, area), [block.series, area]);
	const count = block.x.length;
	const xAt = (i: number) => PAD.left + (count <= 1 ? plotW / 2 : (i * plotW) / (count - 1));
	const yAt = (value: number) => PAD.top + plotH - ((value - domain.min) / (domain.max - domain.min)) * plotH;
	const labels = labelIndexes(count, Math.max(2, Math.floor(plotW / 62)));
	const baseline = yAt(Math.max(domain.min, Math.min(domain.max, 0)));
	return (
		<g>
			{area ? (
				<defs>
					{block.series.map((_, s) => (
						<linearGradient key={s} id={`${uid}-fill-${s}`} x1="0" x2="0" y1="0" y2="1">
							<stop offset="0%" stopColor={viz(s)} stopOpacity={0.3} />
							<stop offset="100%" stopColor={viz(s)} stopOpacity={0.02} />
						</linearGradient>
					))}
				</defs>
			) : null}
			<ValueAxis domain={domain} pad={PAD} width={width} yAt={yAt} />
			{block.highlight !== null ? (
				<rect
					className={styles.chartHighlight}
					height={plotH}
					width={plotW / Math.max(2, count)}
					x={xAt(block.highlight) - plotW / Math.max(2, count) / 2}
					y={PAD.top}
				/>
			) : null}
			{block.series.map((series, s) => {
				const segments: string[] = [];
				let open = false;
				let lastY: number | null = null;
				for (const [i, value] of series.data.entries()) {
					if (value === null) {
						open = false;
						lastY = null;
						continue;
					}
					const x = round(xAt(i), 2);
					const y = round(yAt(value), 2);
					if (!open) segments.push(`M${x} ${y}`);
					else if (block.stepped === true && lastY !== null) segments.push(`L${x} ${lastY} L${x} ${y}`);
					else segments.push(`L${x} ${y}`);
					open = true;
					lastY = y;
				}
				const known = series.data.filter((v): v is number => v !== null);
				const rising = (known.at(-1) ?? 0) >= (known[0] ?? 0);
				const lineColour =
					block.tone === "change" && block.series.length === 1
						? rising
							? "var(--semantic-color-background-fill-primary-positive)"
							: "var(--semantic-color-background-fill-primary-negative)"
						: viz(s);
				return (
					<g key={s}>
						{area ? <path d={areaFill(series, xAt, yAt, baseline)} fill={`url(#${uid}-fill-${s})`} /> : null}
						<path
							className={styles.chartLine}
							d={segments.join(" ")}
							stroke={lineColour}
							strokeLinecap="round"
							strokeLinejoin="round"
						/>
						{count <= 24
							? series.data.map((value, i) =>
									value === null ? null : (
										<circle
											key={i}
											className={styles.chartDot}
											cx={xAt(i)}
											cy={yAt(value)}
											fill={lineColour}
											r={3}
										/>
									),
								)
							: null}
					</g>
				);
			})}
			{[...labels].map((i) => (
				<text key={i} className={styles.chartTick} textAnchor="middle" x={xAt(i)} y={height - 6}>
					{block.x[i] ?? ""}
				</text>
			))}
			{block.unit === "" ? null : (
				<text className={styles.chartUnit} x={4} y={PAD.top + 8}>
					{block.unit}
				</text>
			)}
		</g>
	);
}

/** The filled area below one series' line, down to the zero line (or the axis floor). */
function areaFill(
	series: ChartSeries,
	xAt: (i: number) => number,
	yAt: (value: number) => number,
	baseline: number,
): string {
	const parts: string[] = [];
	let started = false;
	let lastX = 0;
	for (const [i, value] of series.data.entries()) {
		if (value === null) {
			if (started) {
				parts.push(`L${round(lastX, 2)} ${round(baseline, 2)} Z`);
				started = false;
			}
			continue;
		}
		if (!started) {
			parts.push(`M${round(xAt(i), 2)} ${round(baseline, 2)} L${round(xAt(i), 2)} ${round(yAt(value), 2)}`);
			started = true;
		} else {
			parts.push(`L${round(xAt(i), 2)} ${round(yAt(value), 2)}`);
		}
		lastX = xAt(i);
	}
	if (started) parts.push(`L${round(lastX, 2)} ${round(baseline, 2)} Z`);
	return parts.join(" ");
}

/** Bars ranked by the first series when sort_desc is set: a copy with x and every series reordered. */
function sortBlock(block: ChartBlock): ChartBlock {
	if (block.sort_desc !== true) return block;
	const first = block.series[0]?.data ?? [];
	const order = block.x.map((_, i) => i);
	order.sort((a, b) => (first[b] ?? Number.NEGATIVE_INFINITY) - (first[a] ?? Number.NEGATIVE_INFINITY));
	return {
		...block,
		x: order.map((i) => block.x[i] ?? ""),
		series: block.series.map((series) => ({ ...series, data: order.map((i) => series.data[i] ?? null) })),
	};
}

/** Grouped or stacked vertical bars: one band per x label. */
function BarChart({
	block: given,
	width,
	stacked,
}: {
	readonly block: ChartBlock;
	readonly width: number;
	readonly stacked: boolean;
}) {
	const block = useMemo(() => sortBlock(given), [given]);
	const height = block.height;
	const plotW = Math.max(10, width - PAD.left - PAD.right);
	const plotH = Math.max(10, height - PAD.top - PAD.bottom);
	const domain = useMemo(() => domainOf(stacked ? stackedSeries(block) : block.series, true), [block, stacked]);
	const count = block.x.length;
	const band = plotW / Math.max(1, count);
	const yAt = (value: number) => PAD.top + plotH - ((value - domain.min) / (domain.max - domain.min)) * plotH;
	const labels = labelIndexes(count, Math.max(2, Math.floor(plotW / 52)));
	const seriesCount = block.series.length;
	const barW = stacked ? Math.min(30, band * 0.56) : Math.min(22, (band * 0.68) / Math.max(1, seriesCount));
	return (
		<g>
			<ValueAxis domain={domain} pad={PAD} width={width} yAt={yAt} />
			{block.x.map((_, i) => {
				const center = PAD.left + band * (i + 0.5);
				if (!stacked) {
					const groupW = barW * seriesCount + 2 * (seriesCount - 1);
					return (
						<g key={i} opacity={block.highlight === null || block.highlight === i ? 1 : 0.32}>
							{block.series.map((series, s) => {
								const value = series.data[i] ?? null;
								if (value === null) return null;
								const top = yAt(Math.max(0, value));
								const bottom = yAt(Math.min(0, value));
								const x = center - groupW / 2 + (barW + 2) * s;
								return (
									<rect
										key={s}
										className={styles.chartBar}
										fill={viz(s)}
										height={Math.max(1, bottom - top)}
										rx={3}
										width={barW}
										x={x}
										y={top}
									/>
								);
							})}
						</g>
					);
				}
				let acc = 0;
				let negative = 0;
				return (
					<g key={i} opacity={block.highlight === null || block.highlight === i ? 1 : 0.32}>
						{block.series.map((series, s) => {
							const value = series.data[i] ?? null;
							if (value === null) return null;
							if (value >= 0) {
								const top = yAt(acc + value);
								const bottom = yAt(acc);
								acc += value;
								return (
									<rect
										key={s}
										className={styles.chartBar}
										fill={viz(s)}
										height={Math.max(0, bottom - top)}
										rx={2}
										width={barW}
										x={center - barW / 2}
										y={top}
									/>
								);
							}
							const bottom = yAt(negative);
							const top = yAt(negative + value);
							negative += value;
							return (
								<rect
									key={s}
									className={styles.chartBar}
									fill={viz(s)}
									height={Math.max(0, top - bottom)}
									rx={2}
									width={barW}
									x={center - barW / 2}
									y={bottom}
								/>
							);
						})}
					</g>
				);
			})}
			{[...labels].map((i) => (
				<text
					key={i}
					className={styles.chartTick}
					textAnchor="middle"
					x={PAD.left + band * (i + 0.5)}
					y={height - 6}
				>
					{block.x[i] ?? ""}
				</text>
			))}
		</g>
	);
}

/** The series as one cumulative series per x (for the stacked domain). */
function stackedSeries(block: ChartBlock): ChartSeries[] {
	const data: (number | null)[] = block.x.map((_, i) => {
		let total = 0;
		for (const series of block.series) total += Math.max(0, series.data[i] ?? 0);
		return total;
	});
	return [{ name: "total", data }];
}

/** Horizontal bars: one row per x label, its label on the left and its value at the end of the bar. */
function HBarChart({ block: given, width }: { readonly block: ChartBlock; readonly width: number }) {
	const block = useMemo(() => sortBlock(given), [given]);
	const series = block.series[0];
	const rowH = 28;
	const labelW = Math.min(132, Math.max(64, width * 0.3));
	const valueW = 64;
	const barW = Math.max(10, width - labelW - valueW - 16);
	const max = Math.max(1, ...(series?.data ?? []).map((v) => (v === null ? 0 : Math.max(0, v))));
	return (
		<g>
			{block.x.map((label, i) => {
				const value = series?.data[i] ?? null;
				const y = 2 + i * rowH;
				const w = value === null ? 0 : (Math.max(0, value) / max) * barW;
				return (
					<g key={i} opacity={block.highlight === null || block.highlight === i ? 1 : 0.32}>
						<text className={styles.chartTick} textAnchor="end" x={labelW - 10} y={y + 15}>
							{label}
						</text>
						<rect className={styles.chartTrack} height={10} rx={5} width={barW} x={labelW} y={y + 7} />
						<rect
							className={styles.chartBar}
							fill={viz(0)}
							height={10}
							rx={5}
							width={Math.max(0, w)}
							x={labelW}
							y={y + 7}
						/>
						<text className={styles.chartValue} x={labelW + barW + 8} y={y + 15}>
							{value === null ? "–" : `${shortNumber(value)}${block.unit}`}
						</text>
					</g>
				);
			})}
		</g>
	);
}

/** Pie or donut: one slice per x, the parts of the whole. */
function PieChart({
	block,
	width,
	donut,
}: {
	readonly block: ChartBlock;
	readonly width: number;
	readonly donut: boolean;
}) {
	const height = block.height;
	const size = Math.min(width, height);
	const cx = width / 2;
	const cy = height / 2;
	const radius = Math.max(10, size / 2 - 8);
	const inner = donut ? radius * 0.62 : 0;
	const series = block.series[0];
	const total = (series?.data ?? []).reduce<number>((sum, v) => sum + (v !== null && v > 0 ? v : 0), 0);
	let angle = -Math.PI / 2;
	return (
		<g>
			{total <= 0 ? (
				<circle className={styles.chartTrack} cx={cx} cy={cy} fill="none" r={radius} strokeWidth={14} />
			) : (
				(series?.data ?? []).map((value, i) => {
					if (value === null || value <= 0) return null;
					const sweep = (value / total) * Math.PI * 2;
					const from = angle;
					const to = angle + sweep;
					angle = to;
					const large = sweep > Math.PI ? 1 : 0;
					const p = (r: number, a: number) =>
						`${round(cx + r * Math.cos(a), 2)} ${round(cy + r * Math.sin(a), 2)}`;
					const d =
						inner > 0
							? `M${p(radius, from)} A${radius} ${radius} 0 ${large} 1 ${p(radius, to)} L${p(inner, to)} A${inner} ${inner} 0 ${large} 0 ${p(inner, from)} Z`
							: `M${cx} ${cy} L${p(radius, from)} A${radius} ${radius} 0 ${large} 1 ${p(radius, to)} Z`;
					return (
						<path
							key={i}
							className={styles.chartSlice}
							d={d}
							fill={viz(i)}
							opacity={block.highlight === null || block.highlight === i ? 1 : 0.32}
						>
							<title>{`${block.x[i] ?? ""}: ${shortNumber(value)}${block.unit}`}</title>
						</path>
					);
				})
			)}
			{donut && block.center !== null ? (
				<g>
					<text className={styles.chartCenterValue} textAnchor="middle" x={cx} y={cy + 4}>
						{block.center.value}
					</text>
					<text className={styles.chartCenterLabel} textAnchor="middle" x={cx} y={cy + 20}>
						{block.center.label}
					</text>
				</g>
			) : null}
		</g>
	);
}

/** The legend shown under a chart with several series (or a pie's slices, with their shares). */
function Legend({ block }: { readonly block: ChartBlock }) {
	const pie = block.kind === "pie" || block.kind === "donut";
	const names = pie ? block.x : block.series.map((s) => s.name);
	if (names.length < 2) return null;
	const total = pie
		? (block.series[0]?.data ?? []).reduce<number>((sum, v) => sum + (v !== null && v > 0 ? v : 0), 0)
		: 0;
	return (
		<ul className={styles.legend}>
			{names.map((name, i) => {
				const value = pie ? (block.series[0]?.data[i] ?? null) : null;
				return (
					<li key={i} className={styles.legendItem}>
						<span aria-hidden="true" className={styles.legendDot} style={{ background: viz(i) }} />
						<span className={styles.legendName}>{name}</span>
						{pie && total > 0 && value !== null ? (
							<span className={styles.legendValue}>{Math.round((Math.max(0, value) / total) * 100)}%</span>
						) : null}
					</li>
				);
			})}
		</ul>
	);
}

/** A chart block: the SVG drawing and its legend. */
/** A point's details: a chip named by its x label that opens the blocks under the chart; Escape closes it. */
function PointDetails({
	label,
	blocks,
	path,
	renderBlock,
}: {
	readonly label: string;
	readonly blocks: readonly Block[];
	readonly path: string;
	readonly renderBlock: (block: Block, path: string) => ReactNode;
}) {
	const [open, setOpen] = useState(false);
	useEffect(() => {
		if (!open) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") setOpen(false);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [open]);
	return (
		<span className={styles.pointWrap}>
			<button
				aria-expanded={open}
				aria-label={`Details: ${label}`}
				className={styles.pointChip}
				data-genui-point={label}
				onClick={() => setOpen((before) => !before)}
				type="button"
			>
				<InfoIcon size={12} />
				{label}
			</button>
			{open ? (
				// biome-ignore lint/a11y/useSemanticElements: opens inline inside the chart's flow; a section would not be valid inside its wrapper span
				<span
					className={styles.pointPanel}
					data-genui-point-info={label}
					role="region"
					aria-label={`Details: ${label}`}
				>
					{blocks.map((child, i) => renderBlock(child, `${path}.${i}`))}
				</span>
			) : null}
		</span>
	);
}

export function ChartView({
	block,
	path,
	renderBlock,
}: {
	readonly block: ChartBlock;
	readonly path?: string;
	readonly renderBlock?: (block: Block, path: string) => ReactNode;
}) {
	const [ref, measured] = useWidth<HTMLDivElement>();
	const width = Math.max(220, measured === 0 ? 480 : measured);
	const height = block.kind === "hbar" ? Math.max(32, block.x.length * 28 + 4) : block.height;
	const chart = (() => {
		switch (block.kind) {
			case "line":
				return <LineChart area={false} block={block} width={width} />;
			case "area":
				return <LineChart area block={block} width={width} />;
			case "bar":
				return <BarChart block={block} stacked={false} width={width} />;
			case "stacked":
				return <BarChart block={block} stacked width={width} />;
			case "hbar":
				return <HBarChart block={block} width={width} />;
			case "pie":
				return <PieChart block={block} donut={false} width={width} />;
			case "donut":
				return <PieChart block={block} donut width={width} />;
			case "combo":
				return <ComboChart block={block} width={width} />;
			case "scatter":
				return <ScatterChart block={block} width={width} />;
			case "bubble":
				return <BubbleChart block={block} width={width} />;
			case "waterfall":
				return <WaterfallChart block={block} width={width} />;
			case "histogram":
				return <HistogramChart block={block} width={width} />;
			case "range":
				return <RangeChart block={block} width={width} />;
			case "gauge":
				return <GaugeChart block={block} width={width} />;
			case "bullet":
				return <BulletChart block={block} width={width} />;
			case "funnel":
				return <FunnelChart block={block} width={width} />;
			case "pareto":
				return <ParetoChart block={block} width={width} />;
			case "radar":
				return <RadarChart block={block} width={width} />;
			case "control":
				return <ControlChart block={block} width={width} />;
			case "box":
				return <BoxChart block={block} width={width} />;
			case "treemap":
				return <TreemapChart block={block} width={width} />;
			default:
				return null;
		}
	})();
	const barLike =
		block.kind === "bar" ||
		block.kind === "stacked" ||
		block.kind === "hbar" ||
		block.kind === "histogram" ||
		block.kind === "waterfall" ||
		block.kind === "funnel" ||
		block.kind === "pareto";
	const unitInHead = barLike && block.unit !== "";
	return (
		<div className={styles.chart} data-genui-chart={block.kind} ref={ref}>
			{block.title === "" && !unitInHead ? null : (
				<div className={styles.chartHead}>
					{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
					{unitInHead ? <span className={styles.chartUnitLabel}>{block.unit}</span> : null}
				</div>
			)}
			<svg
				aria-label={block.title || `${block.kind} chart`}
				className={styles.chartSvg}
				height={height}
				role="img"
				viewBox={`0 0 ${width} ${height}`}
				width={width}
			>
				{chart}
			</svg>
			<Legend block={block} />
			{block.caveat === undefined ? null : <p className={styles.chartCaveat}>{block.caveat}</p>}
			{block.point_info === undefined || renderBlock === undefined ? null : (
				<div className={styles.pointList} data-genui-points="">
					{Object.entries(block.point_info).map(([label, blocks]) => (
						<PointDetails
							key={label}
							blocks={blocks}
							label={label}
							path={`${path ?? "chart"}.point_info.${label}`}
							renderBlock={renderBlock}
						/>
					))}
				</div>
			)}
		</div>
	);
}

/** A small sparkline for a stat: the trend as a line under the number (no axes). */
export function Sparkline({
	trend,
	width = 68,
	height = 24,
}: {
	readonly trend: readonly (number | null)[];
	readonly width?: number;
	readonly height?: number;
}) {
	const values = trend.filter((v): v is number => v !== null);
	if (values.length < 2) return null;
	const low = Math.min(...values);
	const high = Math.max(...values);
	const span = high - low || 1;
	const count = trend.length;
	const points = trend
		.map((value, i) => {
			if (value === null) return null;
			const x = count <= 1 ? width / 2 : (i * (width - 4)) / (count - 1) + 2;
			const y = height - 3 - ((value - low) / span) * (height - 6);
			return `${round(x, 1)},${round(y, 1)}`;
		})
		.filter((p): p is string => p !== null);
	const rising = (values.at(-1) ?? 0) >= (values[0] ?? 0);
	return (
		<svg
			aria-hidden="true"
			className={styles.sparkline}
			height={height}
			viewBox={`0 0 ${width} ${height}`}
			width={width}
		>
			<polyline
				fill="none"
				points={points.join(" ")}
				stroke={
					rising
						? "var(--semantic-color-background-fill-primary-positive)"
						: "var(--semantic-color-background-fill-primary-negative)"
				}
				strokeLinecap="round"
				strokeLinejoin="round"
				strokeWidth={1.75}
			/>
		</svg>
	);
}
