// The chart kinds added for hermes-genui 0.6 parity: combo, scatter, bubble, waterfall, histogram, range (this file's
// first half) and gauge, bullet, funnel, pareto, radar, control, box and treemap (the second). Drawn in the same SVG
// frame and Elanor tokens as chart.tsx, which owns the shared scales, colours, axis and legend.

// biome-ignore-all lint/suspicious/noArrayIndexKey: chart points, bands and series are the block's own static order

import { useMemo } from "react";
import type { ChartBlock } from "./blocks.ts";
import { domainOf, labelIndexes, PAD, round, ValueAxis, viz } from "./chart.tsx";
import styles from "./genui.module.css";

type ChartProps = { readonly block: ChartBlock; readonly width: number };

/** A number as an SVG coordinate. */
const at2 = (value: number): number => round(value, 2);

/** A number in a label: whole past a thousand, two decimals below. */
export function val(value: number): string {
	return Math.abs(value) >= 1000 ? String(Math.round(value)) : String(round(value, 2));
}

/** A signed change: "+2.5%", "-4%". */
function signed(value: number, unit: string): string {
	const sign = value > 0 ? "+" : "";
	return sign + val(value) + unit;
}

/** Up in green, down in red (Elanor semantic fills). */
function toneOf(value: number): string {
	return value < 0
		? "var(--semantic-color-background-fill-primary-negative)"
		: "var(--semantic-color-background-fill-primary-positive)";
}

/** The centre of band i across a plot of plotW starting at left. */
function centreOf(i: number, count: number, left: number, plotW: number): number {
	return left + ((i + 0.5) * plotW) / Math.max(1, count);
}

/** A number axis domain from plain values (via the chart's own domainOf). */
function numberDomain(values: readonly number[], includeZero: boolean) {
	return domainOf([{ name: "", data: [...values] }], includeZero);
}

/** A line through values (gaps break it), optionally stepped (hold level, then jump). */
function linePath(
	data: readonly (number | null)[],
	xAt: (i: number) => number,
	yAt: (value: number) => number,
	stepped: boolean,
): string {
	const parts: string[] = [];
	let open = false;
	let previous: number | null = null;
	for (const [i, value] of data.entries()) {
		if (value === null) {
			open = false;
			previous = null;
			continue;
		}
		const x = at2(xAt(i));
		const y = at2(yAt(value));
		if (!open) parts.push(`M${x} ${y}`);
		else if (stepped && previous !== null) {
			parts.push(`L${x} ${at2(previous)}`);
			parts.push(`L${x} ${y}`);
		} else parts.push(`L${x} ${y}`);
		open = true;
		previous = yAt(value);
	}
	return parts.join(" ");
}

/** The x labels under a band chart at their band centres. */
function BandLabels({
	x,
	labels,
	at,
	y,
}: {
	readonly x: readonly string[];
	readonly labels: ReadonlySet<number>;
	readonly at: (i: number) => number;
	readonly y: number;
}) {
	return (
		<>
			{x.map((label, i) =>
				labels.has(i) ? (
					<text key={i} className={styles.chartTick} textAnchor="middle" x={at(i)} y={y}>
						{label}
					</text>
				) : null,
			)}
		</>
	);
}

/** The y labels on the right of a right-hand scale. */
function RightAxis({
	ticks,
	yAt,
	x,
}: {
	readonly ticks: readonly number[];
	readonly yAt: (value: number) => number;
	readonly x: number;
}) {
	return (
		<>
			{ticks.map((tick) => (
				<text key={tick} className={styles.chartTick} textAnchor="start" x={x} y={yAt(tick) + 3}>
					{val(tick)}
				</text>
			))}
		</>
	);
}

