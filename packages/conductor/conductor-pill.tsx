// The Conductor pill, over the composer in a session whose folder has `.conductor/`: phase, task progress and
// context from ConductorControl.view, as observability.pillDetails configures, with a warning marker when paused,
// out of budget or a compaction is pending. Clicking opens the Conductor panel above the composer (a sheet on
// phones). ConductorPill holds the control; ConductorPillShell is its presentational view, tested directly.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { createPortal, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import styles from "./conductor.module.css";
import { ConductorPanel, type HeldControl } from "./conductor-panel.tsx";
import { ConductorControl, type ControlView } from "./contract.ts";
import { messages } from "./messages.ts";

const NO_READ = [] as const;

/** The composer panel the pill hangs over: the one around `marker`, else the page's composer. */
function composerOf(marker?: RefObject<HTMLElement | null>): HTMLElement | undefined {
	const own = marker?.current?.closest<HTMLElement>("[data-composer]") ?? null;
	return own ?? document.querySelector<HTMLElement>("[data-composer]") ?? undefined;
}

type Geometry = {
	readonly pillLeft: number;
	readonly pillBottom: number;
	readonly panelStyle: React.CSSProperties;
};

function measure(marker?: RefObject<HTMLElement | null>): Geometry | undefined {
	const composer = composerOf(marker);
	if (composer === undefined) return undefined;
	const rect = composer.getBoundingClientRect();
	if (rect.width <= 0) return undefined;
	const viewportW = window.innerWidth;
	const viewportH = window.innerHeight;
	const edge = 8;
	const gap = 6;
	const pillLeft = Math.round(rect.left + rect.width / 2);
	const pillBottom = Math.round(viewportH - rect.top + gap);
	const panelWidth = Math.max(1, Math.min(rect.width, viewportW - edge * 2, 1024));
	const panelLeft = Math.round(
		Math.max(edge, Math.min(rect.left + rect.width / 2 - panelWidth / 2, viewportW - panelWidth - edge)),
	);
	const panelBottom = pillBottom + 42;
	const panelStyle: React.CSSProperties =
		viewportW <= 640
			? { left: 8, right: 8, top: 8, bottom: 8, width: "auto", maxHeight: "none" }
			: { left: panelLeft, bottom: panelBottom, width: panelWidth };
	return { pillLeft, pillBottom, panelStyle };
}

