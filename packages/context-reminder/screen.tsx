// The settings as they are drawn: everything through properties, nothing of Pi's, so another site can show them too.

import { Button, Dropdown, Switch } from "@earendil-works/elanor-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { type Band, ThresholdBar, type ThresholdTexts } from "./bar.tsx";
import { PRESETS, type PresetName } from "./rules.ts";
import styles from "./screen.module.css";

/** The switch and the marks, in tokens. */
export type ReminderValues = {
	readonly on: boolean;
	readonly largeFirst: number;
	readonly largeStep: number;
	readonly smallFirst: number;
	readonly smallStep: number;
	/** Whether a reminded agent hands off by itself, or asks first. */
	readonly handoff: "self" | "ask";
};

export type ReminderTexts = ThresholdTexts & {
	readonly note: string;
	readonly on: string;
	readonly when: string;
	readonly early: string;
	readonly balanced: string;
	readonly late: string;
	readonly large: string;
	readonly small: string;
	readonly handoff: string;
	readonly self: string;
	readonly ask: string;
	readonly handoffNote: string;
	readonly ownerOnly: string;
	readonly reads: string;
	/** What the main agent is told at `tokens`, word for word. */
	readonly message: (tokens: number, handoff: ReminderValues["handoff"]) => string;
};

type Marks = Omit<ReminderValues, "on" | "handoff">;

const LARGE: Band = { window: 1_000_000, snap: 10_000 };
const SMALL: Band = { window: 250_000, snap: 5_000 };
/** How long after the last key a change is sent: a held arrow sends one. */
const KEYS_REST_MS = 400;

const marksOf = (name: PresetName): Marks => {
	const { large, small } = PRESETS[name];
	return { largeFirst: large.first, largeStep: large.step, smallFirst: small.first, smallStep: small.step };
};
const holds = (data: ReminderValues, marks: Partial<Marks>) =>
	(Object.keys(marks) as (keyof Marks)[]).every((name) => data[name] === marks[name]);

export function ReminderScreen({
	data,
	texts,
	busy = false,
	error,
	owner,
	onChange,
}: {
	readonly data: ReminderValues;
	readonly texts: ReminderTexts;
	/** A change is on its way: no other until it is there. */
	readonly busy?: boolean;
	readonly error?: string | undefined;
	/** Whether the reader is an owner of the Pi: the others see what the agent does, and can't choose it. */
	readonly owner: boolean;
	/** Without it the settings are only shown. */
	readonly onChange?: ((change: Partial<ReminderValues>) => void) | undefined;
}): ReactNode {
	const label = useId();
	const disabled = onChange === undefined || !data.on;
	const [draft, move] = useDraft(data, busy, error, disabled ? undefined : onChange);
	const shown = { ...data, ...draft };
	const large = { first: shown.largeFirst, step: shown.largeStep };
	const small = { first: shown.smallFirst, step: shown.smallStep };
	return (
		<div aria-busy={busy} className={styles.screen} data-reminder-settings="">
			<p className={styles.note}>{texts.note}</p>
			<div className={styles.row}>
				<span id={label}>{texts.on}</span>
				<Switch.Root
					aria-labelledby={label}
					checked={data.on}
					data-reminder-on=""
					disabled={onChange === undefined}
					onCheckedChange={(on: boolean) => {
						if (!busy) onChange?.({ on });
					}}
				>
					<Switch.Thumb />
				</Switch.Root>
			</div>
			{error === undefined ? null : (
				<p className={styles.error} role="alert">
					{error}
				</p>
			)}
			<fieldset className={styles.row} aria-label={texts.when} data-off={data.on ? undefined : ""}>
				<span aria-hidden="true">{texts.when}</span>
				<span className={styles.presets}>
					{(Object.keys(PRESETS) as PresetName[]).map((name) => (
						<Button
							aria-pressed={holds(shown, marksOf(name))}
							className={styles.preset}
							data-reminder-preset={name}
							disabled={disabled}
							hierarchy="secondary"
							key={name}
							onClick={() => move(marksOf(name), 0)}
						>
							{texts[name]}
						</Button>
					))}
				</span>
			</fieldset>
			<ThresholdBar
				band={LARGE}
				data-reminder-bar="large"
				disabled={disabled}
				name={texts.large}
				off={!data.on}
				onRule={(rule, settled) => move({ largeFirst: rule.first, largeStep: rule.step }, restOf(settled))}
				rule={large}
				texts={texts}
			/>
			<ThresholdBar
				band={SMALL}
				data-reminder-bar="small"
				disabled={disabled}
				name={texts.small}
				off={!data.on}
				onRule={(rule, settled) => move({ smallFirst: rule.first, smallStep: rule.step }, restOf(settled))}
				rule={small}
				texts={texts}
			/>
			<div className={styles.choice}>
				<PickRow
					busy={busy}
					data-reminder-handoff=""
					disabled={disabled || !owner}
					items={[
						{ value: "self", label: texts.self },
						{ value: "ask", label: texts.ask },
					]}
					label={texts.handoff}
					onPick={(value) => onChange?.({ handoff: value === "self" ? "self" : "ask" })}
					value={data.handoff}
				/>
				<p className={styles.note}>{owner ? texts.handoffNote : `${texts.ownerOnly} ${texts.handoffNote}`}</p>
			</div>
			<section className={styles.section} data-off={data.on ? undefined : ""}>
				<h3 className={styles.heading}>{texts.reads}</h3>
				<p className={styles.message} data-reminder-message="">
					{texts.message(large.first, data.handoff)}
				</p>
			</section>
		</div>
	);
}

