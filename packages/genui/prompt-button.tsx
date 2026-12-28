// The ✦ prompt ideas pill: a composer part that floats over the composer's upper right corner (the slot's row
// stays empty — the pill is placed over the composer box, not under its footer). Its panel opens under the pill,
// inside the composer too. Picking a template writes its text into the message at the caret, blanks as [word].

import { useMessages, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GenuiToolsKind } from "./contract.ts";
import styles from "./genui.module.css";
import { messages } from "./messages.ts";
import { addMine, fillPrompt, loadMine, SHIPPED_PROMPTS } from "./prompts.ts";

const FIELD_SELECTOR =
	'textarea, [contenteditable]:not([contenteditable="false"]), [role="textbox"], input:not([type]), input[type="text"]';

/** The composer's text field not inside the pill, or null. */
function fieldsOutside(pill: HTMLElement): HTMLElement[] {
	const out: HTMLElement[] = [];
	for (const field of document.querySelectorAll<HTMLElement>(FIELD_SELECTOR)) {
		if (pill.contains(field)) continue;
		const rect = field.getBoundingClientRect();
		if (rect.width > 0 && rect.height > 0) out.push(field);
	}
	return out;
}

/** The composer element around the pill. When the slot drew the pill under the composer, it is the highest ancestor
 *  of the text field that holds another button (send, attach…) and ends at or above the pill; when the pill sits
 *  inside the composer, it is the smallest ancestor of the pill that holds the field. */
export function composerElementOf(pill: HTMLElement): HTMLElement | null {
	const fields = fieldsOutside(pill);
	if (fields.length === 0) return null;
	const pillRect = pill.getBoundingClientRect();
	const pillMid = (pillRect.top + pillRect.bottom) / 2;
	const field = fields.slice().sort((a, b) => {
		const ra = a.getBoundingClientRect();
		const rb = b.getBoundingClientRect();
		return Math.abs((ra.top + ra.bottom) / 2 - pillMid) - Math.abs((rb.top + rb.bottom) / 2 - pillMid);
	})[0] as HTMLElement;
	const buttons = [...document.querySelectorAll<HTMLElement>("button")].filter((button) => !pill.contains(button));
	// Under the composer: the highest ancestor of the field that has another button, is sized like a card, and ends
	// at or just above the pill.
	let up: HTMLElement | null = field.parentElement;
	let above: HTMLElement | null = null;
	while (up !== null && up !== document.body && up !== document.documentElement) {
		const rect = up.getBoundingClientRect();
		if (rect.bottom > pillRect.top + 12) break;
		const hasButton = buttons.some((button) => up?.contains(button) === true);
		if (hasButton && rect.width >= 200 && rect.height >= 48) above = up;
		up = up.parentElement;
	}
	if (above !== null) return above;
	// Inside the composer: the nearest ancestor of the pill that also holds the field.
	let node: HTMLElement | null = pill.parentElement;
	while (node !== null && node !== document.body && node !== document.documentElement) {
		if (node.contains(field)) return node;
		node = node.parentElement;
	}
	return null;
}

type Spot = { top: number; right: number; maxPanel: number; width: number };

/** Where the pill and its panel go: over the composer's upper right corner, 8px in; the panel hangs under the pill
 *  inside the composer (its height capped to the box), or over the pill when no composer box can be found. */
export function spotFor(pill: HTMLElement, element: HTMLElement | null = null): Spot {
	const found = element ?? composerElementOf(pill);
	const box = found === null ? null : found.getBoundingClientRect();
	const viewW = window.innerWidth;
	if (box !== null) {
		const width = Math.min(340, Math.max(220, Math.round(box.width - 16)));
		const top = Math.round(box.top + 8);
		const right = Math.round(viewW - box.right + 5);
		return { top, right, maxPanel: Math.max(48, Math.min(360, top - 10)), width };
	}
	const rect = pill.getBoundingClientRect();
	const width = Math.min(340, viewW - 16);
	const top = Math.round(rect.top);
	return {
		top,
		right: Math.round(Math.max(8, Math.min(viewW - rect.right, viewW - width - 8))),
		maxPanel: Math.max(48, Math.min(360, top - 10)),
		width,
	};
}

/** The ✦ pill floating in the composer's upper right corner: template titles and the person's saved prompts. */
export function PromptIdeasButton(props: ComposerButtonProps) {
	const workspace = props.where?.workspace as unknown as string | undefined;
	if (workspace === undefined || workspace === null || workspace === "") {
		return <IdeasChip insert={props.insert} focus={props.focus} />;
	}
	return <IdeasGated insert={props.insert} focus={props.focus} workspace={workspace} />;
}

type ChipProps = { readonly insert: ComposerButtonProps["insert"]; readonly focus: ComposerButtonProps["focus"] };

/** The gate: reads the ideas switch on the nearest GenUI tools thing for the workspace (absent: on); off hides the chip. */
function IdeasGated({ insert, focus, workspace }: ChipProps & { readonly workspace: string }) {
	const listed = useThings(workspace as never);
	const nearest =
		listed.kind === "ready"
			? [...listed.rows].filter((row) => row.kind === GenuiToolsKind.name && !row.hidden && row.available).at(-1)
			: undefined;
	const held = useThing(GenuiToolsKind, workspace as never, nearest?.thing as never, ["disabled"]);
	if (held.kind === "ready" && held.held.data.disabled.includes("ideas")) return null;
	return <IdeasChip insert={insert} focus={focus} />;
}

