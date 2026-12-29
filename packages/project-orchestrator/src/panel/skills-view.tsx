// The project's curated skills: exact Pi skill names with a mode — Suggest (optional, use when relevant) or Read first
// for workers (an instruction to read it first when Pi lists it, never the skill file or body). Editors add names,
// change a row's mode or remove it from the project; viewers read the same rows without edit controls. Pi still
// decides what each thread can see: an unselected skill is never hidden, and a selected name need not exist here.

import { Button, Input, Text } from "@earendil-works/elanor-react";
import type { Context, SessionId } from "@earendil-works/pi-roam/v1";
import {
	CheckIcon,
	CloseSmallIcon,
	ErrorLine,
	KeyboardArrowDownIcon,
	Menu,
	SearchField,
	SheetFrame,
	useAction,
	useMessages,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { useMemo, useRef, useState } from "react";
import {
	PROJECT_SKILLS_READ_FIRST_MAX,
	type ProjectSkill,
	SKILL_NAME_MAX,
	type SkillDelivery,
} from "../../contract.ts";
import { messages } from "../../messages.ts";
import { useProject } from "../shared/project-hold.ts";
import styles from "../shared/projects.module.css";
import { countSkills, skillNameProblem, sortProjectSkills } from "../shared/skills.ts";
import { NotProject } from "./not-project.tsx";
import skillStyles from "./skills-view.module.css";

const READ = ["skills"] as const;
const NO_SKILLS: readonly ProjectSkill[] = [];
const ADD_SHEET = "add-skill";

/** The rows' three-way filter: every curated name, only suggested, or only read first. */
type SkillFilter = "all" | "suggested" | "read-first";

const FILTERS = [
	["all", "skillsAll"],
	["suggested", "skillsSuggested"],
	["read-first", "skillsReadFirst"],
] as const satisfies readonly (readonly [SkillFilter, string])[];

/** One per-name write of the shortlist; undefined for a viewer. */
type SkillWriter = (name: string, delivery: SkillDelivery | null, ctx: Context) => Promise<unknown>;

export function SkillsView({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const project = useProject(session, READ);
	const held = project.kind === "ready" ? project.held : undefined;
	const edit = held?.can.edit;
	const skills = held?.data.skills ?? NO_SKILLS;
	const ordered = useMemo(() => sortProjectSkills(skills), [skills]);
	const [query, setQuery] = useState("");
	const [filter, setFilter] = useState<SkillFilter>("all");
	const sheet = useSheet();
	const searching = query.trim() !== "";
	const needle = query.trim().toLowerCase();
	const shown = ordered.filter((skill) => {
		if (filter === "suggested" && skill.delivery !== "suggested") return false;
		if (filter === "read-first" && skill.delivery !== "worker-start") return false;
		return needle === "" || skill.name.toLowerCase().includes(needle);
	});
	const readFirstUsed = countSkills(ordered, "worker-start");
	const counts: Record<SkillFilter, number> = {
		all: ordered.length,
		suggested: countSkills(ordered, "suggested"),
		"read-first": readFirstUsed,
	};
	const write: SkillWriter | undefined =
		edit === undefined ? undefined : (name, delivery, ctx) => edit.setProjectSkill({ name, delivery }, ctx);

	return (
		<div className={styles.context} data-projects-skills="">
			{project.kind === "none" ? <NotProject session={session} /> : null}
			{project.kind === "failed" ? <ErrorLine text={project.error} /> : null}
			{project.kind === "unavailable" ? <ErrorLine text={project.why ?? t("unavailableContext")} /> : null}
			{project.kind === "loading" || (project.kind === "ready" && held === undefined) ? (
				<div data-projects-loading="">
					<Text className={styles.hint}>{t("loading")}</Text>
				</div>
			) : null}
			{held === undefined ? null : (
				<section aria-label={t("skills")} className={styles.field}>
					<div className={styles.sectionHead}>
						<h3 className={styles.fieldTitle}>
							{t("skills")}
							<span className={styles.count}> · {ordered.length}</span>
						</h3>
						{write === undefined ? null : (
							<div className={styles.sectionActs}>
								<Button
									className={styles.dimAction}
									density="compact"
									hierarchy="tertiary"
									onClick={() => sheet.open(ADD_SHEET)}
									{...{ "data-projects-skills-add": "" }}
								>
									{t("skillsAdd")}
								</Button>
							</div>
						)}
					</div>
					<Text className={styles.hint}>{t("skillsHelp")}</Text>
					<div className={skillStyles.meta}>
						<Text className={styles.hint}>{t("skillsSettingsHint")}</Text>
						<Text className={styles.hint} {...{ "data-projects-skills-slots": "" }}>
							{t("skillsSlots", readFirstUsed, PROJECT_SKILLS_READ_FIRST_MAX)}
						</Text>
					</div>
					{write === undefined ? (
						<div data-projects-readonly="">
							<Text className={styles.hint}>{t("readOnlySkills")}</Text>
						</div>
					) : null}
					{ordered.length === 0 ? (
						<div className={styles.emptyBlock} data-projects-skills-empty="none">
							<Text className={styles.hint}>{t("skillsEmpty")}</Text>
						</div>
					) : (
						<>
							<div className={styles.filters}>
								<div className={styles.searchField}>
									<SearchField
										autoFocus={false}
										onChange={setQuery}
										placeholder={t("skillsSearch")}
										value={query}
									/>
								</div>
							</div>
							<div className={styles.segmentedTabs} data-projects-skills-tabs="">
								<div className={styles.segmented}>
									{FILTERS.map(([value, key]) => (
										<button
											aria-pressed={filter === value}
											className={styles.filterButton}
											data-projects-skills-filter={value}
											key={value}
											onClick={() => setFilter(value)}
											type="button"
										>
											{t(key)} · {counts[value]}
										</button>
									))}
								</div>
							</div>
							{shown.length === 0 ? (
								<div className={styles.emptyBlock} data-projects-skills-empty={searching ? "match" : filter}>
									<Text className={styles.hint}>
										{searching
											? t("skillsNoMatch")
											: filter === "suggested"
												? t("skillsNoSuggested")
												: t("skillsNoReadFirst")}
									</Text>
									<Button
										className={styles.dimAction}
										density="compact"
										hierarchy="tertiary"
										onClick={() => {
											if (searching) setQuery("");
											else setFilter("all");
										}}
										{...{ "data-projects-skills-clear": "" }}
									>
										{searching ? t("skillsClearSearch") : t("skillsShowAll")}
									</Button>
								</div>
							) : (
								<ul className={styles.items}>
									{shown.map((skill) => (
										<SkillRow key={skill.name} skill={skill} write={write} />
									))}
								</ul>
							)}
						</>
					)}
					{write !== undefined && sheet.isOpen(ADD_SHEET) ? (
						<AddSkillDialog
							onAdd={(name, delivery, ctx) => write(name, delivery, ctx)}
							onClose={sheet.close}
							readFirstUsed={readFirstUsed}
						/>
					) : null}
				</section>
			)}
		</div>
	);
}

/** One curated skill: its exact name, which mode it is in, and for editors the mode dropdown and Remove from project. */
function SkillRow({ skill, write }: { readonly skill: ProjectSkill; readonly write: SkillWriter | undefined }) {
	const { t } = useMessages(messages);
	const action = useAction();
	const trigger = useRef<HTMLButtonElement>(null);
	const modeLabel = skill.delivery === "worker-start" ? t("skillModeReadFirst") : t("skillModeSuggest");
	const apply = async (delivery: SkillDelivery | null) => {
		if (write === undefined) return;
		const result = await action.run((ctx) => write(skill.name, delivery, ctx));
		if (result.kind === "failed") trigger.current?.focus();
	};
	return (
		<li
			className={[styles.item, skillStyles.row].join(" ")}
			data-projects-skill-row=""
			data-projects-skill-delivery={skill.delivery}
			data-projects-skill-name={skill.name}
		>
			<div className={styles.itemBody}>
				<span className={skillStyles.name}>{skill.name}</span>
				<span className={skillStyles.exact}>{t("skillExactName")}</span>
				{skill.delivery === "worker-start" ? (
					<span className={skillStyles.note}>{t("skillReadFirstHint")}</span>
				) : null}
			</div>
			<span className={styles.itemActions}>
				{write === undefined ? (
					<span className={skillStyles.mode} data-projects-skill-mode={skill.delivery}>
						{modeLabel}
					</span>
				) : (
					<Menu.Root>
						<Menu.Trigger
							render={
								<Button
									aria-label={t("skillModeLabel", skill.name, modeLabel)}
									className={skillStyles.modeButton}
									data-projects-skill-mode={skill.delivery}
									data-projects-skill-mode-trigger=""
									density="compact"
									disabled={action.pending}
									hierarchy="tertiary"
									iconEnd={<KeyboardArrowDownIcon />}
									ref={trigger}
								/>
							}
						>
							{modeLabel}
						</Menu.Trigger>
						<Menu.Portal>
							<Menu.Positioner align="end" sideOffset={4}>
								<Menu.Popup>
									<Menu.Item
										closeOnClick
										data-projects-skill-option="suggested"
										disabled={action.pending}
										onClick={() => void apply("suggested")}
									>
										{t("skillModeSuggest")}
									</Menu.Item>
									<Menu.Item
										closeOnClick
										data-projects-skill-option="worker-start"
										disabled={action.pending}
										onClick={() => void apply("worker-start")}
									>
										{t("skillModeReadFirst")}
									</Menu.Item>
									<Menu.Item
										closeOnClick
										data-projects-skill-option="remove"
										disabled={action.pending}
										onClick={() => void apply(null)}
									>
										{t("skillModeRemove")}
									</Menu.Item>
								</Menu.Popup>
							</Menu.Positioner>
						</Menu.Portal>
					</Menu.Root>
				)}
			</span>
			<ErrorLine text={action.error} />
		</li>
	);
}

/** Add by name: an exact skill name and its mode (Suggest by default); a refusal stays in the form with the draft. */
function AddSkillDialog({
	onAdd,
	onClose,
	readFirstUsed,
}: {
	readonly onAdd: (name: string, delivery: SkillDelivery, ctx: Context) => Promise<unknown>;
	readonly onClose: () => void;
	readonly readFirstUsed: number;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [name, setName] = useState("");
	const [delivery, setDelivery] = useState<SkillDelivery>("suggested");
	const [problem, setProblem] = useState<string>();
	const field = useRef<HTMLInputElement>(null);
	const submit = async () => {
		if (action.pending) return;
		const trimmed = name.trim();
		if (trimmed === "") {
			setProblem(t("skillNameRequired"));
			field.current?.focus();
			return;
		}
		const why = skillNameProblem(trimmed);
		if (why !== undefined) {
			setProblem(why);
			field.current?.focus();
			return;
		}
		setProblem(undefined);
		const result = await action.run((ctx) => onAdd(trimmed, delivery, ctx));
		if (result.kind === "done") {
			setName("");
			setDelivery("suggested");
			onClose();
		} else {
			field.current?.focus();
		}
	};
	return (
		<SheetFrame onClose={onClose} title={t("skillAddTitle")}>
			<form
				className={styles.form}
				onSubmit={(event) => {
					event.preventDefault();
					void submit();
				}}
				{...{ "data-projects-skill-form": "" }}
			>
				<div className={styles.formField}>
					<span className={styles.formLabel}>{t("skillName")}</span>
					<Input
						aria-label={t("skillName")}
						autoFocus
						maxLength={SKILL_NAME_MAX}
						onChange={(event) => {
							setName(event.currentTarget.value);
							setProblem(undefined);
						}}
						placeholder={t("skillNamePlaceholder")}
						ref={field}
						value={name}
						{...{ "data-projects-skill-input": "" }}
					/>
					<Text className={styles.hint}>{t("skillNameHint")}</Text>
					<Text className={styles.hint}>{t("skillDuplicateHint")}</Text>
				</div>
				<div className={styles.formField}>
					<span className={styles.formLabel}>{t("skillMode")}</span>
					<select
						aria-label={t("skillMode")}
						className={styles.select}
						onChange={(event) => setDelivery(event.currentTarget.value as SkillDelivery)}
						value={delivery}
						{...{ "data-projects-skill-delivery-input": "" }}
					>
						<option value="suggested">{t("skillModeSuggest")}</option>
						<option value="worker-start">{t("skillModeReadFirst")}</option>
					</select>
					<Text className={styles.hint}>{t("skillReadFirstHint")}</Text>
					{readFirstUsed >= PROJECT_SKILLS_READ_FIRST_MAX ? (
						<Text className={styles.hint}>{t("skillSlotsFull")}</Text>
					) : null}
				</div>
				<ErrorLine text={problem ?? action.error} />
				<div className={styles.formActions}>
					<Button
						density="compact"
						disabled={action.pending}
						iconStart={<CheckIcon />}
						pending={action.pending}
						type="submit"
						{...{ "data-projects-skill-save": "" }}
					>
						{t("save")}
					</Button>
					<Button
						density="compact"
						hierarchy="tertiary"
						iconStart={<CloseSmallIcon />}
						onClick={onClose}
						{...{ "data-projects-skill-cancel": "" }}
					>
						{t("cancel")}
					</Button>
				</div>
			</form>
		</SheetFrame>
	);
}
