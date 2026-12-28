// The Markdown editor on the server: each document's Markdown as a value of its own (`thingValue`), versioned and
// retired with the document, written whole by `write`. Nothing is kept in this facet's memory.
//
// roam-test: keeps no state

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { DocumentKind, DocumentMarkdown } from "./contract.ts";
import { markdownEditorPlugin } from "./plugin.ts";

/** A document's Markdown: empty until written. */
const Markdown = markdownEditorPlugin.thingValue(DocumentKind, "markdown", {
	version: 1,
	schema: DocumentMarkdown,
	empty: "",
});

export default defineFacet((host) => {
	thingServer(host, DocumentKind, {
		values: [Markdown],
		implement: ({ thing, self }) => {
			const markdown = Markdown.at(self, thing);
			return {
				markdown: () => markdown.value,
				writeText: async ({ markdown: next }, ctx) => {
					await markdown.update(() => next, ctx);
					return null;
				},
			};
		},
		// A new document's first Markdown (empty when the make gave none), before the commit that makes it.
		making: async ({ thing, input }, ctx) => {
			await Markdown.start(thing, input.markdown ?? "", ctx);
		},
	});
});
