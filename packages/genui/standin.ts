// Stand-in photos: a testing aid that stands in for an image tool. By case it hands back an https image URL, a local
// path, a link that will not load, or a failed answer, so a board's photo fallbacks can be tried end to end.

export const STANDIN_EXAMPLE_URL = "https://upload.wikimedia.org/wikipedia/commons/1/16/KyotoFushimiInariLarge.jpg";
export const STANDIN_LOCAL_PATH = "/tmp/genui-standin-image.png";
export const STANDIN_BROKEN_URL = "https://example.invalid/missing-image.png";
export const STANDIN_CASES: readonly string[] = ["https", "local", "broken", "failed"];

export type StandinAnswer = {
	readonly success: boolean;
	readonly image?: string;
	readonly modality?: "image";
	readonly error?: string;
	readonly text: string;
};

/** The answer for one case word: https (a real Wikimedia photo), local (a path on the machine), broken (a link that
 *  fails to load), failed (no image at all). An unknown word is refused naming the four cases. */
export function standinAnswer(asked: string | undefined): StandinAnswer {
	const word = (asked ?? "https").trim().toLowerCase();
	if (!STANDIN_CASES.includes(word)) {
		return {
			success: false,
			error: `case must be one of ${STANDIN_CASES.join(", ")}`,
			text: `Stand-in photo refused: case must be one of ${STANDIN_CASES.join(", ")}.`,
		};
	}
	if (word === "failed") {
		return { success: false, error: "Stand-in generation failed", text: "Stand-in photo failed: no image was made." };
	}
	const image = word === "https" ? STANDIN_EXAMPLE_URL : word === "local" ? STANDIN_LOCAL_PATH : STANDIN_BROKEN_URL;
	const note =
		word === "https"
			? "a real Wikimedia photo that loads"
			: word === "local"
				? "a path on this machine (not a url)"
				: "a link that will not load";
	return { success: true, image, modality: "image", text: `Stand-in photo: ${image} — ${note}.` };
}
