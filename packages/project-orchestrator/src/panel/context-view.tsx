// The project's context: its instructions (a readable card with a modal editor), durable knowledge and the legacy
// shared memory kept for compatibility.

import { Button, Text, TextArea } from "@earendil-works/elanor-react";
import type { Context, SessionId } from "@earendil-works/pi-roam/v1";
import {
	CheckIcon,
	ChevronRightIcon,
	CloseSmallIcon,
	EditIcon,
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	SheetFrame,
	useAction,
	useMessages,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import {
	EMPTY_INSTRUCTIONS,
	GOAL_MAX,
	INSTRUCTION_FIELDS,
	INSTRUCTION_LABELS,
	type InstructionField,
	type Instructions,
	instructionsEmpty,
	MEMORY_MAX,
} from "../../contract.ts";
import { messages } from "../../messages.ts";
import { useProject } from "../shared/project-hold.ts";
import styles from "../shared/projects.module.css";
import { type KnowledgeActions, KnowledgeSection } from "./knowledge-section.tsx";
import { NotProject } from "./not-project.tsx";

const READ = ["goal", "instructions", "knowledge", "memory"] as const;

/** The message hinting what goes in each instruction field. */
const INSTRUCTION_HINTS = {
	mainGoal: "instructionMainGoalHint",
	constraints: "instructionConstraintsHint",
	reviewGates: "instructionReviewGatesHint",
	completionGates: "instructionCompletionGatesHint",
} as const satisfies Record<InstructionField, string>;

/** The modal sheet's id. */
const INSTRUCTIONS_SHEET = "instructions";

/** How long after the last key a text saves. */
const SAVE_AFTER_MS = 800;

export function ContextView({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const project = useProject(session, READ);
	const held = project.kind === "ready" ? project.held : undefined;
	const edit = held?.can.edit;
	const knowledge = held?.data.knowledge ?? [];
	const instructions = shownInstructions(held?.data.instructions, held?.data.goal ?? "");
	const knowledgeActions: KnowledgeActions | undefined =
		edit === undefined
			? undefined
			: {
					add: (args, ctx) => edit.addKnowledge(args, ctx),
					correct: (args, ctx) => edit.correctKnowledge(args, ctx),
					archive: (args, ctx) => edit.archiveKnowledge(args, ctx),
					restore: (args, ctx) => edit.restoreKnowledge(args, ctx),
					alwaysInclude: (args, ctx) => edit.setKnowledgeAlwaysInclude(args, ctx),
				};

	return (
		<div className={styles.context}>
			{project.kind === "none" ? <NotProject session={session} /> : null}
			{project.kind === "failed" ? <ErrorLine text={project.error} /> : null}
			{project.kind === "unavailable" ? <ErrorLine text={project.why ?? t("unavailableContext")} /> : null}
			{project.kind === "loading" || (project.kind === "ready" && held === undefined) ? (
				<div data-projects-loading="">
					<Text className={styles.hint}>{t("loading")}</Text>
				</div>
			) : null}
			{held === undefined ? null : (
				<>
					{edit === undefined ? (
						<div data-projects-readonly="">
							<Text className={styles.hint}>{t("readOnlyContext")}</Text>
						</div>
					) : null}
					<InstructionsSection
						instructions={instructions}
						save={
							edit === undefined ? undefined : (next, ctx) => edit.setInstructions({ instructions: next }, ctx)
						}
					/>
					<KnowledgeSection actions={knowledgeActions} entries={knowledge} />
					<LegacyMemory
						save={edit === undefined ? undefined : (memory, was, ctx) => edit.setMemory({ memory, was }, ctx)}
						value={held.data.memory}
					/>
				</>
			)}
		</div>
	);
}

/** The instructions a project shows: its structured ones, else its legacy goal as a main goal. */
function shownInstructions(instructions: Instructions | undefined, goal: string): Instructions {
	const stored = asInstructions(instructions);
	if (!instructionsEmpty(stored)) return stored;
	const legacy = goal.trim();
	return legacy === "" ? EMPTY_INSTRUCTIONS : { ...EMPTY_INSTRUCTIONS, mainGoal: legacy };
}

/** Stored instructions with any missing field as empty, so an older stored shape still renders. */
function asInstructions(value: Instructions | undefined): Instructions {
	return {
		mainGoal: value?.mainGoal ?? "",
		constraints: value?.constraints ?? "",
		reviewGates: value?.reviewGates ?? "",
		completionGates: value?.completionGates ?? "",
	};
}

/** The project's instructions: explanatory copy, an empty state with Add instructions for editors, a readable card
 * when set with an Edit action that reopens the modal prefilled. */
function InstructionsSection({
	instructions,
	save,
}: {
	readonly instructions: Instructions;
	readonly save: ((instructions: Instructions, ctx: Context) => Promise<unknown>) | undefined;
}) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const empty = instructionsEmpty(instructions);
	return (
		<section aria-label={t("instructions")} className={styles.field} data-projects-instructions="">
			<div className={styles.sectionHead}>
				<h3 className={styles.fieldTitle}>{t("instructions")}</h3>
				{empty || save === undefined ? null : (
					<div className={styles.sectionActs}>
						<Button
							className={styles.dimAction}
							data-projects-edit-instructions=""
							density="compact"
							hierarchy="tertiary"
							iconStart={<EditIcon />}
							onClick={() => sheet.open(INSTRUCTIONS_SHEET)}
						>
							{t("edit")}
						</Button>
					</div>
				)}
			</div>
			<Text className={styles.hint}>{t("instructionsHelp")}</Text>
			{empty && save === undefined ? (
				<div className={styles.emptyBlock} data-projects-instructions-empty="viewer">
					<Text className={styles.hint}>{t("notSet")}</Text>
				</div>
			) : empty ? (
				<div className={styles.emptyBlock} data-projects-instructions-empty="editor">
					<Text className={styles.hint}>{t("notSet")}</Text>
					<Button
						className={styles.dimAction}
						data-projects-add-instructions=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => sheet.open(INSTRUCTIONS_SHEET)}
					>
						{t("addInstructions")}
					</Button>
				</div>
			) : (
				<InstructionsCard instructions={instructions} />
			)}
			{save !== undefined && sheet.isOpen(INSTRUCTIONS_SHEET) ? (
				<InstructionsDialog instructions={instructions} onClose={sheet.close} onSave={save} />
			) : null}
		</section>
	);
}

