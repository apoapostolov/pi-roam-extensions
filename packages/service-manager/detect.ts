// How a project that is a web service knows its services: detection of the common Node frameworks (Vite, Next, Nuxt,
// Astro, SvelteKit, React, Vue, Angular, Remix, Gatsby, plain servers) and their monorepo workspaces, and of Django.
// Pure reads through the machine's environment: the same code registers the service file on the server and through
// the agents' tools on the worker.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ProjectEnv, ServiceEntry } from "./contract.ts";

/** The built-in detector's name in `ServiceDetectors`. */
export const BUILTIN_DETECTOR = "builtin";

/** The Node frameworks detected by a dependency, in the order their default port is picked. */
const FRAMEWORKS: readonly { readonly deps: readonly string[]; readonly kind: Framework; readonly port: number }[] = [
	{ deps: ["next"], kind: "next", port: 3000 },
	{ deps: ["astro"], kind: "astro", port: 4321 },
	{ deps: ["@sveltejs/kit", "svelte"], kind: "sveltekit", port: 5173 },
	{ deps: ["nuxt"], kind: "nuxt", port: 3000 },
	{ deps: ["@remix-run/dev", "@remix-run/react"], kind: "remix", port: 3000 },
	{ deps: ["gatsby"], kind: "gatsby", port: 8000 },
	{ deps: ["react-scripts"], kind: "cra", port: 3000 },
	{ deps: ["@angular/cli", "@angular/core"], kind: "angular", port: 4200 },
	{ deps: ["@vue/cli-service"], kind: "vue", port: 8080 },
	{ deps: ["vite"], kind: "vite", port: 5173 },
	{ deps: ["webpack-dev-server"], kind: "node", port: 8080 },
	{ deps: ["express", "fastify", "koa", "hono", "http-server", "serve"], kind: "node", port: 3000 },
];

/** The framework a package is served by. */
type Framework =
	| "vite"
	| "next"
	| "astro"
	| "sveltekit"
	| "nuxt"
	| "cra"
	| "vue"
	| "angular"
	| "remix"
	| "gatsby"
	| "node";

/** The scripts a package's web service is started by, in order of preference. */
const SCRIPTS = ["dev", "start", "serve", "preview"] as const;

/** One package.json as detection reads it. */
type PackageJson = {
	readonly name?: string;
	readonly scripts?: Readonly<Record<string, string>>;
	readonly dependencies?: Readonly<Record<string, string>>;
	readonly devDependencies?: Readonly<Record<string, string>>;
	readonly workspaces?: readonly string[] | { readonly packages?: readonly string[] };
};

/** What detection found for one package, before it becomes a service entry. */
type Found = {
	readonly folder: string;
	readonly name: string;
	readonly framework: Framework;
	readonly script: string;
	readonly port: number;
};

