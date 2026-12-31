import { Button, Chip, IconButton, Input, SegmentedControl, TextArea } from "@earendil-works/elanor-react";
import { AddIcon, CloseSmallIcon, EditIcon, SheetFrame, useMessages, useSheet } from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import { messages } from "../../messages.ts";
import styles from "./pulse-preview.module.css";

const EDITOR = "project-pulse-preview";
type Gate = { readonly id: string; readonly kind: "review" | "completion"; readonly instruction: string };
type Draft = {
	readonly id: string;
	readonly name: string;
	readonly goal: string;
	readonly when: "cron" | "once";
	readonly cron: string;
	readonly date: string;
	readonly zone: string;
	readonly cadence: "standard" | "smart";
	readonly gates: readonly Gate[];
};

function newDraft(): Draft {
	return {
		id: crypto.randomUUID(),
		name: "",
		goal: "",
		when: "cron",
		cron: "*/5 * * * *",
		date: "",
		zone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
		cadence: "standard",
		gates: [],
	};
}

/** Web-only preview. Drafts never leave this component and no Pulse service is held. */
export function PulsePreview() {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const [drafts, setDrafts] = useState<readonly Draft[]>([]);
	const [opening, setOpening] = useState<Draft>();
	const edit = (value: Draft) => {
		setOpening(value);
		sheet.open(EDITOR);
	};
	return (
		<section aria-label={t("pulse")} className={styles.pane} data-pulse-preview="">
			<div className={styles.toolbar}>
				<Chip.Root density="compact" variant="outline">
					<Chip.Label>{t("pulsePreview")}</Chip.Label>
				</Chip.Root>
				<Button data-pulse-new="" density="compact" iconStart={<AddIcon />} onClick={() => edit(newDraft())}>
					{t("pulseNew")}
				</Button>
			</div>
			<div className={styles.body}>
				<p className={styles.secondary}>{t("pulsePreviewNote")}</p>
				{drafts.length === 0 ? (
					<p className={styles.secondary}>{t("pulseEmpty")}</p>
				) : (
					<ul className={styles.rows}>
						{drafts.map((draft) => (
							<li className={styles.row} data-pulse-draft="" key={draft.id}>
								<div className={styles.rowText}>
									<strong>{draft.name}</strong>
									<span className={styles.secondary}>
										{draft.when === "once" ? draft.date : draft.cron} · {draft.zone} ·{" "}
										{t(draft.cadence === "smart" ? "pulseSmart" : "pulseStandard")}
									</span>
								</div>
								<Chip.Root density="compact" variant="soft">
									<Chip.Label>{t("pulseDraft")}</Chip.Label>
								</Chip.Root>
								<IconButton
									aria-label={t("pulseEdit", draft.name)}
									data-pulse-edit=""
									density="compact"
									hierarchy="tertiary"
									onClick={() => edit(draft)}
								>
									<EditIcon />
								</IconButton>
							</li>
						))}
					</ul>
				)}
				<section className={styles.history}>
					<h3>{t("pulseHistory")}</h3>
					<p className={styles.secondary}>{t("pulseHistoryEmpty")}</p>
				</section>
			</div>
			{opening !== undefined && sheet.isOpen(EDITOR) ? (
				<DraftSheet
					key={opening.id}
					initial={opening}
					existing={drafts.some(({ id }) => id === opening.id)}
					onClose={sheet.close}
					onKeep={(value) => {
						setDrafts((all) =>
							all.some(({ id }) => id === value.id)
								? all.map((one) => (one.id === value.id ? value : one))
								: [...all, value],
						);
						sheet.close();
					}}
				/>
			) : null}
		</section>
	);
}

