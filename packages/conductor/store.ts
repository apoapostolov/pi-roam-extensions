// The filesystem control plane: every read and write of the `.conductor/` folder in the session's working folder.
// Atomic writes (temp file + rename), a lock directory for mutations, an append-only journal, numbered checkpoints,
// per-task markdown files, the agent registry and the generated human-readable views. Runs only on the worker (Node
// filesystem); every decision about shape and transitions lives in graph.ts / verify.ts, never here.

import { randomUUID } from "node:crypto";
import { appendFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
	type ClampedField,
	changesRecord,
	configChanges,
	DEFAULT_CONFIG,
	DEFAULT_POLICY,
	mergeConfig,
	migrateConfig,
	resolveConfig,
	validateConfig,
} from "./config.ts";
import { reconcileReadiness } from "./graph.ts";
import {
	checkpointPath,
	evidencePath,
	formatKnowledgeEntry,
	checkpointId as idOfCheckpoint,
	KNOWLEDGE_HEADER,
	knowledgeId,
	nextKnowledgeNumber,
	PATHS,
	parseKnowledge,
	parseTaskMarkdown,
	renderConstraints,
	renderDecisions,
	renderObjective,
	renderPlanDoc,
	renderResultDoc,
	renderStateDoc,
	renderTasksDoc,
	resultPath,
	SKILL_TEXT,
	serializeTask,
	taskPath,
} from "./layout.ts";
import { applyPreset, detectPreset } from "./presets.ts";
import type {
	AgentRecord,
	AgentRegistry,
	AgentResult,
	Checkpoint,
	CheckpointSummary,
	ConductorConfigShape,
	ConductorEvent,
	ConfigPatch,
	KnowledgeEntry,
	KnowledgeInput,
	MetricsRecord,
	PolicyShape,
	PresetName,
	StateRecord,
	Task,
} from "./types.ts";

/** The state every read returns: the whole snapshot of the folder, loaded fresh. */
export type Snapshot = {
	readonly state: StateRecord;
	readonly config: ConductorConfigShape;
	readonly tasks: readonly Task[];
	readonly agents: readonly AgentRecord[];
	readonly knowledge: readonly KnowledgeEntry[];
	readonly metrics: MetricsRecord;
	readonly checkpoint: CheckpointSummary | null;
	readonly warnings: readonly string[];
};

/** A lock that could not be taken within its wait. */
export class LockBusyError extends Error {
	readonly purpose: string;
	constructor(purpose: string, waitedMs: number) {
		super(`The conductor state is locked (${purpose}); gave up after ${waitedMs}ms.`);
		this.name = "LockBusyError";
		this.purpose = purpose;
	}
}

/** The state folder does not exist yet: the conductor must be initialised first. */
export class NotInitializedError extends Error {
	constructor() {
		super("The conductor is not initialised here: call init first (it creates .conductor/).");
		this.name = "NotInitializedError";
	}
}

/** An entry of the journal as read back (a malformed last line is skipped, noted in warnings). */
export type JournalRead = { readonly events: ConductorEvent[]; readonly warnings: string[] };

/** What a recovery did (spec §20), returned to the agent and journalled. */
export type RecoveryFinding = {
	readonly kind: string;
	readonly taskId?: string;
	readonly agent?: string;
	readonly action: string;
};
export type RecoveryReport = {
	readonly checkpoint: string | null;
	readonly replayedEvents: number;
	readonly findings: readonly RecoveryFinding[];
	readonly warnings: readonly string[];
	readonly checkpointAfter: string;
	readonly seq: number;
};

function emptyCounters(): MetricsRecord["counters"] {
	return {
		tasks_created: 0,
		tasks_completed: 0,
		tasks_failed: 0,
		tasks_retried: 0,
		agents_spawned: 0,
		agents_reused: 0,
		compactions_completed: 0,
		compactions_failed: 0,
		validations_passed: 0,
		validations_failed: 0,
		recovery_count: 0,
		invalidations: 0,
	};
}

function freshMetrics(): MetricsRecord {
	return {
		version: 1,
		lastSeq: 0,
		counters: emptyCounters(),
		pendingCompaction: null,
		lastCompaction: null,
		tokens: { sessionInput: 0, sessionOutput: 0, sessionTotal: 0, sessionCost: 0, lastObservedAt: 0 },
		budgetWarned: false,
	};
}

/** Reads a dotted path of a configuration value. */
function valueAt(config: ConductorConfigShape, path: string): unknown {
	let current: unknown = config;
	for (const part of path.split(".")) {
		if (current === null || typeof current !== "object") return undefined;
		current = (current as Record<string, unknown>)[part];
	}
	return current;
}

/** Verbose-only events the standard level leaves out. */
const VERBOSE_ONLY_EVENTS = new Set(["task.claim_rolled_back", "task.reconciled"]);

