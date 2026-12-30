// The worker facet: the Humanizer tools behind their switches, and the one standing line that tells an agent writing
// a document for people to run them. The line is there only while the check tool is given here.

import { agentKind, defineFacet } from "@earendil-works/pi-roam/v1";
import { defineExtension, section } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, switchedTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { HumanizerToolsKind } from "./contract.ts";
import { humanizerPlugin } from "./plugin.ts";
import { DESCRIPTION, INSTRUCTIONS, STANDING } from "./tool-copy.ts";
import { CHECK_TOOL, humanizerTools } from "./tools.ts";

export default defineFacet((_host, self) => {
	self.contribute(HarnessPlugins, [
		defineExtension({
			name: humanizerPlugin.id("standing"),
			sections: [
				section("humanizer", ({ agent }) =>
					agent.callable.some(({ name }) => name === CHECK_TOOL) ? STANDING : undefined,
				),
			],
		}),
	]);
	// The tools themselves: named under the kind, each only while its switch is on, with people's Settings for the
	// switches (no tools for the switches themselves).
	switchedTools(self, HumanizerToolsKind, humanizerTools(), {
		name: agentKind(HumanizerToolsKind.name),
		description: DESCRIPTION,
		instructions: INSTRUCTIONS,
	});
});