/** The chip and its panel. */
function IdeasChip({ insert, focus }: ChipProps) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const [saved, setSaved] = useState<string[]>(() => loadMine());
	const [typing, setTyping] = useState("");
	const [spot, setSpot] = useState<Spot | null>(null);
	const [anchor, setAnchor] = useState<{ right: number; bottom: number } | null>(null);
	const pillRef = useRef<HTMLSpanElement | null>(null);
	const boxRef = useRef<HTMLElement | null>(null);
	const place = useCallback(() => {
		if (pillRef.current === null) return;
		const pill = pillRef.current;
		if (boxRef.current !== null && !boxRef.current.isConnected) boxRef.current = null;
		if (boxRef.current === null) boxRef.current = composerElementOf(pill);
		const next = spotFor(pill, boxRef.current);
		setSpot((was) =>
			was !== null &&
			was.top === next.top &&
			was.right === next.right &&
			was.width === next.width &&
			was.maxPanel === next.maxPanel
				? was
				: next,
		);
	}, []);
	useLayoutEffect(() => {
		place();
	}, [place]);
	useLayoutEffect(() => {
		if (!open || pillRef.current === null) {
			setAnchor(null);
			return;
		}
		const rect = pillRef.current.getBoundingClientRect();
		setAnchor({
			right: Math.round(window.innerWidth - rect.right),
			bottom: Math.round(window.innerHeight - rect.top + 6),
		});
	}, [open]);
	useEffect(() => {
		const onMove = () => place();
		window.addEventListener("resize", onMove);
		window.addEventListener("scroll", onMove, true);
		return () => {
			window.removeEventListener("resize", onMove);
			window.removeEventListener("scroll", onMove, true);
		};
	}, [place]);
	useEffect(() => {
		if (!open) return;
		const onDown = (event: MouseEvent | TouchEvent) => {
			const pill = pillRef.current;
			const target = event.target;
			if (pill === null || !(target instanceof Node)) return;
			if (pill.contains(target)) return;
			// The panel is drawn in the page body (a portal), so it is not inside the pill: a press in it keeps it open.
			if (target instanceof Element && target.closest("[data-genui-prompt-panel]") !== null) return;
			setOpen(false);
		};
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") setOpen(false);
		};
		document.addEventListener("mousedown", onDown, true);
		document.addEventListener("touchstart", onDown, true);
		document.addEventListener("keydown", onKey);
		return () => {
			document.removeEventListener("mousedown", onDown, true);
			document.removeEventListener("touchstart", onDown, true);
			document.removeEventListener("keydown", onKey);
		};
	}, [open]);
	const pick = (text: string) => {
		insert(fillPrompt(text));
		setOpen(false);
		focus();
	};
	const save = () => {
		const result = addMine(typing);
		if (result.error === undefined) {
			setSaved(result.prompts);
			setTyping("");
		}
	};
	return (
		<span
			className={styles.promptIdeas}
			data-genui-prompt-ideas=""
			ref={pillRef}
			style={spot === null ? undefined : { position: "fixed", top: spot.top, right: spot.right, zIndex: 120 }}
		>
			<button
				aria-expanded={open}
				className={styles.promptIdeasButton}
				onClick={() => {
					place();
					setOpen((was) => !was);
				}}
				type="button"
			>
				✦ {t("ideasButton")}
			</button>
			{open && anchor !== null && typeof document !== "undefined"
				? createPortal(
						<div
							className={styles.promptIdeasPanel}
							data-genui-prompt-panel=""
							style={{
								position: "fixed",
								top: "auto",
								left: "auto",
								right: anchor?.right ?? 0,
								bottom: anchor?.bottom ?? 0,
								width: spot?.width ?? 340,
								maxHeight: spot?.maxPanel ?? 320,
								zIndex: 2147483000,
							}}
						>
							<div className={styles.promptIdeasHead}>{t("ideasTitle")}</div>
							<div className={styles.promptIdeasList}>
								{SHIPPED_PROMPTS.map((template) => (
									<button
										key={template.id}
										className={styles.promptIdeaRow}
										onClick={() => pick(template.text)}
										title={template.text}
										type="button"
									>
										<span className={styles.promptIdeaGlyph}>{template.glyph}</span>
										<span className={styles.promptIdeaTitle}>{template.title}</span>
									</button>
								))}
							</div>
							<div className={styles.promptIdeasHead}>{t("ideasSaved")}</div>
							<div className={styles.promptIdeasList}>
								{saved.length === 0 ? (
									<span className={styles.promptIdeasNone}>{t("ideasNone")}</span>
								) : (
									saved.map((prompt) => (
										<button
											key={prompt}
											className={styles.promptIdeaRow}
											onClick={() => pick(prompt)}
											title={prompt}
											type="button"
										>
											<span className={styles.promptIdeaTitle}>{prompt.slice(0, 48)}</span>
										</button>
									))
								)}
							</div>
							<div className={styles.promptIdeasForm}>
								<input
									className={styles.promptIdeasInput}
									onChange={(event) => setTyping(event.currentTarget.value)}
									placeholder={t("ideasPlaceholder")}
									value={typing}
								/>
								<button
									className={styles.promptIdeasButton}
									disabled={typing.trim() === ""}
									onClick={save}
									type="button"
								>
									{t("ideasSave")}
								</button>
							</div>
						</div>,
						document.body,
					)
				: null}
		</span>
	);
}