/** Whether an event is written at the configured journal level (minimal, standard or verbose). */
function eventAtLevel(type: string, level: "minimal" | "standard" | "verbose"): boolean {
	if (level === "verbose") return true;
	if (level === "standard") return !VERBOSE_ONLY_EVENTS.has(type);
	if (VERBOSE_ONLY_EVENTS.has(type)) return false;
	return (
		type === "conductor.initialized" ||
		type === "task.completed" ||
		type === "task.failed" ||
		type === "task.reopened" ||
		type.startsWith("compaction.") ||
		type.startsWith("recovery.") ||
		type.startsWith("validation.") ||
		type.startsWith("budget.") ||
		type.startsWith("config.")
	);
}

const LOCK_FILE = "conductor.lock";

/** The `.conductor` folder of one working folder, with every operation the tools need. */
export class Store {
	readonly cwd: string;

	constructor(cwd: string) {
		this.cwd = cwd;
	}

	/** An absolute path of a folder-relative path. */
	at(relative: string): string {
		return join(this.cwd, relative);
	}

	/** Whether the state has been initialised in this folder. */
	async initialized(): Promise<boolean> {
		try {
			await stat(this.at(PATHS.state));
			return true;
		} catch {
			return false;
		}
	}

	/** Requires the state to exist, throwing `NotInitializedError` when not. */
	async requireInit(): Promise<void> {
		if (!(await this.initialized())) throw new NotInitializedError();
	}

	/** Atomic write: a temp file in the same folder, then rename over the target. */
	async writeAtomic(relative: string, text: string): Promise<void> {
		const file = this.at(relative);
		await mkdir(dirname(file), { recursive: true });
		const temp = `${file}.tmp-${randomUUID()}`;
		await writeFile(temp, text, "utf8");
		await rename(temp, file);
	}

	private async readText(relative: string): Promise<string | null> {
		try {
			return await readFile(this.at(relative), "utf8");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
			throw error;
		}
	}

	private async readJson<T>(relative: string): Promise<T | null> {
		const text = await this.readText(relative);
		if (text === null) return null;
		try {
			return JSON.parse(text) as T;
		} catch {
			return null;
		}
	}

	// ── Lock ─────────────────────────────────────────────────────────────────────────────────────────────────────

	/**
	 * Takes the state lock (a directory created atomically), waiting up to `waitMs` for another holder, breaking a
	 * lock older than `ttlMs`. Answers the release function (idempotent).
	 */
	async acquireLock(
		purpose: string,
		now: number,
		options: { readonly ttlMs?: number; readonly waitMs?: number } = {},
	): Promise<() => Promise<void>> {
		const ttlMs = options.ttlMs ?? 30_000;
		const waitMs = options.waitMs ?? 5_000;
		const dir = this.at(`${PATHS.locks}/${LOCK_FILE}`);
		const started = Date.now();
		for (;;) {
			try {
				await mkdir(dirname(dir), { recursive: true });
				await mkdir(dir);
				await writeFile(
					join(dir, "owner.json"),
					JSON.stringify({ purpose, at: now, expiresAt: now + ttlMs, pid: process.pid }),
					"utf8",
				);
				let released = false;
				return async () => {
					if (released) return;
					released = true;
					await rm(dir, { recursive: true, force: true }).catch(() => undefined);
				};
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
				const owner = await this.readJson<{ expiresAt?: number }>(`${PATHS.locks}/${LOCK_FILE}/owner.json`);
				let stale = owner !== null && typeof owner.expiresAt === "number" && owner.expiresAt <= now;
				if (owner === null) {
					// A lock folder without a readable owner: stale once it is older than a second (a crash between mkdir and write).
					try {
						const info = await stat(dir);
						stale = Date.now() - info.mtimeMs > 1_000;
					} catch {
						continue;
					}
				}
				if (stale) {
					await rm(dir, { recursive: true, force: true }).catch(() => undefined);
					continue;
				}
				if (Date.now() - started >= waitMs) throw new LockBusyError(purpose, waitMs);
				await new Promise((resolve) => setTimeout(resolve, 15));
			}
		}
	}

	/** Runs `change` under the state lock, releasing it whatever happens. */
	async withLock<T>(
		purpose: string,
		now: number,
		change: () => Promise<T>,
		options: { readonly ttlMs?: number; readonly waitMs?: number } = {},
	): Promise<T> {
		const release = await this.acquireLock(purpose, now, options);
		try {
			return await change();
		} finally {
			await release();
		}
	}

	// ── Init ─────────────────────────────────────────────────────────────────────────────────────────────────────