type Settled = "moving" | "keys" | "done";
const restOf = (settled: Settled) => (settled === "moving" ? undefined : settled === "keys" ? KEYS_REST_MS : 0);

/**
 * The marks as the reader is moving them, ahead of the kept ones. `move(marks, rest)` sends them once nothing changed
 * for `rest` ms and no other change is on its way; `undefined`: still being dragged.
 */
function useDraft(
	data: ReminderValues,
	busy: boolean,
	error: string | undefined,
	onChange: ((change: Partial<ReminderValues>) => void) | undefined,
) {
	const [draft, setDraft] = useState<{ readonly marks: Partial<Marks>; readonly rest: number | undefined }>();
	/** The kept values a change was sent over; `undefined`: none is on its way. */
	const sent = useRef<ReminderValues>(undefined);
	const latest = useRef({ data, onChange });
	latest.current = { data, onChange };
	useEffect(() => {
		if (draft?.rest === undefined || busy || sent.current !== undefined) return;
		const timer = setTimeout(() => {
			const { data, onChange } = latest.current;
			// Only what differs goes out: what someone else changed meanwhile stays.
			const change = Object.fromEntries(
				Object.entries(draft.marks).filter(([name, tokens]) => data[name as keyof Marks] !== tokens),
			);
			if (onChange === undefined || Object.keys(change).length === 0) return setDraft(undefined);
			sent.current = data;
			onChange(change);
		}, draft.rest);
		return () => clearTimeout(timer);
	}, [draft, busy]);
	// Sent and there, or refused: the kept marks are shown again.
	useEffect(() => {
		if (sent.current === undefined || busy || draft === undefined) return;
		if (error !== undefined || data !== sent.current || holds(data, draft.marks)) {
			sent.current = undefined;
			setDraft(undefined);
		}
	}, [data, busy, error, draft]);
	const move = (marks: Partial<Marks>, rest: number | undefined) => {
		sent.current = undefined;
		setDraft((was) => ({ marks: { ...was?.marks, ...marks }, rest }));
	};
	return [onChange === undefined ? undefined : draft?.marks, move] as const;
}
/** One line of the settings: a name and a choice of a few. */
function PickRow({
	items,
	label,
	group,
	value,
	disabled,
	busy,
	onPick,
	...marked
}: {
	readonly items: readonly { readonly value: string; readonly label: string }[];
	readonly label: string;
	/** What the line belongs to, for a reader who only hears it. */
	readonly group?: string;
	readonly value: string;
	readonly disabled: boolean;
	readonly busy: boolean;
	readonly onPick: (value: string) => void;
	readonly [data: `data-${string}`]: string;
}) {
	const shown = items.find((item) => item.value === value)?.label ?? value;
	return (
		<div className={styles.row}>
			<span>{label}</span>
			<Dropdown.Root<string>
				disabled={disabled}
				items={items}
				onValueChange={(next) => {
					if (!busy && next !== null && next !== value) onPick(next);
				}}
				value={value}
			>
				<Dropdown.Trigger
					{...marked}
					aria-label={`${group === undefined ? "" : `${group}. `}${label}: ${shown}`}
					variant="ghost"
				>
					<Dropdown.Value />
					<Dropdown.Icon />
				</Dropdown.Trigger>
				<Dropdown.Portal>
					<Dropdown.Positioner align="end">
						<Dropdown.Popup>
							<Dropdown.List>
								{items.map((item) => (
									<Dropdown.Item data-reminder-choice={item.value} key={item.value} value={item.value}>
										<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
										<Dropdown.ItemIndicator />
									</Dropdown.Item>
								))}
							</Dropdown.List>
						</Dropdown.Popup>
					</Dropdown.Positioner>
				</Dropdown.Portal>
			</Dropdown.Root>
		</div>
	);
}
