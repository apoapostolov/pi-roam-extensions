// Reading the JSON value a codemode script returned from the tool result's text: the tool's text may carry notes
// after the value, so the first slice from the first `{` to a `}` that parses wins.

/** The first JSON value in a codemode tool result's text. */
export function jsonValue(text: string): unknown {
	const start = text.indexOf("{");
	if (start < 0) throw new Error(`no JSON value in: ${text}`);
	for (let at = text.indexOf("}", start); at >= 0; at = text.indexOf("}", at + 1)) {
		try {
			return JSON.parse(text.slice(start, at + 1));
		} catch {
			// a later close may end a whole JSON value
		}
	}
	throw new Error(`no complete JSON value in: ${text.slice(start)}`);
}