	/** Creates `.conductor/` with the objective, configuration, empty graph, journal and first checkpoint. */
	async init(
		input: {
			readonly objective: string;
			readonly acceptanceCriteria?: readonly string[];
			readonly constraints?: readonly string[];
			readonly config?: ConfigPatch;
			/** A complete starting configuration (from the place policy and profile); wins over `config`. */
			readonly initialConfig?: ConductorConfigShape;
		},
		now: number,
	): Promise<Snapshot> {
		const root = this.at(PATHS.root);
		await mkdir(root, { recursive: true });
		for (const dir of [
			PATHS.tasks,
			PATHS.results,
			`${PATHS.root}/agents`,
			PATHS.checkpoints,
			`${PATHS.root}/events`,
			`${PATHS.root}/metrics`,
			PATHS.locks,
		]) {
			await mkdir(this.at(dir), { recursive: true });
		}
		const config =
			input.initialConfig !== undefined ? input.initialConfig : mergeConfig(DEFAULT_CONFIG, input.config ?? {});
		validateConfig(config);
		const state: StateRecord = {
			version: 1,
			phase: "executing",
			objective: input.objective,
			acceptanceCriteria: [...(input.acceptanceCriteria ?? [])].map((one) => one.trim()).filter((one) => one !== ""),
			constraints: [...(input.constraints ?? [])].map((one) => one.trim()).filter((one) => one !== ""),
			createdAt: now,
			updatedAt: now,
			pausedReason: null,
		};
		const metrics = freshMetrics();
		await this.writeAtomic(PATHS.config, `${JSON.stringify(config, null, "\t")}\n`);
		await this.writeAtomic(PATHS.state, `${JSON.stringify(state, null, "\t")}\n`);
		await this.writeAtomic(PATHS.knowledge, KNOWLEDGE_HEADER);
		await this.writeAtomic(PATHS.agents, `${JSON.stringify({ version: 1, agents: [] }, null, "\t")}\n`);
		await this.writeAtomic(PATHS.metrics, `${JSON.stringify(metrics, null, "\t")}\n`);
		await this.writeAtomic(PATHS.events, "");
		await this.writeAtomic(PATHS.usage, "");
		await this.writeAtomic(PATHS.skill, `# Conductor skill\n\n${SKILL_TEXT}\n`);
		const initialized = await this.appendEvent(
			{ type: "conductor.initialized", data: { objective: state.objective } },
			now,
			metrics,
		);
		const checkpoint = await this.writeCheckpoint(
			{ note: "initial state", state, config, tasks: [], agents: [], metrics: initialized.metrics },
			now,
		);
		await this.writeViews(state, config, [], [], initialized.metrics, [], {
			checkpointId: checkpoint.checkpointId,
			seq: checkpoint.seq,
			tasks: 0,
			at: now,
		});
		return this.load();
	}

	// ── Reads ───────────────────────────────────────────────────────────────────────────────────────────────────

	async loadState(): Promise<StateRecord | null> {
		return this.readJson<StateRecord>(PATHS.state);
	}

	/**
	 * Reads the project configuration as version 2, migrating a version 1 file in memory (never rewriting it just for
	 * a read). A file from a newer version than this plugin understands throws `ConfigVersionError` and is left as it is.
	 */
	async readConfig(): Promise<ConductorConfigShape> {
		const text = await this.readText(PATHS.config);
		if (text === null) return DEFAULT_CONFIG;
		let parsed: unknown;
		try {
			parsed = JSON.parse(text);
		} catch {
			throw new Error("The orchestration configuration (.conductor/config.json) is not valid JSON.");
		}
		return migrateConfig(parsed).config;
	}

	async readAgents(): Promise<AgentRegistry> {
		const stored = await this.readJson<AgentRegistry>(PATHS.agents);
		if (stored === null || !Array.isArray(stored.agents)) return { version: 1, agents: [] };
		return stored;
	}

	async readMetrics(): Promise<MetricsRecord> {
		const stored = await this.readJson<MetricsRecord>(PATHS.metrics);
		if (stored === null) return freshMetrics();
		return { ...freshMetrics(), ...stored, counters: { ...emptyCounters(), ...stored.counters } };
	}

	async readKnowledge(): Promise<KnowledgeEntry[]> {
		const text = await this.readText(PATHS.knowledge);
		return text === null ? [] : parseKnowledge(text);
	}

	/** All task files, sorted by id; malformed files are skipped with a warning. */
	async readTasks(): Promise<{ tasks: Task[]; warnings: string[] }> {
		let names: string[] = [];
		try {
			names = await readdir(this.at(PATHS.tasks));
		} catch {
			return { tasks: [], warnings: [] };
		}
		const warnings: string[] = [];
		const tasks: Task[] = [];
		for (const name of names.sort()) {
			// Only `TASK-<number>.md` files are task files: a stray name (or a link dressed as one) is skipped, never read.
			if (!/^TASK-\d+\.md$/.test(name)) {
				warnings.push(`task file ${name} skipped: not a TASK-<number>.md file`);
				continue;
			}
			const text = await this.readText(`${PATHS.tasks}/${name}`);
			if (text === null) continue;
			try {
				tasks.push(parseTaskMarkdown(text));
			} catch (error) {
				warnings.push(`task file ${name} skipped: ${(error as Error).message}`);
			}
		}
		tasks.sort((a, b) => a.id.localeCompare(b.id));
		return { tasks, warnings };
	}

