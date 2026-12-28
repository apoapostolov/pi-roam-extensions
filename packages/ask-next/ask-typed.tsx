// The typed ask-question controls: number, range (slider + input), date, datetime, time, time window and an
// availability grid of days × slots. Values are kept as strings in the prompt state and validated by the pure rules.

import styles from "./ask-next.module.css";
import type { AskPrompt } from "./contract.ts";

type Props = {
	readonly prompt: AskPrompt;
	readonly value: string;
	readonly disabled: boolean;
	readonly onChange: (next: string) => void;
};

function parseAvailability(value: string, days: readonly string[]): Set<string> {
	const selected = new Set<string>();
	for (const part of value.split("; ")) {
		const at = part.indexOf(": ");
		if (at <= 0) continue;
		const day = part.slice(0, at).trim();
		if (!days.includes(day)) continue;
		for (const slot of part.slice(at + 2).split(", ")) {
			if (slot.trim() !== "") selected.add(`${day}|${slot.trim()}`);
		}
	}
	return selected;
}

function encodeAvailability(selected: Set<string>, days: readonly string[], slots: readonly string[]): string {
	const parts: string[] = [];
	for (const day of days) {
		const picked = slots.filter((slot) => selected.has(`${day}|${slot}`));
		if (picked.length > 0) parts.push(`${day}: ${picked.join(", ")}`);
	}
	return parts.join("; ");
}

export function AskTypedControl({ prompt, value, disabled, onChange }: Props) {
	const kind = prompt.kind ?? "plain";
	if (kind === "number") {
		return (
			<div className={styles.typedRow}>
				<input
					aria-label={prompt.title}
					className={styles.typedInput}
					data-ask-typed="number"
					disabled={disabled}
					max={prompt.max}
					min={prompt.min}
					onChange={(event) => onChange(event.target.value)}
					step={prompt.step ?? "any"}
					type="number"
					value={value}
				/>
				{prompt.unit === undefined || prompt.unit === "" ? null : (
					<span className={styles.unit}>{prompt.unit}</span>
				)}
			</div>
		);
	}
	if (kind === "range") {
		const min = prompt.min ?? 0;
		const max = prompt.max ?? 100;
		const step = prompt.step ?? 1;
		const current = value === "" ? String(min) : value;
		return (
			<div className={styles.rangeBlock}>
				<input
					aria-label={prompt.title}
					className={styles.rangeSlider}
					data-ask-typed="range"
					disabled={disabled}
					max={max}
					min={min}
					onChange={(event) => onChange(event.target.value)}
					step={step}
					type="range"
					value={current}
				/>
				<div className={styles.typedRow}>
					<input
						aria-label={prompt.title}
						className={styles.typedInput}
						data-ask-typed="range-value"
						disabled={disabled}
						max={max}
						min={min}
						onChange={(event) => onChange(event.target.value)}
						step={step}
						type="number"
						value={current}
					/>
					{prompt.unit === undefined || prompt.unit === "" ? null : (
						<span className={styles.unit}>{prompt.unit}</span>
					)}
				</div>
			</div>
		);
	}
	if (kind === "date" || kind === "datetime" || kind === "time") {
		return (
			<input
				aria-label={prompt.title}
				className={styles.typedInput}
				data-ask-typed={kind}
				disabled={disabled}
				onChange={(event) => onChange(event.target.value)}
				type={kind === "date" ? "date" : kind === "time" ? "time" : "datetime-local"}
				value={value}
			/>
		);
	}
	if (kind === "window") {
		const parts = value.split(/[–-]/);
		const from = parts[0] ?? "";
		const to = parts[1] ?? "";
		return (
			<div className={styles.typedRow}>
				<input
					aria-label={`${prompt.title} — from`}
					className={styles.typedInput}
					data-ask-typed="window-from"
					disabled={disabled}
					onChange={(event) => onChange(`${event.target.value}–${to}`)}
					type="time"
					value={from}
				/>
				<span className={styles.unit}>–</span>
				<input
					aria-label={`${prompt.title} — to`}
					className={styles.typedInput}
					data-ask-typed="window-to"
					disabled={disabled}
					onChange={(event) => onChange(`${from}–${event.target.value}`)}
					type="time"
					value={to}
				/>
			</div>
		);
	}
	if (kind === "availability") {
		const days = prompt.days ?? ["Mon", "Tue", "Wed", "Thu", "Fri"];
		const slots = prompt.slots ?? ["Morning", "Afternoon", "Evening"];
		const selected = parseAvailability(value, days);
		return (
			<div className={styles.availability} data-ask-typed="availability">
				<div className={styles.availabilityHead}>
					<span />
					{slots.map((slot) => (
						<span key={slot} className={styles.availabilitySlot}>
							{slot}
						</span>
					))}
				</div>
				{days.map((day) => (
					<div key={day} className={styles.availabilityRow}>
						<span className={styles.availabilityDay}>{day}</span>
						{slots.map((slot) => {
							const on = selected.has(`${day}|${slot}`);
							return (
								<button
									key={slot}
									type="button"
									aria-label={`${day} ${slot}`}
									aria-pressed={on}
									className={styles.availabilityCell}
									data-on={on ? "" : undefined}
									disabled={disabled}
									onClick={() => {
										const next = new Set(selected);
										const key = `${day}|${slot}`;
										if (on) next.delete(key);
										else next.add(key);
										onChange(encodeAvailability(next, days, slots));
									}}
								>
									{on ? "✓" : ""}
								</button>
							);
						})}
					</div>
				))}
			</div>
		);
	}
	return null;
}
