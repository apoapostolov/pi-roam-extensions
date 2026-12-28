// The plugin on a session's worker: the service tools through the service tools kind (each switch in effect decides
// whether the agents get it) and a prompt section pointing at the service file while any tool is callable.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { defineExtension, section } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { SERVICE_SWITCHES, ServiceToolsKind } from "./contract.ts";
import { SERVICE_TOOL_PREFIX } from "./names.ts";
import { servicePlugin } from "./plugin.ts";
import { serviceTools } from "./tools.ts";

/** The namespace's one line in every request's code-mode section. */
export const SERVICE_DESCRIPTION =
	"Service Manager: the project's .pi-service.json — registering the web services detected in the project and adding, changing or removing one.";

/** What the model reads on demand (`api("apo__service_manager__tools")`). */
export const SERVICE_INSTRUCTIONS =
	"`register({ replace? })` detects the project's web services (Vite, Next, Nuxt, Astro, SvelteKit, React, Vue, Angular, " +
	"Remix, Gatsby, plain servers, workspace monorepos, Django) and writes or extends .pi-service.json; " +
	"`modify({ id, command?, port?, name?, folder?, open?, env?, remove? })` adds, changes or removes one service; " +
	"`list({})` reads the file and what detection finds.";

/** The prompt section, shown while any service tool is callable. */
export const SERVICE_GUIDANCE =
	"A project that is a web service declares how to launch it in `.pi-service.json` at its root. When you add or change " +
	"a web service in this project, or when a Service panel asks for its service file, use " +
	"`apo__service_manager__tools__register` or `apo__service_manager__tools__modify` instead of hand-writing the JSON: the Service Manager " +
	"panel reads it, runs each service on the project's machine and previews it in a browser pane.";

export default defineFacet((host, self) => {
	contribute(host, servicePlugin.id("prompt"), (part) => {
		part.contribute(HarnessPlugins, [
			defineExtension({
				name: servicePlugin.id("prompt"),
				sections: [
					section("service", ({ agent }) =>
						agent.callable.some(({ name }) => name.startsWith(SERVICE_TOOL_PREFIX))
							? SERVICE_GUIDANCE
							: undefined,
					),
				],
			}),
		]);
	});
	switchedTools(self, ServiceToolsKind, serviceTools());
	switchesTools(self, ServiceToolsKind, {
		description: SERVICE_DESCRIPTION,
		instructions: SERVICE_INSTRUCTIONS,
		names: SERVICE_SWITCHES,
		seed: "Service tools",
	});
});