/** combo: the first series as bars, the rest as lines; a line with its own unit or right axis reads on the right. */
export function ComboChart({ block, width }: ChartProps) {
	const height = block.height;
	const hasRight = block.series.some((series, i) => i > 0 && series.right === true);
	const padR = hasRight ? 42 : PAD.right;
	const plotW = Math.max(10, width - PAD.left - padR);
	const plotH = Math.max(10, height - PAD.top - PAD.bottom);
	const leftSeries = block.series.filter((series, i) => i === 0 || series.right !== true);
	const rightSeries = block.series.filter((series, i) => i > 0 && series.right === true);
	const left = useMemo(() => domainOf(leftSeries, true), [leftSeries]);
	const right = useMemo(() => domainOf(rightSeries, false), [rightSeries]);
	const count = block.x.length;
	const xAt = (i: number) => centreOf(i, count, PAD.left, plotW);
	const yLeft = (value: number) => PAD.top + plotH - ((value - left.min) / (left.max - left.min)) * plotH;
	const yRight = (value: number) => PAD.top + plotH - ((value - right.min) / (right.max - right.min)) * plotH;
	const labels = labelIndexes(count, Math.max(2, Math.floor(plotW / 62)));
	const band = plotW / Math.max(1, count);
	const barW = Math.min(26, band * 0.56);
	const zero = yLeft(Math.max(left.min, Math.min(left.max, 0)));
	return (
		<g>
			<ValueAxis domain={left} pad={{ ...PAD, right: padR }} width={width} yAt={yLeft} />
			{hasRight ? <RightAxis ticks={right.ticks} x={width - padR + 6} yAt={yRight} /> : null}
			{block.series.map((series, s) => {
				if (s === 0) {
					return (
						<g key={s}>
							{series.data.map((value, i) =>
								value === null ? null : (
									<rect
										key={i}
										className={styles.chartBar}
										fill={viz(0)}
										height={Math.max(0, Math.abs(yLeft(value) - zero))}
										rx={3}
										width={barW}
										x={xAt(i) - barW / 2}
										y={Math.min(yLeft(value), zero)}
									>
										<title>{`${block.x[i]}: ${val(value)}${block.unit}`}</title>
									</rect>
								),
							)}
						</g>
					);
				}
				const yAt = series.right === true ? yRight : yLeft;
				const colour = viz(s);
				const unit = series.right === true && block.right_unit !== undefined ? block.right_unit : block.unit;
				return (
					<g key={s}>
						<path
							className={styles.chartLine}
							d={linePath(series.data, xAt, yAt, block.stepped === true)}
							stroke={colour}
							strokeLinecap="round"
							strokeLinejoin="round"
						/>
						{series.data.map((value, i) =>
							value === null ? null : (
								<circle key={i} className={styles.chartDot} cx={xAt(i)} cy={yAt(value)} fill={colour} r={3}>
									<title>{`${block.x[i]}: ${val(value)}${unit}`}</title>
								</circle>
							),
						)}
					</g>
				);
			})}
			<BandLabels at={xAt} labels={labels} x={block.x} y={height - 6} />
		</g>
	);
}

/** scatter: points of two numbers per series, a value x axis and a value y axis. */
export function ScatterChart({ block, width }: ChartProps) {
	const height = block.height;
	const pts = block.series.flatMap((series) => series.points ?? []);
	const xs = pts.map((pt) => pt.x).filter((v): v is number => v !== null);
	const ys = pts.map((pt) => pt.y).filter((v): v is number => v !== null);
	const xd = useMemo(() => numberDomain(xs, false), [xs]);
	const yd = useMemo(() => numberDomain(ys, false), [ys]);
	const plotW = Math.max(10, width - PAD.left - PAD.right);
	const plotH = Math.max(10, height - PAD.top - PAD.bottom);
	const xAt = (value: number) => PAD.left + ((value - xd.min) / (xd.max - xd.min)) * plotW;
	const yAt = (value: number) => PAD.top + plotH - ((value - yd.min) / (yd.max - yd.min)) * plotH;
	return (
		<g>
			{yd.ticks.map((tick) => (
				<line
					key={tick}
					className={styles.chartGrid}
					x1={PAD.left}
					x2={width - PAD.right}
					y1={yAt(tick)}
					y2={yAt(tick)}
				/>
			))}
			{yd.ticks.map((tick) => (
				<text key={`y${tick}`} className={styles.chartTick} textAnchor="end" x={PAD.left - 6} y={yAt(tick) + 3}>
					{val(tick)}
				</text>
			))}
			{xd.ticks.map((tick) => (
				<text key={`x${tick}`} className={styles.chartTick} textAnchor="middle" x={xAt(tick)} y={height - 6}>
					{val(tick)}
				</text>
			))}
			{block.series.map((series, s) =>
				(series.points ?? []).map((pt, i) =>
					pt.x === null || pt.y === null ? null : (
						<circle
							key={`${s}-${i}`}
							className={styles.chartDot}
							cx={xAt(pt.x)}
							cy={yAt(pt.y)}
							fill={viz(s)}
							fillOpacity={0.85}
							r={3.5}
						>
							<title>
								{`${(pt.label === "" ? "" : `${pt.label}: `) + val(pt.x)}, ${val(pt.y)}${block.unit}`}
							</title>
						</circle>
					),
				),
			)}
		</g>
	);
}

/** bubble: one dot per x high on the value axis, sized by the second series when there is one. */
export function BubbleChart({ block, width }: ChartProps) {
	const height = block.height;
	const count = block.x.length;
	const plotW = Math.max(10, width - PAD.left - PAD.right);
	const plotH = Math.max(10, height - PAD.top - PAD.bottom);
	const ys = useMemo(
		() => domainOf(block.series[0] === undefined ? [] : [{ name: "", data: block.series[0].data }], false),
		[block.series],
	);
	const yAt = (value: number) => PAD.top + plotH - ((value - ys.min) / (ys.max - ys.min)) * plotH;
	const xAt = (i: number) => centreOf(i, count, PAD.left, plotW);
	const sizes = block.series[1]?.data ?? [];
	const sizeMax = Math.max(1, ...sizes.map((v) => (v === null || v < 0 ? 0 : v)));
	const labels = labelIndexes(count, Math.max(2, Math.floor(plotW / 62)));
	return (
		<g>
			<ValueAxis domain={ys} pad={PAD} width={width} yAt={yAt} />
			{block.series[0]?.data.map((value, i) => {
				if (value === null) return null;
				const size = sizes[i] ?? null;
				const radius = 4 + 12 * Math.sqrt(Math.max(0, size === null ? 0 : size) / sizeMax);
				return (
					<circle
						key={i}
						className={styles.chartDot}
						cx={xAt(i)}
						cy={yAt(value)}
						fill={viz(0)}
						fillOpacity={0.32}
						r={at2(radius)}
						stroke={viz(0)}
					>
						<title>{`${block.x[i]}: ${val(value)}${size === null ? "" : ` (${val(size)})`}${block.unit}`}</title>
					</circle>
				);
			})}
			<BandLabels at={xAt} labels={labels} x={block.x} y={height - 6} />
		</g>
	);
}

