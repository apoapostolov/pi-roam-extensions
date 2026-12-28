// The genui tools kind's Settings part and its make form (target §3, §18, §20 "Override here"): the show switch,
// then four groups of blocks — each group with a switch for all its kinds and a switch per block with a one-line
// description in plain words. A flip changes one switch (`switchTool`) or one group (`switchGroup`) so two people's
// changes hold together; the make form edits a draft and submits it whole.

import { Button, Stack } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import {
	CheckRow,
	ErrorLine,
	type MakeProps,
	type OverriddenStart,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMakeState,
	useMessages,
	useOverriddenStart,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import type { ComponentType, ReactNode } from "react";
import { Fragment, useState } from "react";
import {
	BLOCK_GROUPS,
	type BlockGroupId,
	type BlockKind,
	type GenuiTool,
	groupSwitches,
	TOOL_GROUPS,
	type ToolGroupId,
} from "./blocks.ts";
import { type BlockGroupName, type GenuiSwitch, GenuiToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { maskFor, PRESET_NAMES, type PresetName, presetKeptOff, presetOf, SWITCH_ORDER } from "./presets.ts";

/** What the form and the override read: the switches off. */
export const GENUI_TOOLS_READ = ["disabled"] as const;

/** A message key of the plugin's catalog. */
type Key = Parameters<typeof messages.message>[0];

/** Each block's label and subline, by its kind. */
const WORDS: Record<BlockKind, readonly [Key, Key]> = {
	heading: ["headingLabel", "headingLine"],
	text: ["textLabel", "textLine"],
	row: ["rowLabel", "rowLine"],
	grid: ["gridLabel", "gridLine"],
	columns: ["columnsLabel", "columnsLine"],
	section: ["sectionLabel", "sectionLine"],
	tabs: ["tabsLabel", "tabsLine"],
	badge: ["badgeLabel", "badgeLine"],
	divider: ["dividerLabel", "dividerLine"],
	link: ["linkLabel", "linkLine"],
	image: ["imageLabel", "imageLine"],
	images: ["imagesLabel", "imagesLine"],
	calendar: ["calendarLabel", "calendarLine"],
	calendar_add: ["calendarAddLabel", "calendarAddLine"],
	person: ["personLabel", "personLine"],
	streak: ["streakLabel", "streakLine"],
	heatmap: ["heatmapLabel", "heatmapLine"],
	flow: ["flowLabel", "flowLine"],
	layers: ["layersLabel", "layersLine"],
	tiles: ["tilesLabel", "tilesLine"],
	cards: ["cardsLabel", "cardsLine"],
	tasks: ["tasksLabel", "tasksLine"],
	result: ["resultLabel", "resultLine"],
	upnext: ["upnextLabel", "upnextLine"],
	weather: ["weatherLabel", "weatherLine"],
	simulate: ["simulateLabel", "simulateLine"],
	widget: ["widgetLabel", "widgetLine"],
	story: ["storyLabel", "storyLine"],
	notes: ["notesLabel", "notesLine"],
	motion: ["motionLabel", "motionLine"],
	drawing: ["drawingLabel", "drawingLine"],
	video: ["videoLabel", "videoLine"],
	include: ["includeLabel", "includeLine"],
	briefing: ["briefingLabel", "briefingLine"],
	chart: ["chartLabel", "chartLine"],
	kpis: ["kpisLabel", "kpisLine"],
	stat: ["statLabel", "statLine"],
	table: ["tableLabel", "tableLine"],
	list: ["listLabel", "listLine"],
	bar: ["barLabel", "barLine"],
	progress: ["progressLabel", "progressLine"],
	calculator: ["calculatorLabel", "calculatorLine"],
	callout: ["calloutLabel", "calloutLine"],
	timeline: ["timelineLabel", "timelineLine"],
	steps: ["stepsLabel", "stepsLine"],
	flip: ["flipLabel", "flipLine"],
	quote: ["quoteLabel", "quoteLine"],
	source: ["sourceLabel", "sourceLine"],
	checklist: ["checklistLabel", "checklistLine"],
	form: ["formLabel", "formLine"],
	actions: ["actionsLabel", "actionsLine"],
	suggestions: ["suggestionsLabel", "suggestionsLine"],
	button: ["buttonLabel", "buttonLine"],
};

/** Each group's title and line, by its id. */
const GROUP_WORDS: Record<BlockGroupId, { readonly title: Key; readonly line: Key }> = {
	basics: { title: "groupBasics", line: "groupBasicsLine" },
	data: { title: "groupData", line: "groupDataLine" },
	explain: { title: "groupExplain", line: "groupExplainLine" },
	interactive: { title: "groupInteractive", line: "groupInteractiveLine" },
};

/** Each agent tool's label and subline, by its switch name. */
const TOOL_WORDS: Record<GenuiTool, readonly [Key, Key]> = {
	find_photos: ["toolFindPhotosLabel", "toolFindPhotosLine"],
	check_render_capability: ["toolCheckRenderLabel", "toolCheckRenderLine"],
	block_guide: ["toolBlockGuideLabel", "toolBlockGuideLine"],
	market_history: ["toolMarketHistoryLabel", "toolMarketHistoryLine"],
	videos: ["toolVideosLabel", "toolVideosLine"],
	recipes: ["toolRecipesLabel", "toolRecipesLine"],
	save_recipe: ["toolSaveRecipeLabel", "toolSaveRecipeLine"],
	boards: ["toolBoardsLabel", "toolBoardsLine"],
	board_page: ["toolBoardPageLabel", "toolBoardPageLine"],
	prompt_ideas: ["toolPromptIdeasLabel", "toolPromptIdeasLine"],
	assistant: ["toolAssistantLabel", "toolAssistantLine"],
	standin_photos: ["toolStandinLabel", "toolStandinLine"],
	dashboard: ["toolDashboardLabel", "toolDashboardLine"],
};

/** Each agent tool group's title and line, by its id. */
const TOOL_GROUP_WORDS: Record<ToolGroupId, { readonly title: Key; readonly line: Key }> = {
	lookup: { title: "toolGroupLookupTitle", line: "toolGroupLookupLine" },
	work: { title: "toolGroupWorkTitle", line: "toolGroupWorkLine" },
};

/** What a row needs: `SwitchRow` in Settings, `CheckRow` in the make form. */
type RowProps = {
	readonly label: ReactNode;
	readonly description?: ReactNode;
	readonly checked: boolean;
	readonly disabled?: boolean;
	readonly onChange?: (checked: boolean) => void;
	readonly data?: Readonly<Record<`data-${string}`, string | undefined>>;
};

/** The switches off with `tool` switched on or off, in Settings order. */
function switched(off: readonly GenuiSwitch[], tool: GenuiSwitch, on: boolean): GenuiSwitch[] {
	const names = on ? off.filter((name) => name !== tool) : [...off, tool];
	return order(names);
}

/** The switches off with a whole group switched on or off, in Settings order. */
function switchedGroup(off: readonly GenuiSwitch[], group: BlockGroupName, on: boolean): GenuiSwitch[] {
	const kinds = groupSwitches(group) as readonly GenuiSwitch[];
	const rest = off.filter((name) => !kinds.includes(name));
	return order(on ? rest : [...rest, ...kinds]);
}

/** `names` in the order the kind lists its switches (each once; names it doesn't know left out). */
function order(names: readonly GenuiSwitch[]): GenuiSwitch[] {
	const known = GENUI_ORDER.filter((name) => names.includes(name));
	return known;
}

/** Every switch the kind knows, in its listed order. */
const GENUI_ORDER: readonly GenuiSwitch[] = SWITCH_ORDER as readonly GenuiSwitch[];

/** Each preset's label and line, by its name. */
const PRESET_WORDS: Record<PresetName, readonly [Key, Key]> = {
	off: ["presetOffLabel", "presetOffLine"],
	minimal: ["presetMinimalLabel", "presetMinimalLine"],
	standard: ["presetStandardLabel", "presetStandardLine"],
	infographic: ["presetInfographicLabel", "presetInfographicLine"],
	full: ["presetFullLabel", "presetFullLine"],
};

/** How many switches the Advanced toggle speaks for. */
const SWITCH_COUNT = SWITCH_ORDER.length;

/** The Settings part: the show switch, then the four groups; each change saves on its own. */
export function GenuiToolsSettings({ held, readOnly }: ThingSettingsProps<typeof GenuiToolsKind>) {
	const off = useWatch(held.can.read?.disabled);
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const { t } = useMessages(messages);
	const [advanced, setAdvanced] = useState(false);
	if (off === undefined) return null;
	const editing = edit === undefined || action.pending ? undefined : edit;
	const saveTool =
		editing === undefined
			? undefined
			: (tool: GenuiSwitch, on: boolean) => void action.run((ctx) => editing.switchTool({ tool, on }, ctx));
	const saveGroup =
		editing === undefined
			? undefined
			: (group: BlockGroupName, on: boolean) => void action.run((ctx) => editing.switchGroup({ group, on }, ctx));
	const savePreset =
		editing === undefined
			? undefined
			: (preset: PresetName) => void action.run((ctx) => editing.setPreset({ preset }, ctx));
	const active = presetOf(off);
	const showSwitches = advanced || active === "custom";
	return (
		<div data-genui-settings="">
			<Stack aria-busy={action.pending} gap="xxSmall">
				<RowNote>{t("settingsNote")}</RowNote>
				<RowHeading>{t("presetHeading")}</RowHeading>
				<RowList>
					{PRESET_NAMES.map((preset) => (
						<SwitchRow
							key={preset}
							checked={active === preset}
							data={{ "data-genui-preset": preset }}
							description={t(PRESET_WORDS[preset][1])}
							label={t(PRESET_WORDS[preset][0])}
							onChange={
								savePreset === undefined
									? undefined
									: (on) => {
											if (on) savePreset(preset);
										}
							}
						/>
					))}
				</RowList>
				{active === "custom" ? (
					<RowNote data-genui-preset-custom="">{`${t("presetCustomLabel")}: ${t("presetCustomLine")}`}</RowNote>
				) : null}
				<Button
					data-genui-advanced-toggle=""
					hierarchy="tertiary"
					onClick={() => setAdvanced((was) => !was)}
					type="button"
				>
					{showSwitches ? t("presetAdvancedHide", SWITCH_COUNT) : t("presetAdvancedShow", SWITCH_COUNT)}
				</Button>
				{showSwitches ? (
					<>
						<RowList>
							<SwitchRow
								checked={!off.includes("show")}
								data={{ "data-genui-switch": "show" }}
								description={t("switchShowLine")}
								label={t("switchShowLabel")}
								onChange={saveTool === undefined ? undefined : (on) => saveTool("show", on)}
							/>
							<SwitchRow
								checked={!off.includes("ideas")}
								data={{ "data-genui-switch": "ideas" }}
								description={t("switchIdeasLine")}
								label={t("switchIdeasLabel")}
								onChange={saveTool === undefined ? undefined : (on) => saveTool("ideas", on)}
							/>
							<SwitchRow
								checked={!off.includes("advancedCharts")}
								data={{ "data-genui-switch": "advancedCharts" }}
								description={t("switchAdvancedChartsLine")}
								label={t("switchAdvancedChartsLabel")}
								onChange={saveTool === undefined ? undefined : (on) => saveTool("advancedCharts", on)}
							/>
						</RowList>
						<Sections off={off} onGroup={saveGroup} onSwitch={saveTool} />
					</>
				) : null}
				<ErrorLine text={action.error} />
			</Stack>
		</div>
	);
}

/** The four block groups: a heading, the group's switch with its count, then one row per block. */
function Sections({
	off,
	onSwitch,
	onGroup,
	disabled,
	row: Row = SwitchRow,
}: {
	readonly off: readonly GenuiSwitch[];
	readonly onSwitch?: (kind: GenuiSwitch, on: boolean) => void;
	readonly onGroup?: (group: BlockGroupName, on: boolean) => void;
	readonly disabled?: boolean;
	readonly row?: ComponentType<RowProps>;
}) {
	const { t } = useMessages(messages);
	return (
		<>
			{BLOCK_GROUPS.map((group) => {
				const on = group.kinds.filter((kind) => !off.includes(kind)).length;
				const total = group.kinds.length;
				const allOn = on === total;
				const label = allOn ? t("groupAllOn", total) : on === 0 ? t("groupNoneOn") : t("groupSomeOn", on, total);
				return (
					<Fragment key={group.id}>
						<RowHeading>{t(GROUP_WORDS[group.id].title)}</RowHeading>
						<RowList>
							<Row
								checked={allOn}
								data={{ "data-genui-group-switch": group.id }}
								description={t(GROUP_WORDS[group.id].line)}
								disabled={disabled === true || onGroup === undefined}
								label={label}
								onChange={onGroup === undefined ? undefined : (next) => onGroup(group.id, next)}
							/>
							{group.kinds.map((kind) => (
								<Row
									key={kind}
									checked={!off.includes(kind)}
									data={{ "data-genui-block": kind }}
									description={t(WORDS[kind][1])}
									disabled={disabled === true || onSwitch === undefined}
									label={t(WORDS[kind][0])}
									onChange={onSwitch === undefined ? undefined : (next) => onSwitch(kind, next)}
								/>
							))}
						</RowList>
					</Fragment>
				);
			})}

			<RowHeading>{t("toolsHeading")}</RowHeading>
			{TOOL_GROUPS.map((group) => {
				const on = group.tools.filter((tool) => !off.includes(tool)).length;
				const total = group.tools.length;
				const allOn = on === total;
				const label = allOn ? t("groupAllOn", total) : on === 0 ? t("groupNoneOn") : t("groupSomeOn", on, total);
				return (
					<Fragment key={group.id}>
						<RowHeading>{t(TOOL_GROUP_WORDS[group.id].title)}</RowHeading>
						<RowList>
							<Row
								checked={allOn}
								data={{ "data-genui-group-switch": group.id }}
								description={t(TOOL_GROUP_WORDS[group.id].line)}
								disabled={disabled === true || onGroup === undefined}
								label={label}
								onChange={onGroup === undefined ? undefined : (next) => onGroup(group.id, next)}
							/>
							{group.tools.map((tool) => (
								<Row
									key={tool}
									checked={!off.includes(tool)}
									data={{ "data-genui-tool": tool }}
									description={t(TOOL_WORDS[tool][1])}
									disabled={disabled === true || onSwitch === undefined}
									label={t(TOOL_WORDS[tool][0])}
									onChange={onSwitch === undefined ? undefined : (next) => onSwitch(tool, next)}
								/>
							))}
						</RowList>
					</Fragment>
				);
			})}
		</>
	);
}

/** What the make form submits. */
type Fields = { readonly disabled: readonly GenuiSwitch[] };

/** What the make form hands over. */
type Props = MakeProps<{ readonly disabled: GenuiSwitch[] }>;

/** The kind's first values: the standard preset (new things start Standard). */
const FIRST: Fields = { disabled: maskFor("standard") as unknown as readonly GenuiSwitch[] };

/**
 * The make form: the switches starting from the thing it overrides when given (Override here: a project turning one
 * more block off keeps the ones above off), else all on.
 */
export function GenuiToolsMake({ overrides, ...props }: Props) {
	return overrides === undefined ? <MakeForm {...props} start={FIRST} /> : <FromThing {...props} thing={overrides} />;
}

/**
 * The make form starting from `thing`'s switches (the genui tools thing it overrides), as `useOverriddenStart` keeps
 * them: the first read, also once they can't be read any more, or the first values where they can't be read from the
 * start.
 */
function FromThing({ thing, ...props }: Props & { readonly thing: ThingId }) {
	const { start, source } = useOverriddenStart(
		GenuiToolsKind,
		props.workspace,
		thing,
		GENUI_TOOLS_READ,
		(data): Fields => ({ disabled: data.disabled }),
		FIRST,
	);
	return start === undefined ? null : <MakeForm {...props} source={source} start={start} />;
}

/** The make form over `start`: the note, the show switch and the four groups, each change telling the frame. */
function MakeForm({
	blocked,
	onState,
	prefill,
	start,
	source,
}: Props & { readonly start: Fields; readonly source?: OverriddenStart<unknown>["source"] }) {
	const { t } = useMessages(messages);
	// A Make request's suggestions over where the form starts: each field it gives.
	const [fields, setFields] = useState<Fields>(prefill === undefined ? start : { ...start, ...prefill });
	useMakeState(onState, () => ({ kind: "ready", input: { disabled: [...fields.disabled] } }), [fields]);
	const flip = (tool: GenuiSwitch, on: boolean) =>
		setFields({ ...fields, disabled: switched(fields.disabled, tool, on) });
	const flipGroup = (group: BlockGroupName, on: boolean) =>
		setFields({ ...fields, disabled: switchedGroup(fields.disabled, group, on) });
	return (
		<div data-genui-override-source={source}>
			<RowNote>{t("settingsNote")}</RowNote>
			<RowHeading>{t("presetHeading")}</RowHeading>
			<RowList>
				{PRESET_NAMES.map((preset) => (
					<CheckRow
						key={preset}
						checked={presetOf(fields.disabled) === preset}
						data={{ "data-genui-preset": preset }}
						description={t(PRESET_WORDS[preset][1])}
						disabled={blocked}
						label={t(PRESET_WORDS[preset][0])}
						onChange={(on) => {
							if (on)
								setFields({
									disabled: presetKeptOff(fields.disabled, preset) as unknown as readonly GenuiSwitch[],
								});
						}}
					/>
				))}
			</RowList>
			<RowList>
				<CheckRow
					checked={!fields.disabled.includes("show")}
					data={{ "data-genui-switch": "show" }}
					description={t("switchShowLine")}
					disabled={blocked}
					label={t("switchShowLabel")}
					onChange={(on) => flip("show", on)}
				/>
				<CheckRow
					checked={!fields.disabled.includes("ideas")}
					data={{ "data-genui-switch": "ideas" }}
					description={t("switchIdeasLine")}
					disabled={blocked}
					label={t("switchIdeasLabel")}
					onChange={(on) => flip("ideas", on)}
				/>
				<CheckRow
					checked={!fields.disabled.includes("advancedCharts")}
					data={{ "data-genui-switch": "advancedCharts" }}
					description={t("switchAdvancedChartsLine")}
					disabled={blocked}
					label={t("switchAdvancedChartsLabel")}
					onChange={(on) => flip("advancedCharts", on)}
				/>
			</RowList>
			<Sections disabled={blocked} off={fields.disabled} onGroup={flipGroup} onSwitch={flip} row={CheckRow} />
		</div>
	);
}
