import { Dropdown, Input, SegmentedControl } from "@earendil-works/elanor-react";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useId } from "react";
import { messages } from "../../messages.ts";
import styles from "./pulse-preview.module.css";

const UNITS = { minute: "pulseMinutes", hour: "pulseHours", day: "pulseDays" } as const;
type Unit = keyof typeof UNITS;

export type PreviewSchedule = {
	readonly when: "repeat" | "cron" | "once";
	readonly cron: string;
	readonly date: string;
	readonly zone: string;
	readonly start: string;
	readonly end: string;
	readonly amount: string;
	readonly unit: Unit;
	readonly cadence: "standard" | "smart";
};

export function newPreviewSchedule(): PreviewSchedule {
	return {
		when: "repeat",
		cron: "*/5 * * * *",
		date: "",
		zone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
		start: "",
		end: "",
		amount: "5",
		unit: "minute",
		cadence: "standard",
	};
}

function reversedBounds({ when, start, end }: PreviewSchedule): boolean {
	return when !== "once" && start !== "" && end !== "" && end <= start;
}

export function previewScheduleComplete(schedule: PreviewSchedule): boolean {
	if (schedule.zone.trim() === "" || reversedBounds(schedule)) return false;
	switch (schedule.when) {
		case "repeat":
			return /^[1-9]\d{0,5}$/.test(schedule.amount);
		case "cron":
			return schedule.cron.trim() !== "";
		case "once":
			return schedule.date !== "";
	}
}

export function PreviewScheduleText({ schedule }: { readonly schedule: PreviewSchedule }) {
	const { t } = useMessages(messages);
	const { when, date, cron, amount, unit, zone, cadence } = schedule;
	const timing =
		when === "repeat"
			? t(
					"pulseEvery",
					Intl.NumberFormat(undefined, { style: "unit", unit, unitDisplay: "long" }).format(Number(amount)),
				)
			: when === "cron"
				? cron
				: date.replace("T", " ");
	return (
		<>
			{timing} · {zone} · {t(cadence === "smart" ? "pulseSmart" : "pulseStandard")}
		</>
	);
}

export function PulsePreviewSchedule({
	value,
	update,
}: {
	readonly value: PreviewSchedule;
	readonly update: (patch: Partial<PreviewSchedule>) => void;
}) {
	const { t } = useMessages(messages);
	const id = useId();
	return (
		<>
			<div className={styles.controlRow}>
				<SegmentedControl.Root
					aria-label={t("pulseWhen")}
					density="compact"
					value={[value.when]}
					onValueChange={(next) => {
						if (next[0] === "repeat" || next[0] === "cron") update({ when: next[0] });
						if (next[0] === "once") update({ when: "once", cadence: "standard" });
					}}
				>
					<SegmentedControl.Item value="repeat" data-pulse-schedule="repeat">
						{t("pulseRepeat")}
					</SegmentedControl.Item>
					<SegmentedControl.Item value="cron" data-pulse-schedule="cron">
						{t("pulseCron")}
					</SegmentedControl.Item>
					<SegmentedControl.Item value="once">{t("pulseOnce")}</SegmentedControl.Item>
				</SegmentedControl.Root>
				{value.when === "once" ? null : (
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
				)}
			</div>
			{value.when === "once" ? null : (
				<div className={styles.controlRow}>
					<label className={styles.field} htmlFor={`${id}-start`}>
						{t("pulseStarts")}
						<input
							className={styles.dateInput}
							data-pulse-start=""
							id={`${id}-start`}
							type="datetime-local"
							value={value.start}
							onChange={(event) => update({ start: event.currentTarget.value })}
						/>
					</label>
					<label className={styles.field} htmlFor={`${id}-end`}>
						{t("pulseEnds")}
						<input
							className={styles.dateInput}
							data-pulse-end=""
							id={`${id}-end`}
							type="datetime-local"
							value={value.end}
							onChange={(event) => update({ end: event.currentTarget.value })}
						/>
					</label>
				</div>
			)}
			{reversedBounds(value) ? <ErrorLine text={t("pulseEndAfterStart")} /> : null}
			<div className={styles.controlRow}>
				{value.when === "repeat" ? (
					<div className={styles.field} data-pulse-period="">
						<label htmlFor={`${id}-amount`}>{t("pulseRepeatEvery")}</label>
						<div className={styles.period}>
							<Input
								id={`${id}-amount`}
								inputMode="numeric"
								maxLength={6}
								value={value.amount}
								onChange={(event) => update({ amount: event.currentTarget.value })}
							/>
							<Dropdown.Root<Unit>
								value={value.unit}
								onValueChange={(unit) => {
									if (unit !== null) update({ unit });
								}}
							>
								<Dropdown.Trigger aria-label={t("pulseIntervalUnit")} data-pulse-unit="">
									{t(UNITS[value.unit])}
									<Dropdown.Icon />
								</Dropdown.Trigger>
								<Dropdown.Portal>
									<Dropdown.Positioner alignItemWithTrigger={false}>
										<Dropdown.Popup>
											<Dropdown.List>
												{Object.entries(UNITS).map(([unit, label]) => (
													<Dropdown.Item key={unit} value={unit} data-pulse-unit-option={unit}>
														<Dropdown.ItemText>{t(label)}</Dropdown.ItemText>
														<Dropdown.ItemIndicator />
													</Dropdown.Item>
												))}
											</Dropdown.List>
										</Dropdown.Popup>
									</Dropdown.Positioner>
								</Dropdown.Portal>
							</Dropdown.Root>
						</div>
					</div>
				) : (
					<label className={styles.field} htmlFor={`${id}-when`}>
						{t(value.when === "once" ? "pulseDate" : "pulseCron")}
						{value.when === "once" ? (
							<input
								className={styles.dateInput}
								id={`${id}-when`}
								type="datetime-local"
								onChange={(event) => update({ date: event.currentTarget.value })}
								value={value.date}
							/>
						) : (
							<Input
								data-pulse-cron=""
								id={`${id}-when`}
								onChange={(event) => update({ cron: event.currentTarget.value })}
								value={value.cron}
							/>
						)}
					</label>
				)}
				<label className={styles.field} htmlFor={`${id}-zone`}>
					{t("pulseTimeZone")}
					<Input
						data-pulse-zone=""
						id={`${id}-zone`}
						onChange={(event) => update({ zone: event.currentTarget.value })}
						value={value.zone}
					/>
				</label>
			</div>
		</>
	);
}
