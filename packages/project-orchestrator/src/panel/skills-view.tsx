// The project's Skills tab: every skill Pi finds where this session works, with a checkbox to include a skill in the
// project (suggested guidance) and a pin to always include it (workers are told to read it first when Pi lists it,
// never the skill's file or body). Saved names Pi does not find here stay listed and removable, so nothing stored is
// lost. The list is windowed: only the rows the scroll viewport sees plus a small overscan render, however many skills
// Pi finds. Pi still decides what each thread can see: an unselected skill is never hidden, and a saved name need not
// exist here.

import { Button, Checkbox, IconButton, Text } from "@earendil-works/elanor-react";
import type { Context, SessionId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { ErrorLine, KeepIcon, SearchField, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	memo,
	type KeyboardEvent as ReactKeyboardEvent,
	type UIEvent as ReactUIEvent,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import type { ProjectSkill, SkillDelivery } from "../../contract.ts";
import { messages } from "../../messages.ts";
import { useProject } from "../shared/project-hold.ts";
import styles from "../shared/projects.module.css";
import { type Skill, SkillsList } from "../shared/prompt-skills-contract.ts";
import {
	filterSkillRows,
	includeTarget,
	pinTarget,
	type SkillRow,
	skillCounts,
	skillRows,
} from "../shared/skills-inventory.ts";
import { NotProject } from "./not-project.tsx";
import skillStyles from "./skills-view.module.css";
import { SKILL_OVERSCAN, SKILL_ROW_HEIGHT, skillWindow } from "./skills-window.ts";

const READ = ["skills"] as const;
const NO_SKILLS: readonly ProjectSkill[] = [];
const NO_FOUND: readonly Skill[] = [];
const LOOKED = ["looked"] as const;
/** The assumed viewport height before the scroll container is measured (about eight rows). */
const DEFAULT_VIEWPORT = SKILL_ROW_HEIGHT * 8;

/** One per-name write of the saved skills; undefined for a viewer. */
type SkillWriter = (name: string, delivery: SkillDelivery | null, ctx: Context) => Promise<unknown>;

/** Where the session's main conversation works, or why that is not known. */
type Here =
	| { readonly kind: "reading" }
	| { readonly kind: "nowhere" }
	| { readonly kind: "denied" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "at"; readonly machine: MachineId; readonly folder: string };

const READING_HERE: Here = { kind: "reading" };
const NOWHERE_HERE: Here = { kind: "nowhere" };
const DENIED_HERE: Here = { kind: "denied" };

/** What the skills list holds now: the state of Pi's look at the session's location. */
type Inventory =
	| { readonly kind: "reading" }
	| { readonly kind: "nowhere" }
	| { readonly kind: "denied" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "look-failed" }
	| { readonly kind: "unavailable"; readonly why: string | undefined }
	| { readonly kind: "found"; readonly skills: readonly Skill[] };

const READING_INV: Inventory = { kind: "reading" };
const NOWHERE_INV: Inventory = { kind: "nowhere" };
const DENIED_INV: Inventory = { kind: "denied" };
const LOOK_FAILED_INV: Inventory = { kind: "look-failed" };

/** Where the session's main conversation works now, from its agent thing's choices. */
function useMainHere(session: SessionId): Here {
	const location = useConversationLocation(session, undefined);
	return useMemo((): Here => {
		if (location.kind === "loading") return READING_HERE;
		if (location.kind === "unavailable") return DENIED_HERE;
		if (location.kind === "failed") return { kind: "failed", error: location.error };
		const chosen = location.chosen;
		if (chosen === null) return NOWHERE_HERE;
		return { kind: "at", machine: chosen.machine, folder: chosen.folder };
	}, [location]);
}

/** Pi's skills list at the session's main conversation location, held directly on the page. */
function useInventory(session: SessionId): Inventory {
	const here = useMainHere(session);
	const params = useMemo(
		() => (here.kind === "at" ? { workspace: session, machine: here.machine, folder: here.folder } : undefined),
		[session, here],
	);
	const hold = useHeld(SkillsList, params, LOOKED);
	return useMemo((): Inventory => {
		if (here.kind === "reading") return READING_INV;
		if (here.kind === "nowhere") return NOWHERE_INV;
		if (here.kind === "denied") return DENIED_INV;
		if (here.kind === "failed") return { kind: "failed", error: here.error };
		if (hold.kind === "loading") return READING_INV;
		if (hold.kind === "unavailable") return { kind: "unavailable", why: hold.why };
		if (hold.kind === "failed") return { kind: "failed", error: hold.error };
		const looked = hold.held.data.looked;
		if (looked.kind === "reading") return READING_INV;
		if (looked.kind === "failed") return LOOK_FAILED_INV;
		return { kind: "found", skills: looked.skills };
	}, [here, hold]);
}

export function SkillsView({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const project = useProject(session, READ);
	const held = project.kind === "ready" ? project.held : undefined;
	const edit = held?.can.edit;
	const stored = held?.data.skills ?? NO_SKILLS;
	const inventory = useInventory(session);
	const found = inventory.kind === "found" ? inventory.skills : NO_FOUND;
	const resolved = inventory.kind === "found";
	const rows = useMemo(() => skillRows(found, stored, resolved), [found, stored, resolved]);
	const counts = useMemo(() => skillCounts(rows), [rows]);
	const [query, setQuery] = useState("");
	const searching = query.trim() !== "";
	const shown = useMemo(() => filterSkillRows(rows, query), [rows, query]);
	const [saveError, setSaveError] = useState<{ readonly name: string; readonly message: string } | null>(null);
	const clearError = useCallback(() => setSaveError((now) => (now === null ? now : null)), []);
	const reportError = useCallback((name: string, message: string) => setSaveError({ name, message }), []);
	const write = useMemo<SkillWriter | undefined>(
		() => (edit === undefined ? undefined : (name, delivery, ctx) => edit.setProjectSkill({ name, delivery }, ctx)),
		[edit],
	);

	// The tab fills the remaining viewport height (the panel around it grows with its content otherwise), so the
	// header/filter stay fixed while only the list scrolls to the bottom with its small padding.
	const rootRef = useRef<HTMLDivElement>(null);
	const [frameHeight, setFrameHeight] = useState<number | undefined>(undefined);
	useLayoutEffect(() => {
		const node = rootRef.current;
		if (node === null) return;
		// Hard-remove the page's global scrollbar while the Skills tab is open: its frame already ends at the bottom
		// padding and only the list frame scrolls, so any document overflow is only a stray pixel of layout rounding.
		const html = document.documentElement;
		const body = document.body;
		const before = { html: html.style.overflow, body: body.style.overflow };
		html.style.overflow = "hidden";
		body.style.overflow = "hidden";
		const measure = () => {
			const height = Math.max(120, Math.floor(window.innerHeight - node.getBoundingClientRect().top));
			setFrameHeight((now) => (now === height ? now : height));
		};
		measure();
		const observer = new ResizeObserver(measure);
		if (node.parentElement !== null) observer.observe(node.parentElement);
		window.addEventListener("resize", measure);
		return () => {
			observer.disconnect();
			window.removeEventListener("resize", measure);
			html.style.overflow = before.html;
			body.style.overflow = before.body;
		};
	}, []);

	// Windowing: the scroll container's visible slice only, with ResizeObserver measuring its height.
	const scrollRef = useRef<HTMLElement>(null);
	const [scrollTop, setScrollTop] = useState(0);
	const [viewportHeight, setViewportHeight] = useState(DEFAULT_VIEWPORT);
	const hasRows = shown.length > 0;
	// biome-ignore lint/correctness/useExhaustiveDependencies: hasRows re-runs the measurement when the list mounts.
	useEffect(() => {
		const element = scrollRef.current;
		if (element === null) return;
		const measure = () => setViewportHeight(element.clientHeight);
		measure();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, [hasRows]);
	// A new filter starts at the top of its results.
	// biome-ignore lint/correctness/useExhaustiveDependencies: query is the trigger; the reset itself reads no query value.
	useEffect(() => {
		if (scrollRef.current !== null) scrollRef.current.scrollTop = 0;
		setScrollTop(0);
	}, [query]);
	const range = skillWindow({
		count: shown.length,
		scrollTop,
		viewportHeight,
		rowHeight: SKILL_ROW_HEIGHT,
		overscan: SKILL_OVERSCAN,
	});
	const visible = shown.slice(range.start, range.end);
	const onScroll = useCallback((event: ReactUIEvent<HTMLElement>) => {
		setScrollTop(event.currentTarget.scrollTop);
	}, []);
	const onScrollKey = useCallback((event: ReactKeyboardEvent<HTMLElement>) => {
		const element = event.currentTarget;
		// Only when the region itself has focus: checkbox and pin keys keep their own behaviour.
		if (event.target !== element) return;
		const page = Math.max(SKILL_ROW_HEIGHT, element.clientHeight - SKILL_ROW_HEIGHT);
		let next: number | undefined;
		switch (event.key) {
			case "ArrowDown":
				next = element.scrollTop + SKILL_ROW_HEIGHT;
				break;
			case "ArrowUp":
				next = element.scrollTop - SKILL_ROW_HEIGHT;
				break;
			case "PageDown":
				next = element.scrollTop + page;
				break;
			case "PageUp":
				next = element.scrollTop - page;
				break;
			case "Home":
				next = 0;
				break;
			case "End":
				next = element.scrollHeight;
				break;
			default:
				return;
		}
		event.preventDefault();
		element.scrollTop = Math.max(0, next);
		setScrollTop(element.scrollTop);
	}, []);

	const state = useMemo((): { readonly kind: string; readonly text?: string; readonly error?: string } | undefined => {
		switch (inventory.kind) {
			case "reading":
				return { kind: "reading", text: t("skillsReading") };
			case "nowhere":
				return { kind: "nowhere", text: t("skillsNowhere") };
			case "denied":
				return { kind: "denied", text: t("skillsWhereUnavailable") };
			case "failed":
				return { kind: "failed", error: inventory.error };
			case "look-failed":
				return { kind: "failed", error: t("skillsLookFailed") };
			case "unavailable":
				return { kind: "unavailable", text: inventory.why ?? t("skillsUnavailable") };
			case "found":
				if (inventory.skills.length > 0) return undefined;
				return {
					kind: "none",
					text: rows.length === 0 ? t("skillsEmpty") : t("skillsFoundNone"),
				};
		}
	}, [inventory, rows.length, t]);
	const countsText = searching
		? t("skillsCountsFiltered", shown.length, counts.total, counts.included, counts.pinned)
		: t("skillsCounts", counts.total, counts.included, counts.pinned);

	return (
		<div
			className={`${styles.context} ${skillStyles.root}`}
			data-projects-skills=""
			ref={rootRef}
			style={frameHeight === undefined ? undefined : { blockSize: `${frameHeight}px` }}
		>
			{project.kind === "none" ? <NotProject session={session} /> : null}
			{project.kind === "failed" ? <ErrorLine text={project.error} /> : null}
			{project.kind === "unavailable" ? <ErrorLine text={project.why ?? t("unavailableContext")} /> : null}
			{project.kind === "loading" || (project.kind === "ready" && held === undefined) ? (
				<div data-projects-loading="">
					<Text className={styles.hint}>{t("loading")}</Text>
				</div>
			) : null}
			{held === undefined ? null : (
				<section aria-label={t("skills")} className={`${styles.field} ${skillStyles.section}`}>
					<div className={styles.sectionHead}>
						<h3 className={styles.fieldTitle}>{t("skills")}</h3>
						<Text className={styles.hint} {...{ "data-projects-skills-counts": "" }}>
							{countsText}
						</Text>
					</div>
					{write === undefined ? (
						<div data-projects-readonly="">
							<Text className={styles.hint}>{t("readOnlySkills")}</Text>
						</div>
					) : null}
					{saveError === null ? null : (
						<div data-projects-skills-error="">
							<ErrorLine text={t("skillChangeFailed", saveError.name, saveError.message)} />
						</div>
					)}
					{state === undefined ? null : rows.length === 0 ? (
						<div
							className={styles.emptyBlock}
							data-projects-skills-empty={state.kind === "none" ? "none" : undefined}
							data-projects-skills-state={state.kind}
						>
							{state.error === undefined ? (
								<Text className={styles.hint}>{state.text}</Text>
							) : (
								<ErrorLine text={state.error} />
							)}
						</div>
					) : (
						<div className={skillStyles.stateNote} data-projects-skills-state={state.kind}>
							{state.error === undefined ? (
								<Text className={styles.hint}>{state.text}</Text>
							) : (
								<ErrorLine text={state.error} />
							)}
						</div>
					)}
					{rows.length > 0 ? (
						<div className={styles.filters}>
							<div className={styles.searchField}>
								<SearchField
									autoFocus={false}
									onChange={setQuery}
									placeholder={t("skillsSearch")}
									value={query}
									{...{ "aria-label": t("skillsSearch") }}
								/>
							</div>
						</div>
					) : null}
					{rows.length > 0 && shown.length === 0 ? (
						<div className={styles.emptyBlock} data-projects-skills-empty="match">
							<Text className={styles.hint}>{t("skillsNoMatch")}</Text>
							<Button
								className={styles.dimAction}
								density="compact"
								hierarchy="tertiary"
								onClick={() => setQuery("")}
								{...{ "data-projects-skills-clear": "" }}
							>
								{t("skillsClearSearch")}
							</Button>
						</div>
					) : null}
					{hasRows ? (
						// The scroll region is a keyboard focus target so its rows can be reached without a pointer.
						<section
							aria-label={t("skillsListLabel")}
							className={skillStyles.scroll}
							onKeyDown={onScrollKey}
							onScroll={onScroll}
							ref={scrollRef}
							{...{ tabIndex: 0, "data-projects-skills-scroll": "" }}
						>
							<div className={skillStyles.spacer} style={{ height: range.totalHeight }}>
								<ul
									aria-label={t("skills")}
									className={skillStyles.list}
									style={{ transform: `translateY(${range.offset}px)` }}
								>
									{visible.map((row, at) => (
										<SkillRowView
											clearError={clearError}
											count={shown.length}
											editable={write !== undefined}
											index={range.start + at}
											key={row.name}
											onError={reportError}
											row={row}
											write={write}
										/>
									))}
								</ul>
							</div>
						</section>
					) : null}
				</section>
			)}
		</div>
	);
}

/** One skill row: include checkbox, two-line name/description, and the always-include pin toggle. */
const SkillRowView = memo(function SkillRowView({
	row,
	index,
	count,
	editable,
	write,
	clearError,
	onError,
}: {
	readonly row: SkillRow;
	readonly index: number;
	readonly count: number;
	readonly editable: boolean;
	readonly write: SkillWriter | undefined;
	readonly clearError: () => void;
	readonly onError: (name: string, message: string) => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const included = row.delivery !== null;
	const pinned = row.delivery === "worker-start";
	const disabled = !editable || write === undefined || action.pending;
	const apply = async (delivery: SkillDelivery | null) => {
		if (write === undefined) return;
		const result = await action.run((ctx) => write(row.name, delivery, ctx));
		if (result.kind === "done") clearError();
		else if (result.kind === "failed") onError(row.name, result.error);
	};
	const description =
		row.presence === "offered"
			? row.description
			: row.presence === "missing"
				? t("skillNotOffered")
				: t("skillSaved");
	const source =
		row.source === "project" ? t("skillSourceProject") : row.source === "user" ? t("skillSourceUser") : undefined;
	const pinLabel = t(pinned ? "skillUnpinLabel" : "skillPinLabel", row.name);
	return (
		<li
			aria-posinset={index + 1}
			aria-setsize={count}
			className={skillStyles.row}
			{...{
				"data-projects-skill-delivery": row.delivery ?? "none",
				"data-projects-skill-name": row.name,
				"data-projects-skill-presence": row.presence,
				...(row.presence === "offered" ? { "data-projects-skill-offered": "" } : {}),
				"data-projects-skill-row": "",
			}}
		>
			<Checkbox.Root
				aria-label={t("skillIncludeLabel", row.name)}
				checked={included}
				className={skillStyles.include}
				disabled={disabled}
				onCheckedChange={(checked) => void apply(includeTarget(row.delivery, checked === true))}
				{...{ "data-projects-skill-include": "" }}
			>
				<Checkbox.Indicator />
			</Checkbox.Root>
			<div className={skillStyles.body}>
				<div className={skillStyles.line}>
					<span className={skillStyles.name} title={row.name}>
						{row.name}
					</span>
					{source === undefined ? null : <span className={skillStyles.tag}>{source}</span>}
					{row.mentionOnly ? <span className={skillStyles.tag}>{t("skillMentionOnly")}</span> : null}
					{pinned ? (
						<span className={[skillStyles.tag, skillStyles.tagPinned].join(" ")}>{t("skillPinned")}</span>
					) : null}
				</div>
				<div className={skillStyles.description} title={description}>
					{description}
				</div>
			</div>
			<span className={pinned ? skillStyles.pinWrapActive : skillStyles.pinWrap}>
				<IconButton
					aria-label={pinLabel}
					aria-pressed={pinned}
					className={pinned ? skillStyles.pinActive : skillStyles.pin}
					density="compact"
					disabled={disabled}
					hierarchy="tertiary"
					onClick={() => void apply(pinTarget(!pinned))}
					title={pinLabel}
					{...{ "data-projects-skill-pin": "" }}
				>
					<KeepIcon />
				</IconButton>
			</span>
		</li>
	);
});