/** The `.pi-service.json` service entries the project at `folder` has, in workspace order (root first when it is one). */
export async function detectServices(env: ProjectEnv, folder: string, context: Context): Promise<ServiceEntry[]> {
	const usedPorts = new Set<number>();
	const usedIds = new Set<string>();
	const found: Found[] = [];

	const rootPkg = await readPackage(env, folder, context);
	if (rootPkg !== undefined) {
		const patterns = await workspacePatterns(env, folder, rootPkg, context);
		const candidates = await expandPatterns(env, folder, patterns, context);
		for (const candidate of candidates) {
			if (candidate === ".") continue;
			const path = await join(env, [folder, ...candidate.split("/"), "package.json"], context);
			const pkg = await parsePackageFile(env, path, context);
			if (pkg === undefined) continue;
			const service = foundPackage(pkg, candidate);
			if (service !== undefined) found.push(service);
		}
		const rootService = foundPackage(rootPkg, ".");
		if (rootService !== undefined) {
			const runsEverything = WORKSPACE_RUNNER.test(rootPkg.scripts?.[rootService.script] ?? "");
			if (found.length === 0 || !runsEverything) found.unshift(rootService);
		}
	} else {
		const candidates = await expandPatterns(env, folder, ["apps/*", "packages/*"], context);
		for (const candidate of candidates) {
			const path = await join(env, [folder, ...candidate.split("/"), "package.json"], context);
			const pkg = await parsePackageFile(env, path, context);
			if (pkg === undefined) continue;
			const service = foundPackage(pkg, candidate);
			if (service !== undefined) found.push(service);
		}
	}

	const services: ServiceEntry[] = [];
	if (found.length > 0) {
		for (const service of found) {
			const id = uniqueId(serviceIdOf(service.folder, service.name), usedIds);
			const port = freePort(service.port, usedPorts);
			const env = envFor(service.framework, port);
			services.push({
				id,
				name: service.name,
				folder: service.folder,
				command: commandFor(service.framework, service.script, port),
				port,
				open: "/",
				...(env === undefined ? {} : { env: { ...env } }),
			});
		}
		return services;
	}

	const django = await djangoService(env, folder, context);
	if (django !== undefined) {
		const id = uniqueId(serviceIdOf(".", "web"), usedIds);
		services.push({ ...django, id });
	}
	return services;
}

/** A plain script that just runs the workspace's own tools is not a service of its own. */
const WORKSPACE_RUNNER = /\b(turbo|concurrently|npm-run-all|lerna|nx|pnpm\s+-r|yarn\s+workspaces)\b/i;

/** The package manager script line a package is started by, with the host and port pinned where the framework takes them. */
function commandFor(framework: Framework, script: string, port: number): string {
	const run = `npm run ${script}`;
	switch (framework) {
		case "vite":
		case "sveltekit":
			return `${run} -- --host 127.0.0.1 --port ${port} --strictPort`;
		case "astro":
		case "nuxt":
		case "remix":
		case "vue":
		case "gatsby":
			return `${run} -- --host 127.0.0.1 --port ${port}`;
		case "next":
			return `${run} -- -H 127.0.0.1 -p ${port}`;
		case "angular":
			return `${run} -- --host 127.0.0.1 --port ${port}`;
		case "cra":
		case "node":
			return run;
	}
}

/** What a found package sets in its environment: React's dev server takes its port and host there, a plain server `PORT`. */
function envFor(framework: Framework, port: number): Readonly<Record<string, string>> | undefined {
	switch (framework) {
		case "cra":
			return { PORT: String(port), HOST: "127.0.0.1", BROWSER: "none" };
		case "node":
			return { PORT: String(port) };
		default:
			return undefined;
	}
}

/** The service package.json `pkg` declares in `folder`, or `undefined` when it is no web service. */
function foundPackage(pkg: PackageJson, folder: string): Found | undefined {
	const scripts = pkg.scripts ?? {};
	const script = SCRIPTS.find((name) => typeof scripts[name] === "string" && scripts[name]!.trim() !== "");
	if (script === undefined) return undefined;
	const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
	let framework: Framework | undefined;
	const known = FRAMEWORKS.find((each) => each.deps.some((dep) => deps[dep] !== undefined));
	if (known !== undefined) framework = known.kind;
	else {
		// No known dependency: a script that names a dev or web server still makes it one.
		const command = scripts[script]!;
		if (/\bvite\b/i.test(command)) framework = "vite";
		else if (/\b(next|astro|nuxt|remix|gatsby|ng serve)\b/i.test(command)) framework = "node";
		else if (/\b(webpack|http-server|serve)\b/i.test(command)) framework = "node";
	}
	if (framework === undefined) return undefined;
	const basePort = known?.port ?? (framework === "vite" ? 5173 : 3000);
	const port = portHint(scripts[script]!) ?? basePort;
	const name = displayName(folder, pkg.name);
	return { folder, name, framework, script, port };
}

