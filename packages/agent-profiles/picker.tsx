import { formatTime, idOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	CheckIcon,
	EditIcon,
	ExpandMoreIcon,
	PersonIcon,
	Popover,
	SettingsIcon,
	useLinks,
	useMessages,
	usePopup,
	useThing,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { ProfilesKind } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./picker.module.css";
import { modelChanged, orderProfiles, type SwitchState, sameProfile, switchPlan } from "./policy.ts";
import type { Profile } from "./profile.ts";

export function useProfiles(workspace: WorkspaceId) {
	const { t } = useMessages(messages);
	const list = useThings(workspace, { kind: ProfilesKind });
	const row = list.kind === "ready" ? list.rows.findLast((r) => !r.hidden) : undefined;
	const thing = row ? idOf(ProfilesKind, row) : undefined;
	const hold = useThing(ProfilesKind, workspace, thing, ["profiles", "defaultId", "sortByUsage", "usage"]);
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const profiles = data
		? orderProfiles(
				data.profiles.filter((p) => p.main && p.enabled),
				data.usage,
				data.sortByUsage,
			)
		: [];
	const failureText =
		list.kind === "failed"
			? list.error
			: list.kind === "unavailable"
				? list.why
				: thing && hold.kind === "failed"
					? hold.error
					: thing && hold.kind === "unavailable"
						? hold.why
						: undefined;
	const failure = failureText === undefined ? undefined : failureText || t("pickerProfilesUnavailable");
	return {
		profiles,
		defaultId: hold.kind === "ready" ? hold.held.data.defaultId : undefined,
		failure,
		thing,
		loading: list.kind === "loading" || (!!thing && hold.kind === "loading"),
		home: row?.from ?? workspace,
	};
}

type PickerProps = {
	workspace: WorkspaceId;
	value: Profile | null;
	model: ModelChoice | null;
	onChange: (profile: Profile | null) => Promise<void> | void;
	state?: SwitchState;
	onNew?: (profile: Profile) => Promise<void>;
	history?: readonly { at: number; name: string }[];
};
export function ProfilePicker({ workspace, value, model, onChange, state, onNew, history }: PickerProps) {
	const { t } = useMessages(messages);
	const policyLabels = {
		"fresh-only": t("pickerFreshOnly"),
		"prefer-fresh": t("pickerPreferFresh"),
		"allow-switch": "",
	};
	const { profiles, thing, loading, home, failure } = useProfiles(workspace);
	const links = useLinks();
	const popup = usePopup();
	const [search, query] = useState("");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState("");
	const [confirm, setConfirm] = useState<{ profile: Profile | null; state: SwitchState }>();
	const [showLog, toggleLog] = useState(false);
	if (!thing && !value) return null;
	const active = profiles.find((p) => p.id === value?.id);
	const changed = value && modelChanged(value, model);
	const updated = value && !loading && (!active || !sameProfile(value, active));
	const matches = profiles.filter((p) =>
		[p.name, p.id, p.description, p.model?.model ?? ""].some((s) =>
			s.toLowerCase().includes(search.trim().toLowerCase()),
		),
	);
	const run = async (p: Profile | null, mode: "new" | "switch" | "confirmed") => {
		if (pending) return;
		setError("");
		if (state && mode !== "new") {
			const plan = switchPlan(p, state, t);
			if (plan.kind === "blocked") {
				setError(plan.message);
				return;
			}
			if (
				plan.kind === "confirm" &&
				(mode !== "confirmed" ||
					confirm?.state.running !== state.running ||
					confirm.state.started !== state.started)
			) {
				setConfirm({ profile: p, state });
				return;
			}
		}
		setPending(true);
		try {
			if (mode === "new" && onNew && p) await onNew(p);
			else await onChange(p);
			popup.onOpenChange(false);
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : String(reason));
		} finally {
			setPending(false);
			setConfirm(undefined);
		}
	};
	const label = value?.name ?? t("pickerLabel");
	const hint = changed ? t("pickerModelChanged") : "";
	const locked = Boolean(state?.blocked) || pending;
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				className={styles.trigger}
				title={hint ? `${label} ${hint}` : label}
				data-profile-trigger=""
				data-current-profile={value?.id ?? ""}
				aria-label={t("pickerChoose", label)}
				onClick={() => {
					if (!popup.open) {
						query("");
						setError("");
						setConfirm(undefined);
						toggleLog(false);
					}
				}}
			>
				<PersonIcon />
				<span className={styles.name}>{label}</span>
				{changed || updated ? <span className={styles.changed}>•</span> : null}
				<ExpandMoreIcon />
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner className={styles.place} side="top" align="start">
					<Popover.Popup className={styles.popup}>
						<Popover.Title className={styles.heading}>{t("profilesTitle")}</Popover.Title>
						{confirm ? (
							<div className={styles.confirm}>
								<strong>
									{confirm.profile ? t("pickerConfirm", confirm.profile.name) : t("pickerConfirmReset")}
								</strong>
								<p>{switchPlan(confirm.profile, confirm.state, t).message}</p>
								<button type="button" onClick={() => setConfirm(undefined)} disabled={pending}>
									{t("pickerCancel")}
								</button>
								<button
									data-profile-confirm=""
									type="button"
									onClick={() => void run(confirm.profile, "confirmed")}
									disabled={locked}
								>
									{t("pickerSwitch")}
								</button>
								{confirm.profile && onNew ? (
									<button type="button" disabled={pending} onClick={() => void run(confirm.profile, "new")}>
										{t("pickerNew")}
									</button>
								) : null}
							</div>
						) : (
							<>
								<input
									className={styles.search}
									type="search"
									aria-label={t("pickerSearch")}
									placeholder={t("pickerPlaceholder")}
									value={search}
									onChange={(e) => query(e.target.value)}
								/>
								{state?.blocked ? (
									<span className={styles.note}>{t("pickerLocked", state.blocked)}</span>
								) : null}
								{failure ? <span className={styles.note}>{failure}</span> : null}
								{changed ? <span className={styles.note}>{hint}</span> : null}
								{updated ? (
									<span className={styles.note}>
										{active ? t("pickerUpdated") : thing ? t("pickerRemoved") : t("pickerUnavailable")}
									</span>
								) : null}
								<div className={styles.list}>
									{!search ? (
										<button
											type="button"
											disabled={locked || !value}
											className={styles.item}
											data-profile-option="default"
											onClick={() => void run(null, "switch")}
										>
											<span>
												{t("pickerNone")}
												<small>{value ? t("pickerReset") : t("pickerStandard")}</small>
											</span>
											{!value ? <CheckIcon /> : null}
										</button>
									) : null}
									{matches.map((p) => {
										const freshOnly = state?.started && p.policy === "fresh-only";
										const detail = [p.model?.model ?? t("pickerInherit"), p.thinking, policyLabels[p.policy]]
											.filter(Boolean)
											.join(" · ");
										return (
											<div className={styles.row} key={p.id}>
												<button
													type="button"
													className={styles.item}
													data-profile-option={p.id}
													aria-pressed={value?.id === p.id}
													disabled={locked || freshOnly}
													onClick={() => void run(p, "switch")}
													title={freshOnly ? t("pickerFreshOnly") : p.description}
												>
													<span>
														{p.name}
														{p.description ? <small>{p.description}</small> : null}
														<small>{detail}</small>
													</span>
													{value?.id === p.id ? <CheckIcon /> : null}
												</button>
												{thing ? (
													<button
														type="button"
														className={styles.new}
														data-profile-edit={p.id}
														title={t("pickerEditTitle")}
														aria-label={t("pickerEditWith", p.name)}
														disabled={pending}
														onClick={() => {
															popup.onOpenChange(false);
															links.open(
																{ kind: "thing", workspace: home, thing },
																{ kind: "settings" },
															);
														}}
													>
														<EditIcon />
													</button>
												) : null}
											</div>
										);
									})}
									{!matches.length ? (
										<div className={styles.note}>{loading ? t("pickerLoading") : t("pickerEmpty")}</div>
									) : null}
									{history?.length ? (
										<>
											<button
												className={styles.link}
												type="button"
												aria-expanded={showLog}
												onClick={() => toggleLog(!showLog)}
											>
												{t("pickerHistory", history.length)}
											</button>
											{showLog
												? [...history].reverse().map((h, index) => (
														<small key={`${h.at}-${history.length - index}`}>
															{formatTime(h.at, { dateStyle: "medium", timeStyle: "short" })} · {h.name}
														</small>
													))
												: null}
										</>
									) : null}
								</div>
								{thing ? (
									<button
										type="button"
										disabled={pending}
										className={styles.link}
										onClick={() => {
											popup.onOpenChange(false);
											links.open({ kind: "thing", workspace: home, thing }, { kind: "settings" });
										}}
									>
										<SettingsIcon />
										{t("pickerManage")}
									</button>
								) : null}
							</>
						)}
						{error ? (
							<div role="alert" className={styles.error}>
								{error}
							</div>
						) : null}
						{pending ? <output className={styles.note}>{t("pickerApplying")}</output> : null}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}
