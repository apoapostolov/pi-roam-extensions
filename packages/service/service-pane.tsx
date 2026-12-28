// The Service artifact on the page: a thing of `ServiceKind` (one per project service, made by `Services.sync` and
// listed in the session's "+" dropdown with its things). Its view holds `Services` for its project, starts its
// service when opened and draws it in a browser frame: the header row carries the status, the name and the service
// file's version count on the left, and on the right the dropdown that switches to the project's other service
// artifacts beside reload, start/restart, stop and open in a new tab. `ServiceSync` is the composer's invisible part
// that registers the project's service artifacts for a session and keeps them in step with `.pi-service.json`.

import { Button, IconButton, Text } from "@earendil-works/elanor-react";
import { type FolderPath, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	CheckIcon,
	ErrorLine,
	type Held,
	KeyboardArrowDownIcon,
	Menu,
	NotAvailable,
	OpenInNewIcon,
	RefreshIcon,
	RestartAltIcon,
	StopCircleIcon,
	type ThingViewProps,
	useAction,
	useHeld,
	useMessages,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComposerButtonProps, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import {
	type SERVICE_ARTIFACT_READ,
	type ServiceEntry,
	type ServiceFileState,
	type ServiceId,
	type ServiceKind,
	type ServicePhase,
	type ServiceRun,
	Services,
	type ServiceView,
} from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./service-pane.module.css";

/** What the artifact's browser view reads of the held `Services`: the live view and the session's artifacts. */
const READ = ["view", "artifacts"] as const;

/** What the sync part reads: nothing, only the object's methods. */
const NO_READ = [] as const;

/** A held `Services` object as the artifact takes it. */
type ServiceHeld = Held<typeof Services, typeof READ>;

/** The status word of each phase in the reader's language. */
const STATUS_KEY: Readonly<
	Record<ServicePhase, "statusStopped" | "statusStarting" | "statusRunning" | "statusFailed">
> = {
	stopped: "statusStopped",
	starting: "statusStarting",
	running: "statusRunning",
	failed: "statusFailed",
};

/** Whether this page runs in a browser on the machine Pi runs on (loopback, plain http): then the direct URL works. */
function browserIsLocal(): boolean {
	if (typeof window === "undefined" || window.location.protocol !== "http:") return false;
	const host = window.location.hostname;
	return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
}

/**
 * The Service artifact's browser view: the service and the project (machine, folder) the artifact stands for; opening
 * it starts the service and renders it.
 */
export function ServiceArtifactView({
	workspace,
	held,
}: ThingViewProps<typeof ServiceKind, typeof SERVICE_ARTIFACT_READ>) {
	const session = sessionOf(workspace);
	const { service, machine, folder } = held.data;
	return (
		<ServiceProject
			folder={folder as FolderPath}
			key={`${session}\n${machine}\n${folder}`}
			machine={machine as MachineId}
			service={service as ServiceId}
			session={session}
		/>
	);
}

/** Holds the project's services for the artifact's session and project folder, and draws the browser view when ready. */
function ServiceProject({
	session,
	machine,
	folder,
	service,
}: {
	readonly folder: FolderPath;
	readonly machine: MachineId;
	readonly service: ServiceId;
	readonly session: SessionId;
}) {
	const { t } = useMessages(messages);
	const hold = useHeld(Services, { session, machine, folder }, READ);
	switch (hold.kind) {
		case "loading":
			return <Text className={styles.note}>{t("loading")}</Text>;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready":
			return <Runner held={hold.held} initial={service} />;
	}
}

/** The running view over the project's held `Services`: syncs, starts what it shows, and calls the server for actions. */
function Runner({ held, initial }: { readonly held: ServiceHeld; readonly initial: ServiceId }) {
	const view = held.data.view;
	const artifacts = held.data.artifacts;
	const plain = held.plain;
	const action = useAction(held);
	const side = useSessionSide();
	const [chosenId, setChosenId] = useState<string | undefined>(initial);
	const [registerTried, setRegisterTried] = useState(false);
	const services = view.file.kind === "ready" ? view.file.services : [];
	const chosen =
		services.find((service) => service.id === chosenId) ??
		services.find((service) => service.id === initial) ??
		services[0];
	const chosenKey = chosen?.id;
	const phase: ServicePhase =
		(chosenKey === undefined ? undefined : view.runs.find((each) => each.id === chosenKey)?.phase) ?? "stopped";

	// Opening the artifact reads the project's file and registers its artifacts; the service starts once it is known.
	const syncOnMount = useEffectEvent(() => {
		void action.overlap((ctx) => plain.sync({}, ctx));
	});
	useEffect(() => {
		syncOnMount();
	}, []);

	// Opening the artifact starts the service it shows; a service picked later starts too, one stopped by hand stays stopped.
	const started = useRef(new Set<string>());
	const autoStart = useEffectEvent((id: string) => {
		if (started.current.has(id)) return;
		started.current.add(id);
		void action.overlap((ctx) => plain.start({ id: id as ServiceId }, ctx));
	});
	useEffect(() => {
		if (chosenKey !== undefined && phase === "stopped" && view.file.kind === "ready") autoStart(chosenKey);
	}, [chosenKey, phase, view.file.kind]);

	const refresh = () => {
		void action.overlap((ctx) => plain.refresh({}, ctx));
	};
	const start = (id: string) => {
		void action.run((ctx) => plain.start({ id: id as ServiceId }, ctx));
	};
	const stop = (id: string) => {
		void action.run((ctx) => plain.stop({ id: id as ServiceId }, ctx));
	};
	const restart = (id: string) => {
		void action.run((ctx) => plain.restart({ id: id as ServiceId }, ctx));
	};
	const register = () => {
		setRegisterTried(false);
		void action.run(async (ctx) => {
			const result = await plain.register({}, ctx);
			setRegisterTried(true);
			return result;
		});
	};
	// Switching to another service opens its artifact in the session's area when there is one, else shows it here.
	const pick = (id: string) => {
		if (id === chosenKey) return;
		const target = artifacts.find((ref) => ref.service === id);
		if (side !== undefined && target !== undefined) {
			side.open(target.thing);
			return;
		}
		setChosenId(id);
	};
	return (
		<ServicePanel
			chosenId={chosenKey}
			error={action.error}
			onPick={pick}
			onRefresh={refresh}
			onRegister={register}
			onRestart={restart}
			onStart={start}
			onStop={stop}
			registerTried={registerTried}
			view={view}
		/>
	);
}

/**
 * The composer's invisible part: for the conversation's project (its machine and folder) it holds `Services` and
 * registers the project's services as artifacts of the session, again as `.pi-service.json` changes and when the
 * window gains focus. Draws nothing.
 */
export function ServiceSync({ where }: ComposerButtonProps) {
	const session = where.session;
	const conversation = where.conversation;
	if (session === undefined || conversation === undefined) return null;
	return <SyncLocation conversation={conversation} session={session} />;
}

/** Resolves the conversation's location, then registers that project's service artifacts in the session. */
function SyncLocation({
	session,
	conversation,
}: {
	readonly conversation: ConversationKey;
	readonly session: SessionId;
}) {
	const where = useConversationLocation(session, conversation);
	if (where.kind !== "ready" || where.chosen === null) return null;
	return (
		<SyncProject
			folder={where.chosen.folder}
			key={`${session}\n${where.chosen.machine}\n${where.chosen.folder}`}
			machine={where.chosen.machine}
			session={session}
		/>
	);
}

/** Holds `Services` for the project and calls `sync` on mount, on focus and every few seconds. */
function SyncProject({
	session,
	machine,
	folder,
}: {
	readonly folder: FolderPath;
	readonly machine: MachineId;
	readonly session: SessionId;
}) {
	const hold = useHeld(Services, { session, machine, folder }, NO_READ);
	const plain = hold.kind === "ready" ? hold.held.plain : undefined;
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	const sync = useEffectEvent(() => {
		if (plain === undefined) return;
		void action.overlap((ctx) => plain.sync({}, ctx));
	});
	useEffect(() => {
		if (plain === undefined) return;
		sync();
		const timer = setInterval(() => sync(), 15_000);
		window.addEventListener("focus", sync);
		return () => {
			clearInterval(timer);
			window.removeEventListener("focus", sync);
		};
	}, [plain]);
	return null;
}

/** What the artifact view draws: the header row over the preview frame or the file's state. */
export type ServicePanelProps = {
	readonly view: ServiceView;
	readonly chosenId: string | undefined;
	readonly registerTried: boolean;
	readonly error: string | undefined;
	readonly onPick: (id: string) => void;
	readonly onRefresh: () => void;
	readonly onStart: (id: string) => void;
	readonly onStop: (id: string) => void;
	readonly onRestart: (id: string) => void;
	readonly onRegister: () => void;
};

/** The panel's drawing: its header row (status, name, version count, dropdown and controls) and its body. */
export function ServicePanel({
	view,
	chosenId,
	registerTried,
	error,
	onPick,
	onRefresh,
	onStart,
	onStop,
	onRestart,
	onRegister,
}: ServicePanelProps) {
	const { t } = useMessages(messages);
	const services = view.file.kind === "ready" ? view.file.services : [];
	const chosen = services.find((service) => service.id === chosenId) ?? services[0];
	const run = chosen === undefined ? undefined : view.runs.find((each) => each.id === chosen.id);
	const phase: ServicePhase = run?.phase ?? "stopped";
	const name = chosen === undefined ? t("title") : (chosen.name ?? chosen.id);
	// The direct address is preferred in a browser on the machine (hot reload, posts), but the page's CSP may not
	// allow framing it: a page loaded before the plugin's CSP grant was served. A blocked frame reports
	// `securitypolicyviolation`; then the same-origin preview proxy is used, which the page was always allowed.
	const direct =
		run !== undefined && phase === "running" && browserIsLocal() && run.direct !== null ? run.direct : undefined;
	const [blocked, setBlocked] = useState<readonly string[]>([]);
	useLayoutEffect(() => {
		if (direct === undefined) return undefined;
		const onViolation = (event: SecurityPolicyViolationEvent) => {
			if (event.effectiveDirective !== "frame-src" && event.violatedDirective !== "frame-src") return;
			const blockedUri = event.blockedURI;
			if (typeof blockedUri !== "string" || blockedUri === "") return;
			try {
				if (new URL(blockedUri).origin !== new URL(direct).origin) return;
			} catch {
				return;
			}
			setBlocked((previous) => (previous.includes(direct) ? previous : [...previous, direct]));
		};
		window.addEventListener("securitypolicyviolation", onViolation);
		return () => window.removeEventListener("securitypolicyviolation", onViolation);
	}, [direct]);
	const frameUrl =
		run !== undefined && phase === "running"
			? direct !== undefined && !blocked.includes(direct)
				? direct
				: run.proxy
			: undefined;
	return (
		<section className={styles.pane} data-service-pane={chosen?.id ?? ""} data-service-phase={phase}>
			<header className={styles.head} data-service-head="">
				<div className={styles.identity}>
					<span aria-hidden="true" className={styles.dot} data-phase={phase} />
					<span className={styles.name} data-service-name="">
						{name}
					</span>
					{view.file.kind === "ready" ? (
						<span className={styles.version} data-service-version={view.file.version}>
							{t("version", view.file.version)}
						</span>
					) : null}
				</div>
				<div className={styles.tools}>
					{services.length > 1 && chosen !== undefined ? (
						<ServiceChoice chosen={chosen.id} onPick={onPick} runs={view.runs} services={services} />
					) : null}
					<IconButton aria-label={t("reload")} className={styles.tool} hierarchy="tertiary" onClick={onRefresh}>
						<RefreshIcon />
					</IconButton>
					{chosen !== undefined && (phase === "running" || phase === "starting") ? (
						<IconButton
							aria-label={t("stop")}
							className={styles.tool}
							hierarchy="tertiary"
							onClick={() => onStop(chosen.id)}
						>
							<StopCircleIcon />
						</IconButton>
					) : null}
					{chosen !== undefined ? (
						<IconButton
							aria-label={phase === "stopped" || phase === "failed" ? t("start") : t("restart")}
							className={styles.tool}
							hierarchy="tertiary"
							onClick={() =>
								phase === "stopped" || phase === "failed" ? onStart(chosen.id) : onRestart(chosen.id)
							}
						>
							<RestartAltIcon />
						</IconButton>
					) : null}
					{frameUrl !== undefined && frameUrl !== "" ? (
						<a aria-label={t("openTab")} className={styles.tool} href={frameUrl} rel="noreferrer" target="_blank">
							<OpenInNewIcon />
						</a>
					) : null}
				</div>
			</header>
			<div className={styles.body}>
				{error === undefined ? null : (
					<div className={styles.error}>
						<ErrorLine text={error} />
					</div>
				)}
				<Body
					chosen={chosen}
					file={view.file}
					frameUrl={frameUrl}
					name={name}
					onRegister={onRegister}
					onStart={onStart}
					phase={phase}
					registerTried={registerTried}
					run={run}
				/>
			</div>
		</section>
	);
}

/** What the panel's body shows for the file's state and the chosen service's run. */
function Body({
	chosen,
	file,
	frameUrl,
	name,
	phase,
	registerTried,
	onRegister,
	onStart,
	run,
}: {
	readonly chosen: ServiceEntry | undefined;
	readonly file: ServiceFileState;
	readonly frameUrl: string | undefined;
	readonly name: string;
	readonly phase: ServicePhase;
	readonly registerTried: boolean;
	readonly onRegister: () => void;
	readonly onStart: (id: string) => void;
	readonly run: ServiceRun | undefined;
}) {
	const { t } = useMessages(messages);
	if (file.kind === "loading") return <Text className={styles.note}>{t("loading")}</Text>;
	if (file.kind === "invalid") {
		return (
			<div className={styles.empty} data-service-invalid="">
				<Text className={styles.emptyTitle}>{t("fileInvalidTitle")}</Text>
				<ErrorLine text={file.problem} />
			</div>
		);
	}
	if (chosen === undefined) {
		return (
			<div className={styles.empty} data-service-missing="">
				<Text className={styles.emptyTitle}>{t(file.kind === "ready" ? "noServices" : "fileMissingTitle")}</Text>
				<Text className={styles.emptyBody}>{t("fileMissingBody")}</Text>
				<Button hierarchy="secondary" onClick={onRegister}>
					{t("register")}
				</Button>
				{registerTried ? <Text className={styles.emptyBody}>{t("nothingFound")}</Text> : null}
			</div>
		);
	}
	if (frameUrl !== undefined && frameUrl !== "") {
		return (
			<iframe className={styles.frame} data-service-frame={chosen.id} src={frameUrl} title={t("frameTitle", name)} />
		);
	}
	if (phase === "starting") {
		return (
			<div className={styles.status} data-service-starting="">
				<Text className={styles.note}>{t("starting", name)}</Text>
				{run !== undefined && run.log !== "" ? (
					<pre className={styles.log} data-service-log="">
						{run.log}
					</pre>
				) : null}
			</div>
		);
	}
	if (phase === "failed") {
		return (
			<div className={styles.status} data-service-failed="">
				<ErrorLine text={run?.problem ?? t("failed")} />
				{run !== undefined && run.log !== "" ? (
					<pre className={styles.log} data-service-log="">
						{run.log}
					</pre>
				) : null}
			</div>
		);
	}
	return (
		<div className={styles.status} data-service-stopped="">
			<Text className={styles.note}>{t("stopped")}</Text>
			<Button hierarchy="secondary" onClick={() => onStart(chosen.id)}>
				{t("start")}
			</Button>
		</div>
	);
}

/** The right-aligned dropdown in the header that switches between the project's services. */
function ServiceChoice({
	chosen,
	onPick,
	runs,
	services,
}: {
	readonly chosen: string;
	readonly onPick: (id: string) => void;
	readonly runs: readonly ServiceRun[];
	readonly services: readonly ServiceEntry[];
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const current = services.find((service) => service.id === chosen);
	return (
		<Menu.Root {...popup}>
			<Menu.Trigger
				render={
					<button
						aria-label={t("chooseService")}
						className={styles.choice}
						data-service-choice={chosen}
						type="button"
					>
						<span className={styles.choiceName}>{current?.name ?? chosen}</span>
						<KeyboardArrowDownIcon aria-hidden="true" className={styles.chevron} />
					</button>
				}
			/>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup className={styles.menu} data-service-menu="">
						<Menu.Group>
							<Menu.GroupLabel>{t("serviceList")}</Menu.GroupLabel>
							{services.map((service) => {
								const phase = runs.find((each) => each.id === service.id)?.phase ?? "stopped";
								return (
									<Menu.Item
										data-service-item={service.id}
										endAdornment={service.id === chosen ? <CheckIcon /> : undefined}
										key={service.id}
										onClick={() => onPick(service.id)}
									>
										<span className={styles.itemText}>
											<span className={styles.itemLabel}>{service.name ?? service.id}</span>
											<span className={styles.itemSub}>
												{t(STATUS_KEY[phase])} · {t("port", service.port)}
											</span>
										</span>
									</Menu.Item>
								);
							})}
						</Menu.Group>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