function DraftSheet({
	initial,
	existing,
	onClose,
	onKeep,
}: {
	readonly initial: Draft;
	readonly existing: boolean;
	readonly onClose: () => void;
	readonly onKeep: (value: Draft) => void;
}) {
	const { t } = useMessages(messages);
	const [value, setValue] = useState(initial);
	const id = useId();
	const update = (patch: Partial<Draft>) => setValue((previous) => ({ ...previous, ...patch }));
	const addGate = (kind: Gate["kind"]) => {
		const gate = { id: crypto.randomUUID(), kind, instruction: "" };
		setValue((previous) => ({ ...previous, gates: [...previous.gates, gate] }));
	};
	const ready =
		value.name.trim() !== "" &&
		value.goal.trim() !== "" &&
		value.zone.trim() !== "" &&
		(value.when === "cron" ? value.cron.trim() !== "" : value.date.trim() !== "");
	return (
		<SheetFrame title={t(existing ? "pulseEditDraft" : "pulseNew")} onClose={onClose}>
			<form
				className={styles.editor}
				data-pulse-editor=""
				onSubmit={(event) => {
					event.preventDefault();
					if (ready)
						onKeep({
							...value,
							name: value.name.trim(),
							goal: value.goal.trim(),
							gates: value.gates.filter(({ instruction }) => instruction.trim() !== ""),
						});
				}}
			>
				<label className={styles.field} htmlFor={`${id}-name`}>
					{t("name")}
					<Input
						id={`${id}-name`}
						aria-label={t("name")}
						autoFocus
						maxLength={100}
						onChange={(event) => update({ name: event.currentTarget.value })}
						value={value.name}
					/>
				</label>
				<label className={styles.field} htmlFor={`${id}-goal`}>
					{t("pulseGoal")}
					<TextArea
						id={`${id}-goal`}
						aria-label={t("pulseGoal")}
						maxLength={1500}
						onChange={(event) => update({ goal: event.currentTarget.value })}
						rows={2}
						value={value.goal}
					/>
				</label>
				<div className={styles.controlRow}>
					<SegmentedControl.Root
						aria-label={t("pulseWhen")}
						density="compact"
						value={[value.when]}
						onValueChange={(next) => {
							if (next[0] === "cron") update({ when: "cron" });
							if (next[0] === "once") update({ when: "once", cadence: "standard" });
						}}
					>
						<SegmentedControl.Item value="cron">{t("pulseCron")}</SegmentedControl.Item>
						<SegmentedControl.Item value="once">{t("pulseOnce")}</SegmentedControl.Item>
					</SegmentedControl.Root>
					{value.when === "cron" ? (
						<SegmentedControl.Root
							aria-label={t("pulseCadence")}
							density="compact"
							value={[value.cadence]}
							onValueChange={(next) => {
								if (next[0] === "standard" || next[0] === "smart") update({ cadence: next[0] });
							}}
						>
							<SegmentedControl.Item value="standard" data-pulse-mode="standard">
								{t("pulseStandard")}
							</SegmentedControl.Item>
							<SegmentedControl.Item value="smart" data-pulse-mode="smart">
								{t("pulseSmart")}
							</SegmentedControl.Item>
						</SegmentedControl.Root>
					) : null}
				</div>
				<div className={styles.controlRow}>
					<label className={styles.field} htmlFor={`${id}-when`}>
						{t(value.when === "once" ? "pulseDate" : "pulseCron")}
						{value.when === "once" ? (
							<Input
								id={`${id}-when`}
								onChange={(event) => update({ date: event.currentTarget.value })}
								placeholder="YYYY-MM-DD HH:MM"
								value={value.date}
							/>
						) : (
							<Input
								id={`${id}-when`}
								onChange={(event) => update({ cron: event.currentTarget.value })}
								value={value.cron}
							/>
						)}
					</label>
					<label className={styles.field} htmlFor={`${id}-zone`}>
						{t("pulseTimeZone")}
						<Input
							id={`${id}-zone`}
							onChange={(event) => update({ zone: event.currentTarget.value })}
							value={value.zone}
						/>
					</label>
				</div>
				{value.gates.map((gate) => {
					const label = t(gate.kind === "review" ? "pulseReviewGate" : "pulseCompletionGate");
					return (
						<div className={styles.gate} data-pulse-gate={gate.kind} key={gate.id}>
							<label className={styles.field} htmlFor={`gate-${gate.id}`}>
								{label}
								<TextArea
									id={`gate-${gate.id}`}
									rows={2}
									maxLength={400}
									value={gate.instruction}
									onChange={(event) => {
										const instruction = event.currentTarget.value;
										setValue((previous) => ({
											...previous,
											gates: previous.gates.map((one) =>
												one.id === gate.id ? { ...one, instruction } : one,
											),
										}));
									}}
								/>
							</label>
							<IconButton
								aria-label={t("pulseRemoveGate", label)}
								type="button"
								density="compact"
								hierarchy="tertiary"
								onClick={() =>
									setValue((previous) => ({
										...previous,
										gates: previous.gates.filter(({ id }) => id !== gate.id),
									}))
								}
							>
								<CloseSmallIcon />
							</IconButton>
						</div>
					);
				})}
				<div className={styles.controlRow}>
					<Button
						data-pulse-add-gate="review"
						type="button"
						density="compact"
						hierarchy="tertiary"
						iconStart={<AddIcon />}
						onClick={() => addGate("review")}
					>
						{t("pulseAddReviewGate")}
					</Button>
					<Button
						data-pulse-add-gate="completion"
						type="button"
						density="compact"
						hierarchy="tertiary"
						iconStart={<AddIcon />}
						onClick={() => addGate("completion")}
					>
						{t("pulseAddCompletionGate")}
					</Button>
				</div>
				<div className={styles.actions}>
					<Button density="compact" disabled={!ready} type="submit">
						{t("pulseKeepDraft")}
					</Button>
					<Button data-pulse-cancel="" density="compact" hierarchy="tertiary" onClick={onClose} type="button">
						{t("cancel")}
					</Button>
				</div>
			</form>
		</SheetFrame>
	);
}