/** waterfall: floating bars stepping up or down, totals drawn from zero, connectors between steps. */
export function WaterfallChart({ block, width }: ChartProps) {
	const height = block.height;
	const count = block.x.length;
	const plotW = Math.max(10, width - PAD.left - PAD.right);
	const plotH = Math.max(10, height - PAD.top - PAD.bottom);
	const data = block.series[0]?.data ?? [];
	const totals = block.totals ?? [];
	const bars: { from: number; to: number; value: number; total: boolean }[] = [];
	let running = 0;
	for (const [i, value] of data.entries()) {
		if (value === null) {
			bars.push({ from: running, to: running, value: 0, total: false });
			continue;
		}
		if (totals[i] === true) {
			bars.push({ from: 0, to: value, value, total: true });
			running = value;
		} else {
			bars.push({ from: running, to: running + value, value, total: false });
			running += value;
		}
	}
	const domain = useMemo(
		() =>
			numberDomain(
				bars.flatMap((bar) => [bar.from, bar.to]),
				true,
			),
		[],
	);
	const yAt = (value: number) => PAD.top + plotH - ((value - domain.min) / (domain.max - domain.min)) * plotH;
	const xAt = (i: number) => centreOf(i, count, PAD.left, plotW);
	const labels = labelIndexes(count, Math.max(2, Math.floor(plotW / 62)));
	const band = plotW / Math.max(1, count);
	const barW = Math.min(36, band * 0.6);
	return (
		<g>
			<ValueAxis domain={domain} pad={PAD} width={width} yAt={yAt} />
			{bars.map((bar, i) => {
				const previous = bars[i - 1];
				return (
					<g key={i}>
						{bar.value === 0 ? null : (
							<rect
								className={styles.chartBar}
								fill={bar.total ? viz(0) : toneOf(bar.value)}
								height={Math.max(0, Math.abs(yAt(bar.from) - yAt(bar.to)))}
								rx={3}
								width={barW}
								x={xAt(i) - barW / 2}
								y={Math.min(yAt(bar.from), yAt(bar.to))}
							>
								<title>{`${block.x[i]}: ${signed(bar.value, block.unit)}${bar.total ? " total" : ""}`}</title>
							</rect>
						)}
						{previous === undefined ? null : (
							<line
								className={styles.chartGrid}
								x1={xAt(i - 1) + barW / 2}
								x2={xAt(i) - barW / 2}
								y1={yAt(previous.to)}
								y2={yAt(previous.to)}
							/>
						)}
					</g>
				);
			})}
			<BandLabels at={xAt} labels={labels} x={block.x} y={height - 6} />
		</g>
	);
}

/** histogram: bars from zero with no gap between bins, their counts on the value axis. */
export function HistogramChart({ block, width }: ChartProps) {
	const height = block.height;
	const count = block.x.length;
	const plotW = Math.max(10, width - PAD.left - PAD.right);
	const plotH = Math.max(10, height - PAD.top - PAD.bottom);
	const domain = useMemo(() => domainOf(block.series, true), [block.series]);
	const yAt = (value: number) => PAD.top + plotH - ((value - domain.min) / (domain.max - domain.min)) * plotH;
	const xAt = (i: number) => centreOf(i, count, PAD.left, plotW);
	const band = plotW / Math.max(1, count);
	const zero = yAt(Math.max(domain.min, Math.min(domain.max, 0)));
	const labels = labelIndexes(count, Math.max(2, Math.floor(plotW / 62)));
	return (
		<g>
			<ValueAxis domain={domain} pad={PAD} width={width} yAt={yAt} />
			{block.series[0]?.data.map((value, i) =>
				value === null ? null : (
					<rect
						key={i}
						className={styles.chartBar}
						fill={viz(0)}
						height={Math.max(0, Math.abs(yAt(value) - zero))}
						width={Math.max(1, band - 2)}
						x={xAt(i) - (band - 2) / 2}
						y={Math.min(yAt(value), zero)}
					>
						<title>{`${block.x[i]}: ${val(value)}${block.unit}`}</title>
					</rect>
				),
			)}
			<BandLabels at={xAt} labels={labels} x={block.x} y={height - 6} />
		</g>
	);
}

