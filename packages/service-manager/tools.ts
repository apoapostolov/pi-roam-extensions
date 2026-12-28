// The agents' service tools (`apo__service_manager__tools__*`): each reads and writes the project's .pi-service.json through
// the conversation's environment (`api.env`), so the project at the folder the conversation works in is the one it
// acts on. Registration and detection are shared with the server (`detect.ts`, `service-file.ts`).

import { bool, invalid, obj, opt } from "@earendil-works/pi-roam/v1";
import { answered, type CodeModeTool, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	type ServiceModifyArgs as ModifyArgs,
	type ProjectEnv,
	SERVICE_FILE,
	SERVICE_FILE_VERSION,
	type ServiceEntry,
	type ServiceFile,
	type ServiceId,
	ServiceListed,
	ServiceModified,
	ServiceModifyArgs,
	ServiceRegistered,
} from "./contract.ts";
import { detectServices } from "./detect.ts";
import { SERVICE_LIST, SERVICE_MODIFY, SERVICE_REGISTER } from "./names.ts";
import { absoluteFolder, mergeServices, modifyService, readServiceFile, writeServiceFile } from "./service-file.ts";

/** The conversation's environment and its folder, or a refusal when there is no environment. */
async function folderOf(api: { readonly env?: unknown }, context: Parameters<typeof detectServices>[2]) {
	if (api.env === undefined) throw invalid("args", "service: this conversation has no working folder");
	const env = api.env as ProjectEnv;
	return { env, folder: await absoluteFolder(env, ".", context) };
}

/** The service tools for a session's agent, in the order the switches list them. */
export function serviceTools(): CodeModeTool[] {
	return [registerTool(), modifyTool(), listTool()];
}

function registerTool() {
	return defineTool({
		name: SERVICE_REGISTER,
		description:
			"Detects the web services in the project the conversation works in (Node frameworks: Vite, Next, Nuxt, Astro, " +
			"SvelteKit, React, Vue, Angular, Remix, Gatsby, plain servers; workspace monorepos; Django) and registers them " +
			"in its .pi-service.json. Without `replace`, services already listed in the file are kept as they are and only " +
			"missing ones are added. Answers `{ folder, file, added, services, detected }`.",
		parameters: obj({ replace: opt(bool()) }),
		structuredOutputSchema: ServiceRegistered,
		execute: async (args, api, context) => {
			const { env, folder } = await folderOf(api, context);
			const detected = await detectServices(env, folder, context);
			const read = await readServiceFile(env, folder, context);
			if (read.kind === "failed") throw invalid("args", `service: ${read.error}`);
			if (read.kind === "invalid") throw invalid("args", `service: ${SERVICE_FILE} is invalid: ${read.problem}`);
			const base: ServiceFile = read.kind === "ready" ? read.file : { version: SERVICE_FILE_VERSION, services: [] };
			let next = base;
			let added: ServiceId[] = [];
			if (args.replace === true) {
				next = { version: SERVICE_FILE_VERSION, services: [...detected] };
				added = detected.map((service) => service.id);
			} else {
				const merged = mergeServices(base, detected);
				next = merged.file;
				added = merged.added;
			}
			if ((added.length > 0 || args.replace === true || read.kind === "missing") && next.services.length > 0) {
				await writeServiceFile(env, folder, next, context);
			}
			return answered({
				folder,
				file: SERVICE_FILE,
				added,
				services: next.services,
				detected,
			});
		},
	});
}

function modifyTool() {
	return defineTool({
		name: SERVICE_MODIFY,
		description:
			"Adds, changes or removes one service in the project's .pi-service.json: `id` names it; `command` and `port` " +
			"are needed to add a new one; `name`, `folder`, `open` (the path the preview opens) and `env` are optional; " +
			"`remove: true` takes it out. Fields left out of an existing service keep their values. Answers " +
			"`{ folder, file, service, services }`.",
		parameters: ServiceModifyArgs,
		structuredOutputSchema: ServiceModified,
		execute: async (args, api, context) => {
			const { env, folder } = await folderOf(api, context);
			const read = await readServiceFile(env, folder, context);
			if (read.kind === "failed") throw invalid("args", `service: ${read.error}`);
			if (read.kind === "invalid") throw invalid("args", `service: ${SERVICE_FILE} is invalid: ${read.problem}`);
			const base: ServiceFile = read.kind === "ready" ? read.file : { version: SERVICE_FILE_VERSION, services: [] };
			const modified = modifyService(base, args as ModifyArgs);
			if (!modified.ok) throw invalid("args", `service: ${modified.problem}`);
			if (!(args.remove === true && modified.service === null && read.kind !== "ready")) {
				await writeServiceFile(env, folder, modified.file, context);
			}
			return answered({
				folder,
				file: SERVICE_FILE,
				service: modified.service,
				services: modified.file.services,
			});
		},
	});
}

function listTool() {
	return defineTool({
		name: SERVICE_LIST,
		description:
			"Reads the project's .pi-service.json and what detection finds in the project the conversation works in. " +
			"Answers `{ folder, file, status, problem?, services, detected }`: status is ready, missing or invalid.",
		parameters: obj({}),
		structuredOutputSchema: ServiceListed,
		// Text only as a parameter: no comma between the members accidentally.
		execute: async (_args, api, context) => {
			const { env, folder } = await folderOf(api, context);
			const read = await readServiceFile(env, folder, context);
			const detected: ServiceEntry[] = await detectServices(env, folder, context);
			const services = read.kind === "ready" ? read.file.services : [];
			const status = read.kind === "ready" ? "ready" : read.kind === "missing" ? "missing" : "invalid";
			const problem = read.kind === "invalid" ? read.problem : read.kind === "failed" ? read.error : undefined;
			return answered({
				folder,
				file: SERVICE_FILE,
				status,
				...(problem === undefined ? {} : { problem }),
				services,
				detected,
			});
		},
	});
}
