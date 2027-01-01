import { Button, IconButton, Input, TextArea } from "@earendil-works/elanor-react";
import { type Context, invalid, type Reference } from "@earendil-works/pi-roam/v1";
import { AddIcon, CloseSmallIcon, ErrorLine, SheetFrame, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import { PULL_PATTERN } from "../../contract.ts";
import { messages } from "../../messages.ts";
import type { PulseCardList, PulseCards } from "../pulse/cards-contract.ts";
import { PULSE_GATES_MAX, type PulseCondition, type PulseGoal } from "../pulse/evaluate.ts";
import styles from "./pulse.module.css";
import {
	newScheduleFields,
	PulseScheduleFields,
	scheduleFieldsComplete,
	scheduleFromRule,
	scheduleInput,
} from "./pulse-schedule-fields.tsx";

type Card = PulseCardList["cards"][number];
type Save = Parameters<Reference<typeof PulseCards>["save"]>[0];
type GateKind = "review" | "completion";
type Gate = PulseGoal[GateKind][number] & { readonly id: string; readonly kind: GateKind };
export type PulseEditorStart = { readonly kind: "new" } | { readonly kind: "edit" | "duplicate"; readonly card: Card };
const PREDICATES = {
	failed: "pulsePullFailed",
	open: "pulsePullOpen",
	draft: "pulsePullDraft",
	merged: "pulsePullMerged",
	closed: "pulsePullClosed",
} as const;
const pullPattern = new RegExp(`^(?:${PULL_PATTERN})(?![\\s\\S])`);
const firstCondition = { kind: "pull-checks-failed", url: "" } as const;

export function PulseEditor({
	initial,
	save,
	onClose,
}: {
	readonly initial: PulseEditorStart;
	readonly save: (value: Save, context: Context) => Promise<boolean>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const id = useId();
	const card = initial.kind === "new" ? undefined : initial.card;
	const [name, setName] = useState(
		initial.kind === "duplicate" ? t("pulseDuplicateName", initial.card.name).slice(0, 100) : (card?.name ?? ""),
	);
	const [goal, setGoal] = useState(card?.goal.instruction ?? "");
	const [condition, setCondition] = useState<PulseCondition>(card?.goal.condition ?? firstCondition);
	const [handoff, setHandoff] = useState(initial.kind === "edit" && initial.card.handoff);
	const [schedule, setSchedule] = useState(() =>
		card === undefined ? newScheduleFields() : scheduleFromRule(card.rule),
	);
	const [gates, setGates] = useState<readonly Gate[]>(() =>
		(["review", "completion"] as const).flatMap(
			(kind) => card?.goal[kind].map((gate) => ({ ...gate, id: crypto.randomUUID(), kind })) ?? [],
		),
	);
	const normalized = ({ instruction, condition }: Pick<Gate, "instruction" | "condition">) => ({
		instruction: instruction.trim(),
		condition: { ...condition, url: condition.url.trim() },
	});
	const goalSpec = normalized({ instruction: goal, condition });
	const ready =
		name.trim() !== "" &&
		goalSpec.instruction !== "" &&
		pullPattern.test(goalSpec.condition.url) &&
		scheduleFieldsComplete(schedule) &&
		gates.every((gate) => gate.instruction.trim() !== "" && pullPattern.test(gate.condition.url.trim()));
	const submit = async () => {
		if (!ready) return;
		const fields = {
			name: name.trim(),
			goal: {
				...goalSpec,
				review: gates.filter(({ kind }) => kind === "review").map(normalized),
				completion: gates.filter(({ kind }) => kind === "completion").map(normalized),
			},
			schedule: scheduleInput(schedule),
			handoff,
		};
		const result = await action.run(async (ctx) => {
			if (
				!(await save(
					initial.kind === "edit"
						? { kind: "edit", card: initial.card.card, expectedRevision: initial.card.revision, ...fields }
						: { kind: "create", ...fields },
					ctx,
				))
			)
				throw invalid("args", t("pulseChanged"));
		});
		if (result.kind === "done") onClose();
	};
	return (
		<SheetFrame
			title={t(initial.kind === "edit" ? "pulseEdit" : initial.kind === "duplicate" ? "pulseDuplicate" : "pulseNew")}
			onClose={onClose}
		>
			<form
				className={styles.editor}
				data-pulse-editor=""
				onSubmit={(event) => {
					event.preventDefault();
					void submit();
				}}
			>
				<label className={styles.field} htmlFor={`${id}-name`}>
					{t("name")}
					<Input
						id={`${id}-name`}
						autoFocus
						maxLength={100}
						onChange={(event) => setName(event.currentTarget.value)}
						value={name}
					/>
				</label>
				<label className={styles.field} htmlFor={`${id}-goal`}>
					{t("pulseGoal")}
					<TextArea
						id={`${id}-goal`}
						maxLength={1500}
						onChange={(event) => setGoal(event.currentTarget.value)}
						rows={2}
						value={goal}
					/>
				</label>
				<div data-pulse-goal-condition="">
					<ConditionFields condition={condition} onChange={setCondition} />
				</div>
				<PulseScheduleFields value={schedule} update={(patch) => setSchedule((old) => ({ ...old, ...patch }))} />
				<label className={styles.checkbox}>
					<input type="checkbox" checked={handoff} onChange={(event) => setHandoff(event.currentTarget.checked)} />
					{t("pulseHandoff")}
				</label>
				{gates.map((gate) => {
					const label = t(gate.kind === "review" ? "pulseReviewGate" : "pulseCompletionGate");
					const update = (patch: Partial<Gate>) =>
						setGates((old) => old.map((one) => (one.id === gate.id ? { ...one, ...patch } : one)));
					return (
						<div className={styles.gate} data-pulse-gate={gate.kind} key={gate.id}>
							<div className={styles.field}>
								<label className={styles.field} htmlFor={`gate-${gate.id}`}>
									{label}
									<TextArea
										id={`gate-${gate.id}`}
										rows={2}
										maxLength={400}
										value={gate.instruction}
										onChange={(event) => update({ instruction: event.currentTarget.value })}
									/>
								</label>
								<ConditionFields condition={gate.condition} onChange={(condition) => update({ condition })} />
							</div>
							<IconButton
								aria-label={t("pulseRemoveGate", label)}
								type="button"
								density="compact"
								hierarchy="tertiary"
								onClick={() => setGates((old) => old.filter(({ id }) => id !== gate.id))}
							>
								<CloseSmallIcon />
							</IconButton>
						</div>
					);
				})}
				<div className={styles.controlRow}>
					{(["review", "completion"] as const).map((kind) => (
						<Button
							key={kind}
							data-pulse-add-gate={kind}
							type="button"
							density="compact"
							hierarchy="tertiary"
							iconStart={<AddIcon />}
							disabled={gates.filter((gate) => gate.kind === kind).length >= PULSE_GATES_MAX}
							onClick={() =>
								setGates((old) => [
									...old,
									{ id: crypto.randomUUID(), kind, instruction: "", condition: firstCondition },
								])
							}
						>
							{t(kind === "review" ? "pulseAddReviewGate" : "pulseAddCompletionGate")}
						</Button>
					))}
				</div>
				{action.error ? <ErrorLine text={action.error} /> : null}
				<div className={styles.actions}>
					<Button density="compact" disabled={!ready || action.pending} type="submit">
						{t("save")}
					</Button>
					<Button data-pulse-cancel="" density="compact" hierarchy="tertiary" onClick={onClose} type="button">
						{t("cancel")}
					</Button>
				</div>
			</form>
		</SheetFrame>
	);
}

function ConditionFields({
	condition,
	onChange,
}: {
	readonly condition: PulseCondition;
	readonly onChange: (condition: PulseCondition) => void;
}) {
	const { t } = useMessages(messages);
	const id = useId();
	return (
		<div className={styles.controlRow}>
			<label className={styles.field} htmlFor={`${id}-pull`}>
				{t("pulsePull")}
				<Input
					id={`${id}-pull`}
					maxLength={300}
					value={condition.url}
					onChange={(event) => onChange({ ...condition, url: event.currentTarget.value })}
				/>
			</label>
			<label className={styles.field} htmlFor={`${id}-condition`}>
				{t("pulseCondition")}
				<select
					className={styles.dateInput}
					id={`${id}-condition`}
					value={condition.kind === "pull-state" ? condition.state : "failed"}
					onChange={(event) => {
						const selected = event.currentTarget.value;
						if (selected === "failed") onChange({ kind: "pull-checks-failed", url: condition.url });
						else if (
							selected === "open" ||
							selected === "draft" ||
							selected === "merged" ||
							selected === "closed"
						)
							onChange({ kind: "pull-state", state: selected, url: condition.url });
					}}
				>
					{Object.entries(PREDICATES).map(([value, label]) => (
						<option value={value} key={value}>
							{t(label)}
						</option>
					))}
				</select>
			</label>
		</div>
	);
}
