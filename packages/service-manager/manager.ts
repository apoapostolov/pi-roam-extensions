// The service manager on the server: one per server facet, it remembers each project's service file and every kept
// terminal running a service on its machine, and tells the Service Manager panel's objects what changed. A service runs in a
// kept terminal of the machine's pi-env daemon (the terminals plugin's mechanism: it outlives Pi's connection and a
// restart). The terminal's tag carries the project folder, the service id and the preview grant token, so a restarted
// server adopts what still runs and keeps the same preview address. Commands run through a login shell with the
// runtime's Node folder first on PATH, so `npm run dev` finds Node even when the user's shell rc does not.

import { randomBytes } from "node:crypto";
import {
	type Context,
	callerKeyOf,
	type FolderPath,
	invalid,
	type Reference,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { KeptTerminal, RemoteTerminal, Things } from "@earendil-works/pi-roam/v1/server";
import { type MachineHost, type MachineKeep, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import {
	SERVICE_FILE,
	SERVICE_FILE_VERSION,
	type ServiceDetector,
	type ServiceEntry,
	type ServiceFile,
	type ServiceFileState,
	type ServiceId,
	type ServicePhase,
	type ServiceRun,
	type ServiceView,
} from "./contract.ts";
import { BUILTIN_DETECTOR } from "./detect.ts";
import { previewUrl } from "./paths.ts";
import { joinPath, mergeServices, normalizeOpen, readServiceFile, writeServiceFile } from "./service-file.ts";

/**
 * The pi-env terminal scope every service terminal is kept in. The plugin's first name, kept across the rename to
 * Service Manager so a service already running in a kept terminal is adopted by the renamed plugin.
 */
const SCOPE = "apo.service";
/** How long a service may take from its command to answering on its port. */
const START_TIMEOUT_MS = 90_000;
/** How long one readiness probe waits for an answer. */
const PROBE_TIMEOUT_MS = 1_200;
/** How many characters of a service's output the panel keeps. */
const LOG_MAX = 5000;
/** How long a preview grant works: half a day, renewed by each preview. */
const GRANT_MS = 12 * 60 * 60 * 1000;

/** A project at a machine's folder. */
export type Project = {
	readonly session: SessionId;
	readonly machine: MachineId;
	readonly folder: FolderPath;
};

/** What the manager needs of the server: the things layer, the machine connections, the detectors and Node's folder. */
export type ManagerDeps = {
	readonly things: Reference<typeof Things>;
	readonly keep: () => MachineKeep;
	readonly detectors: () => readonly ServiceDetector[];
	readonly nodeDir: string;
};

/** A preview capability: the project and service a route request may reach. */
type Grant = {
	readonly session: SessionId;
	readonly machine: MachineId;
	readonly folder: FolderPath;
	readonly id: ServiceId;
	readonly expiresAt: number;
};

/** What a kept terminal's tag carries. */
type KeptTag = { readonly folder: string; readonly id: string; readonly token: string };

/** One service as the manager runs it. */
type Run = {
	id: ServiceId;
	phase: ServicePhase;
	pid: number | null;
	exitCode: number | null;
	problem: string | null;
	log: string;
	token: string | null;
	direct: string | null;
	term: RemoteTerminal | null;
	keptId: string | null;
	cancelled: boolean;
	exited: boolean;
	startedAt: number;
};

/** One project's file state and its services' runs. */
type ProjectState = { file: ServiceFileState; readonly runs: Map<string, Run> };

/** Machine and folder as the manager's map key. */
function keyOf(machine: MachineId, folder: FolderPath): string {
	return `${machine}\u0000${folder}`;
}

/** The queue key of one service on a machine's folder: its start, stop and restart run one at a time. */
function lockKey(project: Project, id: ServiceId): string {
	return `${project.machine}\u0000${project.folder}\u0000${id}`;
}

/** The manager of projects' services for one server facet's life. */
export class ServiceManager {
	readonly #projects = new Map<string, ProjectState>();
	readonly #listeners = new Map<string, Set<() => void>>();
	readonly #grants = new Map<string, Grant>();
	readonly #operations = new Map<string, Promise<void>>();

	/**
	 * Runs `work` once every earlier start, stop or restart of the same service has settled, so two overlapping
	 * calls (the panel's auto-start racing a click, a double click) cannot both pass the "already running" check.
	 */
	async #exclusive<T>(key: string, work: () => Promise<T>): Promise<T> {
		const earlier = this.#operations.get(key) ?? Promise.resolve();
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const tail = earlier.then(() => gate);
		this.#operations.set(key, tail);
		await earlier;
		try {
			return await work();
		} finally {
			release();
			if (this.#operations.get(key) === tail) this.#operations.delete(key);
		}
	}

	/** The project's state, made loading when first seen. */
	#ensure(machine: MachineId, folder: FolderPath): ProjectState {
		const key = keyOf(machine, folder);
		let state = this.#projects.get(key);
		if (state === undefined) {
			state = { file: { kind: "loading" }, runs: new Map() };
			this.#projects.set(key, state);
		}
		return state;
	}

	/** What the panel holds of the project: its file's state and its services' runs, in file order. */
	snapshot(machine: MachineId, folder: FolderPath): ServiceView {
		const project = this.#ensure(machine, folder);
		const services = project.file.kind === "ready" ? project.file.services : [];
		return { file: project.file, runs: services.map((entry) => runView(entry, project.runs.get(entry.id))) };
	}

	/** The project's service file state as last read. */
	fileOf(machine: MachineId, folder: FolderPath): ServiceFileState {
		return this.#ensure(machine, folder).file;
	}

	/** The service `id` of the project as last read, when its file is ready. */
	entryOf(machine: MachineId, folder: FolderPath, id: ServiceId): ServiceEntry | undefined {
		const file = this.#ensure(machine, folder).file;
		return file.kind === "ready" ? file.services.find((entry) => entry.id === id) : undefined;
	}

	/** Listens to the project's changes; answers the unsubscribe. */
	subscribe(machine: MachineId, folder: FolderPath, listener: () => void): () => void {
		const key = keyOf(machine, folder);
		const set = this.#listeners.get(key) ?? new Set<() => void>();
		set.add(listener);
		this.#listeners.set(key, set);
		return () => {
			set.delete(listener);
			if (set.size === 0) this.#listeners.delete(key);
		};
	}

	/** The grant a preview token carries, while it is not expired. */
	grantOf(token: string): Grant | undefined {
		const grant = this.#grants.get(token);
		if (grant === undefined) return undefined;
		if (grant.expiresAt <= Date.now()) {
			this.#grants.delete(token);
			return undefined;
		}
		return grant;
	}

	#notify(machine: MachineId, folder: FolderPath): void {
		const set = this.#listeners.get(keyOf(machine, folder));
		if (set === undefined) return;
		for (const listener of [...set]) listener();
	}

	#addGrant(project: Project, id: ServiceId, token: string): void {
		const now = Date.now();
		for (const [key, grant] of this.#grants) {
			if (grant.expiresAt <= now) this.#grants.delete(key);
		}
		this.#grants.set(token, {
			session: project.session,
			machine: project.machine,
			folder: project.folder,
			id,
			expiresAt: now + GRANT_MS,
		});
	}

	/** Machine `machine`'s host in the session, refused when it can't be reached. */
	async #reach(deps: ManagerDeps, project: Project, ctx: Context): Promise<MachineHost> {
		const host = await reach(deps, project, ctx);
		if (host === undefined) {
			throw invalid("args", `service: machine ${project.machine} can't be reached`);
		}
		return host;
	}

	/** Whether `project`'s machine is This device (the machine Pi runs on). */
	async #isThisDevice(deps: ManagerDeps, project: Project, ctx: Context): Promise<boolean> {
		try {
			const answer = await deps.things.answerOf(
				{
					workspace: project.session,
					thing: project.machine,
					callerKey: callerKeyOf({ kind: "server" }),
				},
				ctx,
			);
			return answer !== null && answer.kind === ThisDevice.name;
		} catch {
			return false;
		}
	}

	/**
	 * Reads the project's service file again, detecting and writing it when it is missing and `canWrite` (the caller
	 * may use the machine), adopts the kept terminals still running for it and tells the panel.
	 */
	async refresh(deps: ManagerDeps, project: Project, canWrite: boolean, ctx: Context): Promise<void> {
		const state = this.#ensure(project.machine, project.folder);
		const host = await this.#reach(deps, project, ctx);
		const env = host.env;
		const read = await readServiceFile(env, project.folder, ctx);
		let file: ServiceFileState;
		let entries: readonly ServiceEntry[] = [];
		if (read.kind === "ready") {
			file = { kind: "ready", version: read.file.version, services: read.file.services };
			entries = read.file.services;
		} else if (read.kind === "invalid") {
			file = { kind: "invalid", problem: read.problem };
		} else if (read.kind === "failed") {
			throw invalid("args", `service: ${read.error}`);
		} else {
			const detected = await detectAll(deps, env, project.folder, ctx);
			if (detected.length > 0 && canWrite) {
				const written: ServiceFile = { version: SERVICE_FILE_VERSION, services: [...detected] };
				await writeServiceFile(env, project.folder, written, ctx);
				file = { kind: "ready", version: SERVICE_FILE_VERSION, services: written.services };
				entries = written.services;
			} else {
				file = { kind: "missing" };
			}
		}
		state.file = file;
		for (const id of [...state.runs.keys()]) {
			if (!entries.some((entry) => entry.id === id)) state.runs.delete(id);
		}
		await this.#adopt(deps, project, host, entries, ctx);
		this.#notify(project.machine, project.folder);
	}

	/** Detects the project's services and writes or extends its service file (needs Use). */
	async register(deps: ManagerDeps, project: Project, ctx: Context): Promise<void> {
		const host = await this.#reach(deps, project, ctx);
		const env = host.env;
		const read = await readServiceFile(env, project.folder, ctx);
		if (read.kind === "failed") throw invalid("args", `service: ${read.error}`);
		if (read.kind === "invalid") throw invalid("args", `service: ${SERVICE_FILE} is invalid: ${read.problem}`);
		const detected = await detectAll(deps, env, project.folder, ctx);
		let file: ServiceFile;
		if (read.kind === "ready") {
			file = mergeServices(read.file, detected).file;
		} else {
			file = { version: SERVICE_FILE_VERSION, services: [...detected] };
		}
		if (file.services.length > 0) await writeServiceFile(env, project.folder, file, ctx);
		await this.refresh(deps, project, true, ctx);
	}

	/** Starts service `id` (needs Use): its kept terminal, the command, and a watch for its port. */
	async start(deps: ManagerDeps, project: Project, id: ServiceId, ctx: Context): Promise<void> {
		await this.#exclusive(lockKey(project, id), () => this.#startLocked(deps, project, id, ctx));
	}

	/** `start`, run alone: no other start, stop or restart of the same service is in flight. */
	async #startLocked(deps: ManagerDeps, project: Project, id: ServiceId, ctx: Context): Promise<void> {
		const state = this.#ensure(project.machine, project.folder);
		if (state.file.kind !== "ready") await this.refresh(deps, project, true, ctx);
		const entries = state.file.kind === "ready" ? state.file.services : [];
		const entry = entries.find((each) => each.id === id);
		if (entry === undefined) {
			throw invalid("args", `service: no service "${id}" in ${SERVICE_FILE} of ${project.folder}`);
		}
		const current = state.runs.get(id);
		if (current !== undefined && (current.phase === "starting" || current.phase === "running")) return;
		const host = await this.#reach(deps, project, ctx);
		const terminals = host.terminals;
		if (terminals === undefined) {
			throw invalid(
				"args",
				"service: this machine's daemon can't keep a service running (kept terminals are unavailable)",
			);
		}
		await closeKept(terminals, project.folder, id, undefined);
		const freed = await waitPortFree(host, entry.port, 2500);
		if (!freed || (await probe(host, entry.port))) {
			throw invalid("args", `service: port ${entry.port} is already in use on the machine`);
		}
		const parts = (entry.folder ?? ".") === "." ? [] : (entry.folder ?? ".").split("/");
		const joined = await joinPath(host.env, [project.folder, ...parts], ctx);
		const placed = await host.env.canonicalPath(joined, ctx);
		if (!placed.ok) {
			throw invalid(
				"args",
				`service: the folder ${entry.folder ?? "."} of "${id}" isn't there: ${placed.error.message}`,
			);
		}
		const token = randomToken();
		const isThis = await this.#isThisDevice(deps, project, ctx);
		const run: Run = {
			id,
			phase: "starting",
			pid: null,
			exitCode: null,
			problem: null,
			log: "",
			token,
			direct: isThis ? directUrl(entry) : null,
			term: null,
			keptId: null,
			cancelled: false,
			exited: false,
			startedAt: Date.now(),
		};
		state.runs.set(id, run);
		this.#addGrant(project, id, token);
		const tag: KeptTag = { folder: project.folder, id, token };
		let term: RemoteTerminal;
		try {
			term = await terminals.open({
				cwd: placed.value,
				cols: 200,
				rows: 50,
				...(entry.env === undefined || Object.keys(entry.env).length === 0 ? {} : { env: { ...entry.env } }),
				keep: { scope: SCOPE, tag },
				onData: (bytes) => this.#onData(host, project, state, run, bytes),
			});
		} catch (error) {
			state.runs.delete(id);
			throw invalid(
				"args",
				`service: ${id} could not start: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
		run.term = term;
		run.pid = term.pid;
		run.keptId = term.kept ?? null;
		this.#notify(project.machine, project.folder);
		try {
			term.write(`${shellCommand(host.platform, deps.nodeDir, placed.value, entry.command)}\n`);
		} catch (error) {
			run.phase = "failed";
			run.problem = error instanceof Error ? error.message : String(error);
			this.#notify(project.machine, project.folder);
			return;
		}
		void this.#monitor(host, project, state, entry, run);
	}

	/** Stops service `id` (needs Use): its kept terminal and everything it started end. */
	async stop(deps: ManagerDeps, project: Project, id: ServiceId, ctx: Context): Promise<void> {
		await this.#exclusive(lockKey(project, id), () => this.#stopLocked(deps, project, id, ctx));
	}

	/** `stop`, run alone: no other start, stop or restart of the same service is in flight. */
	async #stopLocked(deps: ManagerDeps, project: Project, id: ServiceId, ctx: Context): Promise<void> {
		const state = this.#ensure(project.machine, project.folder);
		const run = state.runs.get(id);
		if (run !== undefined) run.cancelled = true;
		let host: MachineHost | undefined;
		try {
			host = await reach(deps, project, ctx);
		} catch {
			host = undefined;
		}
		if (host?.terminals !== undefined) await closeKept(host.terminals, project.folder, id, undefined);
		if (run !== undefined) run.keptId = null;
		state.runs.delete(id);
		this.#notify(project.machine, project.folder);
	}

	/** Restarts service `id` (needs Use): one queued stop then start. */
	async restart(deps: ManagerDeps, project: Project, id: ServiceId, ctx: Context): Promise<void> {
		await this.#exclusive(lockKey(project, id), async () => {
			await this.#stopLocked(deps, project, id, ctx);
			await this.#startLocked(deps, project, id, ctx);
		});
	}

	/** A kept terminal's output: the log's tail, the exit marker, and telling the panel when it ended. */
	#onData(host: MachineHost, project: Project, state: ProjectState, run: Run, bytes: Uint8Array): void {
		const text = cleanTerminalText(new TextDecoder().decode(bytes));
		run.log = tailText(run.log + text, LOG_MAX);
		if (run.exited || run.cancelled) return;
		const marker = EXIT_MARKER.exec(run.log);
		if (marker === null) return;
		run.exited = true;
		run.exitCode = Number(marker[1]);
		if (run.phase === "starting" || run.phase === "running") {
			run.phase = "failed";
			run.problem = run.exitCode === 0 ? "exited" : `exited with code ${run.exitCode}`;
		}
		void closeRun(host, run);
		if (state.runs.get(run.id) === run) this.#notify(project.machine, project.folder);
	}

	/** Polls the service's port until it answers, the run ends or it waits too long. */
	async #monitor(
		host: MachineHost,
		project: Project,
		state: ProjectState,
		entry: ServiceEntry,
		run: Run,
	): Promise<void> {
		while (!run.cancelled && run.phase === "starting" && !run.exited) {
			if (Date.now() - run.startedAt > START_TIMEOUT_MS) {
				if (!run.cancelled && run.phase === "starting") {
					run.phase = "failed";
					run.problem = "did not start listening in time";
					await closeRun(host, run);
					if (state.runs.get(run.id) === run) this.#notify(project.machine, project.folder);
				}
				return;
			}
			if (await probe(host, entry.port)) {
				if (!run.cancelled && run.phase === "starting" && !run.exited) {
					run.phase = "running";
					run.problem = null;
					this.#notify(project.machine, project.folder);
				}
				return;
			}
			await sleep(400);
		}
	}

	/** Adopts kept terminals of this project still running on `host` (also after a server restart). */
	async #adopt(
		deps: ManagerDeps,
		project: Project,
		host: MachineHost,
		entries: readonly ServiceEntry[],
		ctx: Context,
	): Promise<void> {
		const state = this.#ensure(project.machine, project.folder);
		const terminals = host.terminals;
		if (terminals === undefined || entries.length === 0) return;
		let kept: readonly KeptTerminal[];
		try {
			kept = await terminals.list(SCOPE);
		} catch {
			return;
		}
		const isThis = await this.#isThisDevice(deps, project, ctx);
		for (const one of kept) {
			const tag = readTag(one.tag);
			if (tag === undefined || tag.folder !== project.folder) continue;
			const entry = entries.find((each) => each.id === tag.id);
			if (entry === undefined) continue;
			const existing = state.runs.get(tag.id);
			if (existing !== undefined && (existing.phase === "starting" || existing.phase === "running")) continue;
			if (one.exitCode !== null) continue;
			const run: Run = {
				id: tag.id as ServiceId,
				phase: "running",
				pid: one.pid,
				exitCode: null,
				problem: null,
				log: existing?.log ?? "",
				token: tag.token,
				direct: isThis ? directUrl(entry) : null,
				term: null,
				keptId: one.id,
				cancelled: false,
				exited: false,
				startedAt: one.startedAt,
			};
			state.runs.set(tag.id, run);
			this.#addGrant(project, tag.id as ServiceId, tag.token);
		}
	}
}

/** The machine's host for `project` in `ctx`. */
async function reach(deps: ManagerDeps, project: Project, ctx: Context): Promise<MachineHost | undefined> {
	return reachMachine(deps.things, deps.keep(), project.session, project.machine, ctx);
}

/** Every detector's services for `folder`, first id wins; a plugin's own detector failing doesn't break the rest. */
async function detectAll(
	deps: ManagerDeps,
	env: MachineHost["env"],
	folder: FolderPath,
	ctx: Context,
): Promise<ServiceEntry[]> {
	const seen = new Set<string>();
	const services: ServiceEntry[] = [];
	for (const detector of deps.detectors()) {
		let found: readonly ServiceEntry[];
		try {
			found = await detector.detect(env, folder, ctx);
		} catch (error) {
			if (detector.name === BUILTIN_DETECTOR) throw error;
			continue;
		}
		for (const entry of found) {
			if (seen.has(entry.id)) continue;
			seen.add(entry.id);
			services.push(entry);
		}
	}
	return services;
}

/** A service's row in the panel: stopped when never started, else its run's state. */
function runView(entry: ServiceEntry, run: Run | undefined): ServiceRun {
	if (run === undefined) {
		return {
			id: entry.id,
			phase: "stopped",
			pid: null,
			exitCode: null,
			problem: null,
			log: "",
			direct: null,
			proxy: "",
		};
	}
	return {
		id: entry.id,
		phase: run.phase,
		pid: run.pid,
		exitCode: run.exitCode,
		problem: run.problem,
		log: run.log,
		direct: run.direct,
		proxy: run.token === null ? "" : previewUrl(run.token),
	};
}

/** The address a browser on the service's own machine opens. */
function directUrl(entry: ServiceEntry): string {
	return `http://127.0.0.1:${entry.port}${normalizeOpen(entry.open)}`;
}

/** Closes a run's kept terminal quietly and forgets its id. */
async function closeRun(host: MachineHost, run: Run): Promise<void> {
	const terminals = host.terminals;
	const keptId = run.keptId;
	run.keptId = null;
	run.term = null;
	if (terminals === undefined || keptId === null) return;
	try {
		await terminals.close(SCOPE, keptId);
	} catch {
		// Already gone.
	}
}

/** Closes every kept terminal of `folder`'s service `id` (another run's, of any token). */
async function closeKept(
	terminals: NonNullable<MachineHost["terminals"]>,
	folder: string,
	id: string,
	token: string | undefined,
): Promise<void> {
	let kept: readonly KeptTerminal[];
	try {
		kept = await terminals.list(SCOPE);
	} catch {
		return;
	}
	for (const one of kept) {
		const tag = readTag(one.tag);
		if (tag === undefined || tag.folder !== folder || tag.id !== id) continue;
		if (token !== undefined && tag.token !== token) continue;
		try {
			await terminals.close(SCOPE, one.id);
		} catch {
			// Already gone.
		}
	}
}

/** A kept terminal's tag as this plugin writes it, or `undefined` for anything else. */
function readTag(tag: unknown): KeptTag | undefined {
	if (typeof tag !== "object" || tag === null || Array.isArray(tag)) return undefined;
	const record = tag as Record<string, unknown>;
	if (typeof record.folder !== "string" || typeof record.id !== "string" || typeof record.token !== "string") {
		return undefined;
	}
	return { folder: record.folder, id: record.id, token: record.token };
}

/** Whether `port` on `host` answers HTTP now. */
async function probe(host: MachineHost, port: number): Promise<boolean> {
	const signal = AbortSignal.timeout(PROBE_TIMEOUT_MS);
	try {
		const response = await host.fetch(`http://127.0.0.1:${port}/`, {
			method: "GET",
			redirect: "manual",
			signal,
		});
		try {
			await response.body?.cancel();
		} catch {
			// Nothing to cancel.
		}
		return true;
	} catch {
		return false;
	}
}

/** Waits up to `ms` for nothing answering on `port`; answers whether it is free. */
async function waitPortFree(host: MachineHost, port: number, ms: number): Promise<boolean> {
	const until = Date.now() + ms;
	while (Date.now() < until) {
		if (!(await probe(host, port))) return true;
		await sleep(200);
	}
	return !(await probe(host, port));
}

/** Resolves after `ms`. */
function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/** A random preview grant token: 18 bytes, URL-safe. */
function randomToken(): string {
	return randomBytes(18).toString("base64url");
}

/** The line written to the login shell: PATH first gets the runtime's Node folder, then the command, then its exit. */
export function shellCommand(platform: "posix" | "windows", nodeDir: string, cwd: string, command: string): string {
	if (platform === "windows") {
		const ps = (text: string) => `'${text.replace(/'/g, "''")}'`;
		return `$env:PATH = ${ps(nodeDir)} + ';' + $env:PATH; Set-Location -LiteralPath ${ps(cwd)}; ${command}; Write-Host "__PI_SERVICE_EXIT__:$LASTEXITCODE"`;
	}
	const sh = (text: string) => `'${text.replace(/'/g, "'\\''")}'`;
	return `export PATH=${sh(nodeDir)}:"$PATH"; cd ${sh(cwd)} && ( ${command} ); printf '\\n__PI_SERVICE_EXIT__:%s\\n' "$?"`;
}

/** The exit marker a started command prints when it ends. */
const EXIT_MARKER = /__PI_SERVICE_EXIT__:(-?\d+)/;

/** Terminal output made readable: escape sequences and carriage returns dropped, other control bytes dropped. */
const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);
const OSC_TEXT = new RegExp(`${ESC}\\][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)`, "g");
const CSI_TEXT = new RegExp(`${ESC}\\[[0-9;?]*[ -/]*[@-~]`, "g");
const CONTROL_TEXT = new RegExp(
	`[${String.fromCharCode(0)}-${String.fromCharCode(8)}${String.fromCharCode(11)}-${String.fromCharCode(31)}${String.fromCharCode(127)}]`,
	"g",
);
export function cleanTerminalText(text: string): string {
	return text.replace(OSC_TEXT, "").replace(CSI_TEXT, "").replace(CONTROL_TEXT, "").replace(/\r/g, "");
}

/** The last `max` characters of `text`. */
function tailText(text: string, max: number): string {
	return text.length <= max ? text : text.slice(text.length - max);
}
