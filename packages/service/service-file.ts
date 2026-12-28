// The `.pi-service.json` file: reading it back with clear problems, writing it, merging detected services and
// applying a modification. Pure except for the three small file helpers over a machine's environment; both the
// server and the agents' worker tools share it.

import type { Context } from "@earendil-works/pi-roam/v1";
import {
	type ProjectEnv,
	SERVICE_FILE,
	SERVICE_FILE_VERSION,
	SERVICE_ID_PATTERN,
	type ServiceEntry,
	type ServiceFile,
	type ServiceId,
	type ServiceModifyArgs,
} from "./contract.ts";

/** What reading a project's service file found. */
export type ServiceFileRead =
	| { readonly kind: "ready"; readonly file: ServiceFile }
	| { readonly kind: "missing" }
	| { readonly kind: "invalid"; readonly problem: string }
	| { readonly kind: "failed"; readonly error: string };

/** A service entry as parsed, or why it is not one. */
type ParsedEntry =
	| { readonly ok: true; readonly entry: ServiceEntry }
	| { readonly ok: false; readonly problem: string };

/** The folder a service entry gives, relative with `/` separators and never above the project; `undefined` when invalid. */
export function normalizeFolder(folder: string): string | undefined {
	const text = folder.trim().replace(/\\/g, "/");
	if (text === "" || text === ".") return ".";
	if (text.startsWith("/") || /^[A-Za-z]:\//.test(text)) return undefined;
	const parts = text.split("/").filter((part) => part !== "" && part !== ".");
	if (parts.length === 0 || parts.some((part) => part === "..")) return undefined;
	return parts.join("/");
}

/** The path a preview opens, starting with `/`; `/` when none was given. */
export function normalizeOpen(open: string | undefined): string {
	const text = (open ?? "").trim();
	if (text === "") return "/";
	return text.startsWith("/") ? text : `/${text}`;
}

/** One failed entry, its problem naming it. */
function bad(problem: string): ParsedEntry {
	return { ok: false, problem };
}

/** One service entry parsed from the file, every optional field left out when absent. */
function parseEntry(value: unknown, at: number): ParsedEntry {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		return bad(`services[${at}] must be an object.`);
	}
	const record = value as Record<string, unknown>;
	const id = record.id;
	if (typeof id !== "string" || !new RegExp(SERVICE_ID_PATTERN).test(id)) {
		return bad(`services[${at}].id must be lowercase letters, digits and dashes (1 to 40 characters).`);
	}
	const command = record.command;
	if (typeof command !== "string" || command.trim() === "") {
		return bad(`Service "${id}": command must be a non-empty string.`);
	}
	const port = record.port;
	if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) {
		return bad(`Service "${id}": port must be a whole number from 1 to 65535.`);
	}
	let folder: string | undefined;
	if (record.folder !== undefined) {
		if (typeof record.folder !== "string") return bad(`Service "${id}": folder must be a string.`);
		folder = normalizeFolder(record.folder);
		if (folder === undefined) {
			return bad(`Service "${id}": folder must be a relative path inside the project.`);
		}
	}
	let name: string | undefined;
	if (record.name !== undefined) {
		if (typeof record.name !== "string") return bad(`Service "${id}": name must be a string.`);
		name = record.name.trim().slice(0, 120);
		if (name === "") name = undefined;
	}
	let open: string | undefined;
	if (record.open !== undefined) {
		if (typeof record.open !== "string") return bad(`Service "${id}": open must be a string.`);
		open = normalizeOpen(record.open);
	}
	let env: Record<string, string> | undefined;
	if (record.env !== undefined) {
		if (typeof record.env !== "object" || record.env === null || Array.isArray(record.env)) {
			return bad(`Service "${id}": env must be an object of string values.`);
		}
		env = {};
		for (const [key, each] of Object.entries(record.env as Record<string, unknown>)) {
			if (typeof each !== "string") return bad(`Service "${id}": env.${key} must be a string.`);
			env[key] = each.slice(0, 2000);
		}
		if (Object.keys(env).length === 0) env = undefined;
	}
	return {
		ok: true,
		entry: {
			id: id as ServiceId,
			command: command.trim().slice(0, 2000),
			port,
			...(name === undefined ? {} : { name }),
			...(folder === undefined ? {} : { folder }),
			...(open === undefined ? {} : { open }),
			...(env === undefined ? {} : { env }),
		},
	};
}

/** What parsing a service file found: the file, or the problem a person reads. */
export type ParsedServiceFile =
	| { readonly ok: true; readonly file: ServiceFile }
	| { readonly ok: false; readonly problem: string };