	async readEvents(): Promise<JournalRead> {
		const text = await this.readText(PATHS.events);
		if (text === null) return { events: [], warnings: [] };
		const events: ConductorEvent[] = [];
		const warnings: string[] = [];
		const lines = text.split("\n").filter((line) => line.trim() !== "");
		lines.forEach((line, index) => {
			try {
				const parsed = JSON.parse(line) as ConductorEvent;
				if (typeof parsed.seq !== "number" || typeof parsed.type !== "string") throw new Error("not an event");
				events.push(parsed);
			} catch {
				warnings.push(`journal line ${index + 1} skipped (malformed)`);
			}
		});
		return { events, warnings };
	}

	async listCheckpointNumbers(): Promise<number[]> {
		let names: string[] = [];
		try {
			names = await readdir(this.at(PATHS.checkpoints));
		} catch {
			return [];
		}
		return names
			.map((name) => /^checkpoint-(\d+)\.json$/.exec(name))
			.filter((match): match is RegExpExecArray => match !== null)
			.map((match) => Number(match[1]))
			.sort((a, b) => a - b);
	}

	async latestCheckpointSummary(): Promise<CheckpointSummary | null> {
		const numbers = await this.listCheckpointNumbers();
		if (numbers.length === 0) return null;
		const n = numbers[numbers.length - 1]!;
		const checkpoint = await this.readCheckpointFile(n);
		if (checkpoint === null) return null;
		return {
			checkpointId: checkpoint.checkpointId,
			seq: checkpoint.seq,
			tasks: checkpoint.tasks.length,
			at: checkpoint.createdAt,
		};
	}

	private async readCheckpointFile(n: number): Promise<Checkpoint | null> {
		const text = await this.readText(checkpointPath(n));
		if (text === null) return null;
		try {
			const parsed = JSON.parse(text) as Checkpoint;
			if (parsed.version !== 1 || !Array.isArray(parsed.tasks) || parsed.state === undefined) return null;
			return parsed;
		} catch {
			return null;
		}
	}

	/** The newest checkpoint that parses and validates; older corrupt checkpoints are skipped with warnings. */
	async latestValidCheckpoint(): Promise<{ checkpoint: Checkpoint | null; warnings: string[] }> {
		const warnings: string[] = [];
		const numbers = await this.listCheckpointNumbers();
		for (const n of [...numbers].reverse()) {
			const checkpoint = await this.readCheckpointFile(n);
			if (checkpoint !== null) {
				return { checkpoint, warnings };
			}
			warnings.push(`checkpoint ${idOfCheckpoint(n)} is unreadable and was skipped`);
		}
		return { checkpoint: null, warnings };
	}

	/** Reads the whole snapshot fresh from disk. */
	async load(): Promise<Snapshot> {
		const state = await this.loadState();
		if (state === null) throw new NotInitializedError();
		const config = await this.readConfig();
		const { tasks, warnings } = await this.readTasks();
		const registry = await this.readAgents();
		const knowledge = await this.readKnowledge();
		const metrics = await this.readMetrics();
		const checkpoint = await this.latestCheckpointSummary();
		return { state, config, tasks, agents: registry.agents, knowledge, metrics, checkpoint, warnings };
	}

	// ── Writes ──────────────────────────────────────────────────────────────────────────────────────────────────

	async writeState(state: StateRecord): Promise<void> {
		await this.writeAtomic(PATHS.state, `${JSON.stringify(state, null, "\t")}\n`);
	}

	async writeConfig(config: ConductorConfigShape): Promise<void> {
		validateConfig(config);
		await this.writeAtomic(PATHS.config, `${JSON.stringify(config, null, "\t")}\n`);
	}

