// The board: the blocks drawn as a card (charts, tables, lists, callouts, flash cards, steps) and the controls that
// collect or send the person's response (checklist ticks, form fields, a calculator's sliders, action buttons,
// suggestions, follow-ups). Pure: the page's form passes the request's state and the way to send; testable without a
// server.

// biome-ignore-all lint/suspicious/noArrayIndexKey: blocks, options, series and rows are the board's own static order (never reordered)
import { Button, Chip, Input, TextArea } from "@earendil-works/elanor-react";
import {
	ArrowDownwardIcon,
	ArrowUpwardIcon,
	BoltIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	InfoIcon,
	ReplyIcon,
	useMessages,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import type {
	ActionsBlock,
	Block,
	CalculatorBlock,
	ChecklistBlock,
	FlipBlock,
	FormBlock,
	FormOption,
	ImagesBlock,
	KpisBlock,
	ListBlock,
	Photo,
	ProgressBlock,
	QuoteBlock,
	SectionBlock,
	StatItem,
	StepsBlock,
	SuggestionsBlock,
	TableBlock,
	TabsBlock,
	TimelineBlock,
} from "./blocks.ts";
import { ChartView, Sparkline } from "./chart.tsx";
import type { GenuiAnswer, GenuiInput } from "./contract.ts";
import { evaluateFormula } from "./formula.ts";
import styles from "./genui.module.css";
import { messages } from "./messages.ts";
import {
	answerOf,
	type BoardState,
	composeAnswer,
	type FieldValue,
	fieldKey,
	formatNumber,
	initialFieldValue,
	missingRequired,
	readState,
	sliderKey,
	tickKey,
} from "./parse.ts";

/** The board's controls as the blocks below use them. */
type BoardControls = {
	readonly interactive: boolean;
	readonly state: BoardState;
	readonly setTick: (key: string, on: boolean) => void;
	readonly setField: (key: string, value: FieldValue) => void;
	readonly setSlider: (key: string, value: number) => void;
	readonly sendNow: (text: string) => void;
};

const BoardContext = createContext<BoardControls | null>(null);

function useBoard(): BoardControls {
	const context = useContext(BoardContext);
	if (context === null) throw new Error("genui: a block is drawn outside its board");
	return context;
}

/** What the registered form gives the board. */
export type BoardProps = {
	/** The request's input: the blocks and the follow-ups under them. */
	readonly input: GenuiInput;
	/** The blocks as canonical blocks (read from the input). */
	readonly blocks: readonly Block[];
	/** The person's in-progress answer kept for the visit. */
	readonly draft: GenuiAnswer | undefined;
	readonly onDraft: (value: GenuiAnswer) => void;
	/** Whether the controls take input now (request open, the person may answer, nothing pending). */
	readonly active: boolean;
	readonly pending: boolean;
	readonly failed: boolean;
	/** The request settled (answered, declined or expired). */
	readonly closed: boolean;
	/** The person's own answer once settled. */
	readonly mine: GenuiAnswer | null | undefined;
	readonly onSend: (answer: GenuiAnswer) => void;
	readonly onDismiss?: (() => void) | undefined;
	readonly compact?: boolean;
};

/** The board: the blocks, the follow-up buttons, and the Send row when the blocks collect a response. */
export function Board(props: BoardProps) {
	const { input, blocks, draft, onDraft, active, pending, failed, closed, mine, onSend, onDismiss } = props;
	const { t } = useMessages(messages);
	const [state, setState] = useState<BoardState>(() => readState(draft?.state));
	const interactive = active && !closed && !pending;

	const update = (next: BoardState) => {
		setState(next);
		onDraft({ text: composeAnswer(blocks, next), state: next });
	};

	const controls: BoardControls = {
		interactive,
		state,
		setTick: (key, on) => update({ ...state, ticks: { ...state.ticks, [key]: on } }),
		setField: (key, value) => update({ ...state, fields: { ...state.fields, [key]: value } }),
		setSlider: (key, value) => update({ ...state, sliders: { ...state.sliders, [key]: value } }),
		sendNow: (text) => onSend({ text }),
	};

	const text = useMemo(() => composeAnswer(blocks, state), [blocks, state]);
	const missing = useMemo(() => missingRequired(blocks, state), [blocks, state]);
	const collects = useMemo(() => blocksHaveCollector(blocks), [blocks]);
	const hasFollowUps = input.follow_ups.length > 0;
	const showSend = !closed && collects;
	const settled = closed && typeof mine?.text === "string" && mine.text.trim() !== "";

	return (
		<BoardContext.Provider value={controls}>
			<div className={styles.board} data-genui-board="">
				{blocks.map((block, i) => (
					<BlockView key={i} block={block} path={String(i)} />
				))}
				{settled ? (
					<div className={styles.settled} data-genui-settled="">
						<span className={styles.settledLabel}>{t("requestLabel")}</span>
						<span className={styles.settledText}>{mine?.text}</span>
					</div>
				) : null}
				{hasFollowUps ? (
					<div className={styles.followUps} data-genui-follow-ups="">
						{input.follow_ups.map((one, i) => (
							<Button
								key={i}
								density="compact"
								disabled={!interactive}
								hierarchy="secondary"
								iconStart={<ReplyIcon size={16} />}
								data-genui-follow-up={i}
								onClick={() => onSend({ text: one.run })}
								type="button"
							>
								{one.label}
							</Button>
						))}
					</div>
				) : null}
				{showSend || (!closed && onDismiss !== undefined) ? (
					<div className={styles.sendBar} data-genui-send-bar="">
						{showSend && missing.length > 0 ? (
							<span className={styles.hint} data-genui-missing="">
								{t("required")}: {missing.join(", ")}
							</span>
						) : (
							<span className={styles.sendSpacer} />
						)}
						{onDismiss === undefined || closed ? null : (
							<Button
								density="compact"
								disabled={pending}
								hierarchy="tertiary"
								onClick={onDismiss}
								type="button"
							>
								{t("dismiss")}
							</Button>
						)}
						{showSend ? (
							<Button
								data-genui-send=""
								disabled={!interactive || text.trim() === "" || missing.length > 0}
								hierarchy="primary"
								onClick={() => onSend(answerOf(blocks, state))}
								pending={pending}
								type="button"
							>
								{t("send")}
							</Button>
						) : null}
					</div>
				) : null}
				{failed ? (
					<span className={styles.failed} role="alert" data-genui-failed="">
						{t("failed")}
					</span>
				) : null}
			</div>
		</BoardContext.Provider>
	);
}

function blocksHaveCollector(blocks: readonly Block[]): boolean {
	return blocks.some((block) => {
		if (block.type === "checklist" || block.type === "form") return true;
		if (block.type === "row" || block.type === "grid" || block.type === "columns" || block.type === "section") {
			return blocksHaveCollector(block.children);
		}
		if (block.type === "tabs") return block.tabs.some((tab) => blocksHaveCollector(tab.children));
		return false;
	});
}

/** Inline **bold** as strong elements; everything else as it is. */
function rich(text: string): ReactNode {
	return text
		.split(/(\*\*[^*]+\*\*)/g)
		.map((part, i) =>
			part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
				<strong key={i}>{part.slice(2, -2)}</strong>
			) : (
				part
			),
		);
}

