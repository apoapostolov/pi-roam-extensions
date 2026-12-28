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
	CheckIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	InfoIcon,
	ReplyIcon,
	useMessages,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import { createContext, Fragment, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type {
	ActionsBlock,
	Block,
	BlockAlign,
	BriefingBlock,
	CalculatorBlock,
	CalendarAddBlock,
	CalendarBlock,
	CardAction,
	CardItem,
	CardsBlock,
	ChecklistBlock,
	DrawingBlock,
	FlipBlock,
	FlowBlock,
	FormBlock,
	FormOption,
	HeatmapBlock,
	ImagesBlock,
	IncludeBlock,
	KpisBlock,
	LayersBlock,
	ListBlock,
	MotionBlock,
	NotesBlock,
	NotesLook,
	PersonBlock,
	Photo,
	ProgressBlock,
	QuoteBlock,
	ResultBlock,
	SectionBlock,
	SimulateBlock,
	StatItem,
	StepsBlock,
	StoryBlock,
	StreakBlock,
	SuggestionsBlock,
	TableBlock,
	TabsBlock,
	TaskItem,
	TasksBlock,
	TileItem,
	TilesBlock,
	TimelineBlock,
	UpNextBlock,
	UpNextItem,
	VideoBlock,
	WeatherBlock,
	WidgetBlock,
	WidgetNode,
} from "./blocks.ts";
import { readBoard, VIDEO_SITE_NAMES, withoutNumbers } from "./blocks.ts";
import { dayParts, icsHref, whenText } from "./calendar.ts";
import { ChartView, Sparkline, viz } from "./chart.tsx";
import type { GenuiAnswer, GenuiInput } from "./contract.ts";
import { evaluateFormula } from "./formula.ts";
import styles from "./genui.module.css";
import { Glyph } from "./icon.tsx";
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
	tabKey,
	tickKey,
} from "./parse.ts";
import { evalWidgetExpr } from "./widget-expr.ts";