/** A port a package's script or its `.env` names, when it names one. */
function portHint(script: string): number | undefined {
	const flag = /--port(?:\s+|=)(\d{2,5})/.exec(script);
	const assigned = /\bPORT\s*=\s*['"]?(\d{2,5})/.exec(script);
	const value = flag?.[1] ?? assigned?.[1];
	if (value === undefined) return undefined;
	const port = Number(value);
	return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : undefined;
}

/** The next free port from `wanted` up, used ones skipped. */
function freePort(wanted: number, used: Set<number>): number {
	let port = wanted;
	while (used.has(port) || port > 65535) port = port >= 65535 ? 1 : port + 1;
	used.add(port);
	return port;
}

/** `base` made unique among `used`, with a running number appended when taken. */
function uniqueId(base: string, used: Set<string>): string {
	let id = base;
	let n = 2;
	while (used.has(id)) {
		const suffix = `-${n}`;
		id = `${base.slice(0, 40 - suffix.length)}${suffix}`;
		n++;
	}
	used.add(id);
	return id;
}

/** A service's id from its folder's or package's name: lowercase letters, digits and dashes. */
function serviceIdOf(folder: string, name: string): string {
	const fromFolder = folder === "." ? "" : (folder.split("/").at(-1) ?? "");
	const raw = fromFolder !== "" ? fromFolder : (name.split("/").at(-1) ?? "");
	const slug = raw
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 40);
	return slug === "" || !/^[a-z0-9]/.test(slug) ? `service${slug === "" ? "" : `-${slug}`}`.slice(0, 40) : slug;
}

/** What a service is called in the dropdown: its package's name, without a scope; its folder's last name when nameless. */
function displayName(folder: string, pkgName: string | undefined): string {
	const base = pkgName === undefined ? "" : (pkgName.split("/").at(-1) ?? "");
	if (base !== "") return base.slice(0, 120);
	const fromFolder = folder === "." ? "web" : (folder.split("/").at(-1) ?? "web");
	return fromFolder.slice(0, 120);
}

/** The workspace patterns a package's config declares: pnpm's yaml, package.json workspaces, lerna.json. */
async function workspacePatterns(
	env: ProjectEnv,
	root: string,
	pkg: PackageJson,
	context: Context,
): Promise<readonly string[]> {
	const patterns: string[] = [];
	const workspaces = pkg.workspaces;
	if (Array.isArray(workspaces)) {
		patterns.push(...workspaces.filter((entry) => typeof entry === "string"));
	} else if (workspaces !== undefined) {
		const packages = (workspaces as { readonly packages?: unknown }).packages;
		if (Array.isArray(packages)) {
			patterns.push(...packages.filter((entry): entry is string => typeof entry === "string"));
		}
	}
	const pnpm = await readText(env, await join(env, [root, "pnpm-workspace.yaml"], context), context);
	if (pnpm !== undefined) patterns.push(...pnpmPatterns(pnpm));
	const lernaText = await readText(env, await join(env, [root, "lerna.json"], context), context);
	if (lernaText !== undefined) {
		const lerna = parseJson(lernaText);
		const packages = (lerna as { packages?: unknown } | undefined)?.packages;
		if (Array.isArray(packages))
			patterns.push(...packages.filter((entry): entry is string => typeof entry === "string"));
	}
	return [...new Set(patterns)];
}