/** A whole number or decimal with thousand separators, as a tile writes it. */
function grouped(value: number): string {
	return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

// ---------------------------------------------------------------------------------------------------------------------
// Blocks

export function BlockView({ block, path }: { readonly block: Block; readonly path: string }) {
	switch (block.type) {
		case "heading":
			return <h3 className={styles.heading}>{block.text}</h3>;
		case "text":
			return <p className={styles.text}>{rich(block.text)}</p>;
		case "badge":
			return (
				<span className={styles.badgeRow}>
					<Chip.Root
						density="compact"
						semantic={block.tone === "good" ? "positive" : block.tone === "warn" ? "warning" : "neutral"}
						variant="soft"
					>
						<Chip.Label>{block.text}</Chip.Label>
					</Chip.Root>
				</span>
			);
		case "divider":
			return <hr className={styles.divider} />;
		case "link":
			return (
				<a className={styles.link} href={block.url} rel="noreferrer" target="_blank">
					{block.text}
				</a>
			);
		case "button":
			return <ButtonAtom label={block.label} run={block.run} url={block.url} />;
		case "bar":
			return <BarAtom label={block.label} max={block.max} unit={block.unit} value={block.value} />;
		case "image":
			return (
				<figure className={styles.figure}>
					<img alt={block.caption} className={styles.image} loading="lazy" src={block.url} />
					{block.caption === "" ? null : <figcaption className={styles.caption}>{block.caption}</figcaption>}
				</figure>
			);
		case "images":
			return <ImagesView block={block} />;
		case "stat":
			return <StatCard item={block} />;
		case "kpis":
			return <Kpis items={block} />;
		case "callout":
			return <CalloutView block={block} />;
		case "chart":
			return <ChartView block={block} />;
		case "table":
			return <TableView block={block} />;
		case "list":
			return <ListView block={block} />;
		case "timeline":
			return <TimelineView block={block} />;
		case "progress":
			return <ProgressView block={block} />;
		case "quote":
			return <QuoteView block={block} />;
		case "source":
			return (
				<p className={styles.source}>
					{block.text}
					{block.url === "" ? null : (
						<>
							{" · "}
							<a className={styles.link} href={block.url} rel="noreferrer" target="_blank">
								{new URL(block.url).hostname}
							</a>
						</>
					)}
				</p>
			);
		case "steps":
			return <StepsView block={block} />;
		case "flip":
			return <FlipView block={block} />;
		case "checklist":
			return <ChecklistView block={block} path={path} />;
		case "form":
			return <FormView block={block} path={path} />;
		case "calculator":
			return <CalculatorView block={block} path={path} />;
		case "actions":
			return <ActionsView block={block} />;
		case "suggestions":
			return <SuggestionsView block={block} />;
		case "row":
			return (
				<div className={styles.row} data-genui-row={block.children.length}>
					{block.children.map((child, i) => (
						<BlockView key={i} block={child} path={`${path}.children.${i}`} />
					))}
				</div>
			);
		case "grid":
			return (
				<div className={styles.grid} data-genui-grid="">
					{block.children.map((child, i) => (
						<BlockView key={i} block={child} path={`${path}.children.${i}`} />
					))}
				</div>
			);
		case "columns":
			return (
				<div className={styles.columns} data-genui-columns={block.children.length}>
					{block.children.map((child, i) => (
						<BlockView key={i} block={child} path={`${path}.children.${i}`} />
					))}
				</div>
			);
		case "section":
			return <SectionView block={block} path={path} />;
		case "tabs":
			return <TabsView block={block} path={path} />;
		default:
			return null;
	}
}

// ---------------------------------------------------------------------------------------------------------------------
// Atoms

/** A strip or grid of real photos, each with its caption and credit. A photo that fails to load hides itself; when
 *  none load the block goes. A press on a photo opens it full size over the page; Escape or a press anywhere closes
 *  it. Four or more photos show as a two-column grid, fewer as a strip that scrolls sideways. */
function ImagesView({ block }: { readonly block: ImagesBlock }) {
	const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
	const [open, setOpen] = useState<Photo | null>(null);
	const shown = block.images.filter((photo) => !failed.has(photo.url));
	if (shown.length === 0) return null;
	const grid = shown.length >= 4;
	return (
		<figure className={styles.photos}>
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			<div className={grid ? styles.photoGrid : styles.photoStrip}>
				{shown.map((photo) => (
					<figure className={styles.photo} key={photo.url}>
						<button
							aria-label={photo.caption === "" ? "Open photo" : photo.caption}
							className={styles.photoOpen}
							onClick={() => setOpen(photo)}
							type="button"
						>
							<img
								alt={photo.caption}
								className={styles.photoImg}
								loading="lazy"
								onError={() => setFailed((before) => new Set(before).add(photo.url))}
								referrerPolicy="no-referrer"
								src={photo.url}
							/>
						</button>
						{photo.caption === "" && photo.source === "" ? null : (
							<figcaption className={styles.photoText}>
								{photo.caption === "" ? null : <span className={styles.photoCaption}>{photo.caption}</span>}
								{photo.source === "" ? null : <span className={styles.photoSource}>{photo.source}</span>}
							</figcaption>
						)}
					</figure>
				))}
			</div>
			{open === null ? null : <PhotoLightbox onClose={() => setOpen(null)} photo={open} />}
		</figure>
	);
}

/** The photo full size over the page; a press anywhere or Escape closes it. */
function PhotoLightbox({ photo, onClose }: { readonly photo: Photo; readonly onClose: () => void }) {
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") onClose();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [onClose]);
	return (
		// biome-ignore lint/a11y/useKeyWithClickEvents: a press anywhere on the backdrop closes the photo; Escape is heard on the window above
		<div
			aria-label={photo.caption === "" ? "Photo" : photo.caption}
			className={styles.lightbox}
			onClick={onClose}
			role="dialog"
		>
			<img alt={photo.caption} className={styles.lightboxImg} src={photo.url} />
			{photo.caption === "" && photo.source === "" ? null : (
				<p className={styles.lightboxText}>
					{photo.caption}
					{photo.source === "" ? "" : ` · ${photo.source}`}
				</p>
			)}
		</div>
	);
}

function ButtonAtom({ label, run, url }: { readonly label: string; readonly run: string; readonly url: string }) {
	const { interactive, sendNow } = useBoard();
	if (run !== "") {
		return (
			<div className={styles.atomRow}>
				<Button
					density="compact"
					disabled={!interactive}
					hierarchy="secondary"
					onClick={() => sendNow(run)}
					type="button"
				>
					{label}
				</Button>
			</div>
		);
	}
	return (
		<div className={styles.atomRow}>
			<Button
				density="compact"
				hierarchy="secondary"
				render={
					<a href={url} rel="noreferrer" target="_blank">
						{label}
					</a>
				}
			/>
		</div>
	);
}

function BarAtom({
	label,
	value,
	max,
	unit,
}: {
	readonly label: string;
	readonly value: number | null;
	readonly max: number;
	readonly unit: string;
}) {
	const { t } = useMessages(messages);
	const ratio = value === null ? 0 : Math.max(0, Math.min(1, value / max));
	return (
		<div className={styles.bar} data-genui-bar="">
			<div className={styles.barHead}>
				<span className={styles.barLabel}>{label}</span>
				<span className={styles.barValue}>
					{value === null
						? t("noData")
						: `${formatNumber(value)} / ${formatNumber(max)}${unit === "" ? "" : ` ${unit}`}`}
				</span>
			</div>
			<div className={styles.barTrack}>
				<div className={styles.barFill} style={{ inlineSize: `${Math.round(ratio * 100)}%` }} />
			</div>
		</div>
	);
}

// ---------------------------------------------------------------------------------------------------------------------
// Figures: stat and kpis

function Kpis({ items }: { readonly items: KpisBlock }) {
	return (
		<div className={styles.kpis} data-genui-kpis="">
			{items.items.map((item, i) => (
				<StatCard key={i} item={item} />
			))}
		</div>
	);
}

/** A figure's change chip: the percentage or points against the previous value, or the change written. */
function changeOf(item: StatItem): { readonly value: number; readonly unit: "%" | "pt" } | null {
	const numeric = typeof item.value === "number" ? item.value : null;
	if (item.previous !== null && numeric !== null) {
		const unit = item.change_unit !== "" ? item.change_unit : item.unit === "%" ? "pt" : "%";
		if (unit === "pt") return { value: numeric - item.previous, unit: "pt" };
		if (item.previous === 0) return null;
		return { value: ((numeric - item.previous) / Math.abs(item.previous)) * 100, unit: "%" };
	}
	if (item.change !== null) return { value: item.change, unit: item.change_unit !== "" ? item.change_unit : "%" };
	return null;
}

function StatCard({ item }: { readonly item: StatItem }) {
	const { t } = useMessages(messages);
	const change = changeOf(item);
	const shown = item.value === null ? t("noData") : typeof item.value === "number" ? grouped(item.value) : item.value;
	const good = change === null ? false : item.invert_tone ? change.value < 0 : change.value > 0;
	const semantic = change === null || change.value === 0 ? "neutral" : good ? "positive" : "negative";
	const unit = item.unit === "" ? "" : item.unit === "%" ? "%" : ` ${item.unit}`;
	const amount =
		change === null
			? ""
			: `${Math.abs(Math.round(change.value * 10) / 10)}${change.unit === "%" ? "%" : ` ${change.unit}`}`;
	return (
		<div className={styles.stat} data-genui-stat="">
			<div className={styles.statLabel}>{item.label}</div>
			<div className={styles.statLine}>
				<span className={styles.statValue}>
					{shown}
					{item.value === null || item.unit === "" ? null : <span className={styles.statUnit}>{unit}</span>}
				</span>
			</div>
			{(change !== null && change.value !== 0) || item.trend !== null ? (
				<div className={styles.statFoot}>
					{change === null || change.value === 0 ? null : (
						<Chip.Root
							aria-label={`${change.value > 0 ? "+" : "−"}${amount}`}
							density="compact"
							semantic={semantic}
							variant="soft"
						>
							<Chip.Icon>
								{change.value > 0 ? <ArrowUpwardIcon size={12} /> : <ArrowDownwardIcon size={12} />}
							</Chip.Icon>
							<Chip.Label>{amount}</Chip.Label>
						</Chip.Root>
					)}
					{item.trend === null ? null : <Sparkline trend={item.trend} />}
				</div>
			) : null}
		</div>
	);
}

function CalloutView({ block }: { readonly block: Extract<Block, { type: "callout" }> }) {
	const icon =
		block.tone === "warn" ? (
			<WarningIcon size={16} />
		) : block.tone === "tip" ? (
			<BoltIcon size={16} />
		) : (
			<InfoIcon size={16} />
		);
	return (
		<div className={styles.callout} data-tone={block.tone}>
			<span aria-hidden="true" className={styles.calloutIcon}>
				{icon}
			</span>
			<div className={styles.calloutBody}>
				{block.title === "" ? null : <div className={styles.calloutTitle}>{block.title}</div>}
				<div className={styles.calloutText}>{rich(block.text)}</div>
			</div>
		</div>
	);
}

// ---------------------------------------------------------------------------------------------------------------------
// Table, list, timeline, quote, progress

function TableView({ block }: { readonly block: TableBlock }) {
	return (
		<div className={styles.tableBlock} data-genui-table="">
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			<div className={styles.tableWrap}>
				<table className={styles.table}>
					<thead>
						<tr>
							{block.columns.map((column, i) => (
								<th key={i} className={column.align === "right" ? styles.right : undefined}>
									{column.label}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{block.rows.map((row, r) => (
							<tr key={r}>
								{row.map((cell, c) => (
									<td
										key={c}
										className={block.columns[c]?.align === "right" ? styles.right : undefined}
										data-tone={cell.tone === "" ? undefined : cell.tone}
									>
										{cell.text}
									</td>
								))}
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</div>
	);
}

function ListView({ block }: { readonly block: ListBlock }) {
	const { interactive, sendNow } = useBoard();
	const max = block.max ?? Math.max(1, ...block.items.map((item) => item.bar ?? 0));
	return (
		<div className={styles.listBlock} data-genui-list="">
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			<div className={styles.listRows}>
				{block.items.map((item, i) => {
					const body = (
						<>
							{block.ranked ? <span className={styles.rank}>{i + 1}</span> : null}
							<span className={styles.listBody}>
								<span className={styles.listTitle}>{item.title}</span>
								{item.subtitle === "" ? null : <span className={styles.listSubtitle}>{item.subtitle}</span>}
								{item.bar === null ? null : (
									<span className={styles.barTrack}>
										<span
											className={styles.barFill}
											style={{
												inlineSize: `${Math.round(Math.max(0, Math.min(1, item.bar / max)) * 100)}%`,
											}}
										/>
									</span>
								)}
							</span>
							{item.value === "" ? null : <span className={styles.listValue}>{item.value}</span>}
							{item.run === "" ? null : (
								<span aria-hidden="true" className={styles.listGo}>
									<ChevronRightIcon size={16} />
								</span>
							)}
						</>
					);
					return item.run === "" ? (
						<div key={i} className={styles.listRow}>
							{body}
						</div>
					) : (
						<button
							key={i}
							aria-disabled={!interactive ? true : undefined}
							className={styles.listRow}
							data-genui-list-run={i}
							disabled={!interactive}
							onClick={() => sendNow(item.run)}
							type="button"
						>
							{body}
						</button>
					);
				})}
			</div>
		</div>
	);
}

function TimelineView({ block }: { readonly block: TimelineBlock }) {
	return (
		<div className={styles.timeline} data-genui-timeline="">
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			{block.groups.map((group, g) => (
				<div key={g} className={styles.timelineGroup}>
					{group.label === "" ? null : <div className={styles.timelineLabel}>{group.label}</div>}
					<ol className={styles.timelineStops}>
						{group.items.map((stop, i) => (
							<li key={i} className={styles.timelineStop}>
								<span className={styles.timelineTime}>{stop.time}</span>
								<span aria-hidden="true" className={styles.timelineRail}>
									<span className={styles.timelineDot} />
								</span>
								<span className={styles.timelineBody}>
									<span className={styles.timelineTitle}>{stop.title}</span>
									{stop.place === "" ? null : <span className={styles.timelinePlace}>{stop.place}</span>}
									{stop.note === "" ? null : <span className={styles.timelineNote}>{stop.note}</span>}
								</span>
							</li>
						))}
					</ol>
				</div>
			))}
		</div>
	);
}

function QuoteView({ block }: { readonly block: QuoteBlock }) {
	return (
		<blockquote className={styles.quote} data-genui-quote="">
			<p className={styles.quoteText}>{block.text}</p>
			<footer className={styles.quoteBy}>
				{block.author === "" ? null : <span className={styles.quoteAuthor}>— {block.author}</span>}
				{block.source === "" ? null : (
					<span>
						{block.url === "" ? (
							block.source
						) : (
							<a className={styles.link} href={block.url} rel="noreferrer" target="_blank">
								{block.source}
							</a>
						)}
					</span>
				)}
				{block.rating === null ? null : (
					<span className={styles.rating} data-rating={block.rating}>
						{`★ ${formatNumber(block.rating)}`}
					</span>
				)}
			</footer>
		</blockquote>
	);
}

function ProgressView({ block }: { readonly block: ProgressBlock }) {
	const { t } = useMessages(messages);
	const known = block.value !== null && block.goal !== null;
	const ratio = known && (block.goal ?? 0) > 0 ? Math.max(0, Math.min(1, (block.value ?? 0) / (block.goal ?? 1))) : 0;
	const percent = Math.round(ratio * 100);
	const tone = block.tone === "" ? "info" : block.tone;
	const valueText =
		block.value === null ? t("noData") : `${formatNumber(block.value)}${block.unit === "" ? "" : ` ${block.unit}`}`;
	const goalText =
		block.goal === null ? "–" : `${formatNumber(block.goal)}${block.unit === "" ? "" : ` ${block.unit}`}`;
	if (block.shape === "line") {
		return (
			<div className={styles.progress} data-genui-progress="line">
				<div className={styles.progressHead}>
					<span className={styles.progressTitle}>{block.title}</span>
					<span className={styles.progressValue}>
						{valueText}
						<span className={styles.progressGoal}> / {goalText}</span>
						{block.show_percent && known ? <span className={styles.progressPercent}> · {percent}%</span> : null}
					</span>
				</div>
				<div className={styles.barTrack}>
					<div className={styles.barFill} data-tone={tone} style={{ inlineSize: `${percent}%` }} />
				</div>
			</div>
		);
	}
	const size = 76;
	const stroke = 7;
	const r = (size - stroke) / 2;
	const c = 2 * Math.PI * r;
	const dashboard = block.shape === "dashboard";
	const dash = dashboard ? Math.max(0.5, ratio * Math.PI * r) : Math.max(0.5, ratio * c);
	return (
		<div className={styles.ringRow} data-genui-progress={block.shape}>
			<div className={styles.ringBox}>
				<svg
					aria-label={`${block.title} ${known ? `${percent}%` : ""}`}
					height={size}
					role="img"
					viewBox={`0 0 ${size} ${size}`}
					width={size}
				>
					{dashboard ? (
						<>
							<path
								className={styles.ringTrack}
								d={`M ${stroke} ${size / 2} A ${r} ${r} 0 0 1 ${size - stroke} ${size / 2}`}
								fill="none"
								strokeLinecap="round"
								strokeWidth={stroke}
							/>
							<path
								className={styles.ringFill}
								d={`M ${stroke} ${size / 2} A ${r} ${r} 0 0 1 ${size - stroke} ${size / 2}`}
								data-tone={tone}
								fill="none"
								strokeDasharray={`${dash} ${c}`}
								strokeLinecap="round"
								strokeWidth={stroke}
							/>
						</>
					) : (
						<>
							<circle
								className={styles.ringTrack}
								cx={size / 2}
								cy={size / 2}
								fill="none"
								r={r}
								strokeWidth={stroke}
							/>
							<circle
								className={styles.ringFill}
								cx={size / 2}
								cy={size / 2}
								data-tone={tone}
								fill="none"
								r={r}
								strokeDasharray={`${dash} ${c}`}
								strokeLinecap="round"
								strokeWidth={stroke}
								transform={`rotate(-90 ${size / 2} ${size / 2})`}
							/>
						</>
					)}
				</svg>
				{block.show_percent && known ? (
					<span aria-hidden="true" className={styles.ringLabel}>
						{percent}%
					</span>
				) : null}
			</div>
			<div className={styles.ringBody}>
				<span className={styles.progressTitle}>{block.title}</span>
				<span className={styles.progressValue}>
					{valueText}
					<span className={styles.progressGoal}> / {goalText}</span>
				</span>
			</div>
		</div>
	);
}

// ---------------------------------------------------------------------------------------------------------------------
// Steps, flip, section, tabs

function StepsView({ block }: { readonly block: StepsBlock }) {
	const { t } = useMessages(messages);
	const [at, setAt] = useState(0);
	const index = Math.min(block.items.length - 1, Math.max(0, at));
	const step = block.items[index];
	if (step === undefined) return null;
	return (
		<div className={styles.steps} data-genui-steps="">
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			<div className={styles.stepBody}>
				<div className={styles.stepTitle}>{step.title}</div>
				{step.text === "" ? null : <p className={styles.stepText}>{rich(step.text)}</p>}
			</div>
			<div className={styles.stepFooter}>
				<span aria-hidden="true" className={styles.stepDots}>
					{block.items.map((_, i) => (
						<span key={i} className={styles.stepDot} data-on={i === index ? "" : undefined} />
					))}
				</span>
				<span className={styles.stepCount} data-genui-step-count="">
					{t("stepOf", index + 1, block.items.length)}
				</span>
				<span className={styles.stepNav}>
					<Button
						data-genui-step-back=""
						density="compact"
						disabled={index === 0}
						hierarchy="tertiary"
						iconStart={<ChevronLeftIcon size={16} />}
						onClick={() => setAt(index - 1)}
						type="button"
					>
						{t("back")}
					</Button>
					<Button
						data-genui-step-next=""
						density="compact"
						disabled={index >= block.items.length - 1}
						hierarchy="secondary"
						iconEnd={<ChevronRightIcon size={16} />}
						onClick={() => setAt(index + 1)}
						type="button"
					>
						{t("next")}
					</Button>
				</span>
			</div>
		</div>
	);
}

function FlipView({ block }: { readonly block: FlipBlock }) {
	const { t } = useMessages(messages);
	const [flipped, setFlipped] = useState<ReadonlySet<number>>(() => new Set());
	const toggle = (index: number) => {
		setFlipped((before) => {
			const next = new Set(before);
			if (next.has(index)) next.delete(index);
			else next.add(index);
			return next;
		});
	};
	return (
		<div className={styles.flip} data-genui-flip="">
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			<div className={styles.flipCards}>
				{block.cards.map((card, i) => {
					const on = flipped.has(i);
					return (
						<button
							key={i}
							aria-pressed={on}
							className={styles.flipCard}
							data-flipped={on ? "" : undefined}
							data-genui-flip-card={i}
							onClick={() => toggle(i)}
							type="button"
						>
							<span className={styles.flipFace}>{on ? card.back : card.front}</span>
						</button>
					);
				})}
			</div>
			<p className={styles.hint}>{t("flipHint")}</p>
		</div>
	);
}

function SectionView({ block, path }: { readonly block: SectionBlock; readonly path: string }) {
	const [open, setOpen] = useState(!block.collapsed);
	return (
		<section className={styles.section} data-genui-section="">
			<button aria-expanded={open} className={styles.sectionHead} onClick={() => setOpen(!open)} type="button">
				<span aria-hidden="true" className={styles.sectionChevron} data-open={open ? "" : undefined}>
					<ChevronRightIcon size={16} />
				</span>
				<span className={styles.sectionTitle}>{block.title === "" ? "…" : block.title}</span>
			</button>
			{open ? (
				<div className={styles.sectionBody}>
					{block.children.map((child, i) => (
						<BlockView key={i} block={child} path={`${path}.children.${i}`} />
					))}
				</div>
			) : null}
		</section>
	);
}

function TabsView({ block, path }: { readonly block: TabsBlock; readonly path: string }) {
	const [at, setAt] = useState(0);
	const index = Math.min(block.tabs.length - 1, Math.max(0, at));
	const tab = block.tabs[index];
	return (
		<div className={styles.tabs} data-genui-tabs="">
			<div className={styles.tabStrip} role="tablist">
				{block.tabs.map((one, i) => (
					<button
						key={i}
						aria-selected={i === index}
						className={styles.tab}
						data-genui-tab={i}
						role="tab"
						onClick={() => setAt(i)}
						type="button"
					>
						{one.label}
						{one.badge === null ? null : <span className={styles.tabBadge}>{one.badge}</span>}
					</button>
				))}
			</div>
			<div className={styles.tabPanel} role="tabpanel">
				{(tab?.children ?? []).map((child, i) => (
					<BlockView key={`${index}-${i}`} block={child} path={`${path}.tabs.${index}.children.${i}`} />
				))}
			</div>
		</div>
	);
}

// ---------------------------------------------------------------------------------------------------------------------
// Collectors: checklist, form, calculator; senders: actions, suggestions

function CheckView({ on, round }: { readonly on: boolean; readonly round?: boolean }) {
	return (
		<span
			aria-hidden="true"
			className={styles.check}
			data-on={on ? "" : undefined}
			data-round={round ? "" : undefined}
		/>
	);
}

function ChecklistView({ block, path }: { readonly block: ChecklistBlock; readonly path: string }) {
	const { interactive, state, setTick } = useBoard();
	let group = "";
	const rows: ReactNode[] = [];
	for (const [i, item] of block.items.entries()) {
		if (item.group !== "" && item.group !== group) {
			group = item.group;
			rows.push(
				<div key={`g-${i}`} className={styles.groupHead}>
					{group}
				</div>,
			);
		}
		const key = tickKey(path, i);
		const on = state.ticks[key] ?? item.done;
		rows.push(
			// biome-ignore lint/a11y/useSemanticElements: a tick row is a button styled as a checkbox
			<button
				key={i}
				aria-checked={on}
				aria-disabled={!interactive ? true : undefined}
				className={styles.checkRow}
				data-genui-tick={i}
				data-on={on ? "" : undefined}
				disabled={!interactive}
				onClick={() => setTick(key, !on)}
				role="checkbox"
				type="button"
			>
				<CheckView on={on} />
				<span className={styles.checkText}>{item.text}</span>
			</button>,
		);
	}
	return (
		<div className={styles.checklist} data-genui-checklist="">
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			<div className={styles.checkRows}>{rows}</div>
		</div>
	);
}

function optionButton(
	option: FormOption,
	picked: boolean,
	interactive: boolean,
	onPick: () => void,
	role: "radio" | "checkbox",
) {
	return (
		// biome-ignore lint/a11y/useAriaPropsSupportedByRole: role is radio or checkbox, both of which support aria-checked
		<button
			key={option.value}
			aria-checked={picked}
			aria-disabled={!interactive ? true : undefined}
			className={styles.checkRow}
			data-genui-option={option.value}
			data-on={picked ? "" : undefined}
			disabled={!interactive}
			onClick={onPick}
			role={role}
			type="button"
		>
			<CheckView on={picked} round={role === "radio"} />
			<span className={styles.checkText}>
				<span className={styles.optionLabel}>{option.label}</span>
				{option.note === "" ? null : <span className={styles.optionNote}>{option.note}</span>}
			</span>
		</button>
	);
}

function FormView({ block, path }: { readonly block: FormBlock; readonly path: string }) {
	const { interactive, state, setField } = useBoard();
	const { t } = useMessages(messages);
	let group = "";
	const rows: ReactNode[] = [];
	for (const field of block.fields) {
		if (field.group !== "" && field.group !== group) {
			group = field.group;
			rows.push(
				<div key={`g-${field.id}`} className={styles.groupHead}>
					{group}
				</div>,
			);
		}
		const key = fieldKey(path, field.id);
		const value = state.fields[key] ?? initialFieldValue(field);
		const chosen = value;
		rows.push(
			<div key={field.id} className={styles.field} data-genui-field={field.id}>
				<span className={styles.fieldLabel}>
					{field.label}
					{field.required ? (
						<span className={styles.required} title={t("required")}>
							*
						</span>
					) : null}
				</span>
				{field.kind === "select" || field.kind === "radio" ? (
					<div aria-label={field.label} className={styles.checkRows} role="radiogroup">
						{field.options.map((option) =>
							optionButton(
								option,
								typeof chosen === "string" && (chosen === option.value || chosen === option.label),
								interactive,
								() => setField(key, option.value),
								"radio",
							),
						)}
					</div>
				) : field.kind === "checkbox" ? (
					// biome-ignore lint/a11y/useSemanticElements: a group of checkboxes in a compact card, not a full fieldset
					<div aria-label={field.label} className={styles.checkRows} role="group">
						{field.options.map((option) => {
							const list = Array.isArray(chosen)
								? chosen
								: typeof chosen === "string" && chosen !== ""
									? [chosen]
									: [];
							const on = list.includes(option.value);
							return optionButton(
								option,
								on,
								interactive,
								() => setField(key, on ? list.filter((v) => v !== option.value) : [...list, option.value]),
								"checkbox",
							);
						})}
					</div>
				) : field.kind === "slider" ? (
					<div className={styles.slider}>
						<input
							aria-label={field.label}
							className={styles.range}
							data-genui-slider={field.id}
							disabled={!interactive}
							max={field.max}
							min={field.min}
							onChange={(event) => setField(key, Number(event.target.value))}
							step={field.step}
							type="range"
							value={typeof chosen === "number" ? chosen : field.min}
						/>
						<span className={styles.sliderValue}>
							{formatNumber(typeof chosen === "number" ? chosen : field.min)}
							{field.unit === "" ? "" : ` ${field.unit}`}
						</span>
					</div>
				) : field.multiline ? (
					<TextArea
						aria-label={field.label}
						className={styles.input}
						data-genui-text={field.id}
						disabled={!interactive}
						onValueChange={(text) => setField(key, text)}
						placeholder={field.placeholder}
						rows={3}
						value={typeof chosen === "string" ? chosen : ""}
					/>
				) : (
					<Input
						aria-label={field.label}
						className={styles.input}
						data-genui-text={field.id}
						disabled={!interactive}
						onChange={(event) => setField(key, event.target.value)}
						placeholder={field.placeholder}
						value={typeof chosen === "string" ? chosen : ""}
					/>
				)}
			</div>,
		);
	}
	return (
		<div className={styles.form} data-genui-form="">
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			<div className={styles.fields}>{rows}</div>
		</div>
	);
}

function CalculatorView({ block, path }: { readonly block: CalculatorBlock; readonly path: string }) {
	const { interactive, state, setSlider } = useBoard();
	const values = new Map<string, number>();
	for (const input of block.inputs) values.set(input.id, state.sliders[sliderKey(path, input.id)] ?? input.value);
	return (
		<div className={styles.calculator} data-genui-calculator="">
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			<div className={styles.sliders}>
				{block.inputs.map((input) => {
					const value = values.get(input.id) ?? input.value;
					return (
						<label key={input.id} className={styles.sliderRow}>
							<span className={styles.sliderHead}>
								<span className={styles.sliderLabel}>{input.label}</span>
								<span className={styles.sliderValue}>
									{formatNumber(value)}
									{input.unit === "" ? "" : ` ${input.unit}`}
								</span>
							</span>
							<input
								aria-label={input.label}
								className={styles.range}
								data-genui-calc-input={input.id}
								disabled={!interactive}
								max={input.max}
								min={input.min}
								onChange={(event) => setSlider(sliderKey(path, input.id), Number(event.target.value))}
								step={input.step}
								type="range"
								value={value}
							/>
						</label>
					);
				})}
			</div>
			{block.outputs.length === 0 ? null : (
				<div className={styles.results}>
					{block.outputs.map((output, i) => {
						const result = evaluateFormula(output.formula, values);
						return (
							<div key={i} className={styles.result} data-genui-calc-output={i}>
								<span className={styles.resultLabel}>{output.label}</span>
								<span aria-live="polite" className={styles.resultValue}>
									{result === null
										? "–"
										: `${formatNumber(Math.round(result * 100) / 100)}${output.unit === "" ? "" : ` ${output.unit}`}`}
								</span>
							</div>
						);
					})}
				</div>
			)}
		</div>
	);
}

function ActionsView({ block }: { readonly block: ActionsBlock }) {
	const { interactive, sendNow } = useBoard();
	return (
		<div className={styles.actions} data-genui-actions="">
			{block.items.map((item, i) => (
				<Button
					key={i}
					data-genui-action={i}
					disabled={!interactive}
					hierarchy={i === 0 ? "primary" : "secondary"}
					onClick={() => sendNow(item.run)}
					type="button"
				>
					{item.label}
				</Button>
			))}
		</div>
	);
}

function SuggestionsView({ block }: { readonly block: SuggestionsBlock }) {
	const { interactive, sendNow } = useBoard();
	const { t } = useMessages(messages);
	return (
		<div className={styles.suggestions} data-genui-suggestions="">
			{block.items.map((item, i) => (
				<div key={i} className={styles.suggestion} data-genui-suggestion={i}>
					<div className={styles.suggestionBody}>
						<span className={styles.suggestionText}>{item.text}</span>
						{item.reason === "" ? null : <span className={styles.suggestionReason}>{item.reason}</span>}
					</div>
					<div className={styles.suggestionActions}>
						<Button
							data-genui-suggestion-skip={i}
							density="compact"
							disabled={!interactive}
							hierarchy="tertiary"
							onClick={() => sendNow(item.skip)}
							type="button"
						>
							{t("skip")}
						</Button>
						<Button
							data-genui-suggestion-accept={i}
							density="compact"
							disabled={!interactive}
							hierarchy="secondary"
							onClick={() => sendNow(item.accept)}
							type="button"
						>
							{t("accept")}
						</Button>
					</div>
				</div>
			))}
		</div>
	);
}