/** The set instructions as a readable card: each non-empty field under its label, in a fixed order. */
function InstructionsCard({ instructions }: { readonly instructions: Instructions }) {
	const { t } = useMessages(messages);
	const set = INSTRUCTION_FIELDS.filter((field) => instructions[field].trim() !== "");
	return (
		<dl className={styles.instructionCard} data-projects-instructions-card="">
			{set.map((field) => (
				<div className={styles.instructionRow} data-projects-instruction={field} key={field}>
					<dt className={styles.instructionLabel}>{t(INSTRUCTION_LABELS[field])}</dt>
					<dd className={styles.instructionValue}>{instructions[field].trim()}</dd>
				</div>
			))}
		</dl>
	);
}

/** The modal editor for the project's structured instructions: four multiline fields, Save and Cancel. */
function InstructionsDialog({
	instructions,
	onSave,
	onClose,
}: {
	readonly instructions: Instructions;
	readonly onSave: (instructions: Instructions, ctx: Context) => Promise<unknown>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [values, setValues] = useState<Instructions>(() => asInstructions(instructions));
	const save = async () => {
		if (action.pending) return;
		const result = await action.run((ctx) => onSave(values, ctx));
		if (result.kind === "done") onClose();
	};
	const field = (name: InstructionField): ReactNode => (
		<div className={styles.formField} key={name}>
			<span className={styles.formLabel}>{t(INSTRUCTION_LABELS[name])}</span>
			<TextArea
				aria-label={t(INSTRUCTION_LABELS[name])}
				autoFocus={name === "mainGoal"}
				data-projects-instruction-input={name}
				maxLength={GOAL_MAX}
				onChange={(event) => {
					const value = event.currentTarget.value;
					setValues((now) => ({ ...now, [name]: value }));
				}}
				placeholder={t(INSTRUCTION_HINTS[name])}
				rows={3}
				value={values[name]}
			/>
			<Text className={styles.hint}>{t(INSTRUCTION_HINTS[name])}</Text>
		</div>
	);
	return (
		<SheetFrame onClose={onClose} title={t("instructions")}>
			<form
				className={styles.form}
				data-projects-instructions-form=""
				onSubmit={(event) => {
					event.preventDefault();
					void save();
				}}
			>
				{INSTRUCTION_FIELDS.map(field)}
				<ErrorLine text={action.error} />
				<div className={styles.formActions}>
					<Button
						data-projects-instructions-save=""
						density="compact"
						disabled={action.pending}
						iconStart={<CheckIcon />}
						pending={action.pending}
						type="submit"
					>
						{t("save")}
					</Button>
					<Button
						data-projects-instructions-cancel=""
						density="compact"
						hierarchy="tertiary"
						iconStart={<CloseSmallIcon />}
						onClick={onClose}
					>
						{t("cancel")}
					</Button>
				</div>
			</form>
		</SheetFrame>
	);
}

/** The legacy shared memory, collapsed until opened, and editable by editors even when empty. */
function LegacyMemory({
	value,
	save,
}: {
	readonly value: string;
	readonly save: ((text: string, was: string, ctx: Context) => Promise<unknown>) | undefined;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	return (
		<section aria-label={t("memory")} className={styles.field} data-projects-legacy="">
			<button
				aria-expanded={open}
				className={styles.disclosure}
				data-projects-legacy-toggle=""
				onClick={() => setOpen(!open)}
				type="button"
			>
				{open ? <ExpandMoreIcon /> : <ChevronRightIcon />}
				<span className={styles.disclosureTitle}>{t("memory")}</span>
			</button>
			{open ? (
				<>
					<Text className={styles.hint}>{t("memoryHint")}</Text>
					<TextEditor
						ariaLabel={t("memory")}
						max={MEMORY_MAX}
						name="memory"
						placeholder=""
						save={save}
						value={value}
					/>
				</>
			) : null}
		</section>
	);
}

/**
 * A text of the project a person edits: saved a moment after they stop typing, or leave the field; what was typed stays
 * until it is. `save` gets the text the edit started from too, as agents may have added to it since.
 */
function TextEditor({
	name,
	ariaLabel,
	placeholder,
	value,
	max,
	save,
	autoFocus = false,
}: {
	readonly name: string;
	readonly ariaLabel: string;
	readonly placeholder: string;
	readonly value: string;
	readonly max: number;
	readonly save: ((text: string, was: string, ctx: Context) => Promise<unknown>) | undefined;
	readonly autoFocus?: boolean;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	// A long text is cut until asked for whole; whether it is cut depends on its text and the panel's width.
	const [whole, setWhole] = useState(false);
	const [cut, setCut] = useState(false);
	const field = useRef<HTMLTextAreaElement>(null);
	const [draft, setDraft] = useState<{ readonly text: string; readonly was: string }>();
	const [saved, setSaved] = useState(false);
	const write = async () => {
		// One write at a time: the next starts from the text this one saves.
		if (save === undefined || draft === undefined || action.pending) return;
		const { text, was } = draft;
		if (text === was) return setDraft(undefined);
		const result = await action.run((ctx) => save(text, was, ctx));
		if (result.kind === "done") {
			setSaved(true);
			setDraft((now) => (now === undefined || now.text === text ? undefined : { text: now.text, was: text }));
		} else {
			setSaved(false);
		}
	};
	const writeNow = useEffectEvent(() => void write());
	const text = draft?.text;
	const { pending } = action;
	// Again once a write is in: what was typed meanwhile is still to save.
	useEffect(() => {
		if (text === undefined || pending) return;
		const timer = setTimeout(writeNow, SAVE_AFTER_MS);
		return () => clearTimeout(timer);
	}, [text, pending]);
	const shown = text ?? value;
	const measure = useEffectEvent(() => {
		if (field.current !== null && !whole) setCut(field.current.scrollHeight > field.current.clientHeight + 1);
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: another text is what asks for a new measure.
	useLayoutEffect(() => measure(), [shown, whole]);
	useEffect(() => {
		if (field.current === null) return;
		const observer = new ResizeObserver(() => measure());
		observer.observe(field.current);
		return () => observer.disconnect();
	}, []);
	const dirty = draft !== undefined && draft.text !== draft.was;
	const status = action.error !== undefined ? "" : pending || dirty ? t("saving") : saved ? t("saved") : "";
	return (
		<>
			<TextArea
				aria-label={ariaLabel}
				autoFocus={autoFocus}
				className={whole ? `${styles.instructions} ${styles.whole}` : styles.instructions}
				data-projects-text={name}
				maxLength={max}
				onBlur={() => void write()}
				onChange={(event) => {
					const typed = event.currentTarget.value;
					setSaved(false);
					setDraft((now) => ({ text: typed, was: now?.was ?? value }));
				}}
				placeholder={placeholder}
				readOnly={save === undefined}
				ref={field}
				rows={2}
				value={shown}
			/>
			{cut || whole || save !== undefined ? (
				<div className={styles.editorFoot}>
					{cut || whole ? (
						<button
							aria-expanded={whole}
							className={styles.quietLink}
							data-projects-whole={name}
							onClick={() => setWhole(!whole)}
							type="button"
						>
							{whole ? <ExpandLessIcon /> : <ExpandMoreIcon />}
							{t(whole ? "less" : "more")}
						</button>
					) : null}
					{save === undefined ? null : (
						<span aria-live="polite" className={styles.saveState} data-projects-save={name}>
							{status}
						</span>
					)}
				</div>
			) : null}
			<ErrorLine text={action.error} />
		</>
	);
}
