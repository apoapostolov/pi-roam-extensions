// Typing "/genui" at the start of a message: the composer part intercepts the send (Enter) and opens the preset
// page in the command menu instead; the "/" completion offers it beside the prompt templates and /compact.

import { PRESET_NAMES, type PresetName } from "./presets.ts";

/** What a typed /genui asks: an optional preset and scope; both words in any order ("/genui minimal", "/genui project"). */
export type GenuiTypedCommand = {
	readonly preset?: PresetName;
	readonly scope?: "project" | "session";
};

/** The typed /genui command in `text`, or undefined while `text` is not exactly it (other text, unknown word). */
export function genuiCommandOf(text: string): GenuiTypedCommand | undefined {
	const match = /^\s*\/genui(?:\s+(\S+))?(?:\s+(\S+))?\s*$/i.exec(text);
	if (match === null) return undefined;
	const words = [match[1], match[2]]
		.filter((word): word is string => word !== undefined)
		.map((word) => word.toLowerCase());
	let preset: PresetName | undefined;
	let scope: "project" | "session" | undefined;
	for (const word of words) {
		if ((PRESET_NAMES as readonly string[]).includes(word)) {
			if (preset !== undefined) return undefined;
			preset = word as PresetName;
		} else if (word === "project" || word === "session") {
			if (scope !== undefined) return undefined;
			scope = word;
		} else {
			return undefined;
		}
	}
	return { preset, scope };
}
