// The service plugin's contract: the `.pi-service.json` shape, the Service panel's server state, the project
// detectors other plugins may add and the agents' tool switches. Data only: every facet imports it.

import {
	arr,
	bool,
	type Context,
	editor,
	FolderPath,
	type IdOf,
	int,
	lit,
	map,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	ThingId,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { servicePlugin } from "./plugin.ts";

/** The file a project declares its web services in, at the project's root. */
export const SERVICE_FILE = ".pi-service.json";

/** The version this plugin writes; another refuses with its problem. */
export const SERVICE_FILE_VERSION = 1;

/** The pattern a service's id matches. */
export const SERVICE_ID_PATTERN = "^[a-z0-9][a-z0-9-]{0,39}$";

/** A service's id: lowercase letters, digits and dashes, 1 to 40 characters. */
export const ServiceId = str({ pattern: SERVICE_ID_PATTERN });
/** A service's id (see `ServiceId`). */
export type ServiceId = Static<typeof ServiceId>;

/** A TCP port a service listens on. */
export const ServicePort = int({ min: 1, max: 65535 });
/** A TCP port (see `ServicePort`). */
export type ServicePort = Static<typeof ServicePort>;

/**
 * One service a project launches: its id, its display name (left out: its id), its folder relative to the service
 * file's folder (left out: `.`), the shell command that starts it there, the port it listens on, the path opened in
 * the preview (left out: `/`) and extra environment variables (left out: none).
 */
export const ServiceEntry = obj({
	id: ServiceId,
	name: opt(str({ max: 120 })),
	folder: opt(str({ max: 500 })),
	command: str({ min: 1, max: 2000 }),
	port: ServicePort,
	open: opt(str({ max: 500 })),
	env: opt(map(str({ max: 2000 }))),
});
/** One service (see `ServiceEntry`). */
export type ServiceEntry = Static<typeof ServiceEntry>;

/** The service file as written: its version and its services, in the order the person declared them. */
export const ServiceFile = obj({ version: int({ min: 1 }), services: arr(ServiceEntry) });
/** The service file (see `ServiceFile`). */
export type ServiceFile = Static<typeof ServiceFile>;

/** What the panel knows of the project's service file. */
export const ServiceFileState = union([
	obj({ kind: lit("loading") }),
	obj({ kind: lit("ready"), version: int({ min: 1 }), services: arr(ServiceEntry) }),
	obj({ kind: lit("missing") }),
	obj({ kind: lit("invalid"), problem: str() }),
]);
/** What the panel knows of the project's service file (see `ServiceFileState`). */
export type ServiceFileState = Static<typeof ServiceFileState>;

/** A service's run state: stopped, starting (not listening yet), running (listening), or failed. */
export const ServicePhase = oneOf("stopped", "starting", "running", "failed");
/** A service's run state (see `ServicePhase`). */
export type ServicePhase = Static<typeof ServicePhase>;

/**
 * One service's live state: its phase, the terminal's pid (none before it started), its exit code (none while it
 * runs), why it failed (none when it did not), the tail of what it printed, the direct address a browser on the
 * machine opens (`null` for another machine) and the proxied address (empty while none was granted).
 */
export const ServiceRun = obj({
	id: ServiceId,
	phase: ServicePhase,
	pid: union([int(), nul()]),
	exitCode: union([int(), nul()]),
	problem: union([str(), nul()]),
	log: str({ max: 6000 }),
	direct: union([str(), nul()]),
	proxy: str(),
});
/** One service's live state (see `ServiceRun`). */
export type ServiceRun = Static<typeof ServiceRun>;

/** What the Service Manager panel holds: the service file's state and every service's run state, in file order. */
export const ServiceView = obj({ file: ServiceFileState, runs: arr(ServiceRun) });
/** What the Service panel holds (see `ServiceView`). */
export type ServiceView = Static<typeof ServiceView>;

/** The Service artifact's one view: its browser view id. */
export const ServiceViewId = servicePlugin.view("browser");

/** What a Service artifact stands for: the service and the project folder (machine, folder) of its `.pi-service.json`. */
export const ServiceArtifactState = obj({ service: str(), machine: str(), folder: str() });
/** What a Service artifact stands for (see `ServiceArtifactState`). */
export type ServiceArtifactState = Static<typeof ServiceArtifactState>;

/** The state members the Service artifact's browser view reads. */
export const SERVICE_ARTIFACT_READ = ["service", "machine", "folder"] as const;

/**
 * A project's service, as an artifact in a session (the "+" dropdown lists the session's things): one thing per
 * service the project's `.pi-service.json` declares, named after the service. Opening it starts the service on its
 * machine and renders it in a browser. Its state names the service and the project's machine and folder; its read
 * tick lets a viewer read them. The plugin's server code makes these as it registers them; no make form.
 */
export const ServiceKind = servicePlugin.thing("service", {
	version: 1,
	make: { atLeast: editor },
	state: { service: str(), machine: str(), folder: str() },
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["service", "machine", "folder"],
			atLeast: viewer,
		},
	},
	input: obj({ service: ServiceId, machine: MachineId, folder: FolderPath }),
});

/** A Service artifact's id. */
export type ServiceArtifactId = IdOf<typeof ServiceKind>;
/** A Service artifact's id (see `ServiceArtifactId`). */
export const ServiceArtifactId = str<ServiceArtifactId>();

/** One service artifact of the session: the service it stands for and the thing in the session. */
export const ServiceArtifactRef = obj({ service: ServiceId, thing: ThingId });
/** One service artifact of the session (see `ServiceArtifactRef`). */
export type ServiceArtifactRef = Static<typeof ServiceArtifactRef>;

