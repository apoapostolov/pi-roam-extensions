import { Button, Stack } from "@earendil-works/elanor-react";
import { type SessionId, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	CalendarMonthIcon,
	ErrorLine,
	NotAvailable,
	useHeld,
	useLinks,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { type Routine, RoutinesPage } from "../contract.ts";
import { messages } from "../messages.ts";
import { useRoutinesSettings } from "../use-routines-settings.ts";
import styles from "./pane.module.css";
import { type Calls, GROUPS, groupOf, RoutineRow } from "./routine-row.tsx";

const READ = ["routines"] as const;

/**
 * The routines by group, as the side pane and the routines page draw them. `session`: the chat they stand beside;
 * left out, each names its chat. `headers`: column titles above the list (the wide routines page). `empty`: the
 * words where there is none.
 */
export function RoutineList({
	routines,
	calls,
	empty,
	session,
	headers = false,
	runsHours,
}: {
	readonly routines: readonly Routine[];
	readonly calls: Calls;
	readonly empty: string;
	readonly session?: SessionId;
	readonly headers?: boolean;
	/** How many hours of runs the line under each routine lists (from the plugin's settings). */
	readonly runsHours: number;
}) {
	const { t } = useMessages(messages);
	if (routines.length === 0)
		return (
			<div className={styles.empty} data-routines-empty="">
				<span className={styles.emptyGlyph} aria-hidden="true">
					<CalendarMonthIcon />
				</span>
				<p>{empty}</p>
			</div>
		);
	const groups = Map.groupBy(routines, groupOf);
	return (
		<div className={styles.list} data-routines-list={headers ? "table" : "compact"}>
			{headers && (
				<div className={styles.head} aria-hidden="true">
					<span>{t("routineColumn")}</span>
					<span>{t("scheduleColumn")}</span>
					<span>{t("nextColumn")}</span>
				</div>
			)}
			{GROUPS.map((group) => {
				const items = groups.get(group);
				return (
					items && (
						<section data-routines-group={group} key={group}>
							<h3 className={styles.group}>
								<span>{t(group)}</span>
								<span className={styles.count} data-routines-count="">
									{items.length}
								</span>
							</h3>
							<div className={styles.rows}>
								{items.map((routine) => (
									<RoutineRow
										calls={calls}
										chat={routine.session === session ? undefined : <Chat session={routine.session} />}
										key={routine.id}
										routine={routine}
										runsHours={runsHours}
									/>
								))}
							</div>
						</section>
					)
				);
			})}
		</div>
	);
}

export function RoutinesPane({ session }: { session: SessionId }) {
	const { t } = useMessages(messages);
	const hold = useHeld(RoutinesPage, {}, READ);
	// A session is a workspace with the same id: its place's settings are in effect here.
	const runsHours = useRoutinesSettings(session as unknown as WorkspaceId);
	const [everywhere, setEverywhere] = useState(false);
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind === "loading" || runsHours === undefined) return null;
	if (hold.kind !== "ready") return <NotAvailable />;
	const all = hold.held.data.routines;
	const here = all.filter((routine) => routine.session === session);
	const shown = everywhere ? all : here;
	return (
		<div className={styles.pane}>
			<Stack direction="row" gap="small">
				{([false, true] as const).map((wide) => (
					<Button
						aria-pressed={everywhere === wide}
						hierarchy={everywhere === wide ? "secondary" : "tertiary"}
						key={String(wide)}
						onClick={() => setEverywhere(wide)}
					>
						{t(wide ? "everywhere" : "thisChat")} {(wide ? all : here).length || ""}
					</Button>
				))}
			</Stack>
			<RoutineList
				calls={hold.held.plain as Calls}
				empty={t(everywhere ? "emptyAnywhere" : "empty")}
				routines={shown}
				runsHours={runsHours}
				session={session}
			/>
		</div>
	);
}

/** The chat a routine belongs to. */
function Chat({ session }: { session: SessionId }) {
	// A session is a workspace with the same id.
	const workspace = session as unknown as WorkspaceId;
	const hold = useHeld(Workspace, { workspace }, ["info"]);
	const links = useLinks();
	const target = { kind: "workspace", workspace } as const;
	const name = hold.kind === "ready" ? hold.held.data.info.name : "";
	return (
		<a
			href={links.href(target)}
			onClick={(event) => {
				if (event.metaKey || event.ctrlKey || event.shiftKey) return;
				event.preventDefault();
				links.open(target);
			}}
		>
			{name}
		</a>
	);
}
