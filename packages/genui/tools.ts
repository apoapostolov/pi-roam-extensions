// The agents' show tool (`apo__genui__tools__show`): draws a board in the reply by raising the board request from the
// asking conversation. The receipt comes back at once; what the person sends from the board arrives as their message.
// The tool is built with the block kinds switched on where the session works: a board using a kind switched off is
// refused before anything is raised.

import {
	arr,
	described,
	int,
	invalid,
	type JsonValue,
	obj,
	opt,
	SessionRequestReceipt,
	str,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { chord, raiseAsAgents } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { BLOCK_KINDS, type BlockKind, FOLLOW_UPS_MAX, MAX_BLOCKS } from "./blocks.ts";
import { FoundPhotos, type GenuiInput, GenuiRequest, PhotosSearch } from "./contract.ts";
import { GENUI_FIND_PHOTOS, GENUI_SHOW } from "./names.ts";
import { SHOW_USAGE, type ShowArgs, toShowInput } from "./parse.ts";
import { photoAnswer } from "./photos.ts";

/** The tool's answer: the request's receipt, or the usage text when called without blocks. */
const ShowReceipt = union([SessionRequestReceipt, obj({ usage: str() })]);

/** The show tool, for the block kinds switched on here (every kind when none is left out). */
export function showTool(enabled: readonly BlockKind[] = BLOCK_KINDS) {
	return defineTool({
		name: GENUI_SHOW,
		description:
			"Draws a board of visual, interactive blocks as a card under the reply: charts, kpis, tables, lists, timelines, " +
			"progress, callouts, steps, flash cards, quotes, and blocks the person answers with — checklist, form, " +
			"calculator, action buttons, suggestions. The person's response arrives in this conversation as their next " +
			'message. Read the block catalog with api("apo__genui__tools") before the first board (only the blocks switched ' +
			"on here are in it); call show({}) for usage. Returns a receipt at once.",
		parameters: obj({
			blocks: opt(arr(unknown(), { max: MAX_BLOCKS })),
			title: opt(str({ max: 120 })),
			follow_ups: opt(
				arr(obj({ label: str({ min: 1, max: 60 }), run: str({ min: 1, max: 1000 }) }), { max: FOLLOW_UPS_MAX }),
			),
		}),
		structuredOutputSchema: ShowReceipt,
		execute: async (args, _api, context) => {
			const parsed = toShowInput(args as ShowArgs, { enabled });
			if (parsed.kind === "refused") throw invalid("args", `genui: ${parsed.problem}`);
			if (parsed.kind === "usage") return answered({ usage: SHOW_USAGE });
			// The blocks are canonical JSON (readBoard writes plain values): what the request's input schema checks.
			const input = parsed.input as unknown as GenuiInput & JsonValue;
			return answered(await raiseAsAgents(GenuiRequest, { input, why: "" }, context));
		},
	});
}

/** What find_photos answers: the photos it found, and the same list as lines of text to read. */
const PhotosAnswer = obj({ photos: FoundPhotos, text: str() });

/** The find_photos tool: real photos for an images or image block, from the server's photo search. */
export function photosTool() {
	return defineTool({
		name: GENUI_FIND_PHOTOS,
		description:
			"Searches real photos of a place, landmark or thing to put in an images or image block. Returns { photos: " +
			"[{ url, caption, source, licence }], text }: https urls from Wikimedia Commons and Openverse, and Unsplash " +
			"when an access key is set in Settings, each checked to load. Never guess a photo url: call this, or use a " +
			"url the person gave.",
		parameters: obj({
			query: described(str({ min: 1, max: 120 }), "What to show, e.g. 'Lisbon Alfama', 'Pena Palace'."),
			limit: opt(described(int({ min: 1, max: 12 }), "How many photos at most (default 8).")),
		}),
		structuredOutputSchema: PhotosAnswer,
		replay: "safe",
		execute: async ({ query, limit }, _api, context) => {
			const found = await chord(
				async (ctx) => (await ctx.get(PhotosSearch, {})).find({ query, limit: limit ?? 8 }, ctx),
				context,
			);
			return answered(photoAnswer(query, found));
		},
	});
}