/** range: a low-to-high band per x with a dot for now. */
export function RangeChart({ block, width }: ChartProps) {
	const height = block.height;
	const count = block.x.length;
	const plotW = Math.max(10, width - PAD.left - PAD.right);
	const plotH = Math.max(10, height - PAD.top - PAD.bottom);
	const spans = block.series[0]?.spans ?? [];
	const values = spans.flatMap((span) => [span.low, span.high, span.now]).filter((v): v is number => v !== null);
	const domain = useMemo(() => numberDomain(values, false), [values]);
	const yAt = (value: number) => PAD.top + plotH - ((value - domain.min) / (domain.max - domain.min)) * plotH;
	const xAt = (i: number) => centreOf(i, count, PAD.left, plotW);
	const labels = labelIndexes(count, Math.max(2, Math.floor(plotW / 62)));
	return (
		<g>
			<ValueAxis domain={domain} pad={PAD} width={width} yAt={yAt} />
			{spans.map((span, i) =>
				span.low === null || span.high === null ? null : (
					<g key={i}>
						<line
							stroke={viz(0)}
							strokeLinecap="round"
							strokeOpacity={0.3}
							strokeWidth={8}
							x1={xAt(i)}
							x2={xAt(i)}
							y1={yAt(span.low)}
							y2={yAt(span.high)}
						/>
						{span.now === null ? null : (
							<circle className={styles.chartDot} cx={xAt(i)} cy={yAt(span.now)} fill={viz(0)} r={4.5}>
								<title>
									{block.x[i] +
										": " +
										val(span.low) +
										"–" +
										val(span.high) +
										", now " +
										val(span.now) +
										block.unit}
								</title>
							</circle>
						)}
					</g>
				),
			)}
			<BandLabels at={xAt} labels={labels} x={block.x} y={height - 6} />
		</g>
	);
}

/** gauge: one number on an arc from min to max, with the value in the middle, a goal mark and quiet bands. */
export function GaugeChart({ block, width }: ChartProps) {
	const height = block.height;
	const min = block.min ?? 0;
	const max = block.max ?? 100;
	const raw = block.series[0]?.data[0] ?? min;
	const clamped = Math.max(min, Math.min(max, raw));
	const cx = width / 2;
	const cy = height * 0.64;
	const r = Math.max(28, Math.min(width * 0.3, height * 0.46));
	const START = 135;
	const SWEEP = 270;
	const at = (value: number) => START + ((Math.max(min, Math.min(max, value)) - min) / (max - min || 1)) * SWEEP;
	const polar = (deg: number) => {
		const rad = (deg * Math.PI) / 180;
		return { x: at2(cx + r * Math.cos(rad)), y: at2(cy + r * Math.sin(rad)) };
	};
	const arc = (from: number, to: number) => {
		const a = polar(from);
		const b = polar(to);
		const large = to - from > 180 ? 1 : 0;
		return `M${a.x} ${a.y} A${at2(r)} ${at2(r)} 0 ${large} 1 ${b.x} ${b.y}`;
	};
	const bands = block.bands ?? [];
	return (
		<g>
			<path
				className={styles.chartGaugeTrack}
				d={arc(START, START + SWEEP)}
				strokeLinecap="round"
				strokeWidth={14}
			/>
			{bands.length < 2
				? null
				: bands.slice(0, -1).map((edge, i) => {
						const next = bands[i + 1] ?? max;
						return (
							<path
								key={i}
								d={arc(at(edge), at(next))}
								fill="none"
								opacity={0.3}
								stroke={viz(i + 3)}
								strokeWidth={14}
							/>
						);
					})}
			<path d={arc(START, at(clamped))} fill="none" stroke={viz(0)} strokeLinecap="round" strokeWidth={14} />
			{block.target === null || block.target === undefined ? null : (
				<GaugeTarget angle={at(block.target)} cx={cx} cy={cy} r={r} />
			)}
			<text className={styles.chartCenterValue} textAnchor="middle" x={cx} y={cy - 2}>
				{val(clamped)}
				{block.unit === "" ? "" : ` ${block.unit}`}
			</text>
			<text className={styles.chartTick} textAnchor="middle" x={cx} y={cy + 16}>
				{`${val(min)} – ${val(max)}`}
			</text>
		</g>
	);
}

/** The goal mark on a gauge arc. */
function GaugeTarget({
	angle,
	cx,
	cy,
	r,
}: {
	readonly angle: number;
	readonly cx: number;
	readonly cy: number;
	readonly r: number;
}) {
	const rad = (angle * Math.PI) / 180;
	const inner = r - 11;
	const outer = r + 11;
	return (
		<line
			stroke="var(--semantic-color-text-primary)"
			strokeLinecap="round"
			strokeWidth={2.5}
			x1={at2(cx + inner * Math.cos(rad))}
			x2={at2(cx + outer * Math.cos(rad))}
			y1={at2(cy + inner * Math.sin(rad))}
			y2={at2(cy + outer * Math.sin(rad))}
		/>
	);
}

