// Caretaker's data contract: its settings kind, one seeded configuration thing in Pi holding the automatic cleanup
// switch (off by default), the age archived sessions are deleted after (30 days by default) and the roles Enter and
// Option/Alt+Enter play in the composer (Pi Roam's own until swapped). Data only, so every facet imports it.

import { bool, editor, type IdOf, method, obj, oneOf, opt, type Static, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { caretakerPlugin } from "./plugin.ts";

/** The ages automatic cleanup may delete archived sessions after, in days, in the order the dropdown offers them. */
export const CLEANUP_DAYS = [3, 7, 14, 30, 60, 90] as const;

/** An age automatic cleanup deletes archived sessions after, in days: one of `CLEANUP_DAYS`. */
export const CleanupDays = oneOf(3, 7, 14, 30, 60, 90);
export type CleanupDays = Static<typeof CleanupDays>;

/** The age automatic cleanup deletes after until a person picks another: 30 days. */
export const DEFAULT_CLEANUP_DAYS: CleanupDays = 30;

/** The roles Enter and Option/Alt+Enter play in a composer, in the order the dropdown offers them. */
export const SEND_KEYS = ["default", "swapped"] as const;

/**
 * Which key steers a working agent and which queues the message until the agent's run ends: `default` Pi Roam's own
 * (Enter steers, Option/Alt+Enter queues), `swapped` their roles reverted (Enter queues, Option/Alt+Enter steers).
 */
export const SendKeys = oneOf("default", "swapped");
export type SendKeys = Static<typeof SendKeys>;

/** The send keys' roles until a person picks swapped: Pi Roam's own (Enter steers, Option/Alt+Enter queues). */
export const DEFAULT_SEND_KEYS: SendKeys = "default";

/**
 * The settings thing at version 1: automatic cleanup only (its switch, off by default, and the age it deletes after,
 * 30 days by default). Frozen for the version 2 migration.
 */
export const CaretakerSettingsKindV1 = caretakerPlugin.thing("settings", {
	version: 1,
	state: { enabled: bool(), days: CleanupDays },
	methods: {
		/** Turns automatic cleanup of archived sessions on or off; answers the value now. */
		setEnabled: method(obj({ enabled: bool() }), bool()),
		/** Sets the age archived sessions are deleted after, one of 3, 7, 14, 30, 60 or 90 days; answers it now. */
		setDays: method(obj({ days: CleanupDays }), CleanupDays),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["enabled", "days"],
			atLeast: viewer,
		},
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["read", "setEnabled", "setDays"],
			atLeast: editor,
		},
	},
	input: obj({ enabled: opt(bool()), days: opt(CleanupDays) }),
	seed: { name: "Caretaker", input: {} },
});

/**
 * The plugin's settings (`apo.caretaker.settings`), one seeded configuration thing in Pi, at version 2: automatic
 * cleanup (off by default, 30 days), and which roles Enter and Option/Alt+Enter play in the composer (`sendKeys`: Pi
 * Roam's own until a person swaps them, so Enter queues and Option/Alt+Enter steers). Read by people; edited with Edit.
 */
export const CaretakerSettingsKind = CaretakerSettingsKindV1.evolve(
	(e) =>
		e
			.addState("sendKeys", SendKeys)
			.addMethod("setSendKeys", obj({ sendKeys: SendKeys }), SendKeys)
			.changeTick("read", { gives: ["enabled", "days", "sendKeys"] })
			.changeTick("edit", { gives: ["read", "setEnabled", "setDays", "setSendKeys"] }),
	{ input: obj({ enabled: opt(bool()), days: opt(CleanupDays), sendKeys: opt(SendKeys) }) },
);

/** A settings thing's id. */
export type CaretakerSettingsId = IdOf<typeof CaretakerSettingsKind>;