	/**
	 * Applies a configuration change to this project under the state lock: optional profile bundle first, then the
	 * deep-merged patch, validated; the project file stores what was requested, while the answer also carries the
	 * effective configuration and every value clamped by the place policy. Journaled as `config.updated` with the
	 * actor, the changed paths and requested/effective/clamped values; checkpoints when `recovery.checkpointOn.
	 * settingsChange` is on. A newer-version config refuses (ConfigVersionError) and is never touched.
	 */
	async patchConfig(
		change: ConfigPatch,
		actor: string,
		now: number,
		options: {
			readonly policy?: PolicyShape;
			readonly profile?: PresetName;
			readonly note?: string;
			readonly resume?: boolean;
		} = {},
	): Promise<{
		readonly requested: ConductorConfigShape;
		readonly effective: ConductorConfigShape;
		readonly clamped: readonly ClampedField[];
		readonly changes: ReturnType<typeof configChanges>;
		readonly checkpoint: string | null;
		readonly seq: number;
		readonly state: StateRecord;
	}> {
		await this.requireInit();
		const policy = options.policy ?? DEFAULT_POLICY;
		const release = await this.acquireLock("config", now, { waitMs: 5_000 });
		try {
			const snap = await this.load();
			const before = snap.config;
			let requested = before;
			if (options.profile !== undefined) requested = applyPreset(requested, options.profile);
			if (Object.keys(change).length > 0) requested = mergeConfig(requested, change);
			// The profile label always describes the values: a patch that moves them off a bundle becomes `custom`.
			requested = { ...requested, preset: detectPreset(requested) };
			const resolved = resolveConfig(requested, policy);
			const changes = configChanges(before, requested);
			await this.writeConfig(requested);
			let state = snap.state;
			if (
				options.resume === true &&
				(changes.length > 0 || options.profile !== undefined) &&
				(state.phase === "paused" || state.phase === "budget_exhausted" || state.phase === "idle")
			) {
				state = { ...state, phase: "executing", pausedReason: null, updatedAt: now };
				await this.writeState(state);
			}
			const changedPaths = changes.map((entry) => entry.path);
			let metrics = snap.metrics;
			if (changedPaths.length > 0) {
				const requestedRecord = changesRecord(changes, "after");
				const effectiveRecord: Record<string, unknown> = {};
				for (const path of changedPaths) effectiveRecord[path] = valueAt(resolved.config, path);
				const clamped = resolved.clamped.filter(
					(entry) => changedPaths.includes(entry.path) || entry.path === "preset",
				);
				const counted = await this.appendEvent(
					{
						type: "config.updated",
						data: {
							actor,
							paths: changedPaths,
							requested: requestedRecord,
							effective: effectiveRecord,
							clamped,
							...(options.note === undefined ? {} : { note: options.note }),
						},
					},
					now,
					metrics,
				);
				metrics = counted.metrics;
			}
			let checkpoint: string | null = null;
			const currentCheckpoint = await this.latestCheckpointSummary();
			if (changedPaths.length > 0 && requested.recovery.checkpointOn.settingsChange) {
				const written = await this.writeCheckpoint(
					{
						keep: requested.recovery.maxCheckpoints,
						note: `settings change (${actor})${options.note === undefined ? "" : `: ${options.note}`}`,
						state,
						config: requested,
						tasks: snap.tasks,
						agents: snap.agents,
						metrics,
					},
					now,
				);
				checkpoint = written.checkpointId;
			}
			const summary =
				checkpoint === null
					? currentCheckpoint
					: { checkpointId: checkpoint, seq: metrics.lastSeq, tasks: snap.tasks.length, at: now };
			await this.writeViews(state, resolved.config, snap.tasks, snap.agents, metrics, snap.knowledge, summary);
			return {
				requested,
				effective: resolved.config,
				clamped: resolved.clamped,
				changes,
				checkpoint,
				seq: metrics.lastSeq,
				state,
			};
		} finally {
			await release();
		}
	}

	async writeAgents(agents: readonly AgentRecord[]): Promise<void> {
		const registry: AgentRegistry = { version: 1, agents: [...agents] };
		await this.writeAtomic(PATHS.agents, `${JSON.stringify(registry, null, "\t")}\n`);
	}

	async writeMetrics(metrics: MetricsRecord): Promise<void> {
		await this.writeAtomic(PATHS.metrics, `${JSON.stringify(metrics, null, "\t")}\n`);
	}

	async saveTask(task: Task): Promise<void> {
		await this.writeAtomic(taskPath(task.id), serializeTask(task));
	}

	async saveTasks(tasks: readonly Task[]): Promise<void> {
		for (const task of tasks) await this.saveTask(task);
	}

	/** Appends one knowledge entry to KNOWLEDGE.md (and renews DECISIONS.md), returning it. */
	async addKnowledge(input: KnowledgeInput, now: number): Promise<KnowledgeEntry> {
		const existing = await this.readKnowledge();
		const entry: KnowledgeEntry = {
			id: knowledgeId(nextKnowledgeNumber(existing)),
			kind: input.kind,
			status: input.status,
			title: input.title,
			content: input.content,
			provenance: input.provenance ?? "",
			at: now,
		};
		const header = (await this.readText(PATHS.knowledge)) ?? KNOWLEDGE_HEADER;
		const body = `${header.trimEnd()}\n\n${formatKnowledgeEntry(entry)}`;
		await this.writeAtomic(PATHS.knowledge, body);
		const all = [...existing, entry];
		await this.writeAtomic(PATHS.decisions, renderDecisions(all));
		return entry;
	}

	/** Writes a task's result documents and answers the relative path for `resultReference`. */
	async writeResult(task: Task, result: AgentResult, agent: string): Promise<string> {
		await this.writeAtomic(resultPath(task.id), renderResultDoc(task, result, agent));
		await this.writeAtomic(
			evidencePath(task.id),
			`${JSON.stringify({ taskId: task.id, agent, recordedAt: Date.now(), result }, null, "\t")}\n`,
		);
		return resultPath(task.id);
	}

