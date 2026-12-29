// The page's clean-up of archived sessions: while the Caretaker setting is on, the page reads Pi's archive list whole
// and removes the archived sessions older than the chosen days through their parent's Move, as the rail's Delete of
// an archived row does. The archive list is a remote for a person (server code has no list of archived rows), so this
// runs while Pi's page is open: it checks when the page mounts and once an hour after.

import { type ArchivedRow, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type PagedHold, useAction, useArchived, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useRef, useState } from "react";
import { dueArchivedByParent } from "./cleanup.ts";
import { useCaretakerSettings } from "./use-settings.ts";

/** What the page reads of Pi to name it in the list's params. */
const INFO = ["info"] as const;

/** What the page reads of a parent workspace: nothing, its Move alone removes an archived session below it. */
const NO_READ = [] as const;

/** How often the open page checks for archived sessions that have grown old enough. */
const CHECK_EVERY_MS = 60 * 60 * 1000;

/** The archive list of Pi once it answered every row so far. */
type ArchivedList = Extract<PagedHold<ArchivedRow>, { readonly kind: "ready" }>;

/**
 * The page hold: the cleanup over Pi's clock, checked when the page mounts and once an hour while it stays open. The
 * page's frame renders it for the page's whole life, so a session archived anywhere is seen the next time it checks.
 */
export function CleanupHold() {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), CHECK_EVERY_MS);
		return () => {
			clearInterval(timer);
		};
	}, []);
	return <ArchivedCleanup now={now} />;
}

/** The cleanup against time `now`: nothing while the setting is off, or while Pi or the settings are still read. */
export function ArchivedCleanup({ now }: { readonly now: number }) {
	const piHold = useWorkspace(PI_WORKSPACE, INFO);
	const pi = piHold.kind === "ready" ? piHold.held.data.info.workspace : undefined;
	return pi === undefined ? null : <CleanupAt now={now} pi={pi} />;
}

/** The cleanup over Pi (`pi`: Pi's id, a list's params naming it by its id) while the setting is on. */
function CleanupAt({ now, pi }: { readonly now: number; readonly pi: WorkspaceId }) {
	const settings = useCaretakerSettings(pi);
	if (settings === undefined || !settings.enabled) return null;
	return <ArchivedSweep days={settings.days} now={now} pi={pi} />;
}

/** Pi's archive list, read whole page by page, its due sessions removed by their parent. */
function ArchivedSweep({ now, pi, days }: { readonly now: number; readonly pi: WorkspaceId; readonly days: number }) {
	const archived = useArchived(pi);
	if (archived.kind !== "ready") return null;
	return <ArchivedPages days={days} list={archived} now={now} />;
}

/** The loaded rows of the archive list: the next page asked for while one follows, the due sessions removed. */
function ArchivedPages({
	now,
	days,
	list,
}: {
	readonly now: number;
	readonly days: number;
	readonly list: ArchivedList;
}) {
	const groups = useMemo(() => dueArchivedByParent(list.rows, days, now), [list.rows, days, now]);
	return (
		<>
			{list.moreAfter ? <MorePage key={list.rows.length} list={list} /> : null}
			{[...groups].map(([parent, workspaces]) => (
				<CleanupParent key={parent} parent={parent} workspaces={workspaces} />
			))}
		</>
	);
}

/**
 * Asks for the archive list's next page once (the oldest archives follow the newest, so the whole list is read to
 * reach them); a page that arrived mounts a new one, and a refusal asks nothing more.
 */
function MorePage({ list }: { readonly list: ArchivedList }) {
	const { run } = useAction();
	const started = useRef(false);
	useEffect(() => {
		if (started.current) return;
		started.current = true;
		void run(list.more);
	}, [list, run]);
	return null;
}

/**
 * Removes the due archived sessions of one parent, one at a time, as the person the page is signed in as (their Move
 * at the parent: without it nothing is removed): each removal refreshes the archive list, which asks the next one.
 */
function CleanupParent({
	parent,
	workspaces,
}: {
	readonly parent: WorkspaceId;
	readonly workspaces: readonly WorkspaceId[];
}) {
	const place = useWorkspace(parent, NO_READ);
	const held = place.kind === "ready" ? place.held : undefined;
	const move = held?.can.move;
	const { run } = useAction(held);
	const tried = useRef(new Set<WorkspaceId>());
	const workspace = workspaces.find((each) => !tried.current.has(each));
	useEffect(() => {
		if (workspace === undefined || move === undefined || tried.current.has(workspace)) return;
		tried.current.add(workspace);
		void run((ctx) => move.removeWorkspace({ workspace }, ctx));
	}, [workspace, move, run]);
	return null;
}
