// Caretaker's data contract: its settings kind, one seeded configuration thing in Pi holding the automatic cleanup
// switch (off by default) and the age archived sessions are deleted after (30 days by default). Data only, so every
// facet imports it.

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

/**
 * The plugin's settings (`apo.caretaker.settings`), one seeded configuration thing in Pi: whether archived sessions are
 * cleaned up automatically (off by default) and the age they are deleted after (30 days by default). Read by people;
 * edited with Edit.
 */
export const CaretakerSettingsKind = caretakerPlugin.thing("settings", {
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

/** A settings thing's id. */
export type CaretakerSettingsId = IdOf<typeof CaretakerSettingsKind>;