	/** Appends a JSON line to metrics/usage.jsonl (token observations, compaction sizes). */
	async appendUsage(entry: Readonly<Record<string, unknown>>): Promise<void> {
		await mkdir(this.at(`${PATHS.root}/metrics`), { recursive: true });
		await appendFile(this.at(PATHS.usage), `${JSON.stringify(entry)}\n`, "utf8");
	}

	/**
	 * Appends one event to the journal with the next sequence number and updates the metrics file. `metrics` may be
	 * passed when the caller already holds it (saves a read); otherwise it is read fresh.
	 */
	async appendEvent(
		event: Omit<ConductorEvent, "seq" | "at"> & { readonly at?: number },
		now: number,
		metrics?: MetricsRecord,
	): Promise<{ event: ConductorEvent; metrics: MetricsRecord }> {
		const current = metrics ?? (await this.readMetrics());
		const level = await this.readConfig()
			.then((config) => config.recovery.journalLevel)
			.catch(() => "standard" as const);
		if (!eventAtLevel(event.type, level)) {
			const kept: ConductorEvent = {
				seq: current.lastSeq,
				at: event.at ?? now,
				type: event.type,
				...(event.taskId === undefined ? {} : { taskId: event.taskId }),
				...(event.agent === undefined ? {} : { agent: event.agent }),
				...(event.checkpoint === undefined ? {} : { checkpoint: event.checkpoint }),
				...(event.data === undefined ? {} : { data: event.data }),
			};
			return { event: kept, metrics: current };
		}
		const full: ConductorEvent = {
			seq: current.lastSeq + 1,
			at: event.at ?? now,
			type: event.type,
			...(event.taskId === undefined ? {} : { taskId: event.taskId }),
			...(event.agent === undefined ? {} : { agent: event.agent }),
			...(event.checkpoint === undefined ? {} : { checkpoint: event.checkpoint }),
			...(event.data === undefined ? {} : { data: event.data }),
		};
		await mkdir(this.at(`${PATHS.root}/events`), { recursive: true });
		await appendFile(this.at(PATHS.events), `${JSON.stringify(full)}\n`, "utf8");
		const next: MetricsRecord = { ...current, lastSeq: full.seq };
		await this.writeMetrics(next);
		return { event: full, metrics: next };
	}

	// ── Checkpoints ─────────────────────────────────────────────────────────────────────────────────────────────

	/** Writes checkpoints/checkpoint-NNNN.json with everything needed to resume, and answers it. */
	async writeCheckpoint(
		input: {
			readonly checkpointId?: string;
			readonly keep?: number;
			readonly note: string;
			readonly state: StateRecord;
			readonly config: ConductorConfigShape;
			readonly tasks: readonly Task[];
			readonly agents: readonly AgentRecord[];
			readonly metrics: MetricsRecord;
		},
		now: number,
	): Promise<Checkpoint> {
		const numbers = await this.listCheckpointNumbers();
		const explicit = input.checkpointId === undefined ? undefined : /^checkpoint-(\d+)$/.exec(input.checkpointId);
		if (input.checkpointId !== undefined && explicit === null) {
			throw new Error(`Checkpoint id "${input.checkpointId}" must look like checkpoint-0001.`);
		}
		const n =
			explicit !== null && explicit !== undefined ? Number(explicit[1]) : (numbers[numbers.length - 1] ?? 0) + 1;
		const checkpointId = idOfCheckpoint(n);
		const checkpoint: Checkpoint = {
			version: 1,
			checkpointId,
			seq: input.metrics.lastSeq,
			createdAt: now,
			note: input.note,
			state: input.state,
			config: input.config,
			tasks: [...input.tasks],
			agents: [...input.agents],
			metrics: input.metrics,
		};
		await this.writeAtomic(checkpointPath(n), `${JSON.stringify(checkpoint, null, "\t")}\n`);
		// Bounded growth: keep at most `keep` checkpoints (20 by default), pruning the oldest.
		const keep = Math.max(1, input.keep ?? 20);
		for (const old of numbers.slice(0, Math.max(0, numbers.length - (keep - 1)))) {
			await rm(this.at(checkpointPath(old)), { force: true }).catch(() => undefined);
		}
		return checkpoint;
	}

	/** Writes every generated view (OBJECTIVE, CONSTRAINTS, STATE, TASKS, PLAN, DECISIONS). */
	async writeViews(
		state: StateRecord,
		_config: ConductorConfigShape,
		tasks: readonly Task[],
		agents: readonly AgentRecord[],
		metrics: MetricsRecord,
		knowledge: readonly KnowledgeEntry[],
		checkpoint: CheckpointSummary | null,
	): Promise<void> {
		await this.writeAtomic(PATHS.objective, renderObjective(state));
		await this.writeAtomic(PATHS.constraints, renderConstraints(state));
		await this.writeAtomic(PATHS.decisions, renderDecisions(knowledge));
		await this.writeAtomic(PATHS.tasksDoc, renderTasksDoc(tasks));
		await this.writeAtomic(PATHS.plan, renderPlanDoc(tasks));
		await this.writeAtomic(
			PATHS.stateDoc,
			renderStateDoc({ state, tasks, agents, metrics, config: _config, checkpoint }),
		);
	}

