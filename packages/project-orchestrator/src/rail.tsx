// The Project Orchestrator section of the coding app's sidebar: its header row, in the rail's own header actions beside
// + New, Search and Routines, and the sessions the reader lists as projects, each the sidebar's own row (its menu, its
// status), with a dot while something in it waits for them. A press on the header folds the list closed, as the
// Archive's fold does, and the reader's fold is kept per person.

import { Button, IconButton, Input, SideNavigation, Stack, Text } from "@earendil-works/elanor-react";
import type { SelectionRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type LocationChoice, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	AddIcon,
	ErrorLine,
	SheetFrame,
	SmartToyIcon,
	useAction,
	useLinks,
	useMessages,
	usePageSlot,
	useSelection,
	useSheet,
	useWorkspace,
	ViewAgendaIcon,
} from "@earendil-works/pi-roam/v1/web";
import { type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { firstOffered, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { LocationPicker, useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ProjectSessions } from "../contract.ts";
import { ProjectsFolded } from "../contract.web.ts";
import { messages } from "../messages.ts";
import { useMakeProject } from "./shared/project-hold.ts";
import styles from "./shared/projects.module.css";
import { useWaiting } from "./shared/waiting.ts";

type Row = SelectionRow<WorkspaceId>;

/**
 * The Project Orchestrator header row, one of the rail's header actions with + New, Search and Routines: a tertiary Elanor
 * Button with the project kind's glyph, folded open or closed by a press, and the New project button at its end.
 * Nothing where the reader has no projects and may make none.
 */
export function ProjectsHead({ root }: { readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const projects = useSelection(ProjectSessions, { workspace: root });
	const place = useWorkspace(root, MAKES);
	const makes = place.kind === "ready" && place.held.data.makes.includes(SessionWorkspace.name);
	const [folded, setFolded] = usePageSlot(ProjectsFolded, root);
	if (projects.kind === "loading" || projects.kind === "unavailable") return null;
	if (projects.kind === "ready" && projects.rows.length === 0 && !makes) return null;
	return (
		<Stack align="center" className={styles.head} data-projects-head="" direction="row">
			<Button
				aria-expanded={!folded}
				className={styles.headButton}
				data-projects-toggle=""
				hierarchy="tertiary"
				iconStart={<ViewAgendaIcon />}
				onClick={() => setFolded(!folded)}
			>
				<span className={styles.name}>{t("projects")}</span>
			</Button>
			{makes ? <NewProject root={root} /> : null}
		</Stack>
	);
}

/** The projects list under its header; nothing while folded closed (the projects still stay out of the tree). */
export function ProjectsSection({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const projects = useSelection(ProjectSessions, { workspace: root });
	const { waiting } = useWaiting();
	const more = useAction();
	const [folded] = usePageSlot(ProjectsFolded, root);
	if (projects.kind === "loading" || projects.kind === "unavailable") return null;
	if (folded) return projects.kind === "ready" ? <HiddenInTree rows={projects.rows} /> : null;
	if (projects.kind === "ready" && projects.rows.length === 0) return null;
	return (
		<SideNavigation.Root aria-label={t("projects")} data-projects-section="">
			{projects.kind === "ready" ? <HiddenInTree rows={projects.rows} /> : null}
			<SideNavigation.Group aria-label={t("projects")} role="group">
				{projects.kind === "failed" ? (
					<ErrorLine text={projects.error} />
				) : (
					<SideNavigation.List className={styles.rows}>
						{projects.rows.map((row) => (
							<ProjectRow key={row.row} model={model} row={row} waits={waiting.has(row.row)} />
						))}
					</SideNavigation.List>
				)}
				{projects.kind === "ready" && projects.moreAfter ? (
					<Button
						hierarchy="tertiary"
						onClick={() => void more.run((ctx) => projects.more(ctx))}
						pending={more.pending}
					>
						{t("more")}
					</Button>
				) : null}
				<ErrorLine text={more.error} />
			</SideNavigation.Group>
		</SideNavigation.Root>
	);
}

/**
 * Leaves the projects listed here out of the tree below, as the sidebar does with its pinned sessions. The sidebar
 * offers plugins no way to say so, so this hides those rows by the ids it marks them with; if a later Pi Roam changes
 * the marks, a project shows in both places again and nothing else breaks.
 */
function HiddenInTree({ rows }: { readonly rows: readonly Row[] }) {
	const css = rows.map(({ row }) => `[data-coding-places] [data-coding-item="${CSS.escape(row)}"]`).join(",");
	useLayoutEffect(() => {
		if (css === "") return;
		// The page's content policy takes no style element.
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(`${css}{display:none}`);
		document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
		return () => {
			document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => each !== sheet);
		};
	}, [css]);
	return null;
}

const MAKES = ["makes"] as const;

/** One project: the sidebar's row, and the dot. */
const ProjectRow = memo(function ProjectRow({
	row,
	model,
	waits,
}: {
	readonly row: Row;
	readonly model: RailModel;
	readonly waits: boolean;
}) {
	const { t } = useMessages(messages);
	const railRow = useMemo<RailRow>(
		() => ({
			kind: "workspace",
			workspace: row.row,
			workspaceKind: row.kind,
			name: row.name,
			path: [row.parent, row.row],
			presence: {
				kind: "present",
				touchedAt: row.touchedAt,
				attention: row.attention,
				summary: row.summary,
				marks: row.marks,
			},
			access: undefined,
		}),
		[row],
	);
	return (
		<SideNavigation.Item className={styles.project} data-projects-row={row.row}>
			{/* The dot's column is always there, so a question arriving moves no name. */}
			<span className={styles.dotSlot}>
				{waits ? <span aria-label={t("needsYou")} className={styles.needsDot} role="img" /> : null}
			</span>
			{/* An orchestrator's glyph in the lead column, where other projects have a folder. */}
			<span aria-hidden="true" className={styles.projectGlyph} data-projects-project-glyph="">
				<SmartToyIcon />
			</span>
			<div className={styles.projectRow}>
				<RailRowView model={model} row={railRow} />
			</div>
		</SideNavigation.Item>
	);
});

const SHEET = "new-project";

function NewProject({ root }: { readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	return (
		<>
			<IconButton
				aria-label={t("newProject")}
				data-projects-new=""
				density="compact"
				hierarchy="tertiary"
				onClick={() => sheet.open(SHEET)}
			>
				<AddIcon />
			</IconButton>
			{sheet.isOpen(SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("newProject")}>
					<NewProjectForm close={sheet.close} root={root} />
				</SheetFrame>
			) : null}
		</>
	);
}

/** The form: a session named as the project, then the project in it, then the reader's list; then it opens. */
export function NewProjectForm({ root, close }: { readonly root: WorkspaceId; readonly close: () => void }) {
	const { t } = useMessages(messages);
	const place = useWorkspace(root, NO_READ);
	const make = place.kind === "ready" ? place.held.can.make : undefined;
	const makeProject = useMakeProject();
	const links = useLinks();
	const action = useAction();
	const [name, setName] = useState("");
	const [location, setLocation] = useState<LocationChoice>();
	const nearest = useNearestDefaults(root);
	// As the start screen: the place's own model, else the first one offered, so the orchestrator can answer at once.
	const offered = useSessionModels(root, "new");
	const defaults = nearest.kind === "ready" ? nearest.defaults : undefined;
	const model = defaults?.model ?? (offered.kind === "ready" ? firstOffered(offered.rows) : null);
	const waits = nearest.kind === "loading" || offered.kind === "loading";
	const usual = nearest.kind === "ready" ? (nearest.defaults?.location ?? null) : null;
	// The session an earlier press made before a later step failed: the next press goes on with it.
	const made = useRef<WorkspaceId>(undefined);
	const shown = useRef(false);
	useEffect(() => {
		shown.current = true;
		return () => {
			shown.current = false;
		};
	}, []);
	const ready = !waits && make !== undefined && makeProject !== undefined && name.trim() !== "";
	const create = async () => {
		if (!ready) return;
		const result = await action.run(async (ctx) => {
			made.current ??= (
				await make.makeWorkspace(
					{
						kind: SessionWorkspace.name,
						name: name.trim(),
						// A location left out is the place's default one.
						input: { model, ...(location === undefined ? {} : { location }) },
					},
					ctx,
				)
			).workspace;
			await makeProject(made.current, name.trim(), ctx);
			return made.current;
		});
		if (result.kind !== "done" || !shown.current) return;
		links.open({ kind: "workspace", workspace: result.value });
		close();
	};
	return (
		<form
			className={styles.form}
			onSubmit={(event) => {
				event.preventDefault();
				void create();
			}}
		>
			<Input
				aria-label={t("projectName")}
				autoFocus
				disabled={action.pending || made.current !== undefined}
				maxLength={200}
				onChange={(event) => setName(event.currentTarget.value)}
				placeholder={t("projectName")}
				value={name}
			/>
			<Stack align="center" direction="row" gap="small">
				<Text render={<span />}>{t("folder")}</Text>
				<LocationPicker
					look="pill"
					onChange={setLocation}
					takes="choice"
					value={location ?? usual}
					workspace={root}
				/>
			</Stack>
			<Button disabled={!ready} hierarchy="primary" pending={action.pending} type="submit">
				{t("create")}
			</Button>
			<ErrorLine text={action.error} />
		</form>
	);
}

const NO_READ = [] as const;
