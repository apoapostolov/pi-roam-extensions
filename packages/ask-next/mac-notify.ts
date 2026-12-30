// The macOS banner and system alert sound for an Ask & Next request. The bundled notifier app carries the Ask & Next
// icon and Glass sound; if it cannot run (an older Mac, a missing Notification Center), the words fall back to
// `osascript`. In both cases the words travel as arguments, never inside a script or shell, so quotes cannot break them.

/** The system sound that comes with the banner. */
export const SOUND = "Glass";

/** The already-allowed system sender whose notification permission the helper borrows. */
export const SENDER = "com.apple.ScriptEditor2";

const SCRIPT = [
	"on run argv",
	`display notification (item 2 of argv) with title (item 1 of argv) sound name "${SOUND}"`,
	"end run",
].join("\n");

/** The arguments of `osascript`, in order: the script, then the title and the body after `--`, which ends its options. */
export function notifyArgs(title: string, body: string): readonly string[] {
	return ["-e", SCRIPT, "--", title, body];
}

/** A value that NSUserDefaults would read as a property list or an option is prefixed with a backslash, which the notifier strips. */
function defaultsValue(value: string): string {
	return /^[[({"'<-]/.test(value) ? `\\${value}` : value;
}

/** The arguments of the bundled notifier: the title, body, sender, the transparent Ask & Next icon and Glass sound. */
export function notifierArgs(title: string, body: string, appIcon: string): readonly string[] {
	return [
		"-title",
		defaultsValue(title),
		"-message",
		defaultsValue(body),
		"-sender",
		SENDER,
		"-appIcon",
		appIcon,
		"-sound",
		SOUND,
	];
}