	/** Whether a working-folder-relative path exists (for required-artifact checks). */
	async exists(relative: string): Promise<boolean> {
		try {
			await stat(this.at(relative));
			return true;
		} catch {
			return false;
		}
	}

	// ── Recovery ───────────────────────────────────────────────────────────────────────────────────────────────

	/**
	 * Recovers after an interruption (spec §20): loads the newest valid checkpoint, reads the journal after it,
	 * reconciles every task that may have been caught mid-flight (never blindly re-running RUNNING tasks: a live
	 * lease is kept, a dead one returns to READY with its attempt kept, an agent that finished moves its task to
	 * AWAITING_VALIDATION), closes an interrupted compaction as failed, and writes a recovery checkpoint.
	 */
	async recover(now: number, note = "automatic recovery"): Promise<RecoveryReport> {
		await this.requireInit();
		const lockRelease = await this.acquireLock("recover", now);
		try {
			const warnings: string[] = [];
			const checkpointRead = await this.latestValidCheckpoint();
			warnings.push(...checkpointRead.warnings);
			const checkpoint = checkpointRead.checkpoint;
			const journal = await this.readEvents();
			warnings.push(...journal.warnings);
			const replayedEvents =
				checkpoint === null
					? journal.events.length
					: journal.events.filter((event) => event.seq > checkpoint.seq).length;
			const findings: RecoveryFinding[] = [];
			const state = (await this.loadState())!;
			const config = await this.readConfig();
			const { tasks: loadedTasks, warnings: taskWarnings } = await this.readTasks();
			warnings.push(...taskWarnings);
			const registry = await this.readAgents();
			const agents = [...registry.agents];
			const metrics = await this.readMetrics();
			let tasks = [...loadedTasks];
			let metricsNext: MetricsRecord = { ...metrics, counters: { ...metrics.counters } };

			// 1. Tasks caught in RUNNING: keep a live lease; otherwise reconcile from the agent registry and the ledger.
			for (const task of tasks) {
				if (task.status !== "RUNNING") continue;
				if (task.lease !== null && task.lease.expiresAt > now) {
					findings.push({ kind: "live-lease", taskId: task.id, action: "kept running: its lease is still live" });
					continue;
				}
				const agent = agents.find((one) => one.name === task.assignedAgent || one.taskId === task.id);
				if (agent !== undefined && agent.result !== null) {
					const reference = task.resultReference ?? (await this.writeResult(task, agent.result, agent.name));
					const next: Task = {
						...task,
						status: "AWAITING_VALIDATION",
						resultReference: reference,
						lease: null,
						assignedAgent: agent.name,
						updatedAt: now,
					};
					tasks = tasks.map((one) => (one.id === task.id ? next : one));
					findings.push({
						kind: "completed-not-recorded",
						taskId: task.id,
						agent: agent.name,
						action: "moved to AWAITING_VALIDATION: its agent's result was recorded",
					});
					continue;
				}
				const neverStarted = task.attempts === 0;
				const expiry = config.recovery.leaseExpiryPolicy;
				const failure = "interrupted: its agent's lease expired before a result was recorded";
				const next: Task = neverStarted
					? { ...task, status: "READY", assignedAgent: null, lease: null, lastFailure: null, updatedAt: now }
					: expiry === "fail"
						? {
								...task,
								status: "FAILED",
								lease: null,
								lastFailure: failure,
								failureCategory: "transient",
								updatedAt: now,
							}
						: expiry === "keepBlocked"
							? { ...task, status: "BLOCKED", lease: null, lastFailure: failure, updatedAt: now }
							: {
									...task,
									status: "READY",
									assignedAgent: null,
									lease: null,
									lastFailure: task.lastFailure ?? failure,
									updatedAt: now,
								};
				tasks = tasks.map((one) => (one.id === task.id ? next : one));
				const kind = neverStarted
					? "never-started"
					: expiry === "fail"
						? "lease-expired-failed"
						: expiry === "keepBlocked"
							? "lease-expired-blocked"
							: "lease-expired";
				const action = neverStarted
					? "returned to READY: it never started"
					: expiry === "fail"
						? "failed: its lease expired (recovery.leaseExpiryPolicy fail)"
						: expiry === "keepBlocked"
							? "blocked for a person: its lease expired (recovery.leaseExpiryPolicy keepBlocked)"
							: "returned to READY with its attempt kept for an explicit retry";
				findings.push({
					kind,
					taskId: task.id,
					...(agent === undefined ? {} : { agent: agent.name }),
					action,
				});
			}
			// 2. Queue consistency: pending tasks whose dependencies completed (or completed tasks whose dependencies reopened).
			const reconciled = reconcileReadiness(tasks, now);
			tasks = reconciled.tasks;
			for (const id of reconciled.changed) {
				findings.push({ kind: "readiness", taskId: id, action: "readiness reconciled from its dependencies" });
			}
			// 3. A compaction that started and never settled was interrupted: count it failed, keep its checkpoint.
			if (metricsNext.pendingCompaction !== null) {
				const pending = metricsNext.pendingCompaction;
				if (config.recovery.interruptedCompaction === "keepPending") {
					findings.push({
						kind: "interrupted-compaction",
						action: `compaction at ${pending.checkpointId} left pending (recovery.interruptedCompaction keepPending)`,
					});
				} else {
					metricsNext = {
						...metricsNext,
						pendingCompaction: null,
						counters: {
							...metricsNext.counters,
							compactions_failed: metricsNext.counters.compactions_failed + 1,
						},
					};
					findings.push({
						kind: "interrupted-compaction",
						action: `compaction at ${pending.checkpointId} was interrupted; its checkpoint is kept and the state is intact`,
					});
					await this.appendUsage({ at: now, type: "compaction.interrupted", checkpoint: pending.checkpointId });
					const interrupted = await this.appendEvent(
						{ type: "compaction.interrupted", checkpoint: pending.checkpointId },
						now,
						metricsNext,
					);
					metricsNext = interrupted.metrics;
				}
			}
			// 4. Agents left marked running while their task is no longer RUNNING: settle them as unknown, never as success.
			for (const agent of agents) {
				if (agent.status !== "running" && agent.status !== "spawned") continue;
				const task = tasks.find((one) => one.id === agent.taskId);
				if (task !== undefined && task.status === "RUNNING" && task.assignedAgent === agent.name) continue;
				const index = agents.findIndex((one) => one.name === agent.name);
				if (task !== undefined && task.status === "AWAITING_VALIDATION" && agent.result !== null) {
					agents[index] = { ...agent, status: "completed", updatedAt: now };
					findings.push({
						kind: "agent-completed",
						agent: agent.name,
						taskId: agent.taskId,
						action: "marked completed: its task awaits validation with its result",
					});
					continue;
				}
				agents[index] = { ...agent, status: "unknown", updatedAt: now };
				findings.push({
					kind: "agent-orphan",
					agent: agent.name,
					taskId: agent.taskId,
					action: "marked unknown: its task is not running",
				});
			}
			// 5. Persist, journal and checkpoint.
			const changedTasks = tasks.filter((task) => {
				const before = loadedTasks.find((one) => one.id === task.id);
				return before === undefined || JSON.stringify(before) !== JSON.stringify(task);
			});
			await this.saveTasks(changedTasks);
			await this.writeAgents(agents);
			metricsNext = {
				...metricsNext,
				counters: { ...metricsNext.counters, recovery_count: metricsNext.counters.recovery_count + 1 },
			};
			const counted = await this.appendEvent(
				{
					type: "recovery.completed",
					data: { checkpoint: checkpoint?.checkpointId ?? null, findings: findings.length, replayedEvents },
				},
				now,
				metricsNext,
			);
			metricsNext = counted.metrics;
			// Journal retention: drop events older than recovery.journalRetentionDays (the append-only log trimmed).
			if (config.recovery.journalRetentionDays !== null) {
				const cutoff = now - config.recovery.journalRetentionDays * 86_400_000;
				const kept = journal.events.filter((event) => event.at >= cutoff);
				const removed = journal.events.length - kept.length;
				if (removed > 0) {
					await this.writeAtomic(
						PATHS.events,
						kept.length === 0 ? "" : `${kept.map((event) => JSON.stringify(event)).join("\n")}\n`,
					);
					findings.push({
						kind: "journal-trimmed",
						action: `${removed} journal events older than ${config.recovery.journalRetentionDays} days were dropped`,
					});
				}
			}
			const nextCheckpoint = await this.writeCheckpoint(
				{
					keep: config.recovery.maxCheckpoints,
					note,
					state: { ...state, updatedAt: now },
					config,
					tasks,
					agents,
					metrics: metricsNext,
				},
				now,
			);
			await this.writeViews(state, config, tasks, agents, metricsNext, await this.readKnowledge(), {
				checkpointId: nextCheckpoint.checkpointId,
				seq: nextCheckpoint.seq,
				tasks: tasks.length,
				at: now,
			});
			return {
				checkpoint: checkpoint?.checkpointId ?? null,
				replayedEvents,
				findings,
				warnings,
				checkpointAfter: nextCheckpoint.checkpointId,
				seq: metricsNext.lastSeq,
			};
		} finally {
			await lockRelease();
		}
	}
}