/** bullet: one horizontal row per x: quiet range bands, the actual bar and a target mark, on one scale. */
export function BulletChart({ block, width }: ChartProps) {
	const height = block.height;
	const rows = block.x;
	const n = Math.max(1, rows.length);
	const actual = block.series[0]?.data ?? [];
	const targets = block.series[1]?.data ?? [];
	const known = [
		...actual,
		...targets,
		block.target ?? Number.NaN,
		...(block.bands ?? []),
		block.min ?? Number.NaN,
		block.max ?? Number.NaN,
	].filter((v): v is number => typeof v === "number" && Number.isFinite(v));
	const lo = block.min ?? Math.min(0, ...known);
	const hiRaw = block.max ?? Math.max(1, ...known);
	const hi = hiRaw > lo ? hiRaw : lo + 1;
	const left = Math.min(PAD.left + 10, width * 0.3);
	const right = 20;
	const plotW = Math.max(10, width - left - right);
	const top = 10;
	const rowH = Math.min(46, Math.max(18, (height - top * 2) / n));
	const start = top + Math.max(0, (height - top * 2 - rowH * n) / 2);
	const xAt = (value: number) => left + ((Math.max(lo, Math.min(hi, value)) - lo) / (hi - lo)) * plotW;
	const edges = [lo, ...(block.bands ?? []).filter((b) => b > lo && b < hi), hi];
	return (
		<g>
			{rows.map((label, i) => {
				const cy = start + rowH * (i + 0.5);
				const value = actual[i] ?? null;
				const target = targets[i] ?? block.target ?? null;
				const barH = Math.min(16, rowH * 0.4);
				return (
					<g key={i}>
						<text className={styles.chartTick} textAnchor="end" x={left - 8} y={cy + 3}>
							{label}
						</text>
						{edges.slice(0, -1).map((edge, b) => (
							<rect
								key={b}
								fill={viz(4 + b)}
								height={rowH * 0.62}
								opacity={0.16 + 0.06 * b}
								width={Math.max(1, xAt(edges[b + 1] ?? hi) - xAt(edge))}
								x={xAt(edge)}
								y={cy - rowH * 0.31}
							/>
						))}
						{value === null ? null : (
							<rect
								className={styles.chartBar}
								fill={viz(0)}
								height={barH}
								rx={3}
								width={Math.max(2, xAt(value) - left)}
								x={left}
								y={cy - barH / 2}
							>
								<title>{`${label}: ${val(value)}${block.unit}`}</title>
							</rect>
						)}
						{target === null ? null : (
							<line
								stroke="var(--semantic-color-text-primary)"
								strokeWidth={2.5}
								x1={xAt(target)}
								x2={xAt(target)}
								y1={cy - rowH * 0.36}
								y2={cy + rowH * 0.36}
							/>
						)}
					</g>
				);
			})}
		</g>
	);
}

/** funnel: stages stacked top to bottom, each bar as wide as its share of the first, the drop named in the title. */
export function FunnelChart({ block, width }: ChartProps) {
	const height = block.height;
	const data = block.series[0]?.data ?? [];
	const stages = block.x.map((label, i) => ({ label, value: data[i] ?? null }));
	const first = stages[0]?.value ?? null;
	const maxV = Math.max(1, ...stages.map((s) => s.value ?? 0));
	const top = 6;
	const plotH = Math.max(10, height - top * 2);
	const rowH = plotH / Math.max(1, stages.length);
	const cx = width / 2;
	const half = Math.max(24, width / 2 - 16);
	return (
		<g>
			{stages.map((stage, i) => {
				if (stage.value === null) return null;
				const w = Math.max(12, (stage.value / maxV) * half * 2);
				const share = first === null || first === 0 ? null : (stage.value / first) * 100;
				const prev = stages[i - 1]?.value ?? null;
				const step = prev === null || prev === 0 ? null : (stage.value / prev) * 100;
				return (
					<g key={i}>
						<rect
							fill={viz(i)}
							height={Math.max(8, rowH - 6)}
							opacity={0.86}
							rx={6}
							width={w}
							x={cx - w / 2}
							y={top + rowH * i + 3}
						>
							<title>
								{stage.label +
									": " +
									val(stage.value) +
									block.unit +
									(step === null ? "" : ` (${val(step)}% of the step before)`) +
									(share === null ? "" : `, ${val(share)}% of the first`)}
							</title>
						</rect>
						<text
							className={styles.chartTick}
							fill="var(--semantic-color-text-on-primary-fill)"
							style={{ fill: "var(--semantic-color-text-on-primary-fill)" }}
							textAnchor="middle"
							x={cx}
							y={top + rowH * i + 3 + Math.max(8, rowH - 6) / 2 + 4}
						>
							{`${stage.label} · ${val(stage.value)}`}
						</text>
					</g>
				);
			})}
		</g>
	);
}

