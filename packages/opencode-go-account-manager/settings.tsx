// The pool's Settings part: the keys (each key's quota, its editable name, its renewal day, its period bar and its
// removal), an add-key form, the status rows, the threshold picker and the two actions. The kit's rows only; nothing
// here reaches the store directly.

import { Button, IconButton, Stack } from "@earendil-works/elanor-react";
import {
	CalendarMonthIcon,
	CheckIcon,
	CloseIcon,
	ConfirmPopover,
	EditIcon,
	ErrorLine,
	InputRow,
	KeyIcon,
	Menu,
	PickRow,
	RefreshIcon,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { type CSSProperties, Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { INTERVAL_CHOICES, type KeyInfo, MANUAL_DAY_CHOICES, type PoolKind, SHOW_BELOW } from "./contract.ts";
import { messages } from "./messages.ts";
import { keyCycle, keyPace, remaining } from "./quota.ts";
import styles from "./settings.module.css";

/** What the part reads: its registration's `read` (`web.tsx`). */
export const SETTINGS_READ = [
	"keys",
	"active",
	"manualKey",
	"manualUntil",
	"manualDays",
	"threshold",
	"intervalMin",
	"rollingBelow",
	"weeklyBelow",
	"checkedAt",
	"rotatedAt",
	"lastError",
] as const;

/** The thresholds the picker offers (percent left). */
const THRESHOLDS = [5, 10, 15, 25, 40] as const;

/** The pool's Settings part: keys, status and the two actions, changed in place where Manage is granted. */
export function PoolSettings({ held, readOnly }: ThingSettingsProps<typeof PoolKind, typeof SETTINGS_READ>) {
	const {
		keys,
		active,
		manualKey,
		manualUntil,
		manualDays,
		threshold,
		intervalMin,
		rollingBelow,
		weeklyBelow,
		checkedAt,
		rotatedAt,
		lastError,
	} = held.data;
	const edit = readOnly ? undefined : held.can.manage;
	// The owner only (Admin): adding a key, picking one as the manual choice, or forcing a rotation.
	const own = readOnly ? undefined : held.can.own;
	const action = useAction(held);
	const { t } = useMessages(messages);
	const [label, setLabel] = useState("");
	const [account, setAccount] = useState("");
	// A key pressed once, waiting for the second press that forces it as the manual choice.
	const [pendingKey, setPendingKey] = useState<string>();
	const [secret, setSecret] = useState("");
	const [problem, setProblem] = useState<string>();
	// The moment the period bars are drawn at: a render's clock (actions and live changes re-render).
	const now = Date.now();
	// Every key's usage line, measured so all the period bars share one length: the longest of them.
	const usageRefs = useRef(new Map<string, HTMLElement>());
	const [barLength, setBarLength] = useState(0);
	const measure = useCallback(() => {
		let longest = 0;
		let room = Number.POSITIVE_INFINITY;
		for (const el of usageRefs.current.values()) {
			longest = Math.max(longest, el.getBoundingClientRect().width);
			const cell = el.parentElement;
			if (cell !== null) room = Math.min(room, cell.clientWidth);
		}
		const next = longest > 0 ? Math.round(Math.min(longest, room)) : 0;
		setBarLength((previous) => (previous === next ? previous : next));
	}, []);
	// Re-measured after every render: a key added, renamed or checked changes its usage line's width.
	useLayoutEffect(() => {
		measure();
	});
	useEffect(() => {
		window.addEventListener("resize", measure);
		return () => window.removeEventListener("resize", measure);
	}, [measure]);

	const add = async () => {
		if (own === undefined || action.pending) return;
		const name = label.trim();
		const value = secret.trim();
		if (value === "") return setProblem(t("keyRequired"));
		if (name === "") return setProblem(t("labelRequired"));
		setProblem(undefined);
		const result = await action.run((ctx) => own.addKey({ label: name, key: value, account: account.trim() }, ctx));
		if (result.kind === "done") {
			setLabel((typed) => (typed === label ? "" : typed));
			setAccount((typed) => (typed === account ? "" : typed));
			setSecret((typed) => (typed === secret ? "" : typed));
		}
	};
	const options = THRESHOLDS.map((value) => ({ value: String(value), label: t("thresholdValue", value) }));
	// The manual choice while its hold lasts; a key no longer in the pool ends it too.
	const manual = keys.find((key) => key.id === manualKey);
	const manualLive = manual !== undefined && now < manualUntil ? manual : undefined;
	const intervalOptions = INTERVAL_CHOICES.map((minutes) => ({
		value: String(minutes),
		label: t("everyMinutes", minutes),
	}));
	const manualOptions = MANUAL_DAY_CHOICES.map((days) => ({
		value: String(days),
		label: t("manualDaysValue", days),
	}));
	const showOptions = SHOW_BELOW.map((value) => ({
		value: String(value),
		label: value === 0 ? t("showAlways") : t("showBelow", value),
	}));
	const activeKey = keys.find((key) => key.id === active);
	return (
		<Stack align="stretch" gap="small" data-quota-settings="">
			<RowHeading>{t("keysHeading")}</RowHeading>
			<RowNote>{t("keysHelp")}</RowNote>
			{keys.length === 0 ? <RowNote>{t("noKeys")}</RowNote> : null}
			<RowList>
				{keys.map((key) => {
					const inUse = key.id === active;
					const pending = pendingKey === key.id;
					const Glyph = () => (
						<KeyGlyph
							tone={inUse ? "active" : pending ? "pending" : "idle"}
							onSelect={
								own === undefined || inUse
									? undefined
									: () => {
											if (pendingKey === key.id) {
												setPendingKey(undefined);
												void action.run((ctx) => own.selectKey({ id: key.id }, ctx));
											} else {
												setPendingKey(key.id);
											}
										}
							}
						/>
					);
					return (
						<ValueRow
							key={key.id}
							data={
								inUse
									? { "data-quota-key": key.id, "data-quota-active": "" }
									: pending
										? { "data-quota-key": key.id, "data-quota-pending": "" }
										: { "data-quota-key": key.id }
							}
							Icon={Glyph}
							label={
								<KeyName
									label={key.label}
									account={key.account}
									canEdit={edit !== undefined}
									onSave={async (next, nextAccount) => {
										if (edit === undefined) return false;
										const result = await action.run((ctx) =>
											edit.renameKey({ id: key.id, label: next, account: nextAccount }, ctx),
										);
										return result.kind === "done";
									}}
								/>
							}
							description={
								<>
									<span
										className={styles.usage}
										ref={(el) => {
											if (el === null) usageRefs.current.delete(key.id);
											else usageRefs.current.set(key.id, el);
										}}
									>
										{key.state === "error" ? (
											t("failed", key.error)
										) : key.usage === null ? (
											t("keyStateUnknown")
										) : (
											<UsageLine usage={key.usage} />
										)}
									</span>
									<CycleLine keyInfo={key} keys={keys} length={barLength} now={now} />
								</>
							}
							control={
								edit === undefined && key.renewDay === 0 ? undefined : (
									<Stack direction="row" gap="xxSmall">
										{edit === undefined ? (
											key.renewDay > 0 ? (
												<span className={styles.renewTag}>{t("dayOfMonth", key.renewDay)}</span>
											) : null
										) : (
											<RenewDayMenu
												day={key.renewDay}
												onPick={(day) => {
													void action.run((ctx) => edit.setRenewDay({ id: key.id, day }, ctx));
												}}
											/>
										)}
										{edit === undefined ? null : (
											<ConfirmPopover
												data={{ "data-quota-remove": key.id }}
												trigger={
													<IconButton aria-label={t("removeKey")} semantic="negative">
														<CloseIcon />
													</IconButton>
												}
												title={t("removeKeyTitle", key.label)}
												text={t("removeKeyText")}
												act={t("removeKeyAct")}
												onConfirm={async (ctx) => {
													await edit.removeKey({ id: key.id }, ctx);
												}}
											/>
										)}
									</Stack>
								)
							}
						/>
					);
				})}
				{own === undefined ? null : (
					<>
						<InputRow
							data={{ "data-quota-label": "" }}
							label={t("label")}
							placeholder={t("labelPlaceholder")}
							value={label}
							onChange={(value) => {
								setLabel(value);
								setProblem(undefined);
							}}
						/>
						<InputRow
							data={{ "data-quota-account": "" }}
							label={t("account")}
							placeholder={t("accountPlaceholder")}
							value={account}
							onChange={(value) => {
								setAccount(value);
								setProblem(undefined);
							}}
						/>
						<InputRow
							data={{ "data-quota-secret": "" }}
							label={t("keyValue")}
							placeholder={t("keyValuePlaceholder")}
							secret
							value={secret}
							onChange={(value) => {
								setSecret(value);
								setProblem(undefined);
							}}
							onSubmit={() => void add()}
							end={
								<Button
									hierarchy="secondary"
									data-quota-add=""
									disabled={secret.trim() === ""}
									pending={action.pending}
									onClick={() => void add()}
								>
									{t("addKey")}
								</Button>
							}
						/>
					</>
				)}
			</RowList>
			<ErrorLine text={problem ?? action.error} />

			<RowHeading>{t("statusHeading")}</RowHeading>
			<RowList>
				<ValueRow label={t("activeKey")} value={activeKey?.label ?? t("noActive")} />
				<ValueRow
					data={{ "data-quota-manual-row": "" }}
					label={t("manualChoice")}
					value={
						manualLive === undefined ? t("noActive") : `${manualLive.label} · ${t("until", t("at", manualUntil))}`
					}
				/>
				<PickRow
					data={{ "data-quota-interval": "" }}
					label={t("checkEvery")}
					options={intervalOptions}
					value={String(intervalMin)}
					placeholder={t("everyMinutes", intervalMin)}
					onPick={
						edit === undefined
							? undefined
							: (picked) => {
									void action.run((ctx) => edit.setIntervalMin({ minutes: Number(picked) }, ctx));
								}
					}
				/>
				<PickRow
					data={{ "data-quota-manual-days": "" }}
					label={t("manualDays")}
					options={manualOptions}
					value={String(manualDays)}
					placeholder={t("manualDaysValue", manualDays)}
					onPick={
						edit === undefined
							? undefined
							: (picked) => {
									void action.run((ctx) => edit.setManualDays({ days: Number(picked) }, ctx));
								}
					}
				/>
				<PickRow
					label={t("threshold")}
					description={t("thresholdDescription")}
					options={options}
					value={String(threshold)}
					placeholder={t("thresholdValue", threshold)}
					onPick={
						edit === undefined
							? undefined
							: (picked) => {
									void action.run((ctx) => edit.setThreshold({ threshold: Number(picked) }, ctx));
								}
					}
				/>
				<PickRow
					data={{ "data-quota-show-rolling": "" }}
					description={t("showHint")}
					label={t("showRolling")}
					options={showOptions}
					value={String(rollingBelow)}
					placeholder={rollingBelow === 0 ? t("showAlways") : t("showBelow", rollingBelow)}
					onPick={
						edit === undefined
							? undefined
							: (picked) => {
									void action.run((ctx) => edit.setRollingBelow({ value: Number(picked) }, ctx));
								}
					}
				/>
				<PickRow
					data={{ "data-quota-show-weekly": "" }}
					description={t("showHint")}
					label={t("showWeekly")}
					options={showOptions}
					value={String(weeklyBelow)}
					placeholder={weeklyBelow === 0 ? t("showAlways") : t("showBelow", weeklyBelow)}
					onPick={
						edit === undefined
							? undefined
							: (picked) => {
									void action.run((ctx) => edit.setWeeklyBelow({ value: Number(picked) }, ctx));
								}
					}
				/>
				<ValueRow label={t("checkedAt")} value={checkedAt > 0 ? t("at", checkedAt) : t("never")} />
				<ValueRow label={t("rotatedAt")} value={rotatedAt > 0 ? t("at", rotatedAt) : t("never")} />
			</RowList>
			{lastError !== "" ? <ErrorLine text={t("lastError", lastError)} /> : null}
			{edit === undefined ? null : (
				<Stack direction="row" gap="small">
					<Button
						hierarchy="secondary"
						data-quota-check=""
						pending={action.pending}
						onClick={() => void action.run((ctx) => edit.checkNow(ctx))}
					>
						<RefreshIcon /> {t("checkNow")}
					</Button>
					{own === undefined ? null : (
						<Button
							hierarchy="tertiary"
							data-quota-rotate=""
							pending={action.pending}
							onClick={() => void action.run((ctx) => own.rotateNow(ctx))}
						>
							{t("rotateNow")}
						</Button>
					)}
				</Stack>
			)}
		</Stack>
	);
}

/** The three windows of a key's usage, in the order the line shows them. */
const USAGE_WINDOWS = [
	["rolling", "windowRolling"],
	["weekly", "windowWeekly"],
	["monthly", "windowMonthly"],
] as const;

/** One key's usage line: each window's label dim, its remaining percentage standing out. */
function UsageLine({ usage }: { readonly usage: NonNullable<KeyInfo["usage"]> }) {
	const { t } = useMessages(messages);
	return (
		<>
			{USAGE_WINDOWS.map(([part, label], index) => (
				<Fragment key={part}>
					{index > 0 ? <span className={styles.usageDim}> · </span> : null}
					<span className={styles.usageWindow}>
						<span className={styles.usageDim}>{t(label)} </span>
						<span className={styles.usageValue}>{t("percent", remaining(usage[part]))}</span>
						<span className={styles.usageDim}> {t("usageLeft")}</span>
					</span>
				</Fragment>
			))}
		</>
	);
}

/** What a key's glyph at the start of its row shows: idle, pressed once awaiting the second press, or the key in use. */
type GlyphTone = "idle" | "pending" | "active";

/**
 * A key's glyph at the start of its row. The glyph of a key that is not in use is the button that selects it: a first
 * press turns it the warning colour awaiting confirmation, a second forces it active (then it is the positive "in use"
 * glyph with its small capitals line).
 */
function KeyGlyph({ tone, onSelect }: { readonly tone: GlyphTone; readonly onSelect: (() => void) | undefined }) {
	const { t } = useMessages(messages);
	const glyph =
		tone === "active" ? (
			<span className={styles.activeGlyph}>
				<KeyIcon />
				<span className={styles.inUse}>{t("keyActive")}</span>
			</span>
		) : tone === "pending" ? (
			<span className={styles.pendingGlyph}>
				<KeyIcon />
			</span>
		) : (
			<KeyIcon />
		);
	if (onSelect === undefined) return glyph;
	const hint = tone === "pending" ? t("confirmKey") : t("pickKey");
	return (
		<button
			type="button"
			aria-label={hint}
			className={styles.iconPick}
			data-quota-select={tone === "pending" ? "confirm" : "pick"}
			onClick={onSelect}
			title={hint}
		>
			{glyph}
		</button>
	);
}

/**
 * A key's name and the email of its account: the label, the account email dim beside it and a dim pencil that turns
 * both into borderless fields (the name focused at once; the email accepts an account address for later reference).
 * Enter or the glyph — now a check mark — saves; Escape cancels. An empty name saves nothing.
 */
function KeyName({
	label,
	account,
	canEdit,
	onSave,
}: {
	readonly label: string;
	readonly account: string;
	readonly canEdit: boolean;
	readonly onSave: (next: string, nextAccount: string) => Promise<boolean>;
}) {
	const { t } = useMessages(messages);
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState(label);
	const [draftAccount, setDraftAccount] = useState(account);
	const [saving, setSaving] = useState(false);
	const input = useRef<HTMLInputElement>(null);
	useEffect(() => {
		if (!editing) return;
		input.current?.focus();
		input.current?.select();
	}, [editing]);
	const start = () => {
		setDraft(label);
		setDraftAccount(account);
		setEditing(true);
	};
	const save = async () => {
		if (saving) return;
		const next = draft.trim();
		const nextAccount = draftAccount.trim();
		if (next === "" || (next === label && nextAccount === account)) {
			setEditing(false);
			return;
		}
		setSaving(true);
		const done = await onSave(next, nextAccount);
		setSaving(false);
		if (done) setEditing(false);
	};
	if (!editing) {
		return (
			<span className={styles.name} data-quota-key-name="">
				<span className={styles.nameText}>{label}</span>
				{account === "" ? null : (
					<span className={styles.account} data-quota-key-account="">
						{account}
					</span>
				)}
				{canEdit ? (
					<IconButton
						aria-label={t("rename")}
						className={styles.pencil}
						data-quota-rename=""
						density="compact"
						hierarchy="tertiary"
						onClick={start}
					>
						<EditIcon />
					</IconButton>
				) : null}
			</span>
		);
	}
	const onKey = (event: ReactKeyboardEvent<HTMLInputElement>) => {
		if (event.key === "Enter") {
			event.preventDefault();
			void save();
		} else if (event.key === "Escape") {
			event.preventDefault();
			setEditing(false);
		}
	};
	return (
		<span className={styles.name}>
			<input
				ref={input}
				aria-label={t("label")}
				className={styles.nameInput}
				data-quota-name-input=""
				onBlur={() => {
					// Leaving the field keeps the edit until Enter, the check mark or Escape decides.
				}}
				onChange={(event) => setDraft(event.currentTarget.value)}
				onKeyDown={onKey}
				value={draft}
			/>
			<input
				aria-label={t("account")}
				className={styles.accountInput}
				data-quota-account-input=""
				onChange={(event) => setDraftAccount(event.currentTarget.value)}
				onKeyDown={onKey}
				placeholder={t("accountPlaceholder")}
				value={draftAccount}
			/>
			<IconButton
				aria-label={t("saveName")}
				className={styles.pencil}
				data-quota-rename-save=""
				density="compact"
				hierarchy="tertiary"
				disabled={saving}
				onClick={() => void save()}
			>
				<CheckIcon />
			</IconButton>
		</span>
	);
}

/** A key's renewal day (1–31), picked from a menu of the month's days; 0 clears it. */
function RenewDayMenu({ day, onPick }: { readonly day: number; readonly onPick: (day: number) => void }) {
	const { t } = useMessages(messages);
	return (
		<Menu.Root>
			<Menu.Trigger
				render={
					<Button
						aria-label={day > 0 ? t("renewDayLabel", day) : t("renewDay")}
						className={styles.renewButton}
						data-quota-renew={day}
						density="compact"
						hierarchy="tertiary"
						iconStart={<CalendarMonthIcon />}
					>
						{day > 0 ? t("dayOfMonth", day) : t("setRenewDay")}
					</Button>
				}
			/>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup className={styles.dayMenu} data-quota-day-menu="">
						{Array.from({ length: 31 }, (_, index) => index + 1).map((value) => (
							<Menu.Item
								aria-current={value === day ? "true" : undefined}
								data-quota-day={value}
								key={value}
								onClick={() => onPick(value)}
							>
								{t("dayOfMonth", value)}
							</Menu.Item>
						))}
						{day > 0 ? (
							<Menu.Item data-quota-day={0} onClick={() => onPick(0)}>
								{t("dayNotSet")}
							</Menu.Item>
						) : null}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** Fixed segment slots (up to the widest bar), so each square keeps its node across renders. */
const SEGMENT_SLOTS = Array.from({ length: 64 }, (_, index) => `seg-${index}`);

/**
 * A key's quota period bar: a row of strictly square segments (as many as fit the bar's length), filled left to
 * right by the share of days left to the end of its period (its renewal day to the next key's renewal day, or a
 * full month when alone) rounded up to whole squares, tinted by how fast the quota burns against that time:
 * neutral on pace, the soft warning colour when ahead, negative when far over. The squares draw in one after
 * another when the Settings first open. The days left and the pace stand beside it.
 */
function CycleLine({
	keyInfo,
	keys,
	length,
	now,
}: {
	readonly keyInfo: KeyInfo;
	readonly keys: readonly KeyInfo[];
	readonly length: number;
	readonly now: number;
}) {
	const { t } = useMessages(messages);
	const bar = useRef<HTMLSpanElement>(null);
	// One square's side and the gap after it, as the style sheet sizes them (px).
	const [metric, setMetric] = useState({ side: 0, gap: 0 });
	useLayoutEffect(() => {
		const el = bar.current;
		if (el === null) return;
		const probe = el.querySelector("[data-quota-probe]");
		if (probe === null) return;
		const side = probe.getBoundingClientRect().width;
		const gap = Number.parseFloat(getComputedStyle(el).columnGap) || 0;
		if (side > 0)
			setMetric((previous) => (previous.side === side && previous.gap === gap ? previous : { side, gap }));
	});
	const cycle = keyCycle(keyInfo, keys, now);
	if (cycle === null) return null;
	const pace = keyPace(keyInfo, keys, now);
	const level = pace?.level ?? "";
	const left = Math.ceil(cycle.remainingDays);
	const total = Math.round(cycle.totalDays);
	const paceName =
		level === "!" ? t("paceWatch") : level === "!!" ? t("paceOver") : level === "!!!" ? t("paceBurning") : "";
	const text = cycle.resting
		? t("cycleResting", Math.ceil(cycle.daysToNext))
		: `${t("cycleDaysLeft", left, total)}${paceName === "" ? "" : ` · ${paceName} ${t("paceOverPp", Math.round(pace?.overPp ?? 0))}`}`;
	const pitch = metric.side + metric.gap;
	// As many squares as fit the bar's length; the fill rounds up to whole squares (0 when nothing is left).
	const count = pitch > 0 && length > 0 ? Math.max(1, Math.floor((length + metric.gap) / pitch)) : 0;
	// A resting key's squares show the days left in its own month; a key in its turn, the days left in its period.
	const ratio = Math.min(Math.max(cycle.resting ? cycle.ownRemaining : cycle.remaining, 0), 1);
	const filled = count === 0 || ratio === 0 ? 0 : Math.min(count, Math.ceil(ratio * count - 1e-9));
	return (
		<span
			className={styles.cycle}
			data-quota-cycle=""
			data-quota-pace={level}
			data-quota-resting={cycle.resting ? "" : undefined}
		>
			<span
				className={styles.segments}
				ref={bar}
				role="img"
				aria-label={t("cycleBarLabel", text)}
				style={{ inlineSize: `${length}px` }}
			>
				{count === 0 ? (
					<span className={styles.segment} data-quota-probe="" />
				) : (
					SEGMENT_SLOTS.slice(0, count).map((slot, index) => (
						<span
							className={styles.segment}
							data-quota-segment={index}
							data-filled={index < filled ? "" : undefined}
							key={slot}
							style={{ "--seg-order": index } as CSSProperties}
						/>
					))
				)}
			</span>
			<span className={styles.cycleText}>{text}</span>
		</span>
	);
}