/** The board's controls as the blocks below use them. */
type BoardControls = {
	readonly interactive: boolean;
	readonly state: BoardState;
	readonly setTick: (key: string, on: boolean) => void;
	readonly setField: (key: string, value: FieldValue) => void;
	readonly setSlider: (key: string, value: number) => void;
	readonly setTab: (key: string, value: number) => void;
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
		setTab: (key, value) => update({ ...state, tabs: { ...state.tabs, [key]: value } }),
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
				<AlignScope.Provider value={{ board: input.align, text: input.text_align }}>
					{blocks.map((block, i) => (
						<BlockView key={i} block={block} path={String(i)} />
					))}
				</AlignScope.Provider>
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

/** The board's own alignment defaults (its `align` and `text_align`), carried down to every block. */
const AlignScope = createContext<{ readonly board?: BlockAlign; readonly text?: BlockAlign }>({});

/** One block: placed and read by its own align/text_align or the board's, and its details' ⓘ when it carries info. */
export function BlockView({ block, path }: { readonly block: Block; readonly path: string }) {
	const voices = useContext(AlignScope);
	const align = block.align ?? voices.board;
	const textAlign = block.text_align ?? voices.text;
	const info = block.info;
	const body = <BlockBody block={block} path={path} />;
	if (align === undefined && textAlign === undefined && (info === undefined || info.length === 0)) return body;
	return (
		<div
			className={styles.slot}
			data-align={align === undefined || align === "left" ? undefined : align}
			data-text-align={textAlign === undefined || textAlign === "left" ? undefined : textAlign}
		>
			{body}
			{info === undefined || info.length === 0 ? null : (
				<div className={styles.slotInfo}>
					<InfoPeek blocks={info} path={`${path}.info`} title={block.info_title ?? ""} />
				</div>
			)}
		</div>
	);
}

/** The block's own drawing, by its type (BlockView adds placement and details around it). */
function BlockBody({ block, path }: { readonly block: Block; readonly path: string }) {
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
			return <ImagesView block={block} path={path} />;
		case "calendar":
			return <CalendarView block={block} path={path} />;
		case "calendar_add":
			return <CalendarAddView block={block} />;
		case "person":
			return <PersonView block={block} />;
		case "streak":
			return <StreakView block={block} />;
		case "heatmap":
			return <HeatmapView block={block} />;
		case "flow":
			return <FlowView block={block} />;
		case "layers":
			return <LayersView block={block} />;
		case "tiles":
			return <TilesView block={block} path={path} />;
		case "cards":
			return <CardsView block={block} path={path} />;
		case "tasks":
			return <TasksView block={block} path={path} />;
		case "result":
			return <ResultView block={block} />;
		case "upnext":
			return <UpNextView block={block} path={path} />;
		case "weather":
			return <WeatherView block={block} />;
		case "simulate":
			return <SimulateView block={block} />;
		case "widget":
			return <WidgetView block={block} path={path} />;
		case "story":
			return <StoryView block={block} path={path} />;
		case "notes":
			return <NotesView block={block} path={path} />;
		case "motion":
			return <MotionView block={block} />;
		case "include":
			return <IncludeView block={block} />;
		case "briefing":
			return <BriefingView block={block} />;
		case "drawing":
			return <DrawingView block={block} />;
		case "video":
			return <VideoView block={block} />;
		case "stat":
			return <StatCard item={block} path={path} />;
		case "kpis":
			return <Kpis items={block} path={path} />;
		case "callout":
			return <CalloutView block={block} />;
		case "chart":
			return (
				<ChartView
					block={block}
					path={path}
					renderBlock={(child, childPath) => <BlockView key={childPath} block={child} path={childPath} />}
				/>
			);
		case "table":
			return <TableView block={block} />;
		case "list":
			return <ListView block={block} path={path} />;
		case "timeline":
			return <TimelineView block={block} path={path} />;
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
function ImagesView({ block, path }: { readonly block: ImagesBlock; readonly path: string }) {
	const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
	const [open, setOpen] = useState<Photo | null>(null);
	const shown = block.images.map((photo, i) => ({ photo, i })).filter(({ photo }) => !failed.has(photo.url));
	if (shown.length === 0) return null;
	const grid = shown.length >= 4;
	return (
		<figure className={styles.photos}>
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			<div className={grid ? styles.photoGrid : styles.photoStrip}>
				{shown.map(({ photo, i }) => (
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
						{photo.info === undefined || photo.info.length === 0 ? null : (
							<InfoPeek blocks={photo.info} path={`${path}.images.${i}.info`} title={photo.info_title ?? ""} />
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

/** A small ⓘ button opening an item's or block's details under it; Escape or a second press closes them. */
function InfoPeek({
	blocks,
	title,
	path,
}: {
	readonly blocks: Block[];
	readonly title: string;
	readonly path: string;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	useEffect(() => {
		if (!open) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") setOpen(false);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [open]);
	const label = title === "" ? t("details") : `${t("details")}: ${title}`;
	return (
		<span className={styles.info}>
			<button
				aria-expanded={open}
				aria-label={label}
				className={styles.infoMark}
				data-genui-info-mark=""
				onClick={(event) => {
					event.stopPropagation();
					setOpen((before) => !before);
				}}
				type="button"
			>
				<InfoIcon size={14} />
			</button>
			{open ? (
				// biome-ignore lint/a11y/useSemanticElements: details open inline inside spans (list rows, timeline titles); a section is not valid phrasing content there
				<span className={styles.peek} data-genui-info="" role="region" aria-label={label}>
					{title === "" ? null : <span className={styles.peekTitle}>{title}</span>}
					<AlignScope.Provider value={{}}>
						{blocks.map((child, i) => (
							<BlockView key={i} block={child} path={`${path}.${i}`} />
						))}
					</AlignScope.Provider>
				</span>
			) : null}
		</span>
	);
}

/** A day at a glance: the big date, the day's events with their details, and the week strip with busy dots. */
function CalendarView({ block, path }: { readonly block: CalendarBlock; readonly path: string }) {
	const parts = dayParts(block.date);
	return (
		<div className={styles.calendar} data-genui-calendar="">
			<div className={styles.calendarHead}>
				<div className={styles.calendarDay}>
					<span className={styles.calendarDayNumber}>{parts?.day ?? block.date.slice(-2)}</span>
					<span className={styles.calendarDayWords}>
						<span className={styles.calendarWeekday}>{parts?.weekday ?? ""}</span>
						<span className={styles.calendarMonth}>
							{`${parts?.monthName ?? ""} ${String(parts?.year ?? "")}`}
						</span>
					</span>
				</div>
				{block.title === "" ? null : <div className={styles.calendarTitle}>{block.title}</div>}
				{block.ask === "" ? null : <div className={styles.calendarAsk}>{block.ask}</div>}
			</div>
			{block.events.length === 0 ? null : (
				<ol className={styles.calendarEvents}>
					{block.events.map((event, i) => (
						<li key={i} className={styles.calendarEvent}>
							<span className={styles.calendarTime}>
								{event.start + (event.end === "" ? "" : `–${event.end}`)}
							</span>
							<span className={styles.calendarEventBody}>
								<span className={styles.calendarEventTitle}>
									{event.title}
									{event.info === undefined || event.info.length === 0 ? null : (
										<InfoPeek
											blocks={event.info}
											path={`${path}.events.${i}.info`}
											title={event.info_title ?? ""}
										/>
									)}
								</span>
								{event.place === "" ? null : <span className={styles.calendarPlace}>{event.place}</span>}
							</span>
						</li>
					))}
				</ol>
			)}
			{block.week.length === 0 ? null : (
				<div className={styles.calendarWeek}>
					{block.week.map((day) => {
						const cell = dayParts(day.date);
						const letter =
							cell === undefined
								? ""
								: new Intl.DateTimeFormat(undefined, { weekday: "narrow", timeZone: "UTC" }).format(
										new Date(Date.UTC(cell.year, cell.month - 1, cell.day)),
									);
						return (
							<span
								key={day.date}
								className={styles.calendarCell}
								data-genui-calendar-day={day.date}
								data-on={day.date === block.date ? "" : undefined}
							>
								<span className={styles.calendarCellLetter}>{letter}</span>
								<span className={styles.calendarCellDay}>{cell?.day ?? day.date.slice(-2)}</span>
								<span className={styles.calendarDot} data-busy={day.count > 0 ? "" : undefined} />
							</span>
						);
					})}
				</div>
			)}
		</div>
	);
}

/** Boxes joined by arrows in node order, each with its icon, held chips and note; the grouped runs as labelled chips. */
function FlowView({ block }: { readonly block: FlowBlock }) {
	const down = block.direction === "down";
	return (
		<div className={styles.flow} data-genui-flow="" data-direction={block.direction}>
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			<ol className={styles.flowNodes}>
				{block.nodes.map((node, i) => (
					<li key={i} className={styles.flowStep}>
						{i === 0 ? null : (
							<span aria-hidden="true" className={styles.flowArrow}>
								{down ? "↓" : "→"}
							</span>
						)}
						<span className={styles.flowNode}>
							<span className={styles.flowLabel}>
								{node.icon === undefined ? null : <Glyph name={node.icon} size={14} />}
								{node.label}
							</span>
							{node.holds.length === 0 ? null : (
								<span className={styles.flowChips}>
									{node.holds.map((chip, c) => (
										<span key={c} className={styles.flowChip} data-accent={chip.accent ? "" : undefined}>
											{chip.text}
										</span>
									))}
								</span>
							)}
							{node.note === "" ? null : <span className={styles.flowNote}>{node.note}</span>}
						</span>
					</li>
				))}
			</ol>
			{block.groups.length === 0 ? null : (
				<div className={styles.flowGroups}>
					{block.groups.map((group, i) => (
						<span key={i} className={styles.flowGroup} data-genui-flow-group={i}>
							{group.label + (group.count === null ? "" : ` ×${group.count}`)}
						</span>
					))}
				</div>
			)}
		</div>
	);
}

const LAYER_TONE_ORDER: Readonly<Record<string, number>> = {
	blue: 0,
	amber: 1,
	green: 2,
	violet: 3,
	accent: 4,
	grey: 5,
};

/** A stack of slabs, bottom first: a press (or Next) pulls one out and shows its note. */
function LayersView({ block }: { readonly block: LayersBlock }) {
	const { t } = useMessages(messages);
	const [active, setActive] = useState<number | null>(null);
	const next = () =>
		setActive((before) => (before === null ? 0 : before + 1 >= block.layers.length ? null : before + 1));
	const chosen = active === null ? undefined : block.layers[active];
	return (
		<div className={styles.layers} data-genui-layers="">
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			<div className={styles.layerStack}>
				{block.layers
					.map((layer, i) => ({ layer, i }))
					.reverse()
					.map(({ layer, i }) => (
						<button
							key={i}
							aria-pressed={active === i}
							className={styles.layer}
							data-active={active === i ? "" : undefined}
							data-genui-layer={i}
							onClick={() => setActive((before) => (before === i ? null : i))}
							style={{
								background: viz(LAYER_TONE_ORDER[layer.tone] ?? 0),
								inlineSize: `${64 + ((i + 1) / block.layers.length) * 34}%`,
							}}
							type="button"
						>
							<span className={styles.layerLabel}>{layer.label}</span>
						</button>
					))}
			</div>
			<div className={styles.layersFoot}>
				{chosen === undefined ? (
					block.caption === "" ? null : (
						<p className={styles.layerNote}>{block.caption}</p>
					)
				) : (
					<p className={styles.layerNote} data-genui-layer-note="">
						<strong>{chosen.label}</strong>
						{chosen.note === "" ? null : ` — ${chosen.note}`}
					</p>
				)}
				<Button density="compact" hierarchy="secondary" onClick={next} type="button">
					{t("next")}
				</Button>
			</div>
		</div>
	);
}

/** A streak: the big count with its unit and label, and the week's days, ticked ones filled, today ringed. */
function StreakView({ block }: { readonly block: StreakBlock }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.streak} data-genui-streak="">
			<div className={styles.streakHead}>
				<span className={styles.streakCount}>{formatNumber(block.count)}</span>
				<span className={styles.streakWords}>
					<span className={styles.streakUnit}>{block.unit === "" ? t("streakUnit") : block.unit}</span>
					<span className={styles.streakLabel}>{block.label === "" ? t("streakDefaultLabel") : block.label}</span>
				</span>
			</div>
			{block.days.length === 0 ? null : (
				<ol className={styles.streakDays}>
					{block.days.map((day, i) => (
						<li
							key={i}
							className={styles.streakDay}
							data-done={day.done ? "" : undefined}
							data-today={day.today ? "" : undefined}
						>
							<span className={styles.streakPip}>{day.done ? <CheckIcon size={12} /> : null}</span>
							<span className={styles.streakDayLabel}>{day.label}</span>
							{day.date === "" ? null : <span className={styles.streakDate}>{day.date}</span>}
						</li>
					))}
				</ol>
			)}
		</div>
	);
}

/** A heatmap: row and column labels with a tinted cell per number (sequential blue, or diverging green/red). */
function HeatmapView({ block }: { readonly block: HeatmapBlock }) {
	const flat = block.values.flat().filter((v): v is number => v !== null);
	const maxAbs = Math.max(1e-9, ...flat.map((v) => Math.abs(v)));
	const grid = { gridTemplateColumns: `auto repeat(${block.cols.length}, minmax(0, 1fr))` };
	return (
		<div className={styles.heatmap} data-genui-heatmap="">
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			<div className={styles.heatGrid} style={grid}>
				<span />
				{block.cols.map((col) => (
					<span key={`c-${col}`} className={styles.heatCol}>
						{col}
					</span>
				))}
				{block.rows.map((row, r) => (
					<Fragment key={`r-${row}`}>
						<span className={styles.heatRow}>{row}</span>
						{block.cols.map((col, c) => {
							const value = block.values[r]?.[c] ?? null;
							const share = value === null ? 0 : Math.min(1, Math.abs(value) / maxAbs);
							const colour =
								value === null
									? "transparent"
									: block.scale === "diverging"
										? value < 0
											? "var(--semantic-color-background-fill-primary-negative)"
											: "var(--semantic-color-background-fill-primary-positive)"
										: viz(0);
							return (
								<span
									key={col}
									className={styles.heatCell}
									data-genui-heat={`${r}-${c}`}
									title={`${row} · ${col}: ${value === null ? "–" : formatNumber(value) + block.unit}`}
								>
									<span
										aria-hidden="true"
										className={styles.heatTint}
										style={{ background: colour, opacity: value === null ? 0 : 0.1 + 0.75 * share }}
									/>
									<span className={styles.heatValue}>{value === null ? "" : formatNumber(value)}</span>
								</span>
							);
						})}
					</Fragment>
				))}
			</div>
			{block.unit === "" ? null : <div className={styles.heatUnit}>{block.unit}</div>}
		</div>
	);
}

/** The letters in the round photo's place: the first and last word's first letters, in capitals. */
export function initialsOf(name: string): string {
	const words = name
		.trim()
		.split(/\s+/)
		.filter((word) => word !== "");
	const first = Array.from(words[0] ?? "")[0] ?? "";
	const last = words.length > 1 ? (Array.from(words[words.length - 1] ?? "")[0] ?? "") : "";
	return (first + last).toLocaleUpperCase();
}

/** One person: a round photo (their initials when there is none or it fails to load), the name (a link when a page
 *  is given) and the role under it. */
function PersonView({ block }: { readonly block: PersonBlock }) {
	const [failed, setFailed] = useState(false);
	const photo = block.image !== "" && !failed;
	return (
		<div className={styles.person} data-genui-person="">
			<span aria-hidden="true" className={styles.personPhoto}>
				{photo ? (
					<img
						alt=""
						className={styles.personImg}
						loading="lazy"
						onError={() => setFailed(true)}
						referrerPolicy="no-referrer"
						src={block.image}
					/>
				) : (
					initialsOf(block.name)
				)}
			</span>
			<span className={styles.personWords}>
				<span className={styles.personName}>
					{block.url === "" ? (
						block.name
					) : (
						<a className={styles.link} href={block.url} rel="noreferrer" target="_blank">
							{block.name}
						</a>
					)}
				</span>
				{block.role === "" ? null : <span className={styles.personRole}>{block.role}</span>}
			</span>
		</div>
	);
}

/** One event with an Add to calendar link: its .ics file, named after the event; the event's words as the line. */
function CalendarAddView({ block }: { readonly block: CalendarAddBlock }) {
	const { t } = useMessages(messages);
	const when = whenText(block.start) + (block.end === "" ? "" : ` – ${whenText(block.end)}`);
	return (
		<a
			className={styles.calendarAdd}
			data-genui-calendar-add=""
			download={`${block.title.slice(0, 40)}.ics`}
			href={icsHref(block)}
		>
			<span className={styles.calendarAddBody}>
				<span className={styles.calendarAddTitle}>{block.title}</span>
				<span className={styles.calendarAddWhen}>{when + (block.place === "" ? "" : ` · ${block.place}`)}</span>
				{block.note === "" ? null : <span className={styles.calendarAddNote}>{block.note}</span>}
			</span>
			<span className={styles.calendarAddAction}>{t("addToCalendar")}</span>
		</a>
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

function Kpis({ items, path }: { readonly items: KpisBlock; readonly path: string }) {
	return (
		<div className={styles.kpis} data-genui-kpis="">
			{items.items.map((item, i) => (
				<StatCard key={i} item={item} path={`${path}.items.${i}`} />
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

function StatCard({ item, path }: { readonly item: StatItem; readonly path: string }) {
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
			<div className={styles.statLabel}>
				{item.icon === undefined ? null : (
					<span className={styles.statIcon}>
						<Glyph name={item.icon} size={14} />
					</span>
				)}
				<span className={styles.statName}>{item.label}</span>
				{item.info === undefined || item.info.length === 0 ? null : (
					<InfoPeek blocks={item.info} path={`${path}.info`} title={item.info_title ?? ""} />
				)}
			</div>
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

function ListView({ block, path }: { readonly block: ListBlock; readonly path: string }) {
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
							{item.icon === undefined ? null : (
								<span className={styles.rowIcon}>
									<Glyph name={item.icon} size={16} />
								</span>
							)}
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
					const row =
						item.run === "" ? (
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
					return item.info === undefined || item.info.length === 0 ? (
						<Fragment key={i}>{row}</Fragment>
					) : (
						<div key={i} className={styles.listItem}>
							{row}
							<InfoPeek blocks={item.info} path={`${path}.items.${i}.info`} title={item.info_title ?? ""} />
						</div>
					);
				})}
			</div>
		</div>
	);
}

function TimelineView({ block, path }: { readonly block: TimelineBlock; readonly path: string }) {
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
									<span className={styles.timelineTitle}>
										{stop.icon === undefined ? null : <Glyph name={stop.icon} size={14} />}
										{stop.title}
										{stop.info === undefined || stop.info.length === 0 ? null : (
											<InfoPeek
												blocks={stop.info}
												path={`${path}.groups.${g}.items.${i}.info`}
												title={stop.info_title ?? ""}
											/>
										)}
									</span>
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
	const { interactive, state, setTab } = useBoard();
	const [local, setLocal] = useState(0);
	const saved = state.tabs[tabKey(path)];
	const at = Math.max(0, Math.round(interactive && saved !== undefined ? saved : local));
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
						onClick={() => {
							setLocal(i);
							setTab(tabKey(path), i);
						}}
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
		const tick = (
			// biome-ignore lint/a11y/useSemanticElements: a tick row is a button styled as a checkbox
			<button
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
			</button>
		);
		rows.push(
			item.info === undefined || item.info.length === 0 ? (
				<Fragment key={i}>{tick}</Fragment>
			) : (
				<div key={i} className={styles.checkItem}>
					{tick}
					<InfoPeek blocks={item.info} path={`${path}.items.${i}.info`} title={item.info_title ?? ""} />
				</div>
			),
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

/** Tiles: cover cards (a cover or icon and a tap that asks or runs) or option cards (a figure, facts, a badge, a pick). */
function TilesView({ block, path }: { readonly block: TilesBlock; readonly path: string }) {
	const { interactive, sendNow } = useBoard();
	const { t } = useMessages(messages);
	const options = block.items.some(
		(item) =>
			item.value !== "" || item.badge !== "" || item.pick || (item.facts !== undefined && item.facts.length > 0),
	);
	return (
		<div className={options ? styles.tilesOptions : styles.tilesCover} data-genui-tiles="">
			{block.items.map((item, i) => {
				const send = item.run !== "" ? item.run : item.ask;
				const body = (
					<>
						{options ? null : <TileCover item={item} />}
						<span className={styles.tileHead}>
							<span className={styles.tileTitle}>{item.title}</span>
							{options && item.pick ? <span className={styles.tilePick}>{t("pick")}</span> : null}
						</span>
						{options && item.value !== "" ? (
							<span className={styles.tileValue}>
								{item.value}
								{item.value_label === "" ? null : (
									<span className={styles.tileValueLabel}>{item.value_label}</span>
								)}
							</span>
						) : null}
						{item.badge === "" ? null : <span className={styles.tileBadgeChip}>{item.badge}</span>}
						{item.subtitle === "" ? null : <span className={styles.tileSubtitle}>{item.subtitle}</span>}
						{item.facts === undefined ? null : (
							<span className={styles.tileFacts}>
								{item.facts.map((fact, f) => (
									<span key={f} className={styles.tileFact}>
										<span className={styles.tileFactLabel}>{fact.label}</span>
										<span className={styles.tileFactValue}>{fact.value}</span>
									</span>
								))}
							</span>
						)}
					</>
				);
				const info =
					item.info === undefined || item.info.length === 0 ? null : (
						<InfoPeek blocks={item.info} path={`${path}.items.${i}.info`} title={item.info_title ?? ""} />
					);
				return (
					<div key={i} className={styles.tileCell} data-genui-tile={i}>
						{send === "" ? (
							<div className={styles.tile}>{body}</div>
						) : (
							<button
								aria-disabled={!interactive ? true : undefined}
								className={styles.tile}
								data-genui-tile-send={i}
								disabled={!interactive}
								onClick={() => sendNow(send)}
								type="button"
							>
								{body}
							</button>
						)}
						{info}
					</div>
				);
			})}
		</div>
	);
}

/** The cover of a tile: its photo (a data or https url that fails hides itself), or its icon, or its first letter. */
function TileCover({ item }: { readonly item: TileItem }) {
	const [failed, setFailed] = useState(false);
	if (item.image !== "" && !failed) {
		return (
			<img
				alt=""
				className={styles.tileCover}
				loading="lazy"
				onError={() => setFailed(true)}
				referrerPolicy="no-referrer"
				src={item.image}
			/>
		);
	}
	return (
		<span aria-hidden="true" className={styles.tileCoverFallback}>
			{item.icon === undefined ? item.title.slice(0, 1).toLocaleUpperCase() : <Glyph name={item.icon} size={22} />}
		</span>
	);
}

/** cards: a wall of project cards in shelves, one to three columns; a card is the block's own drawing. */
function CardsView({ block, path }: { readonly block: CardsBlock; readonly path: string }) {
	const { interactive, sendNow } = useBoard();
	return (
		<div className={styles.cards} data-genui-cards={block.columns}>
			{block.shelves.map((shelf, s) => (
				<Fragment key={s}>
					{shelf.label === "" ? null : <div className={styles.cardsShelfLabel}>{shelf.label}</div>}
					<div className={styles.cardsGrid} data-cols={block.columns}>
						{shelf.items.map((card, c) => (
							<CardView
								key={c}
								card={card}
								cardsPath={`${path}.shelves.${s}.items.${c}`}
								interactive={interactive}
								sendNow={sendNow}
							/>
						))}
					</div>
				</Fragment>
			))}
		</div>
	);
}

const RING_TONE: Readonly<Record<string, string>> = {
	good: "var(--semantic-color-background-fill-primary-positive)",
	warn: "var(--semantic-color-background-fill-primary-warning)",
	bad: "var(--semantic-color-background-fill-primary-negative)",
};

/** One project card: title and status, an optional ring, metrics with sparklines, needs, tags, facts and actions. */
function CardView({
	card,
	cardsPath,
	interactive,
	sendNow,
}: {
	readonly card: CardItem;
	readonly cardsPath: string;
	readonly interactive: boolean;
	readonly sendNow: (text: string) => void;
}) {
	const circumference = 2 * Math.PI * 15;
	const ring = card.ring;
	const share = ring === null || ring.stages.length === 0 ? 0 : Math.min(1, ring.at / ring.stages.length);
	const size = ring !== null && ring.size === "sm" ? 26 : 36;
	const line = [
		card.owner,
		card.milestone,
		card.budget === "" ? "" : `Budget ${card.budget}`,
		card.arr === "" ? "" : `ARR ${card.arr}`,
		card.trend,
		card.freshness,
	]
		.filter((part) => part !== "")
		.join(" · ");
	const actions = [card.action, card.secondary].filter((action): action is CardAction => action !== null);
	return (
		<div className={styles.card} data-genui-card="" style={card.span === 2 ? { gridColumn: "span 2" } : undefined}>
			<div className={styles.cardHead}>
				<span className={styles.cardTitle}>
					{card.title}
					{card.info === undefined || card.info.length === 0 ? null : (
						<InfoPeek blocks={card.info} path={`${cardsPath}.info`} title={card.info_title ?? ""} />
					)}
				</span>
				{card.status === "" ? null : (
					<span className={styles.cardStatus} data-status={card.status}>
						{card.status}
					</span>
				)}
			</div>
			{ring === null || ring.stages.length === 0 ? null : (
				<div className={styles.cardRing}>
					<svg aria-hidden="true" className={styles.ringSvg} height={size} viewBox="0 0 36 36" width={size}>
						<circle className={styles.ringTrack} cx={18} cy={18} fill="none" r={15} strokeWidth={4} />
						<circle
							cx={18}
							cy={18}
							fill="none"
							r={15}
							stroke={RING_TONE[ring.tone] ?? "var(--semantic-color-background-fill-primary-information)"}
							strokeDasharray={`${roundDash(share * circumference)} ${roundDash(circumference)}`}
							strokeLinecap="round"
							strokeWidth={4}
							transform="rotate(-90 18 18)"
						/>
					</svg>
					<span className={styles.cardRingText}>
						{ring.label === "" ? (ring.stages[Math.min(ring.at, ring.stages.length - 1)] ?? "") : ring.label}
					</span>
				</div>
			)}
			{card.metrics.length === 0 ? null : (
				<div className={styles.cardMetrics}>
					{card.metrics.map((metric, i) => (
						<div key={i} className={styles.cardMetric} data-tone={metric.tone === "" ? undefined : metric.tone}>
							<span className={styles.cardMetricLabel}>{metric.label}</span>
							<span className={styles.cardMetricValue}>{metric.value}</span>
							{metric.trend === null ? null : <Sparkline height={16} trend={metric.trend} width={52} />}
						</div>
					))}
				</div>
			)}
			{card.needs === null ? null : (
				<div className={styles.cardNeeds} data-tone={card.needs.tone === "" ? undefined : card.needs.tone}>
					{card.needs.text}
				</div>
			)}
			{card.tags.length === 0 ? null : (
				<div className={styles.cardTags}>
					{card.tags.map((tag, i) => (
						<span key={i} className={styles.cardTag}>
							{tag}
						</span>
					))}
				</div>
			)}
			{line === "" ? null : <div className={styles.cardLine}>{line}</div>}
			{actions.length === 0 ? null : (
				<div className={styles.cardActions}>
					{actions.map((action, i) =>
						action.run !== "" ? (
							<Button
								key={i}
								density="compact"
								disabled={!interactive}
								hierarchy={i === 0 ? "secondary" : "tertiary"}
								onClick={() => sendNow(action.run)}
								type="button"
							>
								{action.label}
							</Button>
						) : (
							<a key={i} className={styles.link} href={action.url} rel="noreferrer" target="_blank">
								{action.label}
							</a>
						),
					)}
				</div>
			)}
		</div>
	);
}

/** A dash length to one decimal for an SVG stroke-dasharray. */
function roundDash(value: number): number {
	return Math.round(value * 10) / 10;
}

/** tasks: work-order rows, a status glyph, the title with a priority chip, and the owner and due under it. */
function TasksView({ block, path }: { readonly block: TasksBlock; readonly path: string }) {
	const { interactive, sendNow } = useBoard();
	return (
		<div className={styles.tasks} data-genui-tasks="">
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			<div className={styles.taskRows}>
				{block.items.map((task, i) => {
					const body = (
						<>
							<TaskGlyph status={task.status} />
							<span className={styles.taskBody}>
								<span className={styles.taskTitle}>
									{task.title}
									{task.priority === "" ? null : (
										<span className={styles.taskPriority} data-priority={task.priority}>
											{task.priority}
										</span>
									)}
								</span>
								{task.owner === "" && task.due === "" ? null : (
									<span className={styles.taskMeta}>
										{[task.owner, task.due === "" ? "" : `due ${task.due}`]
											.filter((part) => part !== "")
											.join(" · ")}
									</span>
								)}
								{task.note === "" ? null : <span className={styles.taskNote}>{task.note}</span>}
							</span>
							{task.run === "" ? null : (
								<span aria-hidden="true" className={styles.listGo}>
									<ChevronRightIcon size={16} />
								</span>
							)}
						</>
					);
					const row =
						task.run === "" ? (
							<div key={i} className={styles.taskRow} data-status={task.status === "" ? undefined : task.status}>
								{body}
							</div>
						) : (
							<button
								key={i}
								aria-disabled={!interactive ? true : undefined}
								className={styles.taskRow}
								data-genui-task-run={i}
								data-status={task.status === "" ? undefined : task.status}
								disabled={!interactive}
								onClick={() => sendNow(task.run)}
								type="button"
							>
								{body}
							</button>
						);
					const info =
						task.info === undefined || task.info.length === 0 ? null : (
							<InfoPeek
								key={i}
								blocks={task.info}
								path={`${path}.items.${i}.info`}
								title={task.info_title ?? ""}
							/>
						);
					return info === null ? (
						<Fragment key={i}>{row}</Fragment>
					) : (
						<div key={i} className={styles.taskItem}>
							{row}
							{info}
						</div>
					);
				})}
			</div>
		</div>
	);
}

/** The status glyph of a task: an empty box for todo, a pulsing dot for doing, a lock for blocked, a tick for done. */
function TaskGlyph({ status }: { readonly status: TaskItem["status"] }) {
	if (status === "done")
		return (
			<span className={styles.taskGlyph} data-status="done">
				<CheckIcon size={12} />
			</span>
		);
	if (status === "blocked")
		return (
			<span className={styles.taskGlyph} data-status="blocked">
				<Glyph name="lock" size={12} />
			</span>
		);
	if (status === "doing")
		return (
			<span className={styles.taskGlyph} data-status="doing">
				<span className={styles.taskDoingDot} />
			</span>
		);
	return <span className={styles.taskGlyph} data-status="todo" />;
}

/** result: a delivered result card: the body, its sources as links and the model that made it. */
function ResultView({ block }: { readonly block: ResultBlock }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.result} data-genui-result="">
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			<p className={styles.resultBody}>{rich(block.body)}</p>
			{block.sources === undefined ? null : (
				<ul className={styles.resultSources}>
					{block.sources.map((source, i) => (
						<li key={i}>
							{source.url === "" ? (
								source.label
							) : (
								<a className={styles.link} href={source.url} rel="noreferrer" target="_blank">
									{source.label}
								</a>
							)}
						</li>
					))}
				</ul>
			)}
			{block.model === "" ? null : (
				<div className={styles.resultModel}>
					{t("madeWith")} {block.model}
				</div>
			)}
		</div>
	);
}

/** The glyph an upnext card's kind draws: travel a plane, bill a rupee, meal food, fitness a walk, and so on. */
const UPC_GLYPH: Readonly<
	Record<string, "plane" | "heart" | "ticket" | "rupee" | "food" | "walk" | "star" | "note" | "spark">
> = {
	travel: "plane",
	medical: "heart",
	delivery: "ticket",
	bill: "rupee",
	meal: "food",
	fitness: "walk",
	celebration: "star",
	show: "ticket",
	school: "note",
	general: "spark",
};

/** A date as short words: "2026-11-24" -> "24 Nov". */
function shortDay(date: string): string {
	const parts = dayParts(date);
	if (parts === undefined) return date;
	return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", timeZone: "UTC" }).format(
		new Date(Date.UTC(parts.year, parts.month - 1, parts.day)),
	);
}

/** upnext: dated cards with an illustration tile, the date, a state, the title and the time and amount. */
function UpNextView({ block, path }: { readonly block: UpNextBlock; readonly path: string }) {
	const { interactive, sendNow } = useBoard();
	return (
		<div className={styles.upnext} data-genui-upnext="">
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			<div className={block.compact ? styles.upnextGrid : styles.upnextStrip}>
				{block.items.map((item, i) => (
					<UpNextCard
						key={i}
						item={item}
						path={`${path}.items.${i}.info`}
						interactive={interactive}
						sendNow={sendNow}
					/>
				))}
			</div>
		</div>
	);
}

/** One upnext card. */
function UpNextCard({
	item,
	path,
	interactive,
	sendNow,
}: {
	readonly item: UpNextItem;
	readonly path: string;
	readonly interactive: boolean;
	readonly sendNow: (text: string) => void;
}) {
	const meta = [item.time, item.amount === "" ? "" : item.amount].filter((part) => part !== "").join(" · ");
	return (
		<div className={styles.upnextCard} data-genui-upnext-card="" data-kind={item.kind}>
			<span className={styles.upnextDate}>
				{shortDay(item.date)}
				{item.state === "" ? null : (
					<span className={styles.upnextState} data-state={item.state}>
						{item.state_text === "" ? item.state : item.state_text}
					</span>
				)}
			</span>
			<span aria-hidden="true" className={styles.upnextArt}>
				<Glyph name={UPC_GLYPH[item.kind] ?? "spark"} size={22} />
			</span>
			<span className={styles.upnextTitle}>
				{item.title}
				{item.info === undefined || item.info.length === 0 ? null : (
					<InfoPeek blocks={item.info} path={path} title={item.info_title ?? ""} />
				)}
			</span>
			{meta === "" ? null : <span className={styles.upnextMeta}>{meta}</span>}
			{item.ask === "" ? null : (
				<Button
					density="compact"
					disabled={!interactive}
					hierarchy="tertiary"
					onClick={() => sendNow(item.ask)}
					type="button"
				>
					{shortDay(item.date)}
				</Button>
			)}
		</div>
	);
}

/** weather: the temperature large beside the place and sky, with the day's high and low. */
function WeatherView({ block }: { readonly block: WeatherBlock }) {
	const sky = block.condition.toLowerCase();
	const glyph = sky.includes("sun") || sky.includes("clear") ? "sun" : sky.includes("moon") ? "moon" : "sunset";
	return (
		<div className={styles.weather} data-genui-weather="">
			<span aria-hidden="true" className={styles.weatherArt}>
				<Glyph name={glyph} size={28} />
			</span>
			<span className={styles.weatherTemp}>{formatTemp(block.temp)}</span>
			<span className={styles.weatherWords}>
				<span className={styles.weatherPlace}>{block.place}</span>
				{block.condition === "" ? null : <span className={styles.weatherSky}>{block.condition}</span>}
			</span>
			{block.high === null && block.low === null ? null : (
				<span className={styles.weatherRange}>
					{block.high === null ? null : `↑ ${formatTemp(block.high)}`}
					{block.high !== null && block.low !== null ? "  " : null}
					{block.low === null ? null : `↓ ${formatTemp(block.low)}`}
				</span>
			)}
		</div>
	);
}

/** A temperature in the display's words: one decimal kept when there is one, a degree sign. */
function formatTemp(value: number): string {
	const rounded = Math.round(value * 10) / 10;
	return `${Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)}°`;
}

/** The colour of a simulate pile: the data-viz ramp's first colours. */
function simColour(index: number): string {
	return viz(index);
}

/** simulate: a formula played over time: sliders feed piles, drawn as dots or a chart, with Play for the run. */
function SimulateView({ block }: { readonly block: SimulateBlock }) {
	const { t } = useMessages(messages);
	const steps = Math.max(1, Math.min(1000, Math.ceil(block.t.to / block.t.step)));
	const [frame, setFrame] = useState(0);
	const [playing, setPlaying] = useState(false);
	const [sliders, setSliders] = useState<Record<string, number>>(() =>
		Object.fromEntries(block.inputs.map((input) => [input.id, input.value])),
	);
	const series = useMemo(() => {
		const base = new Map<string, number>(block.values);
		for (const input of block.inputs) base.set(input.id, sliders[input.id] ?? input.value);
		return block.piles.map((pile) => {
			const out: number[] = [];
			let total = 0;
			for (let f = 0; f <= steps; f += 1) {
				base.set(block.t.name, block.t.step * f);
				const value = evaluateFormula(pile.formula, base) ?? 0;
				if (pile.adds !== "") {
					total += value;
					out.push(total);
				} else out.push(value);
			}
			return out;
		});
	}, [block, sliders, steps]);
	useEffect(() => {
		if (!playing) return;
		const every = Math.max(40, (block.t.seconds * 1000) / (steps + 1));
		const id = window.setInterval(() => {
			setFrame((before) => Math.min(steps, before + 1));
		}, every);
		return () => window.clearInterval(id);
	}, [playing, block.t.seconds, steps]);
	useEffect(() => {
		if (playing && frame >= steps) setPlaying(false);
	}, [playing, frame, steps]);
	const at = Math.min(frame, steps);
	const timeText = `${block.t.name} = ${formatNumber(roundTo(block.t.step * at, 2))}${block.t.unit === "" ? "" : ` ${block.t.unit}`}`;
	const flat = series.flat();
	const low = Math.min(0, ...flat);
	const high = Math.max(1, ...flat);
	const shown = (value: number) => formatNumber(roundTo(value, 2)) + (block.unit === "" ? "" : ` ${block.unit}`);
	return (
		<div className={styles.simulate} data-genui-simulate="">
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			<div className={styles.simHead}>
				<span className={styles.simTime} data-genui-sim-time="">
					{timeText}
				</span>
				<span className={styles.simButtons}>
					<Button
						density="compact"
						data-genui-sim-play=""
						hierarchy="secondary"
						onClick={() => {
							if (at >= steps) setFrame(0);
							setPlaying((before) => !before);
						}}
						type="button"
					>
						{playing ? t("simPause") : t("simPlay")}
					</Button>
					<Button
						density="compact"
						hierarchy="tertiary"
						onClick={() => {
							setPlaying(false);
							setFrame(0);
						}}
						type="button"
					>
						{t("simRestart")}
					</Button>
				</span>
			</div>
			{block.inputs.length === 0 ? null : (
				<div className={styles.simSliders}>
					{block.inputs.map((input) => (
						<label key={input.id} className={styles.simSlider}>
							<span className={styles.simSliderHead}>
								<span>{input.label}</span>
								<span className={styles.simSliderValue}>
									{formatNumber(sliders[input.id] ?? input.value) +
										(input.unit === "" ? "" : ` ${input.unit}`)}
								</span>
							</span>
							<input
								className={styles.simRange}
								data-genui-sim-input={input.id}
								max={input.max}
								min={input.min}
								onChange={(event) => {
									const next = Number(event.target.value);
									setSliders((before) => ({ ...before, [input.id]: next }));
								}}
								step={input.step || "any"}
								type="range"
								value={sliders[input.id] ?? input.value}
							/>
						</label>
					))}
				</div>
			)}
			{block.view === "chart" ? (
				<svg
					aria-label={block.title === "" ? "Simulation" : block.title}
					className={styles.simChart}
					preserveAspectRatio="none"
					role="img"
					viewBox="0 0 300 120"
				>
					{block.piles.map((_pile, p) => {
						const points = (series[p] ?? [])
							.slice(0, at + 1)
							.map((value, f) => {
								const x = steps === 0 ? 0 : (f / steps) * 300;
								const y = 116 - ((value - low) / (high - low)) * 112;
								return `${Math.round(x * 10) / 10},${Math.round(y * 10) / 10}`;
							})
							.join(" ");
						return (
							<polyline
								key={p}
								fill="none"
								points={points}
								stroke={simColour(p)}
								strokeLinecap="round"
								strokeLinejoin="round"
								strokeWidth={2}
								vectorEffect="non-scaling-stroke"
							/>
						);
					})}
				</svg>
			) : (
				<div className={styles.simDots}>
					{block.piles.map((pile, p) => {
						const value = series[p]?.[at] ?? 0;
						const unit = block.per === null || block.per <= 0 ? Math.max(Math.abs(value) / 20, 1e-9) : block.per;
						const dots = Math.max(0, Math.min(40, Math.round(Math.abs(value) / unit)));
						return (
							<div key={p} className={styles.simPile} data-genui-sim-pile={p}>
								<span className={styles.simPileHead}>
									<span className={styles.simPileName}>
										{pile.adds === "" ? pile.name : pile.name + (pile.adds === "" ? "" : ` (${pile.adds})`)}
									</span>
									<span className={styles.simPileValue}>{shown(value)}</span>
								</span>
								<span aria-hidden="true" className={styles.simDotRow}>
									{Array.from({ length: dots }, (_, d) => (
										<span key={d} className={styles.simDot} style={{ background: simColour(p) }} />
									))}
								</span>
							</div>
						);
					})}
				</div>
			)}
			{block.view === "chart" ? (
				<div className={styles.simLegend}>
					{block.piles.map((pile, p) => (
						<span key={p} className={styles.simLegendItem}>
							<span aria-hidden="true" className={styles.simLegendDot} style={{ background: simColour(p) }} />
							{`${pile.name} ${shown(series[p]?.[at] ?? 0)}`}
						</span>
					))}
				</div>
			) : null}
			{block.source === "" ? null : <div className={styles.source}>{block.source}</div>}
		</div>
	);
}

/** A number rounded to a few decimals. */
function roundTo(value: number, digits: number): number {
	const scale = 10 ** digits;
	return Math.round(value * scale) / scale;
}

type WidgetValues = Record<string, number | string | boolean>;

/** widget: declared state, computed expressions and the authored element tree; its controls change what it shows. */
function WidgetView({ block, path }: { readonly block: WidgetBlock; readonly path: string }) {
	const { interactive, sendNow } = useBoard();
	const [values, setValues] = useState<WidgetValues>(() =>
		Object.fromEntries(block.state.map((decl) => [decl.name, decl.initial])),
	);
	const cache = new Map<string, unknown>();
	const computedValue = (name: string, seen: Set<string>): unknown => {
		if (cache.has(name)) return cache.get(name);
		const def = block.computed.find((one) => one.name === name);
		if (def === undefined || seen.has(name)) return undefined;
		seen.add(name);
		const result = evalWidgetExpr(def.expr, {
			data: block.data,
			state: values,
			computed: widgetComputed(
				cache,
				seen,
				computedValue,
				block.computed.map((one) => one.name),
			),
			item: null,
		});
		seen.delete(name);
		cache.set(name, result.value);
		return result.value;
	};
	const evalIn = (expr: unknown, item: Record<string, unknown> | null): unknown =>
		evalWidgetExpr(expr, {
			data: block.data,
			state: values,
			computed: widgetComputed(
				cache,
				new Set(),
				computedValue,
				block.computed.map((one) => one.name),
			),
			item,
		}).value;
	const show = (value: unknown): string =>
		value === undefined || value === null
			? "–"
			: typeof value === "number"
				? formatNumber(Math.round(value * 100) / 100)
				: typeof value === "boolean"
					? value
						? "yes"
						: "no"
					: String(value);
	const renderNodes = (nodes: readonly WidgetNode[] | undefined, item: Record<string, unknown> | null): ReactNode =>
		(nodes ?? []).map((node, i) => renderNode(node, item, i));
	const renderNode = (node: WidgetNode, item: Record<string, unknown> | null, i: number): ReactNode => {
		const key = node.id === "" ? String(i) : node.id;
		switch (node.kind) {
			case "stack":
			case "row":
			case "surface":
			case "grid": {
				const cls =
					node.kind === "row"
						? styles.wgRow
						: node.kind === "grid"
							? styles.wgGrid
							: node.kind === "surface"
								? styles.wgSurface
								: styles.wgStack;
				return (
					<div key={key} className={cls} data-cols={node.kind === "grid" ? (node.columns ?? 2) : undefined}>
						{renderNodes(node.children, item)}
					</div>
				);
			}
			case "text":
				return (
					<p key={key} className={styles.wgText} data-tone={node.tone === "" ? undefined : node.tone}>
						{node.expr === undefined ? (node.text ?? "") : show(evalIn(node.expr, item))}
					</p>
				);
			case "badge": {
				const _semantic =
					node.tone === "good"
						? "positive"
						: node.tone === "warn"
							? "warning"
							: node.tone === "bad"
								? "negative"
								: node.tone === "info"
									? "information"
									: "neutral";
				return (
					<span key={key} className={styles.wgBadge} data-tone={node.tone === "" ? undefined : node.tone}>
						{node.expr === undefined ? (node.text ?? "") : show(evalIn(node.expr, item))}
					</span>
				);
			}
			case "number":
				return (
					<div key={key} className={styles.wgNumber} data-tone={node.tone === "" ? undefined : node.tone}>
						{node.label === "" ? null : <span className={styles.wgNumberLabel}>{node.label}</span>}
						<span className={styles.wgNumberValue}>
							{show(evalIn(node.expr, item))}
							{node.unit === "" ? null : <span className={styles.wgNumberUnit}> {node.unit}</span>}
						</span>
					</div>
				);
			case "divider":
				return <hr key={key} className={styles.wgDivider} />;
			case "image":
				return (
					<img
						key={key}
						alt={node.alt ?? ""}
						className={styles.wgImage}
						loading="lazy"
						referrerPolicy="no-referrer"
						src={node.url}
					/>
				);
			case "link":
				return (
					<a key={key} className={styles.link} href={node.url} rel="noreferrer" target="_blank">
						{node.text}
					</a>
				);
			case "input": {
				const decl = block.state.find((one) => one.name === node.state);
				if (decl === undefined) return null;
				const current = values[decl.name] ?? decl.initial;
				const set = (next: number | string | boolean) => setValues((before) => ({ ...before, [decl.name]: next }));
				const label = node.label === "" ? decl.label || decl.name : node.label;
				if (node.control === "checkbox") {
					return (
						<label key={key} className={styles.wgCheck}>
							<input
								checked={current === true}
								type="checkbox"
								onChange={(event) => set(event.target.checked)}
							/>
							<span>{label}</span>
						</label>
					);
				}
				if (node.control === "select") {
					return (
						<label key={key} className={styles.wgField}>
							<span className={styles.wgFieldLabel}>{label}</span>
							<select
								className={styles.wgSelect}
								value={String(current)}
								onChange={(event) => set(event.target.value)}
							>
								{decl.options.map((option) => (
									<option key={option} value={option}>
										{option}
									</option>
								))}
							</select>
						</label>
					);
				}
				if (node.control === "number" || node.control === "slider") {
					return (
						<label key={key} className={styles.wgField}>
							<span className={styles.wgFieldLabel}>
								{label}
								<span className={styles.wgFieldValue}>{show(current)}</span>
							</span>
							<input
								className={styles.wgRange}
								data-widget-input={decl.name}
								max={decl.max}
								min={decl.min}
								onChange={(event) => set(Number(event.target.value))}
								step={decl.step || "any"}
								type={node.control === "slider" ? "range" : "number"}
								value={Number(current)}
							/>
						</label>
					);
				}
				return (
					<label key={key} className={styles.wgField}>
						<span className={styles.wgFieldLabel}>{label}</span>
						<input
							className={styles.wgTextInput}
							data-widget-input={decl.name}
							maxLength={decl.maxLength || undefined}
							onChange={(event) => set(event.target.value)}
							type="text"
							value={String(current)}
						/>
					</label>
				);
			}
			case "button": {
				const action = node.action;
				if (action === undefined) return null;
				const press = () => {
					if (action.op === "reset") {
						cache.clear();
						setValues(Object.fromEntries(block.state.map((decl) => [decl.name, decl.initial])));
					} else if (action.op === "set") {
						const next = evalIn(action.value, item);
						if (typeof next === "number" || typeof next === "string" || typeof next === "boolean") {
							const field = action.state;
							cache.clear();
							setValues((before) => ({ ...before, [field]: next }));
						}
					} else {
						let text = action.message;
						for (const field of action.fields) text = text.replaceAll(`{${field}}`, show(values[field]));
						sendNow(text);
					}
				};
				return (
					<button
						key={key}
						className={styles.wgButton}
						data-widget-button={node.label}
						disabled={!interactive && action.op === "fill"}
						onClick={press}
						type="button"
					>
						{node.label}
					</button>
				);
			}
			case "when": {
				const test = evalIn(node.test, item) === true;
				return <Fragment key={key}>{renderNodes(test ? node.then : node.otherwise, item)}</Fragment>;
			}
			case "repeat": {
				const list = evalIn(node.items, item);
				if (!Array.isArray(list) || list.length === 0) {
					return <Fragment key={key}>{renderNodes(node.empty, item)}</Fragment>;
				}
				return (
					<div key={key} className={styles.wgStack}>
						{list.slice(0, 100).map((entry, at) => {
							const entryItem =
								entry !== null && typeof entry === "object" && !Array.isArray(entry)
									? (entry as Record<string, unknown>)
									: { [node.key ?? "item"]: entry };
							return <Fragment key={at}>{renderNodes(node.template, entryItem)}</Fragment>;
						})}
					</div>
				);
			}
			case "block": {
				if (node.spec === undefined) return null;
				const patched = JSON.parse(JSON.stringify(node.spec)) as Record<string, unknown>;
				for (const binding of node.bindings ?? []) {
					const segments = binding.path.split("/").slice(1);
					let at: unknown = patched;
					for (const [s, seg] of segments.entries()) {
						if (at === null || typeof at !== "object") break;
						if (s === segments.length - 1) (at as Record<string, unknown>)[seg] = evalIn(binding.expr, item);
						else at = (at as Record<string, unknown>)[seg];
					}
				}
				const child = readBoard([patched]).blocks[0];
				return child === undefined ? null : <BlockView key={key} block={child} path={`${path}.${key}`} />;
			}
			default:
				return null;
		}
	};
	return (
		<div className={styles.widget} data-genui-widget={block.id}>
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			{renderNodes(block.view, null)}
		</div>
	);
}

/** The computed values as a read-on-demand record: a name evaluates its definition (once, cached) the first time. */
function widgetComputed(
	_cache: Map<string, unknown>,
	seen: Set<string>,
	read: (name: string, seen: Set<string>) => unknown,
	names: readonly string[],
): Record<string, unknown> {
	const known = (key: string | symbol | undefined): key is string => typeof key === "string" && names.includes(key);
	return new Proxy({} as Record<string, unknown>, {
		get: (_target, key) => (known(key) ? read(key, seen) : undefined),
		has: (_target, key) => known(key),
		getOwnPropertyDescriptor: (_target, key) =>
			known(key) ? { configurable: true, enumerable: true, value: read(key, seen) } : undefined,
	});
}

/** story: slides in the reply (Back, dots, Next, Present) and, on Present, a full-screen deck with arrow keys, Play
 *  and the points revealed one at a time. */
function StoryView({ block, path }: { readonly block: StoryBlock; readonly path: string }) {
	const { t } = useMessages(messages);
	const { interactive, sendNow } = useBoard();
	const [at, setAt] = useState(0);
	const [revealed, setRevealed] = useState(0);
	const [present, setPresent] = useState(false);
	const [playing, setPlaying] = useState(false);
	const total = block.slides.length;
	const slide = block.slides[Math.min(at, total - 1)];
	const points = slide?.points ?? [];
	const pointCount = slide === undefined ? 0 : points.length;
	const next = useCallback(() => {
		if (slide === undefined) return;
		if (present && revealed < pointCount) setRevealed((n) => n + 1);
		else if (at + 1 < total) {
			setAt(at + 1);
			setRevealed(0);
		}
	}, [at, pointCount, present, revealed, slide, total]);
	const prev = () => {
		if (present && revealed > 0) setRevealed(revealed - 1);
		else if (at > 0) {
			setAt(at - 1);
			setRevealed(block.slides[at - 1]?.points.length ?? 0);
		}
	};
	useEffect(() => {
		if (!present) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") setPresent(false);
			else if (event.key === "ArrowRight" || event.key === "PageDown" || event.key === " ") next();
			else if (event.key === "ArrowLeft" || event.key === "PageUp") prev();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});
	useEffect(() => {
		if (!playing || !present) return;
		const id = window.setInterval(() => {
			if (at >= total - 1 && revealed >= pointCount) setPlaying(false);
			else next();
		}, 4000);
		return () => window.clearInterval(id);
	}, [playing, present, at, revealed, pointCount, total, next]);
	if (slide === undefined) return null;
	const shownPoints = present ? points.slice(0, revealed) : points;
	const body = (
		<div className={slide.cover ? styles.slideCover : styles.slideBody}>
			{slide.cover ? (
				<>
					<h3 className={styles.slideTitle}>{slide.title}</h3>
					{slide.by === "" ? null : <div className={styles.slideBy}>{slide.by}</div>}
					{slide.text === "" ? null : <p className={styles.slideText}>{slide.text}</p>}
				</>
			) : (
				<>
					<h3 className={styles.slideTitle}>{slide.title}</h3>
					{slide.text === "" ? null : <p className={styles.slideText}>{slide.text}</p>}
					{shownPoints.length === 0 ? null : (
						<ul className={styles.slidePoints}>
							{shownPoints.map((point, i) => (
								<li key={i}>
									<span className={styles.slidePointHead}>{point.head}</span>
									{point.detail === "" ? null : (
										<span className={styles.slidePointDetail}>{point.detail}</span>
									)}
								</li>
							))}
						</ul>
					)}
				</>
			)}
			{slide.children.length === 0 ? null : (
				<div className={styles.slideBlocks}>
					{slide.children.map((child, c) => (
						<BlockView key={c} block={child} path={`${path}.slides.${at}.children.${c}`} />
					))}
				</div>
			)}
			{slide.button === null || (!interactive && !present) ? null : (
				<Button
					density="compact"
					disabled={present ? false : !interactive}
					hierarchy="secondary"
					onClick={() => sendNow(slide.button?.run ?? "")}
					type="button"
				>
					{slide.button.label}
				</Button>
			)}
		</div>
	);
	return (
		<div className={styles.story} data-genui-story="" data-theme={block.theme}>
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			<div className={styles.slideFrame}>{body}</div>
			<div className={styles.storyBar}>
				<Button
					density="compact"
					disabled={at === 0 && revealed === 0}
					hierarchy="tertiary"
					onClick={prev}
					type="button"
				>
					{t("back")}
				</Button>
				<span className={styles.storyDots}>
					{block.slides.map((_, i) => (
						<button
							key={i}
							aria-label={`${i + 1} / ${total}`}
							aria-current={i === at ? "true" : undefined}
							className={styles.storyDot}
							data-on={i === at ? "" : undefined}
							onClick={() => {
								setAt(i);
								setRevealed(0);
							}}
							type="button"
						/>
					))}
				</span>
				<span className={styles.storyCount}>{`${at + 1} / ${total}`}</span>
				<Button density="compact" hierarchy="tertiary" onClick={next} type="button">
					{t("next")}
				</Button>
				<Button
					density="compact"
					hierarchy="secondary"
					onClick={() => {
						setPresent(true);
						setRevealed(0);
					}}
					type="button"
				>
					{t("storyPresent")}
				</Button>
			</div>
			{present ? (
				<div
					aria-label={block.title === "" ? "Story" : block.title}
					className={styles.storyPresent}
					data-theme={block.theme}
					role="dialog"
				>
					<div className={styles.storyPresentStage}>{body}</div>
					<div className={styles.storyPresentBar}>
						<Button
							density="compact"
							disabled={at === 0 && revealed === 0}
							hierarchy="tertiary"
							onClick={prev}
							type="button"
						>
							{t("back")}
						</Button>
						<span className={styles.storyCount}>{`${at + 1} / ${total}`}</span>
						<Button density="compact" hierarchy="tertiary" onClick={next} type="button">
							{t("next")}
						</Button>
						<Button density="compact" hierarchy="secondary" onClick={() => setPlaying((p) => !p)} type="button">
							{playing ? t("simPause") : t("simPlay")}
						</Button>
						<Button
							density="compact"
							hierarchy="tertiary"
							onClick={() => {
								setPresent(false);
								setPlaying(false);
							}}
							type="button"
						>
							{t("storyExit")}
						</Button>
					</div>
				</div>
			) : null}
		</div>
	);
}

/** notes: a note or short book with a look picker (book, newspaper, magazine); numbered section titles lose their own
 *  number when every title is numbered in order. */
function NotesView({ block, path }: { readonly block: NotesBlock; readonly path: string }) {
	const { t } = useMessages(messages);
	const [look, setLook] = useState<NotesLook>(block.look);
	const bare = withoutNumbers(block.sections.map((section) => section.title));
	const looks: readonly (readonly [NotesLook, string])[] = [
		["book", t("notesBook")],
		["newspaper", t("notesNewspaper")],
		["magazine", t("notesMagazine")],
	];
	return (
		<div className={styles.notes} data-look={look} data-genui-notes="">
			<div className={styles.notesLooks}>
				{looks.map(([id, label]) => (
					<button
						key={id}
						aria-pressed={look === id}
						className={styles.notesLook}
						data-on={look === id ? "" : undefined}
						onClick={() => setLook(id)}
						type="button"
					>
						{label}
					</button>
				))}
			</div>
			<article className={styles.notesPage}>
				{block.cover === null ? null : (
					<div className={styles.notesCover}>
						<BlockView block={block.cover} path={`${path}.cover`} />
					</div>
				)}
				<header className={styles.notesHead}>
					<h3 className={styles.notesTitle}>{block.title}</h3>
					{block.by === "" ? null : <div className={styles.notesBy}>{block.by}</div>}
					{block.intro === "" ? null : <p className={styles.notesIntro}>{block.intro}</p>}
				</header>
				{block.sections.map((section, i) => (
					<section key={i} className={styles.notesSection}>
						<h4 className={styles.notesSectionTitle}>{`${i + 1}\u2002${bare[i] ?? section.title}`}</h4>
						{section.paragraphs.map((para, j) => (
							<p key={j} className={styles.notesProse}>
								{para}
							</p>
						))}
						{section.rule === "" ? null : <aside className={styles.notesRule}>{section.rule}</aside>}
						{section.figures.map((figure, f) => (
							<div key={f} className={styles.notesFigure}>
								<BlockView block={figure} path={`${path}.sections.${i}.figures.${f}`} />
							</div>
						))}
					</section>
				))}
			</article>
		</div>
	);
}

/** motion: frames of numbers or bubbles, played with Play/Pause and stepped with a slider; five kinds. */
function MotionView({ block }: { readonly block: MotionBlock }) {
	const { t } = useMessages(messages);
	const [at, setAt] = useState(0);
	const [playing, setPlaying] = useState(false);
	const total = block.frames.length;
	useEffect(() => {
		if (!playing) return;
		const id = window.setInterval(() => {
			setAt((cur) => (cur + 1 < total ? cur + 1 : cur));
		}, 800);
		return () => window.clearInterval(id);
	}, [playing, total]);
	useEffect(() => {
		if (playing && at >= total - 1) setPlaying(false);
	}, [playing, at, total]);
	const frame = block.frames[Math.min(at, total - 1)];
	if (frame === undefined) return null;
	const opacity = (i: number) => 1 - (i / Math.max(1, block.items.length)) * 0.65;
	const label = block.title === "" ? "Motion" : block.title;
	const playBar = (
		<div className={styles.motionBar}>
			<Button density="compact" hierarchy="secondary" onClick={() => setPlaying((p) => !p)} type="button">
				{playing ? t("simPause") : t("simPlay")}
			</Button>
			<input
				aria-label="Frame"
				className={styles.motionRange}
				max={total - 1}
				min={0}
				onChange={(event) => {
					setPlaying(false);
					setAt(Number(event.currentTarget.value));
				}}
				type="range"
				value={at}
			/>
			<span className={styles.motionFrame}>{`${frame.label} · ${at + 1} / ${total}`}</span>
		</div>
	);
	let stage: ReactNode;
	if (block.kind === "race" || block.kind === "stack") {
		let top = 0;
		for (const f of block.frames) {
			if (block.kind === "stack") {
				let sum = 0;
				for (const v of f.values) sum += typeof v === "number" && v > 0 ? v : 0;
				top = Math.max(top, sum);
			} else {
				for (const v of f.values) if (typeof v === "number") top = Math.max(top, Math.abs(v));
			}
		}
		const safe = top === 0 ? 1 : top;
		stage =
			block.kind === "race" ? (
				<div className={styles.motionRows}>
					{block.items.map((item, i) => {
						const value = frame.values[i];
						const num = typeof value === "number" ? value : null;
						return (
							<div key={i} className={styles.motionRow}>
								<span className={styles.motionName}>{item}</span>
								<span className={styles.motionTrack}>
									<span
										className={styles.motionFill}
										style={{ inlineSize: `${Math.max(0, ((num ?? 0) / safe) * 100)}%`, opacity: opacity(i) }}
									/>
								</span>
								<span className={styles.motionValue}>
									{num === null ? "—" : num + (block.unit === "" ? "" : ` ${block.unit}`)}
								</span>
							</div>
						);
					})}
				</div>
			) : (
				<div className={styles.motionStackWrap}>
					<div className={styles.motionStack}>
						{block.items.map((_item, i) => {
							const value = frame.values[i];
							const num = typeof value === "number" && value > 0 ? value : 0;
							return (
								<span
									key={i}
									className={styles.motionFill}
									style={{ inlineSize: `${(num / safe) * 100}%`, opacity: opacity(i) }}
								/>
							);
						})}
					</div>
					<div className={styles.motionLegend}>
						{block.items.map((item, i) => (
							<span key={i} className={styles.motionKey}>
								<span className={styles.motionSwatch} style={{ opacity: opacity(i) }} />
								{item + (typeof frame.values[i] === "number" ? ` · ${frame.values[i]}` : "")}
							</span>
						))}
					</div>
				</div>
			);
	} else if (block.kind === "donut") {
		let sum = 0;
		for (const v of frame.values) sum += typeof v === "number" && v > 0 ? v : 0;
		const safe = sum === 0 ? 1 : sum;
		let offset = 0;
		stage = (
			<svg aria-label={label} className={styles.motionDonut} role="img" viewBox="0 0 42 42">
				<circle
					cx="21"
					cy="21"
					fill="none"
					pathLength="100"
					r="15.9"
					stroke="var(--semantic-color-background-fill-secondary)"
					strokeWidth="5"
				/>
				{block.items.map((_item, i) => {
					const value = frame.values[i];
					const share = typeof value === "number" && value > 0 ? (value / safe) * 100 : 0;
					const dash = `${share} ${100 - share}`;
					const start = offset;
					offset += share;
					return (
						<circle
							key={i}
							cx="21"
							cy="21"
							fill="none"
							pathLength="100"
							r="15.9"
							stroke="var(--semantic-color-text-primary)"
							strokeDasharray={dash}
							strokeDashoffset={25 - start}
							strokeWidth="5"
							style={{ opacity: opacity(i) }}
						/>
					);
				})}
			</svg>
		);
	} else if (block.kind === "lines") {
		let lo = 0;
		let hi = 0;
		let first = true;
		for (const f of block.frames) {
			for (const v of f.values) {
				if (typeof v !== "number") continue;
				lo = first ? v : Math.min(lo, v);
				hi = first ? v : Math.max(hi, v);
				first = false;
			}
		}
		if (hi === lo) {
			hi += 1;
			lo -= 1;
		}
		const xOf = (f: number) => 14 + (f / Math.max(1, total - 1)) * 272;
		const yOf = (v: number) => 146 - ((v - lo) / (hi - lo)) * 132;
		stage = (
			<svg aria-label={label} className={styles.motionSvg} role="img" viewBox="0 0 300 170">
				{block.items.map((_item, i) => {
					const pts: string[] = [];
					let last: readonly [number, number] | null = null;
					for (let f = 0; f <= at && f < total; f++) {
						const v = block.frames[f]?.values[i];
						if (typeof v !== "number") continue;
						const x = xOf(f);
						const y = yOf(v);
						pts.push(`${x},${y}`);
						last = [x, y];
					}
					return (
						<g key={i}>
							<polyline
								fill="none"
								points={pts.join(" ")}
								stroke="var(--semantic-color-text-primary)"
								strokeWidth="2"
								style={{ opacity: opacity(i) }}
							/>
							{last === null ? null : (
								<circle
									cx={last[0]}
									cy={last[1]}
									r="3"
									style={{ fill: "var(--semantic-color-text-primary)", opacity: opacity(i) }}
								/>
							)}
						</g>
					);
				})}
			</svg>
		);
	} else {
		let x0 = 0;
		let x1 = 1;
		let y0 = 0;
		let y1 = 1;
		let top = 1;
		let first = true;
		for (const f of block.frames) {
			for (const v of f.values) {
				if (v === null || typeof v !== "object") continue;
				x0 = first ? v.x : Math.min(x0, v.x);
				x1 = first ? v.x : Math.max(x1, v.x);
				y0 = first ? v.y : Math.min(y0, v.y);
				y1 = first ? v.y : Math.max(y1, v.y);
				first = false;
				top = Math.max(top, v.size);
			}
		}
		if (x1 === x0) x1 = x0 + 1;
		if (y1 === y0) y1 = y0 + 1;
		stage = (
			<svg aria-label={label} className={styles.motionSvg} role="img" viewBox="0 0 300 170">
				{block.items.map((_item, i) => {
					const v = frame.values[i];
					if (v === null || typeof v !== "object") return null;
					const cx = 16 + ((v.x - x0) / (x1 - x0)) * 268;
					const cy = 148 - ((v.y - y0) / (y1 - y0)) * 128;
					const r = 4 + Math.max(0, v.size / top) * 16;
					return (
						<circle
							key={i}
							cx={cx}
							cy={cy}
							r={r}
							style={{ fill: "var(--semantic-color-text-primary)", opacity: opacity(i) * 0.8 }}
						/>
					);
				})}
			</svg>
		);
	}
	return (
		<div className={styles.motion} data-genui-motion={block.kind}>
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			{stage}
			{block.kind === "bubbles" && (block.x.label !== "" || block.y.label !== "") ? (
				<div className={styles.motionAxes}>
					<span>{block.x.label === "" ? "" : `x: ${block.x.label}`}</span>
					<span>{block.y.label === "" ? "" : `y: ${block.y.label}`}</span>
				</div>
			) : null}
			{playBar}
		</div>
	);
}

/** drawing: a cleaned SVG picture, scaled to its shape, with its title and caption. */
function DrawingView({ block }: { readonly block: DrawingBlock }) {
	return (
		<figure className={styles.drawing} data-genui-drawing="">
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			<div className={styles.drawingFrame} style={{ aspectRatio: String(block.ratio) }}>
				{/* The SVG is cleaned by cleanSvg in blocks.ts: only listed elements and attributes, no scripts or links. */}
				{/* biome-ignore lint/security/noDangerouslySetInnerHtml: the SVG is rebuilt by cleanSvg from an allow-list, with no scripts, links or handlers */}
				<div className={styles.drawingArt} dangerouslySetInnerHTML={{ __html: block.svg }} />
			</div>
			{block.caption === "" ? null : <figcaption className={styles.drawingCaption}>{block.caption}</figcaption>}
		</figure>
	);
}

/** video: one YouTube/Vimeo/file video; a poster with Play, then the site's player or the browser's. */
function VideoView({ block }: { readonly block: VideoBlock }) {
	const { t } = useMessages(messages);
	const [playing, setPlaying] = useState(false);
	const site = VIDEO_SITE_NAMES[block.video.site];
	const frameStyle = { aspectRatio: String(block.ratio) };
	let stage: ReactNode;
	if (!playing) {
		stage = (
			<button
				aria-label={t("videoPlay")}
				className={styles.videoPoster}
				onClick={() => setPlaying(true)}
				style={frameStyle}
				type="button"
			>
				{block.poster === "" ? null : <img alt="" className={styles.videoPosterArt} src={block.poster} />}
				<span className={styles.videoPlayBadge}>
					<span className={styles.videoPlayGlyph} />
					{t("videoPlay")}
				</span>
			</button>
		);
	} else if (block.video.site === "youtube") {
		const src =
			"https://www.youtube-nocookie.com/embed/" +
			block.video.id +
			"?autoplay=1&rel=0" +
			(block.start > 0 ? `&start=${block.start}` : "");
		stage = (
			<iframe
				allow="autoplay; fullscreen; picture-in-picture"
				allowFullScreen
				className={styles.videoPlayer}
				src={src}
				style={frameStyle}
				title={block.title === "" ? site : block.title}
			/>
		);
	} else if (block.video.site === "vimeo") {
		const src =
			"https://player.vimeo.com/video/" +
			block.video.id +
			"?autoplay=1" +
			(block.video.key === "" ? "" : `&h=${block.video.key}`);
		stage = (
			<iframe
				allow="autoplay; fullscreen; picture-in-picture"
				allowFullScreen
				className={styles.videoPlayer}
				src={src}
				style={frameStyle}
				title={block.title === "" ? site : block.title}
			/>
		);
	} else {
		stage = (
			<>
				{/* biome-ignore lint/a11y/useMediaCaption: the video is a file the block only links; its captions live in the file, we cannot add a track */}
				<video autoPlay className={styles.videoPlayer} controls src={block.video.page} style={frameStyle}>
					{block.caption}
				</video>
			</>
		);
	}
	return (
		<figure className={styles.video} data-genui-video={block.video.site}>
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			<div className={styles.videoFrameStyle}>{stage}</div>
			{block.caption === "" ? null : <figcaption className={styles.videoCaption}>{block.caption}</figcaption>}
			<div className={styles.videoFoot}>
				<a className={styles.videoLink} href={block.video.page} rel="noreferrer" target="_blank">
					{`${t("videoOpen")} ${site}`}
				</a>
				{block.name === "" ? null : (
					<span className={styles.videoBy}>{block.by === "" ? block.name : `${block.name} · ${block.by}`}</span>
				)}
			</div>
		</figure>
	);
}

/** include: a saved board by id that was not resolved before drawing (it normally arrives as a titled section). */
function IncludeView({ block }: { readonly block: IncludeBlock }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.includeNote} data-genui-include={block.id}>
			{`${t("includeNote")}: ${block.id}`}
		</div>
	);
}

/** briefing: the Today page's top — a title and 1-6 sections, each a kind, a title, one line and its source. */
function BriefingView({ block }: { readonly block: BriefingBlock }) {
	return (
		<div className={styles.briefing} data-genui-briefing="">
			{block.title === "" ? null : <div className={styles.blockTitle}>{block.title}</div>}
			<div className={styles.briefingRows}>
				{block.sections.map((section, i) => (
					<div key={i} className={styles.briefingRow} data-briefing-kind={section.kind}>
						<span className={styles.briefingKind}>{section.kind}</span>
						<span className={styles.briefingText}>
							<span className={styles.briefingTitle}>{section.title}</span>
							{section.text === "" ? null : <span className={styles.briefingLine}>{section.text}</span>}
						</span>
						{section.source === "" ? null : <span className={styles.briefingSource}>{section.source}</span>}
					</div>
				))}
			</div>
		</div>
	);
}
