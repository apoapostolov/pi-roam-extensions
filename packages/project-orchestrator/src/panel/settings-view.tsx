// The project's settings: whether threads follow up on their pull requests, whether a classifier picks a thread's
// role on spawn, the model roles a thread is given on spawn (its own list, or Pi's defaults a project follows), the
// unavailable-default policy, and the concurrency limits. The roles editor itself is shared with Pi's page.

import { Button, Heading, Input, Stack, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useEffect, useState } from "react";
import type { ModelRole } from "../../contract.ts";
import { messages } from "../../messages.ts";
import { useProject } from "../shared/project-hold.ts";
import styles from "../shared/projects.module.css";
import { roleLine, suggestedRoles, usesAutomaticRoles } from "../shared/roles.ts";
import { NotProject } from "./not-project.tsx";
import { RolesEditor } from "./roles-editor.tsx";
import { Tick } from "./tick.tsx";

const READ = [
	"reacts",
	"classifierRouting",
	"unavailableDefault",
	"roles",
	"rolesSource",
	"effectiveRoles",
	"piRolesState",
	"maxThreads",
	"maxExecuting",
	"admissions",
] as const;

export function SettingsView({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const project = useProject(session, READ);
	const held = project.kind === "ready" ? project.held : undefined;
	const action = useAction(held);
	const offered = useSessionModels(session, "own");
	const {
		reacts,
		classifierRouting,
		unavailableDefault,
		roles,
		rolesSource,
		effectiveRoles,
		piRolesState,
		maxThreads,
		maxExecuting,
		admissions,
	} = held?.data ?? {
		reacts: true,
		classifierRouting: false,
		unavailableDefault: "continue" as const,
		roles: [] as readonly ModelRole[],
		rolesSource: "pi" as const,
		effectiveRoles: [] as readonly ModelRole[],
		piRolesState: "loading" as const,
		maxThreads: 0,
		maxExecuting: 0,
		admissions: { reservations: [], queue: [] },
	};
	// While the project follows Pi and Pi's saved list is empty, suggested roles from this session's offered models
	// are the automatic defaults; offered models loading or unavailable is said honestly, never guessed.
	const automatic = usesAutomaticRoles(rolesSource, effectiveRoles, piRolesState);
	const autoRoles = automatic && offered.kind === "ready" ? suggestedRoles(offered.rows) : [];
	const inheritedRoles = effectiveRoles.length > 0 ? effectiveRoles : autoRoles;
	const executingCount = admissions.reservations.filter(
		(one) => one.state === "reserved" || one.state === "attached",
	).length;
	const waitingCount = admissions.queue.filter((one) => one.state === "waiting").length;
	const failedCount = admissions.queue.filter((one) => one.state === "failed").length;
	const [editingCopy, setEditingCopy] = useState(false);
	const [confirmReset, setConfirmReset] = useState(false);
	// Once the project has its own roles, the copy draft and any reset confirmation are over.
	useEffect(() => {
		if (rolesSource !== "project") return;
		setEditingCopy(false);
		setConfirmReset(false);
	}, [rolesSource]);
	if (project.kind === "none")
		return (
			<div className={styles.context}>
				<NotProject session={session} />
			</div>
		);
	if (project.kind === "failed") return <ErrorLine text={project.error} />;
	if (held === undefined) return null;
	const edit = held.can.edit;
	const saveRoles = (next: readonly ModelRole[]) => {
		if (edit === undefined) return;
		void action.overlap((ctx) => edit.setRoles({ roles: [...next] }, ctx));
	};
	return (
		<div className={styles.context} data-projects-settings="">
			<div data-projects-reacts="">
				<div className={styles.machineLine}>
					<Tick
						checked={reacts}
						disabled={edit === undefined}
						label={t("reacts")}
						onChange={(on) => {
							if (edit !== undefined) void action.overlap((ctx) => edit.setReacts({ reacts: on }, ctx));
						}}
					/>
				</div>
				<Text className={styles.hint}>{t("reactsHint")}</Text>
			</div>
			<div data-projects-classifier="">
				<Heading className={styles.settingsHeading} level={2} size={5}>
					{t("classifierRoutingSettingsHeading")}
				</Heading>
				<div className={styles.machineLine}>
					<Tick
						checked={classifierRouting}
						disabled={edit === undefined}
						label={t("classifierRouting")}
						onChange={(on) => {
							if (edit !== undefined)
								void action.overlap((ctx) => edit.setClassifierRouting({ classifierRouting: on }, ctx));
						}}
					/>
				</div>
				<Text className={styles.hint}>{t("classifierRoutingHint")}</Text>
			</div>
			<div className={styles.roles} data-projects-roles="" data-projects-roles-source={rolesSource}>
				<Heading className={styles.settingsHeading} level={2} size={5}>
					{t("modelRoles")}
				</Heading>
				<Text className={styles.hint}>{t("modelRolesHint")}</Text>
				{rolesSource === "project" ? (
					<>
						<Text className={styles.hint}>{t("rolesProjectNote")}</Text>
						<RolesEditor
							canEdit={edit !== undefined}
							error={action.error}
							models={offered}
							onSave={saveRoles}
							pending={action.pending}
							roles={roles}
							unavailableDefault={unavailableDefault}
						/>
						<div className={styles.roleSourceActions} data-projects-roles-reset="">
							{confirmReset ? (
								<>
									<Text className={styles.hint}>{t("rolesResetConfirm")}</Text>
									<Stack direction="row" gap="small">
										<Button
											data-projects-roles-reset-confirm=""
											disabled={edit === undefined}
											hierarchy="secondary"
											onClick={() => {
												if (edit === undefined) return;
												setConfirmReset(false);
												// biome-ignore lint/correctness/useHookAtTopLevel: usePiRoles is the project kind's reset method, not a React hook.
												void action.overlap((ctx) => edit.usePiRoles({}, ctx));
											}}
										>
											{t("rolesResetConfirmYes")}
										</Button>
										<Button hierarchy="tertiary" onClick={() => setConfirmReset(false)}>
											{t("cancel")}
										</Button>
									</Stack>
								</>
							) : (
								<Button
									data-projects-roles-reset=""
									disabled={edit === undefined}
									hierarchy="tertiary"
									onClick={() => setConfirmReset(true)}
								>
									{t("rolesResetToPi")}
								</Button>
							)}
						</div>
					</>
				) : (
					<>
						<Text className={styles.hint} data-projects-roles-defaults={piRolesState}>
							{piRolesState === "loading"
								? t("rolesDefaultsLoading")
								: piRolesState === "failed"
									? t("rolesDefaultsFailed")
									: effectiveRoles.length > 0
										? t("rolesUsingPi")
										: t("rolesUsingAuto")}
						</Text>
						{editingCopy ? (
							<>
								<Text className={styles.hint}>{t("rolesCopyNote")}</Text>
								<RolesEditor
									allowUnchangedSave
									canEdit={edit !== undefined}
									error={action.error}
									models={offered}
									onSave={saveRoles}
									pending={action.pending}
									roles={inheritedRoles}
									unavailableDefault={unavailableDefault}
								/>
								<Stack direction="row" gap="small">
									<Button disabled={action.pending} hierarchy="tertiary" onClick={() => setEditingCopy(false)}>
										{t("rolesCancelCopy")}
									</Button>
								</Stack>
							</>
						) : (
							<>
								{piRolesState === "ready" ? (
									automatic ? (
										offered.kind === "loading" ? (
											<Text className={styles.hint} data-projects-roles-preview="">
												{t("rolesAutoModelsLoading")}
											</Text>
										) : offered.kind === "failed" ? (
											<Text className={styles.hint} data-projects-roles-preview="">
												{t("rolesAutoModelsFailed", offered.error)}
											</Text>
										) : offered.kind === "unavailable" ? (
											<Text className={styles.hint} data-projects-roles-preview="">
												{t("rolesAutoModelsUnavailable", offered.why)}
											</Text>
										) : autoRoles.length === 0 ? (
											<Text className={styles.hint} data-projects-roles-preview="">
												{t("rolesAutoNone")}
											</Text>
										) : (
											<>
												<Text className={styles.hint}>{t("rolesAutoPreviewLabel")}</Text>
												<ul className={styles.rolePreview} data-projects-roles-preview="">
													{autoRoles.map((role) => (
														<li
															className={styles.rolePreviewRow}
															key={`${role.name}:${role.level ?? "standard"}`}
														>
															{roleLine(role)}
														</li>
													))}
												</ul>
											</>
										)
									) : (
										<>
											<Text className={styles.hint}>{t("rolesPreviewLabel")}</Text>
											<ul className={styles.rolePreview} data-projects-roles-preview="">
												{effectiveRoles.map((role) => (
													<li
														className={styles.rolePreviewRow}
														key={`${role.name}:${role.level ?? "standard"}`}
													>
														{roleLine(role)}
													</li>
												))}
											</ul>
										</>
									)
								) : effectiveRoles.length > 0 ? (
									<ul className={styles.rolePreview} data-projects-roles-preview="">
										{effectiveRoles.map((role) => (
											<li className={styles.rolePreviewRow} key={`${role.name}:${role.level ?? "standard"}`}>
												{roleLine(role)}
											</li>
										))}
									</ul>
								) : null}
								<Stack direction="row" gap="small">
									<Button
										data-projects-roles-edit-copy=""
										disabled={edit === undefined}
										hierarchy="secondary"
										onClick={() => setEditingCopy(true)}
									>
										{t("rolesEditCopy")}
									</Button>
								</Stack>
							</>
						)}
					</>
				)}
				<div className={styles.unavailableDefault} data-projects-unavailable-default="">
					<div className={styles.machineLine}>
						<Tick
							checked={unavailableDefault === "refuse"}
							disabled={edit === undefined}
							label={t("unavailableDefault")}
							onChange={(on) => {
								if (edit !== undefined)
									void action.overlap((ctx) =>
										edit.setUnavailableDefault({ unavailableDefault: on ? "refuse" : "continue" }, ctx),
									);
							}}
						/>
					</div>
					<Text className={styles.hint}>{t("unavailableDefaultHint")}</Text>
				</div>
			</div>
			<div className={styles.limit} data-projects-limit="">
				<Heading className={styles.settingsHeading} level={2} size={5}>
					{t("concurrency")}
				</Heading>
				<div className={styles.limitRow}>
					<Text>{t("threadLimit")}</Text>
					<Input
						aria-label={t("threadLimit")}
						className={styles.limitInput}
						data-projects-open-threads=""
						disabled={edit === undefined}
						inputMode="numeric"
						onChange={(event) => {
							if (edit === undefined) return;
							const digits = event.currentTarget.value.replace(/[^0-9]/g, "");
							const value = Math.max(0, Math.min(50, Number(digits) || 0));
							if (value !== maxThreads) void action.overlap((ctx) => edit.setThreadLimit({ limit: value }, ctx));
						}}
						value={String(maxThreads)}
					/>
				</div>
				<Text className={styles.hint}>{t("threadLimitHint")}</Text>
				<div className={styles.limitRow}>
					<Text>{t("executingLimit")}</Text>
					<Input
						aria-label={t("executingLimit")}
						className={styles.limitInput}
						data-projects-executing-threads=""
						disabled={edit === undefined}
						inputMode="numeric"
						onChange={(event) => {
							if (edit === undefined) return;
							const digits = event.currentTarget.value.replace(/[^0-9]/g, "");
							const value = Math.max(0, Math.min(50, Number(digits) || 0));
							if (value !== maxExecuting)
								void action.overlap((ctx) => edit.setExecutingLimit({ limit: value }, ctx));
						}}
						value={String(maxExecuting)}
					/>
				</div>
				<Text className={styles.hint}>{t("executingLimitHint")}</Text>
				<div
					className={styles.limitCounts}
					data-projects-admission-counts={[executingCount, waitingCount, failedCount].join(":")}
				>
					<span data-projects-admission-executing="">{t("admissionExecutingCount", executingCount)}</span>
					<span data-projects-admission-waiting="">{t("admissionWaitingCount", waitingCount)}</span>
					<span data-projects-admission-failed="">{t("admissionFailedCount", failedCount)}</span>
				</div>
				<Text className={styles.hint}>{t("admissionCountsHint")}</Text>
			</div>
			<ErrorLine text={action.error} />
		</div>
	);
}