/** The `packages` list of a pnpm-workspace.yaml. */
function pnpmPatterns(text: string): string[] {
	const out: string[] = [];
	let inPackages = false;
	for (const line of text.split(/\r?\n/)) {
		const cleaned = line.replace(/#.*$/, "");
		if (/^packages\s*:/.test(cleaned)) {
			inPackages = true;
			continue;
		}
		if (!inPackages) continue;
		if (/^\S/.test(cleaned)) {
			inPackages = false;
			continue;
		}
		const item = /^\s*-\s*(.+?)\s*$/.exec(cleaned);
		if (item !== null) out.push(item[1]!.replace(/^['"]|['"]$/g, ""));
	}
	return out;
}

/** The existing package folders a list of workspace patterns names: `dir/*` and plain folders, negations skipped. */
async function expandPatterns(
	env: ProjectEnv,
	root: string,
	patterns: readonly string[],
	context: Context,
): Promise<string[]> {
	const folders: string[] = [];
	const seen = new Set<string>();
	const add = (folder: string) => {
		if (seen.has(folder)) return;
		seen.add(folder);
		folders.push(folder);
	};
	for (const raw of patterns) {
		const pattern = raw.trim();
		if (pattern === "" || pattern.startsWith("!")) continue;
		if (pattern.endsWith("/*")) {
			const base = pattern.slice(0, -2).replace(/^\.\//, "").replace(/\/$/, "");
			const entries = await list(
				env,
				base === "" ? root : await join(env, [root, ...base.split("/")], context),
				context,
			);
			for (const entry of entries) {
				if (entry.kind !== "directory" || entry.name === "node_modules" || entry.name.startsWith(".")) continue;
				add(base === "" ? entry.name : `${base}/${entry.name}`);
			}
		} else if (!pattern.includes("*")) {
			const clean = pattern.replace(/^\.\//, "").replace(/\/$/, "");
			if (clean === "" || clean === ".") {
				add(".");
				continue;
			}
			if (await exists(env, await join(env, [root, ...clean.split("/"), "package.json"], context), context))
				add(clean);
		}
	}
	return folders;
}

/** A Django project at the root: `manage.py` run with the project's virtualenv Python when there is one. */
async function djangoService(
	env: ProjectEnv,
	folder: string,
	context: Context,
): Promise<Omit<ServiceEntry, "id"> | undefined> {
	const manage = await join(env, [folder, "manage.py"], context);
	if (!(await exists(env, manage, context))) return undefined;
	let python = process.platform === "win32" ? "python" : "python3";
	const venv = await join(env, [folder, ".venv", "bin", "python"], context);
	if (await exists(env, venv, context))
		python = process.platform === "win32" ? ".venv\\Scripts\\python.exe" : ".venv/bin/python";
	return {
		name: "web",
		folder: ".",
		command: `${python} manage.py runserver 127.0.0.1:8000`,
		port: 8000,
		open: "/",
	};
}

/** Reads `folder`'s package.json, or `undefined` when there is none or it is unreadable. */
async function readPackage(env: ProjectEnv, folder: string, context: Context): Promise<PackageJson | undefined> {
	return parsePackageFile(env, await join(env, [folder, "package.json"], context), context);
}

/** Parses the package.json at `path`, or `undefined`. */
async function parsePackageFile(env: ProjectEnv, path: string, context: Context): Promise<PackageJson | undefined> {
	const text = await readText(env, path, context);
	if (text === undefined) return undefined;
	const value = parseJson(text);
	return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as PackageJson) : undefined;
}

/** JSON text parsed, or `undefined`. */
function parseJson(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

/** `path`'s text, or `undefined` when it can't be read. */
async function readText(env: ProjectEnv, path: string, context: Context): Promise<string | undefined> {
	const read = await env.readTextFile(path, context);
	return read.ok ? read.value : undefined;
}

/** Whether `path` exists. */
async function exists(env: ProjectEnv, path: string, context: Context): Promise<boolean> {
	const found = await env.exists(path, context);
	return found.ok && found.value;
}

/** `path`'s entries, none when it can't be listed. */
async function list(
	env: ProjectEnv,
	path: string,
	context: Context,
): Promise<readonly { readonly name: string; readonly kind: string }[]> {
	const listed = await env.listDir(path, context);
	return listed.ok ? listed.value : [];
}

/** `parts` joined on `env`; throws on a join the machine refuses. */
async function join(env: ProjectEnv, parts: string[], context: Context): Promise<string> {
	const joined = await env.joinPath(parts, context);
	if (!joined.ok) throw new Error(`can't join ${parts.join("/")}: ${joined.error.message}`);
	return joined.value;
}