/** pareto: bars largest first with the running share drawn on a 0-100% scale at the right. */
export function ParetoChart({ block, width }: ChartProps) {
	const height = block.height;
	const items = block.x
		.map((label, i) => ({ label, value: block.series[0]?.data[i] ?? null }))
		.filter(
			(item): item is { readonly label: string; readonly value: number } => item.value !== null && item.value > 0,
		)
		.sort((a, b) => b.value - a.value);
	const total = items.reduce((sum, item) => sum + item.value, 0);
	const padR = 40;
	const plotW = Math.max(10, width - PAD.left - padR);
	const plotH = Math.max(10, height - PAD.top - PAD.bottom);
	const domain = useMemo(
		() =>
			numberDomain(
				items.map((item) => item.value),
				true,
			),
		[items.map],
	);
	const count = items.length;
	const xAt = (i: number) => centreOf(i, count, PAD.left, plotW);
	const yAt = (value: number) => PAD.top + plotH - ((value - domain.min) / (domain.max - domain.min)) * plotH;
	const yPct = (pct: number) => PAD.top + plotH - (pct / 100) * plotH;
	const band = plotW / Math.max(1, count);
	const barW = Math.min(34, band * 0.6);
	const labels = labelIndexes(count, Math.max(2, Math.floor(plotW / 62)));
	let running = 0;
	const shares = items.map((item) => {
		running += item.value;
		return total <= 0 ? 0 : (running / total) * 100;
	});
	const path = shares.map((share, i) => `${(i === 0 ? "M" : "L") + at2(xAt(i))} ${at2(yPct(share))}`).join(" ");
	return (
		<g>
			<ValueAxis domain={domain} pad={{ ...PAD, right: padR }} width={width} yAt={yAt} />
			<RightAxis ticks={[0, 50, 100]} x={width - padR + 6} yAt={yPct} />
			{items.map((item, i) => (
				<rect
					key={i}
					className={styles.chartBar}
					fill={viz(0)}
					height={Math.max(0, yAt(domain.min) - yAt(item.value))}
					rx={3}
					width={barW}
					x={xAt(i) - barW / 2}
					y={yAt(item.value)}
				>
					<title>{`${item.label}: ${val(item.value)}${block.unit}, ${val(shares[i] ?? 0)}% running`}</title>
				</rect>
			))}
			<path className={styles.chartLine} d={path} stroke={viz(2)} strokeLinecap="round" strokeLinejoin="round" />
			{shares.map((share, i) => (
				<circle key={i} className={styles.chartDot} cx={xAt(i)} cy={yPct(share)} fill={viz(2)} r={3} />
			))}
			<BandLabels at={xAt} labels={labels} x={items.map((item) => item.label)} y={height - 6} />
		</g>
	);
}

/** radar: one polygon per series over the x axes, on one scale from the centre out. */
export function RadarChart({ block, width }: ChartProps) {
	const height = block.height;
	const n = block.x.length;
	if (n < 1) return null;
	const values = block.series.flatMap((series) => series.data).filter((v): v is number => v !== null);
	const maxV = Math.max(1e-9, ...values);
	const cx = width / 2;
	const cy = height / 2 + 4;
	const r = Math.max(20, Math.min(width, height) * 0.34);
	const angle = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
	const pt = (i: number, value: number) => {
		const rad = angle(i);
		const rr = (Math.max(0, value) / maxV) * r;
		return [at2(cx + rr * Math.cos(rad)), at2(cy + rr * Math.sin(rad))] as const;
	};
	const ring = (share: number) =>
		block.x
			.map((_, i) => {
				const rad = angle(i);
				return `${at2(cx + r * share * Math.cos(rad))},${at2(cy + r * share * Math.sin(rad))}`;
			})
			.join(" ");
	return (
		<g>
			{[0.25, 0.5, 0.75, 1].map((share) => (
				<polygon key={share} className={styles.chartGrid} fill="none" points={ring(share)} />
			))}
			{block.x.map((label, i) => {
				const rad = angle(i);
				const lx = cx + (r + 16) * Math.cos(rad);
				const ly = cy + (r + 16) * Math.sin(rad);
				const anchor = Math.abs(Math.cos(rad)) < 0.25 ? "middle" : Math.cos(rad) > 0 ? "start" : "end";
				return (
					<g key={i}>
						<line
							className={styles.chartGrid}
							x1={cx}
							x2={at2(cx + r * Math.cos(rad))}
							y1={cy}
							y2={at2(cy + r * Math.sin(rad))}
						/>
						<text className={styles.chartTick} textAnchor={anchor} x={at2(lx)} y={at2(ly + 4)}>
							{label}
						</text>
					</g>
				);
			})}
			{block.series.map((series, s) => {
				const points = block.x.map((_, i) => pt(i, series.data[i] ?? 0));
				return (
					<g key={s}>
						<polygon
							fill={viz(s)}
							fillOpacity={0.16}
							points={points.map((point) => `${point[0]},${point[1]}`).join(" ")}
							stroke={viz(s)}
							strokeLinejoin="round"
							strokeWidth={2}
						/>
						{points.map((point, i) => (
							<circle key={i} className={styles.chartDot} cx={point[0]} cy={point[1]} fill={viz(s)} r={2.5}>
								<title>{`${block.x[i]}: ${val(series.data[i] ?? 0)}${block.unit}`}</title>
							</circle>
						))}
					</g>
				);
			})}
		</g>
	);
}