/**
 * `Services { session, machine, folder }` on the server: a project's web services as its `.pi-service.json` names
 * them and as they run on the machine, for a person or agent present in the session who may use the machine there.
 * The panel holds it at the conversation's folder; `refresh` reads the file (registering the services detected when
 * it is missing and the caller may use the machine), `start`, `stop` and `restart` run one through the machine's
 * kept terminal. The view is live: `runs` changes as a service starts, listens, fails or ends.
 */
export const Services = servicePlugin.remote("services", {
	version: 1,
	params: { session: SessionId, machine: MachineId, folder: FolderPath },
	hostAddress: () => Server(),
	admission: obj({ access: oneOf("use", "read") }),
	state: { view: ServiceView, artifacts: arr(ServiceArtifactRef) },
	methods: {
		/** Reads the project's service file again (detecting and writing it when missing, where the caller may), and adopts kept terminals. */
		refresh: method(obj({}), nul()),
		/**
		 * Registers the project's services as artifacts of the session: one thing of `ServiceKind` per service, named
		 * after it, made (or taken out) to match `.pi-service.json`; it reads the file again first. Answers the session's
		 * service artifacts in file order.
		 */
		sync: method(obj({}), nul()),
		/** Detects the project's services and writes or extends its service file (needs Use). */
		register: method(obj({}), nul()),
		/** Starts service `id` of the project (needs Use); a service already running is left as it is. */
		start: method(obj({ id: ServiceId }), nul()),
		/** Stops service `id` (needs Use): its process and everything it started end. */
		stop: method(obj({ id: ServiceId }), nul()),
		/** Restarts service `id` (needs Use). */
		restart: method(obj({ id: ServiceId }), nul()),
	},
});

/** The outcome of a file operation on a machine: its value, or the failure's code and words. */
export type FsResult<T> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false; readonly error: { readonly code: string; readonly message: string } };

/** The part of a machine's execution environment the service file and the detectors read and write. */
export type ProjectEnv = {
	absolutePath(path: string, context: Context): Promise<FsResult<string>>;
	canonicalPath(path: string, context: Context): Promise<FsResult<string>>;
	exists(path: string, context: Context): Promise<FsResult<boolean>>;
	joinPath(parts: string[], context: Context): Promise<FsResult<string>>;
	listDir(
		path: string,
		context: Context,
	): Promise<FsResult<readonly { readonly name: string; readonly kind: string }[]>>;
	readTextFile(path: string, context: Context): Promise<FsResult<string>>;
	writeFile(path: string, content: string, context: Context): Promise<FsResult<void>>;
};

/**
 * A kind of project that knows how to register its services: given the project's folder, it answers the services it
 * finds there, in the shape the service file stores. The plugin's own detector covers Node projects (Vite, Next,
 * Nuxt, Astro, SvelteKit, React, Vue, Angular, Remix, Gatsby, plain servers) and Django; another plugin contributes
 * its detector to `ServiceDetectors`.
 */
export type ServiceDetector = {
	readonly name: string;
	detect(env: ProjectEnv, folder: string, context: Context): Promise<readonly ServiceEntry[]>;
};

/**
 * Every plugin's service detectors, in plugin order: one value, every contribution's entries in turn. The plugin's
 * own `builtin` is contributed here too.
 */
export const ServiceDetectors = servicePlugin.registry<readonly ServiceDetector[], readonly ServiceDetector[]>(
	"detectors",
	{ version: 1 },
);

/** The agents' service tools' switches, in the order Settings shows them: the last part of each tool's name. */
export const SERVICE_SWITCHES = ["register", "modify", "list"] as const;

/** The service tools: one switch per tool; Use gives the agents those switched on. Seeded in Pi. */
export const ServiceToolsKind = servicePlugin.thing("tools", toolSwitches(SERVICE_SWITCHES, "Service Manager tools"));

/** A service tools thing's id. */
export type ServiceToolsId = IdOf<typeof ServiceToolsKind>;
/** A service tools thing's id (see `ServiceToolsId`). */
export const ServiceToolsId = str<ServiceToolsId>();

/** What `register` answers: the folder, the file's name, the ids added and the services, with what detection found. */
export const ServiceRegistered = obj({
	folder: str(),
	file: str(),
	added: arr(ServiceId),
	services: arr(ServiceEntry),
	detected: arr(ServiceEntry),
});
/** What `register` answers (see `ServiceRegistered`). */
export type ServiceRegistered = Static<typeof ServiceRegistered>;

/** What `modify` takes: the service's id and the fields to set, or `remove: true` to take it out. */
export const ServiceModifyArgs = obj({
	id: ServiceId,
	name: opt(str({ max: 120 })),
	command: opt(str({ min: 1, max: 2000 })),
	folder: opt(str({ max: 500 })),
	port: opt(ServicePort),
	open: opt(str({ max: 500 })),
	env: opt(map(str({ max: 2000 }))),
	remove: opt(bool()),
});
/** What `modify` takes (see `ServiceModifyArgs`). */
export type ServiceModifyArgs = Static<typeof ServiceModifyArgs>;

/** What `modify` answers: the folder, the file's name, the service set (none when removed) and all services now. */
export const ServiceModified = obj({
	folder: str(),
	file: str(),
	service: union([ServiceEntry, nul()]),
	services: arr(ServiceEntry),
});
/** What `modify` answers (see `ServiceModified`). */
export type ServiceModified = Static<typeof ServiceModified>;

/** What `list` answers: the folder, the file's name, its state, its services and what detection suggests. */
export const ServiceListed = obj({
	folder: str(),
	file: str(),
	status: oneOf("ready", "missing", "invalid"),
	problem: opt(str()),
	services: arr(ServiceEntry),
	detected: arr(ServiceEntry),
});
/** What `list` answers (see `ServiceListed`). */
export type ServiceListed = Static<typeof ServiceListed>;
