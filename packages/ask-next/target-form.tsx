// The target card: pick a machine, a folder (Folders' FolderPicker inline), a branch (with suggestions) and/or a
// handoff session from the sessions in the project. The answer text names the chosen target; v1 sends no handoff.

import { Button, Input } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, RolePlaces } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { ErrorLine, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { FolderPicker } from "@earendil-works/pi-roam/v1/web/files";
import { useEffect, useMemo, useState } from "react";
import styles from "./ask-next.module.css";
import type { TargetAnswer, TargetInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { type TargetChoice, targetAnswerText, targetComplete } from "./target.ts";
import { OptionRow } from "./ui.tsx";

type Props = RequestFormProps<TargetInput, TargetAnswer>;

const SESSION_PLACES = {
	under: PI_WORKSPACE,
	kind: SessionWorkspace.name,
	containers: false,
	makes: "",
	activity: true,
};
const SESSION_LIST = ["list"] as const;

export function TargetForm({ workspace, input, status, canAnswer, pending, failed, answer }: Props) {
	const { t } = useMessages(messages);
	const machines = useMachines(workspace);
	const places = useHeld(RolePlaces, input.parts.includes("session") ? SESSION_PLACES : undefined, SESSION_LIST);
	const [machineId, setMachineId] = useState<string>();
	const [folder, setFolder] = useState("");
	const [branch, setBranch] = useState("");
	const [sessionId, setSessionId] = useState("");
	const [sessionName, setSessionName] = useState("");
	const [sessionQuery, setSessionQuery] = useState("");
	const [pickingFolder, setPickingFolder] = useState(false);
	const [error, setError] = useState("");

	const machineRows = machines.kind === "ready" ? machines.rows : [];
	useEffect(() => {
		if (machineId !== undefined || machineRows.length === 0) return;
		if (input.parts.includes("machine") || input.parts.includes("folder")) {
			const first = machineRows[0];
			if (first !== undefined) setMachineId(first.machine);
		}
	}, [machineId, machineRows, input.parts]);

	const sessionRows = useMemo(() => {
		if (places.kind !== "ready") return [];
		const query = sessionQuery.trim().toLowerCase();
		return places.held.data.list.rows
			.filter((row) => row.workspace !== workspace && row.name !== "")
			.filter((row) => query === "" || row.name.toLowerCase().includes(query))
			.slice(0, 20);
	}, [places, sessionQuery, workspace]);

	if (status !== "open") {
		return (
			<div className={styles.root} data-target-form="" data-target-settled="">
				<p className={styles.legend}>{input.title !== "" ? input.title : t("targetDefaultTitle")}</p>
				<p className={styles.hint}>{t("targetSettled")}</p>
			</div>
		);
	}

	const choice: TargetChoice = {
		...(machineId === undefined
			? {}
			: {
					machine: (() => {
						const row = machineRows.find((one) => one.machine === machineId);
						return { id: machineId, name: row?.name ?? machineId };
					})(),
				}),
		...(folder === "" ? {} : { folder }),
		...(branch.trim() === "" ? {} : { branch: branch.trim() }),
		...(sessionId === "" ? {} : { session: { id: sessionId, name: sessionName !== "" ? sessionName : sessionId } }),
	};
	const complete = targetComplete(input, choice);
	const selectedMachine = machineRows.find((row) => row.machine === machineId);
	const disabled = !canAnswer || pending;
	const submit = () => {
		if (disabled || !complete) return;
		setError("");
		void Promise.resolve(answer({ text: targetAnswerText(input, choice) })).catch(() => setError(t("targetFailed")));
	};

	return (
		<fieldset className={styles.root} data-target-form="" aria-label={input.title}>
			<legend className={styles.legend}>{input.title !== "" ? input.title : t("targetDefaultTitle")}</legend>
			{input.body === "" ? null : <p className={styles.hint}>{input.body}</p>}
			{input.parts.includes("machine") || input.parts.includes("folder") ? (
				<div className={styles.targetSection} data-target-machines="">
					<p className={styles.sectionLabel}>{t("targetMachine")}</p>
					{machines.kind === "loading" ? <p className={styles.hint}>{t("targetMachineLoading")}</p> : null}
					{input.parts.includes("machine") ? (
						machines.kind === "ready" && machineRows.length === 0 ? (
							<p className={styles.hint}>{t("targetMachineNone")}</p>
						) : (
							<fieldset className={styles.optionList} aria-label={t("targetMachine")}>
								{machineRows.map((row) => (
									<OptionRow
										key={row.machine}
										multiple={false}
										selected={machineId === row.machine}
										disabled={disabled}
										label={row.name}
										meta={`${row.status} · ${row.access}`}
										attrs={{ "data-target-machine": row.machine }}
										onSelect={() => setMachineId(row.machine)}
									/>
								))}
							</fieldset>
						)
					) : null}
				</div>
			) : null}
			{input.parts.includes("folder") ? (
				<div className={styles.targetSection} data-target-folder="">
					<p className={styles.sectionLabel}>{t("targetFolder")}</p>
					{folder === "" ? (
						<p className={styles.hint}>{t("targetFolderNone")}</p>
					) : (
						<code className={styles.targetValue} data-target-folder-value="">
							{folder}
						</code>
					)}
					<div className={styles.actionButtons}>
						<Button
							disabled={disabled || machineId === undefined}
							data-target-folder-open=""
							hierarchy="secondary"
							onClick={() => setPickingFolder((open) => !open)}
							type="button"
						>
							{pickingFolder ? t("targetFolderChosen") : t("targetFolderChoose")}
						</Button>
					</div>
					{pickingFolder && machineId !== undefined ? (
						<div className={styles.targetPicker} data-target-folder-picker="">
							<FolderPicker
								frame="inline"
								machine={machineId as never}
								workspace={workspace}
								onClose={() => undefined}
								onPick={(path) => {
									setFolder(path);
									setPickingFolder(false);
								}}
							/>
						</div>
					) : null}
				</div>
			) : null}
			{input.parts.includes("branch") ? (
				<div className={styles.targetSection} data-target-branch="">
					<p className={styles.sectionLabel}>{t("targetBranch")}</p>
					{input.branches.length === 0 ? null : (
						<fieldset className={styles.optionList} aria-label={t("targetBranchSuggestions")}>
							{input.branches.map((one) => (
								<OptionRow
									key={one}
									multiple={false}
									selected={branch === one}
									disabled={disabled}
									label={one}
									attrs={{ "data-target-branch-option": one }}
									onSelect={() => setBranch(one)}
								/>
							))}
						</fieldset>
					)}
					<Input
						aria-label={t("targetBranch")}
						data-target-branch-input=""
						disabled={disabled}
						onValueChange={setBranch}
						placeholder={t("targetBranchPlaceholder")}
						spellCheck={false}
						value={branch}
					/>
				</div>
			) : null}
			{input.parts.includes("session") ? (
				<div className={styles.targetSection} data-target-session="">
					<p className={styles.sectionLabel}>{t("targetSession")}</p>
					<Input
						aria-label={t("targetSessionSearch")}
						data-target-session-search=""
						disabled={disabled}
						onValueChange={setSessionQuery}
						placeholder={t("targetSessionSearch")}
						spellCheck={false}
						value={sessionQuery}
					/>
					{places.kind === "loading" ? (
						<p className={styles.hint}>{t("targetSessionLoading")}</p>
					) : sessionRows.length === 0 ? (
						<p className={styles.hint}>{t("targetSessionNone")}</p>
					) : (
						<fieldset className={styles.optionList} aria-label={t("targetSession")}>
							{sessionRows.map((row) => (
								<OptionRow
									key={row.workspace}
									multiple={false}
									selected={sessionId === row.workspace}
									disabled={disabled}
									label={row.name}
									meta={row.workspace}
									attrs={{ "data-target-session-option": row.workspace }}
									onSelect={() => {
										setSessionId(row.workspace);
										setSessionName(row.name);
									}}
								/>
							))}
						</fieldset>
					)}
				</div>
			) : null}
			{failed || error !== "" ? <ErrorLine text={error !== "" ? error : t("targetFailed")} /> : null}
			<div className={styles.actions}>
				<p className={styles.artifactSummary}>
					{selectedMachine === undefined ? "" : `${selectedMachine.name}${folder === "" ? "" : ` · ${folder}`}`}
				</p>
				<div className={styles.actionButtons}>
					<Button
						data-target-submit=""
						disabled={disabled || !complete}
						onClick={submit}
						pending={pending}
						type="button"
					>
						{t("targetSubmit")}
					</Button>
				</div>
			</div>
		</fieldset>
	);
}