/** Parses the text of a `.pi-service.json`: its version and services, every entry checked. */
export function parseServiceFile(text: string): ParsedServiceFile {
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch (error) {
		return {
			ok: false,
			problem: `The file is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
		};
	}
	if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
		return { ok: false, problem: "The file must hold one JSON object." };
	}
	const record = raw as Record<string, unknown>;
	const version = record.version === undefined ? SERVICE_FILE_VERSION : record.version;
	if (version !== SERVICE_FILE_VERSION) {
		return {
			ok: false,
			problem: `Unsupported version ${String(version)}: this plugin reads version ${SERVICE_FILE_VERSION}.`,
		};
	}
	if (!Array.isArray(record.services)) {
		return { ok: false, problem: "`services` must be an array." };
	}
	const services: ServiceEntry[] = [];
	const seen = new Set<string>();
	for (let at = 0; at < record.services.length; at++) {
		const parsed = parseEntry(record.services[at], at);
		if (!parsed.ok) return parsed;
		if (seen.has(parsed.entry.id)) {
			return { ok: false, problem: `Service "${parsed.entry.id}" is listed twice.` };
		}
		seen.add(parsed.entry.id);
		services.push(parsed.entry);
	}
	return { ok: true, file: { version: SERVICE_FILE_VERSION, services } };
}

/** The text the service file is written as: two-space JSON, one trailing newline. */
export function formatServiceFile(file: ServiceFile): string {
	return `${JSON.stringify({ version: file.version, services: file.services }, null, 2)}\n`;
}

/** Adds every detected service whose id the file does not have yet, keeping the file's entries as written. */
export function mergeServices(
	file: ServiceFile,
	detected: readonly ServiceEntry[],
): { readonly file: ServiceFile; readonly added: ServiceId[] } {
	const have = new Set(file.services.map((service) => service.id));
	const added: ServiceId[] = [];
	const services = [...file.services];
	for (const service of detected) {
		if (have.has(service.id)) continue;
		have.add(service.id);
		added.push(service.id);
		services.push(service);
	}
	return { file: { version: file.version, services }, added };
}

/** The outcome of modifying a service file. */
export type ModifiedService =
	| { readonly ok: true; readonly file: ServiceFile; readonly service: ServiceEntry | null }
	| { readonly ok: false; readonly problem: string };

/**
 * Applies a modification: removes `id` with `remove: true`, updates its fields otherwise, or adds it when the file
 * has none of that id (`command` and `port` then required).
 */
export function modifyService(file: ServiceFile, args: ServiceModifyArgs): ModifiedService {
	if (args.remove === true) {
		return {
			ok: true,
			file: { version: file.version, services: file.services.filter((service) => service.id !== args.id) },
			service: null,
		};
	}
	const index = file.services.findIndex((service) => service.id === args.id);
	const before = index === -1 ? undefined : file.services[index];
	if (before === undefined && (args.command === undefined || args.port === undefined)) {
		return { ok: false, problem: `Service "${args.id}" is not in the file: command and port are needed to add it.` };
	}
	const merged: Record<string, unknown> = {
		...(before ?? {}),
		id: args.id,
		command: args.command ?? before?.command,
		port: args.port ?? before?.port,
		...(args.name === undefined ? {} : { name: args.name }),
		...(args.folder === undefined ? {} : { folder: args.folder }),
		...(args.open === undefined ? {} : { open: args.open }),
		...(args.env === undefined ? {} : { env: args.env }),
	};
	const parsed = parseEntry(merged, index === -1 ? file.services.length : index);
	if (!parsed.ok) return parsed;
	const services = [...file.services];
	if (index === -1) services.push(parsed.entry);
	else services[index] = parsed.entry;
	return { ok: true, file: { version: file.version, services }, service: parsed.entry };
}

/** Full path `parts` joined on `env`, or an Error with the machine's words. */
export async function joinPath(env: ProjectEnv, parts: string[], context: Context): Promise<string> {
	const joined = await env.joinPath(parts, context);
	if (!joined.ok) throw new Error(`can't join ${parts.join("/")}: ${joined.error.message}`);
	return joined.value;
}

/** The absolute folder `path` as the environment spells it. */
export async function absoluteFolder(env: ProjectEnv, path: string, context: Context): Promise<string> {
	const placed = await env.absolutePath(path, context);
	if (!placed.ok) throw new Error(`can't resolve ${path}: ${placed.error.message}`);
	return placed.value;
}

/** The full path of the service file in `folder`. */
export async function serviceFilePath(env: ProjectEnv, folder: string, context: Context): Promise<string> {
	return joinPath(env, [folder, SERVICE_FILE], context);
}

/** Reads `folder`'s service file: ready, missing, invalid or a read that failed. */
export async function readServiceFile(env: ProjectEnv, folder: string, context: Context): Promise<ServiceFileRead> {
	const path = await serviceFilePath(env, folder, context);
	const read = await env.readTextFile(path, context);
	if (!read.ok) {
		if (read.error.code === "not_found") return { kind: "missing" };
		return { kind: "failed", error: read.error.message };
	}
	const parsed = parseServiceFile(read.value);
	return parsed.ok ? { kind: "ready", file: parsed.file } : { kind: "invalid", problem: parsed.problem };
}

/** Writes `folder`'s service file; an Error with the machine's words when it can't be written. */
export async function writeServiceFile(
	env: ProjectEnv,
	folder: string,
	file: ServiceFile,
	context: Context,
): Promise<void> {
	const path = await serviceFilePath(env, folder, context);
	const written = await env.writeFile(path, formatServiceFile(file), context);
	if (!written.ok) throw new Error(`can't write ${SERVICE_FILE}: ${written.error.message}`);
}
