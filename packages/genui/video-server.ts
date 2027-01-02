import {
	allow,
	constant,
	deny,
	type FacetHost,
	invalid,
	isChordError,
	ManagedThingsList,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { VideoTargetKind, VideoVimeoKind, VideoYoutubeKind } from "./connection-contract.ts";
import { fetchVideo, VideoProviderError, VideoTargetStore } from "./video-connection.ts";
import { VideoSearch } from "./video-contract.ts";
import { factsFrom, videoTarget } from "./videos.ts";

export function serveVideoSearch(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		VideoSearch,
		(_params, principal, _admitted, self) => {
			if (principal.kind !== "worker") throw invalid("args", "genui: worker required");
			const list = (kind: typeof VideoTargetKind.name) =>
				self.get(ManagedThingsList, { workspace: principal.session, kind, from: "" });
			const targets = list(VideoTargetKind.name);
			const youtube = list(VideoYoutubeKind.name);
			const vimeo = list(VideoVimeoKind.name);
			return {
				find: async ({ target }, ctx) => {
					const video = videoTarget(target);
					if (video === null || video.target !== target) throw invalid("args", "genui: invalid video target");
					const endpointWatch = await (video.site === "youtube" ? youtube : vimeo).list.watch(ctx);
					let endpointRows: typeof endpointWatch.value.rows;
					try {
						endpointRows = endpointWatch.value.rows.filter((row) => !row.hidden);
					} finally {
						await endpointWatch.stop();
					}
					const endpoint = endpointRows.at(-1);
					if (endpoint === undefined || endpointRows.filter((row) => row.level === endpoint.level).length !== 1)
						throw invalid("args", "genui: missing or ambiguous video provider connection");
					const targetWatch = await targets.list.watch(ctx);
					let rows: typeof targetWatch.value.rows;
					try {
						rows = targetWatch.value.rows.filter((row) => !row.hidden);
					} finally {
						await targetWatch.stop();
					}
					const matching: (typeof rows)[number][] = [];
					for (const row of rows) {
						const stored = await (await ctx.get(VideoTargetStore, {})).get({ thing: row.thing }, ctx);
						if (stored === "") throw invalid("args", "genui: video connection has no target");
						if (stored === target) matching.push(row);
					}
					const selected = matching.at(-1);
					if (selected === undefined || matching.filter((row) => row.level === selected.level).length !== 1)
						throw invalid("args", "genui: missing or ambiguous video target connection");
					try {
						return factsFrom(await fetchVideo(endpoint.thing, selected.thing, target, ctx), video.site);
					} catch (error) {
						if (ctx.abortSignal?.aborted || isChordError(error, "invalid") || isChordError(error, "forbidden"))
							throw error;
						if (error instanceof VideoProviderError)
							return `Video metadata is unavailable: the provider returned HTTP ${error.status}.`;
						return "Video metadata is unavailable: the provider did not answer.";
					}
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "worker" ? allow({}) : deny("genui: video search is for session agents")),
		},
	);
}
