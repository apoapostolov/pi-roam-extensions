// The target card: pick a machine, a folder (Folders' FolderPicker inline), a branch (with suggestions) and/or a
// handoff session from the sessions in the project. The answer text names the chosen target; v1 sends no handoff.

import { Button, Input } from "@earendil-works/elanor-react";
import { idOf, PI_WORKSPACE, RolePlaces } from "@earendil-works/pi-roam/v1";
import { Machine, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { ErrorLine, useHeld, useMessages, useThings } from "@earendil-works/pi-roam/v1/web";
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
	const [branch, setBranch] = useState(input.branches[0] ?? "");
	const [sessionId, setSessionId] = useState("");
	const [sessionName, setSessionName] = useState("");
	const [sessionQuery, setSessionQuery] = useState("");
	const [pickingFolder, setPickingFolder] = useState(false);
	const [error, setError] = useState("");

	const devices = useThings(workspace, { kind: ThisDevice });
	const deviceId =
		devices.kind === "ready" && devices.rows.length > 0
			? (idOf(Machine, devices.rows.at(-1)!) as string | undefined)
			: undefined;
	const machineRows: { machine: string; name: string; status: string; access: string }[] = (
		machines.kind === "ready" ? machines.rows : []
	).map((row) => ({ machine: row.machine, name: row.name, status: row.status, access: row.access }));
	if (deviceId !== undefined && !machineRows.some((row) => row.machine === deviceId)) {
		machineRows.push({ machine: deviceId, name: t("targetThisDevice"), status: "ready", access: "use" });
	}
	useEffect(() => {
		if (machineId !== undefined || machineRows.length === 0) return;
		if (input.parts.includes("machine") || input.parts.includes("folder")) {
			const first = machineRows[0];
			if (first !== undefined) setMachineId(first.machine);
		}
	}, [machineId, machineRows, input.parts]);

	const sessionRows = useMemo(() => {
		const all = places.kind === "ready" ? places.held.data.list.rows : [];
		const options = all
			.filter((row) => row.name !== "")
			.map((row) => ({ id: row.workspace, name: row.name, current: row.workspace === workspace }));
		// The current session is always selectable, even when the project has no other sessions.
		if (!options.some((row) => row.current)) {
			options.unshift({ id: workspace, name: t("targetSessionCurrent"), current: true });
		}
		const query = sessionQuery.trim().toLowerCase();
		return options.filter((row) => query === "" || row.name.toLowerCase().includes(query)).slice(0, 20);
	}, [places, sessionQuery, workspace, t]);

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
	const sessionSelected = input.parts.includes("session") && choice.session !== undefined;
	const hasFolderTargetParts = (["machine", "folder", "branch"] as const).some((part) => input.parts.includes(part));
	const missing: string[] = [];
	if (!sessionSelected) {
		if (input.parts.includes("machine") && choice.machine === undefined) missing.push(t("targetMachine"));
		if (input.parts.includes("folder") && choice.folder === undefined) missing.push(t("targetFolder"));
		if (input.parts.includes("branch") && choice.branch === undefined) missing.push(t("targetBranch"));
		if (!hasFolderTargetParts && input.parts.includes("session") && choice.session === undefined) {
			missing.push(t("targetSession"));
		}
	}
	const disabled = !canAnswer || pending;
	const submit = () => {
		if (disabled) return;
		if (!complete) {
			setError(t("targetStillNeeded", missing.join(", ")));
			return;
		}
		setError("");
		void Promise.resolve(answer({ text: targetAnswerText(input, choice) })).catch(() => setError(t("targetFailed")));
	};

	return (
		<fieldset className={styles.root} data-target-form="" aria-label={input.title}>
			<legend className={styles.legend}>{input.title !== "" ? input.title : t("targetDefaultTitle")}</legend>
			{input.body === "" ? null : <p className={styles.hint}>{input.body}</p>}
			{!sessionSelected && (input.parts.includes("machine") || input.parts.includes("folder")) ? (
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
			{!sessionSelected && input.parts.includes("folder") ? (
				<div className={styles.targetSection} data-target-folder="">
					<p className={styles.sectionLabel}>{t("targetFolder")}</p>
					{folder === "" ? (
						<p className={styles.hint}>{t("targetFolderNone")}</p>
					) : (
						<code className={styles.targetValue} data-target-folder-value="">
							{folder}
						</code>
					)}
					<Input
						aria-label={t("targetFolder")}
						data-target-folder-input=""
						disabled={disabled}
						onValueChange={setFolder}
						placeholder={t("targetFolderPlaceholder")}
						spellCheck={false}
						value={folder}
					/>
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
			{!sessionSelected && input.parts.includes("branch") ? (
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
					{places.kind === "loading" ? <p className={styles.hint}>{t("targetSessionLoading")}</p> : null}
					{sessionRows.length === 0 ? (
						<p className={styles.hint}>{t("targetSessionNone")}</p>
					) : (
						<fieldset className={styles.optionList} aria-label={t("targetSession")}>
							{sessionRows.map((row) => (
								<OptionRow
									key={row.id}
									multiple={false}
									selected={sessionId === row.id}
									disabled={disabled}
									label={row.name}
									meta={row.current ? t("targetSessionCurrent") : row.id}
									attrs={{ "data-target-session-option": row.id }}
									onSelect={() => {
										setSessionId(row.id);
										setSessionName(row.name);
										setFolder("");
										setBranch("");
										setPickingFolder(false);
										setError("");
									}}
								/>
							))}
						</fieldset>
					)}
					{sessionSelected ? (
						<div className={styles.actionButtons}>
							<Button
								data-target-session-clear=""
								disabled={disabled}
								hierarchy="tertiary"
								onClick={() => {
									setSessionId("");
									setSessionName("");
									setBranch(input.branches[0] ?? "");
									setError("");
								}}
								type="button"
							>
								{t("targetUseFolder")}
							</Button>
						</div>
					) : null}
				</div>
			) : null}
			{missing.length > 0 ? (
				<p className={styles.hint} data-target-missing="">
					{t("targetStillNeeded", missing.join(", "))}
				</p>
			) : null}
			{failed || error !== "" ? <ErrorLine text={error !== "" ? error : t("targetFailed")} /> : null}
			<div className={styles.actions}>
				<p className={styles.artifactSummary}>
					{selectedMachine === undefined ? "" : `${selectedMachine.name}${folder === "" ? "" : ` · ${folder}`}`}
				</p>
				<div className={styles.actionButtons}>
					<Button data-target-submit="" disabled={disabled} onClick={submit} pending={pending} type="button">
						{t("targetSubmit")}
					</Button>
				</div>
			</div>
		</fieldset>
	);
}
