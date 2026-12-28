// The plugin on a session's worker: the genui tools kind's harness part (target §6). The nearest genui tools thing
// held with Use decides what the agents get: `show` as long as its own switch is on, and the block kinds switched on
// there (the catalog on demand lists only those; a board using another is refused). A switch flip is followed
// (`againWhen`), so the next request has the new tool and guide; a call is checked again (its thing still the nearest,
// live, with Use, and `show` on now), so a call the model emitted before the switch flipped is refused.

import { type Context, defineFacet, forbidden, until, withTicks } from "@earendil-works/pi-roam/v1";
import { againWhen, type HarnessTool, type HeldThing, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { BLOCK_KINDS } from "./blocks.ts";
import { GENUI_SWITCHES, type GenuiToolsId, GenuiToolsKind } from "./contract.ts";
import { GENUI_DESCRIPTION, genuiGuidance, genuiInstructions, photosOffered } from "./guide.ts";
import {
	GENUI_ASSISTANT,
	GENUI_BLOCK_GUIDE,
	GENUI_BOARD_PAGE,
	GENUI_BOARDS,
	GENUI_CHECK_RENDER,
	GENUI_DASHBOARD,
	GENUI_FIND_PHOTOS,
	GENUI_MARKET_HISTORY,
	GENUI_PROMPT_IDEAS,
	GENUI_RECIPES,
	GENUI_SAVE_RECIPE,
	GENUI_SHOW,
	GENUI_STANDIN_PHOTOS,
	GENUI_VIDEOS,
} from "./names.ts";
import {
	assistantTool,
	blockGuideTool,
	boardPageTool,
	boardsTool,
	capabilityTool,
	dashboardTool,
	marketTool,
	photosTool,
	promptIdeasTool,
	recipesTool,
	saveRecipeTool,
	showTool,
	standinTool,
	videosTool,
} from "./tools.ts";

/** A genui tools thing the agent holds. */
type Held = HeldThing<typeof GenuiToolsKind>;

export default defineFacet((_host, self) => {
	// The thing the part was last given as the nearest: a nearer one made since (or none held any more) calls the part
	// again, and a tool built from the one before refuses its call from then on.
	let nearestNow: GenuiToolsId | undefined;
	const inEffect = (thing: GenuiToolsId) => thing === nearestNow;
	thingHarness(self, GenuiToolsKind, (things) => {
		const nearest = things.at(-1);
		nearestNow = nearest?.thing;
		const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
		if (nearest === undefined || use === undefined) return {};
		const disabled = use.disabled.value;
		const enabled = BLOCK_KINDS.filter((kind) => !disabled.includes(kind));
		const showOn = !disabled.includes("show");
		const advancedOn = !disabled.includes("advancedCharts");
		const photosOn = photosOffered(enabled);
		// show draws the board; find-photos (with a photo block switched on) finds the photos it shows.
		/** A tool beside show: offered while show and its own switch are on; refuses at the call if flipped off since. */
		const on = (tool: string) => (off: readonly string[]) => !off.includes("show") && !off.includes(tool);
		const has = (tool: string) => !(disabled as readonly string[]).includes(tool);
		const tools: HarnessTool[] = showOn
			? [
					guarded(showTool(enabled, advancedOn), nearest, inEffect, GENUI_SHOW, (off) => !off.includes("show")),
					...(has("check_render_capability")
						? [
								guarded(
									capabilityTool(enabled),
									nearest,
									inEffect,
									GENUI_CHECK_RENDER,
									on("check_render_capability"),
								),
							]
						: []),
					...(has("block_guide")
						? [
								guarded(
									blockGuideTool(enabled, advancedOn),
									nearest,
									inEffect,
									GENUI_BLOCK_GUIDE,
									on("block_guide"),
								),
							]
						: []),
					...(has("market_history")
						? [guarded(marketTool(), nearest, inEffect, GENUI_MARKET_HISTORY, on("market_history"))]
						: []),
					...(has("standin_photos")
						? [guarded(standinTool(), nearest, inEffect, GENUI_STANDIN_PHOTOS, on("standin_photos"))]
						: []),
					...(has("recipes") ? [guarded(recipesTool(), nearest, inEffect, GENUI_RECIPES, on("recipes"))] : []),
					...(has("save_recipe")
						? [guarded(saveRecipeTool(), nearest, inEffect, GENUI_SAVE_RECIPE, on("save_recipe"))]
						: []),
					...(has("videos") ? [guarded(videosTool(), nearest, inEffect, GENUI_VIDEOS, on("videos"))] : []),
					...(has("board_page")
						? [guarded(boardPageTool(enabled, advancedOn), nearest, inEffect, GENUI_BOARD_PAGE, on("board_page"))]
						: []),
					...(has("prompt_ideas")
						? [guarded(promptIdeasTool(), nearest, inEffect, GENUI_PROMPT_IDEAS, on("prompt_ideas"))]
						: []),
					...(has("assistant")
						? [guarded(assistantTool(), nearest, inEffect, GENUI_ASSISTANT, on("assistant"))]
						: []),
					...(has("dashboard")
						? [guarded(dashboardTool(enabled, advancedOn), nearest, inEffect, GENUI_DASHBOARD, on("dashboard"))]
						: []),
					...(has("boards")
						? [guarded(boardsTool(enabled, advancedOn), nearest, inEffect, GENUI_BOARDS, on("boards"))]
						: []),
					...(photosOn && has("find_photos")
						? [
								guarded(
									photosTool(),
									nearest,
									inEffect,
									GENUI_FIND_PHOTOS,
									(off) =>
										!off.includes("show") &&
										!off.includes("find_photos") &&
										photosOffered(BLOCK_KINDS.filter((kind) => !off.includes(kind))),
								),
							]
						: []),
				]
			: [];
		return {
			description: GENUI_DESCRIPTION,
			instructions: genuiInstructions(enabled, advancedOn),
			tools,
			prompt: showOn ? [{ key: "genui", render: () => genuiGuidance(photosOn) }] : [],
			again: againWhen([use.disabled], (off) => GENUI_SWITCHES.filter((name) => off.includes(name)).join(",")),
		};
	});
});

/**
 * `tool` offered to the model, refusing a call once `held` is no longer the thing in effect, its reference no longer
 * gives the agents Use, or `allowed` says the switches off at the call no longer leave the tool on.
 */
function guarded(
	tool: HarnessTool,
	held: Held,
	inEffect: (thing: GenuiToolsId) => boolean,
	name: string,
	allowed: (disabled: readonly string[]) => boolean,
): HarnessTool {
	return {
		...tool,
		execute: async (args, api, context) => {
			// Loading (a link down a moment, a reload) says nothing about access: the call waits until it settles. In
			// every other state but live the grant and the switches are only their last values: refused, on purpose.
			if (held.ref.state.value.kind === "loading") await settled(held, context);
			if (!inEffect(held.thing)) throw forbidden(`${name} comes from GenUI settings no longer in effect`);
			const use = held.ref.state.value.kind === "live" ? withTicks(held.ref, "use") : undefined;
			if (use === undefined) throw forbidden(`${name} is no longer given here`);
			if (!allowed(use.disabled.value)) throw forbidden(`${name} is switched off here`);
			return tool.execute(args, api, context);
		},
	} as HarnessTool;
}

/**
 * Waits until `held`'s reference leaves `loading` (its reference ending ends the wait too); rejects only with
 * `context`'s abort reason.
 */
async function settled(held: Held, context: Context): Promise<void> {
	try {
		await until(held.ref.state, (now) => now.kind !== "loading", context);
	} catch {
		context.abortSignal?.throwIfAborted();
	}
}
