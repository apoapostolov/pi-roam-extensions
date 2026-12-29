// The plugin on the server: its one seeded configuration thing in Pi, holding whether archived sessions are cleaned
// up automatically, the age after which they are deleted, and which roles Enter and Option/Alt+Enter play in a composer.

import { bool, defineFacet, obj } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	CaretakerSettingsKind,
	CLEANUP_DAYS,
	CleanupDays,
	DEFAULT_CLEANUP_DAYS,
	DEFAULT_SEND_KEYS,
	SendKeys,
} from "./contract.ts";
import { caretakerPlugin } from "./plugin.ts";

/** The settings thing's stored values. */
export type CaretakerSettingsValue = {
	enabled: boolean;
	days: CleanupDays;
	sendKeys: SendKeys;
};

/** An age stored at version 1 as the offered one, else the 30-day default. */
function daysOf(value: unknown): CleanupDays {
	return CLEANUP_DAYS.find((days) => days === value) ?? DEFAULT_CLEANUP_DAYS;
}

/**
 * The settings value's version 2 migration: an older value keeps its automatic cleanup switch and age and gets Pi
 * Roam's own send keys (Enter steers, Option/Alt+Enter queues); a malformed old value migrates as the defaults.
 */
export function migrateSettings(old: unknown, from: number): CaretakerSettingsValue {
	const record = typeof old === "object" && old !== null ? (old as Record<string, unknown>) : {};
	const v1: { enabled: boolean; days: CleanupDays } = { enabled: record.enabled === true, days: daysOf(record.days) };
	if (from < 2) return { ...v1, sendKeys: DEFAULT_SEND_KEYS };
	return {
		enabled: record.enabled === true,
		days: v1.days,
		sendKeys: record.sendKeys === "swapped" ? "swapped" : DEFAULT_SEND_KEYS,
	};
}

/** The settings thing's stored values: automatic cleanup off, the 30-day age and Pi Roam's own send keys until written. */
const SettingsValues = caretakerPlugin.thingValue(CaretakerSettingsKind, "values", {
	version: 2,
	schema: obj({ enabled: bool(), days: CleanupDays, sendKeys: SendKeys }),
	empty: { enabled: false, days: DEFAULT_CLEANUP_DAYS, sendKeys: DEFAULT_SEND_KEYS },
	migrate: migrateSettings,
});

export default defineFacet((host) => {
	thingServer(host, CaretakerSettingsKind, {
		values: [SettingsValues],
		implement: ({ thing, self }) => {
			const settings = SettingsValues.at(self, thing);
			return {
				enabled: () => self.derive([settings.value], ([{ enabled }]) => enabled),
				days: () => self.derive([settings.value], ([{ days }]) => days),
				sendKeys: () => self.derive([settings.value], ([{ sendKeys }]) => sendKeys),
				setEnabled: async ({ enabled }, ctx) => {
					let written = enabled;
					await settings.update((current) => {
						current.enabled = enabled;
						written = current.enabled;
						return current;
					}, ctx);
					return written;
				},
				setDays: async ({ days }, ctx) => {
					let written = days;
					await settings.update((current) => {
						current.days = days;
						written = current.days;
						return current;
					}, ctx);
					return written;
				},
				setSendKeys: async ({ sendKeys }, ctx) => {
					let written = sendKeys;
					await settings.update((current) => {
						current.sendKeys = sendKeys;
						written = current.sendKeys;
						return current;
					}, ctx);
					return written;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await SettingsValues.start(
				thing,
				{
					enabled: input.enabled ?? false,
					days: input.days ?? DEFAULT_CLEANUP_DAYS,
					sendKeys: input.sendKeys ?? DEFAULT_SEND_KEYS,
				},
				ctx,
			);
		},
	});
});