/** The pill and (when open) the panel, drawn from a view and a control handle. */
export function ConductorPillShell({
	session,
	marker,
	view,
	control,
	onReload,
}: {
	readonly session: string;
	readonly marker?: RefObject<HTMLElement | null>;
	readonly view: ControlView;
	readonly control: Partial<HeldControl>;
	readonly onReload: () => Promise<void>;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const [geometry, setGeometry] = useState<Geometry | undefined>(undefined);
	const place = useCallback(() => {
		const next = measure(marker);
		if (next !== undefined) setGeometry(next);
	}, [marker]);
	useLayoutEffect(() => {
		place();
		const onResize = (): void => place();
		window.addEventListener("resize", onResize);
		return () => window.removeEventListener("resize", onResize);
	}, [place]);
	useEffect(() => {
		if (!open) return;
		const onKey = (event: KeyboardEvent): void => {
			if (event.key === "Escape" && !event.defaultPrevented) {
				event.preventDefault();
				setOpen(false);
			}
		};
		const onPointer = (event: PointerEvent): void => {
			const target = event.target instanceof Element ? event.target : null;
			if (target !== null && target.closest("[data-orch-pill],[data-orch-panel]") !== null) return;
			setOpen(false);
		};
		window.addEventListener("keydown", onKey);
		document.addEventListener("pointerdown", onPointer, true);
		return () => {
			window.removeEventListener("keydown", onKey);
			document.removeEventListener("pointerdown", onPointer, true);
		};
	}, [open]);
	if (!view.initialized) return null;
	const effective = view.effective as {
		readonly observability?: {
			readonly showPill?: boolean;
			readonly pillDetails?: {
				readonly phase?: boolean;
				readonly progress?: boolean;
				readonly context?: boolean;
				readonly budget?: boolean;
			};
		};
	} | null;
	if (effective?.observability?.showPill === false) return null;
	const details = effective?.observability?.pillDetails ?? {
		phase: true,
		progress: true,
		context: true,
		budget: false,
	};
	const state = (view.state ?? {}) as { readonly phase?: string };
	const phase = state.phase ?? "idle";
	const tasks = (view.tasks ?? []) as readonly { readonly status: string }[];
	const done = tasks.filter((task) => task.status === "COMPLETED").length;
	const budget = (view.budget ?? {}) as {
		readonly contextTokens?: number;
		readonly effectiveBudget?: number;
		readonly maxTotalTokens?: number | null;
	};
	const pct =
		budget.effectiveBudget !== undefined && budget.effectiveBudget > 0
			? Math.min(100, Math.round(((budget.contextTokens ?? 0) / budget.effectiveBudget) * 100))
			: 0;
	const metrics = (view.metrics ?? {}) as { readonly pendingCompaction?: unknown };
	const notices = (view.notices ?? []) as readonly { readonly event: string; readonly severity: string }[];
	const warning =
		phase === "budget_exhausted" ||
		phase === "paused" ||
		(metrics.pendingCompaction !== null && metrics.pendingCompaction !== undefined) ||
		notices.length > 0;
	const parts: string[] = [];
	if (details.phase !== false) parts.push(phase.replace(/_/g, " "));
	if (details.progress !== false) parts.push(`${done}/${tasks.length} tasks`);
	if (details.context !== false) parts.push(`Context ${pct}%`);
	if (details.budget === true && budget.maxTotalTokens !== null && budget.maxTotalTokens !== undefined) {
		parts.push(t("pillBudgetSet"));
	}
	const pillLabel = [t("pillLabel"), ...parts].join(" · ");
	const layer = (
		<div className={styles.layer} data-orch-layer="">
			<button
				aria-expanded={open}
				aria-label={pillLabel}
				className={styles.pill}
				data-open={open ? "" : undefined}
				data-orch-pill=""
				data-orch-pill-context={details.context !== false ? String(pct) : undefined}
				data-orch-pill-phase={details.phase !== false ? phase : undefined}
				data-orch-pill-progress={details.progress !== false ? `${done}/${tasks.length}` : undefined}
				data-orch-pill-warning={warning ? "true" : undefined}
				data-orch-notice-count={notices.length > 0 ? String(notices.length) : undefined}
				onClick={() => {
					place();
					setOpen((value) => !value);
					if (!open) void onReload();
				}}
				style={geometry === undefined ? undefined : { left: geometry.pillLeft, bottom: geometry.pillBottom }}
				type="button"
			>
				<span className={styles.pillTitle}>{t("pillLabel")}</span>
				{parts.map((part) => (
					<span className={styles.pillPart} key={part}>
						· {part}
					</span>
				))}
				{warning ? (
					<span className={styles.pillWarning}>!{notices.length > 0 ? ` ${notices.length}` : ""}</span>
				) : null}
			</button>
			{open ? (
				<ConductorPanel
					control={control}
					onClose={() => setOpen(false)}
					onReload={onReload}
					session={session}
					style={geometry?.panelStyle}
					view={view}
				/>
			) : null}
		</div>
	);
	return createPortal(layer, document.body);
}

/** The session's pill, holding ConductorControl and loading its view. */
export function ConductorPill({
	session,
	marker,
}: {
	readonly session: SessionId;
	readonly marker?: RefObject<HTMLElement | null>;
}) {
	const hold = useHeld(ConductorControl, { session }, NO_READ);
	const action = useAction();
	const [view, setView] = useState<ControlView | undefined>(undefined);
	const loaded = useRef(false);
	const held = hold.kind === "ready" ? (hold.held.can as unknown as Partial<HeldControl>) : undefined;
	const reload = useCallback(async (): Promise<void> => {
		if (held?.view === undefined) return;
		await action.run(async (ctx) => {
			const next = await held.view!({}, ctx);
			setView(next);
		});
	}, [action, held]);
	useEffect(() => {
		if (held?.view === undefined || loaded.current) return;
		loaded.current = true;
		void reload();
	}, [held, reload]);
	if (view === undefined || held === undefined) return null;
	return <ConductorPillShell control={held} marker={marker} onReload={reload} session={session} view={view} />;
}

/** The session's composer part: a hidden marker in the composer's DOM and the pill over it, portalled onto the page. */
export function ConductorPillMount({ where }: ComposerButtonProps) {
	const session = where.session;
	const marker = useRef<HTMLSpanElement>(null);
	if (session === undefined) return null;
	return (
		<>
			<span data-orch-mount="" hidden ref={marker} />
			<ConductorPill marker={marker} session={session} />
		</>
	);
}