/** control: a run of measurements with the mean, the 3-sigma limits, and readings outside them marked. */
export function ControlChart({ block, width }: ChartProps) {
	const height = block.height;
	const data = block.series[0]?.data ?? [];
	const values = data.filter((v): v is number => v !== null);
	if (values.length === 0) return null;
	const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
	const variance = values.reduce((sum, v) => sum + (v - mean) * (v - mean), 0) / values.length;
	const sigma = Math.sqrt(variance);
	const ucl = mean + 3 * sigma;
	const lcl = mean - 3 * sigma;
	const plotW = Math.max(10, width - PAD.left - PAD.right);
	const plotH = Math.max(10, height - PAD.top - PAD.bottom);
	const domain = numberDomain([...values, ucl, lcl], false);
	const count = block.x.length;
	const xAt = (i: number) => PAD.left + (count <= 1 ? plotW / 2 : (i * plotW) / (count - 1));
	const yAt = (value: number) => PAD.top + plotH - ((value - domain.min) / (domain.max - domain.min)) * plotH;
	const labels = labelIndexes(count, Math.max(2, Math.floor(plotW / 62)));
	return (
		<g>
			<ValueAxis domain={domain} pad={PAD} width={width} yAt={yAt} />
			{[
				{ value: ucl, label: "UCL" },
				{ value: mean, label: "mean" },
				{ value: lcl, label: "LCL" },
			].map((line) => (
				<g key={line.label}>
					<line
						className={styles.chartGrid}
						strokeDasharray="4 3"
						x1={PAD.left}
						x2={width - PAD.right}
						y1={yAt(line.value)}
						y2={yAt(line.value)}
					/>
					<text className={styles.chartTick} textAnchor="start" x={PAD.left + 4} y={yAt(line.value) - 3}>
						{`${line.label} ${val(line.value)}`}
					</text>
				</g>
			))}
			<path
				className={styles.chartLine}
				d={linePath(data, xAt, yAt, false)}
				stroke={viz(0)}
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
			{data.map((value, i) => {
				if (value === null) return null;
				const outside = value > ucl || value < lcl;
				return (
					<circle
						key={i}
						className={styles.chartDot}
						cx={xAt(i)}
						cy={yAt(value)}
						fill={outside ? "var(--semantic-color-background-fill-primary-negative)" : viz(0)}
						r={outside ? 4 : 2.5}
					>
						<title>{`${block.x[i]}: ${val(value)}${block.unit}${outside ? " (outside the limits)" : ""}`}</title>
					</circle>
				);
			})}
			<BandLabels at={xAt} labels={labels} x={block.x} y={height - 6} />
		</g>
	);
}

/** The five-number summary of one group's numbers: quartiles, whiskers (to 1.5 IQR) and outliers. */
function boxStats(data: readonly (number | null)[]) {
	const sorted = data.filter((v): v is number => v !== null).sort((a, b) => a - b);
	const quantile = (q: number) => {
		if (sorted.length === 0) return 0;
		const pos = (sorted.length - 1) * q;
		const lo = Math.floor(pos);
		const hi = Math.ceil(pos);
		return (sorted[lo] ?? 0) + ((sorted[hi] ?? 0) - (sorted[lo] ?? 0)) * (pos - lo);
	};
	const q1 = quantile(0.25);
	const med = quantile(0.5);
	const q3 = quantile(0.75);
	const iqr = q3 - q1;
	const inside = sorted.filter((v) => v >= q1 - 1.5 * iqr && v <= q3 + 1.5 * iqr);
	const outliers = sorted.filter((v) => v < q1 - 1.5 * iqr || v > q3 + 1.5 * iqr);
	return { q1, med, q3, lo: inside[0] ?? q1, hi: inside[inside.length - 1] ?? q3, outliers };
}

/** box: one box-and-whisker per series (group), on one value scale. */
export function BoxChart({ block, width }: ChartProps) {
	const height = block.height;
	const groups = block.series.map((series) => ({ name: series.name, ...boxStats(series.data) }));
	const values = groups.flatMap((group) => [group.lo, group.hi, ...group.outliers]);
	const domain = useMemo(() => numberDomain(values, false), [values]);
	const plotW = Math.max(10, width - PAD.left - PAD.right);
	const plotH = Math.max(10, height - PAD.top - PAD.bottom);
	const count = groups.length;
	const yAt = (value: number) => PAD.top + plotH - ((value - domain.min) / (domain.max - domain.min)) * plotH;
	const xAt = (i: number) => centreOf(i, count, PAD.left, plotW);
	const band = plotW / Math.max(1, count);
	const boxW = Math.min(38, band * 0.5);
	const labels = labelIndexes(count, Math.max(1, Math.floor(plotW / 56)));
	return (
		<g>
			<ValueAxis domain={domain} pad={PAD} width={width} yAt={yAt} />
			{groups.map((group, i) => {
				const x = xAt(i);
				const colour = viz(i);
				return (
					<g key={i}>
						<line stroke={colour} strokeWidth={1.5} x1={x} x2={x} y1={yAt(group.lo)} y2={yAt(group.q1)} />
						<line stroke={colour} strokeWidth={1.5} x1={x} x2={x} y1={yAt(group.q3)} y2={yAt(group.hi)} />
						<line
							stroke={colour}
							strokeWidth={2}
							x1={x - boxW / 3}
							x2={x + boxW / 3}
							y1={yAt(group.lo)}
							y2={yAt(group.lo)}
						/>
						<line
							stroke={colour}
							strokeWidth={2}
							x1={x - boxW / 3}
							x2={x + boxW / 3}
							y1={yAt(group.hi)}
							y2={yAt(group.hi)}
						/>
						<rect
							fill={colour}
							fillOpacity={0.24}
							height={Math.max(1, Math.abs(yAt(group.q1) - yAt(group.q3)))}
							rx={3}
							stroke={colour}
							strokeWidth={1.5}
							width={boxW}
							x={x - boxW / 2}
							y={Math.min(yAt(group.q1), yAt(group.q3))}
						>
							<title>
								{group.name +
									": median " +
									val(group.med) +
									", " +
									val(group.q1) +
									"–" +
									val(group.q3) +
									block.unit}
							</title>
						</rect>
						<line
							stroke={colour}
							strokeWidth={2.5}
							x1={x - boxW / 2}
							x2={x + boxW / 2}
							y1={yAt(group.med)}
							y2={yAt(group.med)}
						/>
						{group.outliers.map((outlier, at) => (
							<circle
								key={at}
								className={styles.chartDot}
								cx={x}
								cy={yAt(outlier)}
								fill={colour}
								fillOpacity={0.7}
								r={2.5}
							>
								<title>{`${group.name}: ${val(outlier)}${block.unit}`}</title>
							</circle>
						))}
					</g>
				);
			})}
			<BandLabels at={xAt} labels={labels} x={block.x} y={height - 6} />
		</g>
	);
}

