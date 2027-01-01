// The plugin's data-only contract: the drag type its moved rows carry, and its settings thing (one seeded
// configuration thing in Pi holding whether a lossy move skips the what-if confirmation; off by default).

import { bool, editor, type IdOf, method, obj, opt, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { dragToMovePlugin } from "./plugin.ts";

/**
 * The drag type (DataTransfer MIME) a coding-rail row carries while a session is dragged: set where the drag starts,
 * read by drop targets of this plugin or another one. The value is the dragged session's workspace id.
 */
export const MOVE_DRAG_TYPE = "application/x-apo-drag-to-move";

/** Whether a move that leaves things behind skips its what-if confirmation until a person turns it on: off. */
export const DEFAULT_SKIP_CONFIRM = false;

/**
 * Drag to Move's settings (apo.drag-to-move.settings), one seeded configuration thing in Pi: whether a drop that
 * would leave inherited things, people or group uses behind moves without the confirmation dialog. Off by default.
 */
export const DragToMoveSettingsKind = dragToMovePlugin.thing("settings", {
	version: 1,
	state: { skipConfirm: bool() },
	methods: {
		/** Turns moving without a confirmation on or off; answers the value now. */
		setSkipConfirm: method(obj({ skipConfirm: bool() }), bool()),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["skipConfirm"],
			atLeast: viewer,
		},
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["read", "setSkipConfirm"],
			atLeast: editor,
		},
	},
	input: obj({ skipConfirm: opt(bool()) }),
	seed: { name: "Drag to Move", input: {} },
});

/** A settings thing's id. */
export type DragToMoveSettingsId = IdOf<typeof DragToMoveSettingsKind>;
