// The macOS banner and system alert sound for an Ask & Next request: the words travel as osascript arguments,
// never inside the script, so quotes in a question cannot break the call.

/** The system sound that comes with the banner. */
export const SOUND = "Glass";

const SCRIPT = [
	"on run argv",
	`display notification (item 2 of argv) with title (item 1 of argv) sound name "${SOUND}"`,
	"end run",
].join("\n");

/** The arguments of `osascript`, in order: the script, then the title and the body after `--`, which ends its options. */
export function notifyArgs(title: string, body: string): readonly string[] {
	return ["-e", SCRIPT, "--", title, body];
}