type TreeCell = {
	readonly label: string;
	readonly size: number;
	readonly change: number | null;
	readonly x: number;
	readonly y: number;
	readonly w: number;
	readonly h: number;
};

/** Splits items into two groups of about half the size each (largest in the first). */
function splitHalf<T extends { readonly size: number }>(items: readonly T[]): [T[], T[]] {
	const total = items.reduce((sum, item) => sum + item.size, 0);
	let running = 0;
	let cut = 1;
	for (let i = 0; i < items.length - 1; i += 1) {
		running += items[i]?.size ?? 0;
		cut = i + 1;
		if (running >= total / 2) break;
	}
	return [items.slice(0, cut), items.slice(cut)];
}

/** Lays items out in a rectangle: the bigger half along the longer side, by a simple halving (squarified enough). */
function layoutTree(
	items: readonly { readonly label: string; readonly size: number; readonly change: number | null }[],
	x: number,
	y: number,
	w: number,
	h: number,
): TreeCell[] {
	if (items.length === 0) return [];
	if (items.length === 1) {
		const one = items[0];
		return one === undefined ? [] : [{ ...one, x, y, w, h }];
	}
	const [first, rest] = splitHalf(items);
	const sumFirst = first.reduce((sum, item) => sum + item.size, 0);
	const sumAll = items.reduce((sum, item) => sum + item.size, 0);
	const share = sumAll <= 0 ? 0.5 : sumFirst / sumAll;
	if (w >= h) {
		return [...layoutTree(first, x, y, w * share, h), ...layoutTree(rest, x + w * share, y, w * (1 - share), h)];
	}
	return [...layoutTree(first, x, y, w, h * share), ...layoutTree(rest, x, y + h * share, w, h * (1 - share))];
}

/** treemap: tiles sized by value (largest first); with a change list it is a heatmap, green up and red down. */
export function TreemapChart({ block, width }: ChartProps) {
	const height = block.height;
	const items = block.x
		.map((label, i) => ({
			label,
			size: Math.max(0, block.series[0]?.data[i] ?? 0),
			change: block.change?.[i] ?? null,
		}))
		.filter((item) => item.size > 0)
		.sort((a, b) => b.size - a.size);
	const total = items.reduce((sum, item) => sum + item.size, 0);
	if (total <= 0) return null;
	const cells = layoutTree(
		items,
		PAD.left,
		PAD.top,
		Math.max(10, width - PAD.left - PAD.right),
		Math.max(10, height - PAD.top - PAD.bottom),
	);
	const biggest = Math.max(1e-9, ...items.map((item) => (item.change === null ? 0 : Math.abs(item.change))));
	const unit = block.change_unit ?? "%";
	return (
		<g>
			{cells.map((cell, i) => {
				const heat = cell.change !== null;
				const fill = heat && cell.change !== null ? toneOf(cell.change) : viz(i);
				const opacity = heat && cell.change !== null ? 0.18 + 0.62 * (Math.abs(cell.change) / biggest) : 0.82;
				return (
					<g key={i}>
						<rect
							fill={fill}
							height={Math.max(1, cell.h - 2)}
							opacity={opacity}
							rx={3}
							width={Math.max(1, cell.w - 2)}
							x={cell.x + 1}
							y={cell.y + 1}
						>
							<title>
								{cell.label +
									": " +
									val(cell.size) +
									block.unit +
									(cell.change === null ? "" : `, ${signed(cell.change, unit)}`)}
							</title>
						</rect>
						{cell.w > 48 && cell.h > 22 ? (
							<text
								className={styles.chartTick}
								style={{ fill: "var(--semantic-color-text-on-primary-fill)" }}
								x={cell.x + 7}
								y={cell.y + 15}
							>
								{cell.label}
							</text>
						) : null}
						{cell.w > 48 && cell.h > 38 ? (
							<text
								className={styles.chartTick}
								style={{ fill: "var(--semantic-color-text-on-primary-fill)" }}
								x={cell.x + 7}
								y={cell.y + 29}
							>
								{val(cell.size) + block.unit + (cell.change === null ? "" : ` · ${signed(cell.change, unit)}`)}
							</text>
						) : null}
					</g>
				);
			})}
		</g>
	);
}
