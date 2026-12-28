// The ✦ prompt ideas button: a composer part (the chips row under the field) that opens the shipped templates and
// the prompts the person saved; picking a template writes its text into the message at the caret, blanks as [word].
// Its panel hangs in the upper right corner inside the composer container, not as a dropup from the pill.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import styles from "./genui.module.css";
import { messages } from "./messages.ts";
import { addMine, fillPrompt, loadMine, SHIPPED_PROMPTS } from "./prompts.ts";

/** The composer container around the pill: the nearest ancestor that also holds the composer's text field (a
 *  textarea, a contenteditable, a text input that is not ours), whatever its class names; when no field is found
 *  (a test page, a stub), the nearest ancestor wide and tall enough to be the whole composer. */
function composerOf(pill: HTMLElement): HTMLElement | null {
	const selector =
		'textarea, [contenteditable]:not([contenteditable="false"]), [role="textbox"], input:not([type]), input[type="text"]';
	const fieldIn = (node: HTMLElement): boolean => {
		for (const field of node.querySelectorAll(selector)) {
			if (!pill.contains(field)) return true;
		}
		return false;
	};
	let node: HTMLElement | null = pill.parentElement;
	while (node !== null && node !== document.body && node !== document.documentElement) {
		if (fieldIn(node)) return node;
		node = node.parentElement;
	}
	// No text field around (a skeleton page): the biggest nearby ancestor that is clearly a container, not a row.
	let up: HTMLElement | null = pill.parentElement;
	let chosen: HTMLElement | null = null;
	for (let depth = 0; up !== null && up !== document.body && depth < 6; depth += 1) {
		const rect = up.getBoundingClientRect();
		if (rect.width >= 240 && rect.height >= 64) chosen = up;
		up = up.parentElement;
	}
	return chosen;
}

type Placed = { top: number; left: number; width: number; maxHeight: number };

/** Where the panel sits: the upper right corner inside the composer container (fixed to the viewport, so the
 *  composer's own overflow never clips it), or over the pill when no container can be found. */
function placePanel(pill: HTMLElement | null): Placed | null {
	if (pill === null) return null;
	const container = composerOf(pill);
	const view = { w: window.innerWidth, h: window.innerHeight };
	if (container !== null) {
		const rect = container.getBoundingClientRect();
		const width = Math.min(340, Math.max(220, rect.width - 16));
		return {
			top: Math.round(rect.top + 8),
			left: Math.round(rect.right - width - 8),
			width,
			maxHeight: Math.max(160, Math.round(rect.height - 16)),
		};
	}
	const rect = pill.getBoundingClientRect();
	const width = Math.min(340, view.w - 16);
	return {
		top: Math.round(rect.top - 8),
		left: Math.round(Math.max(8, rect.right - width)),
		width,
		maxHeight: Math.min(360, Math.max(160, Math.round(rect.top - 16))),
	};
}

/** The ✦ button beside the composer: template titles on one side, the person's own saved prompts on the other. */
export function PromptIdeasButton({ insert, focus }: ComposerButtonProps) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const [saved, setSaved] = useState<string[]>(() => loadMine());
	const [typing, setTyping] = useState("");
	const [placed, setPlaced] = useState<Placed | null>(null);
	const pillRef = useRef<HTMLSpanElement | null>(null);
	const replace = useCallback(() => {
		const next = placePanel(pillRef.current);
		setPlaced(next);
	}, []);
	useLayoutEffect(() => {
		if (!open) return;
		replace();
	}, [open, replace]);
	useEffect(() => {
		if (!open) return;
		const onScroll = () => replace();
		window.addEventListener("resize", onScroll);
		window.addEventListener("scroll", onScroll, true);
		return () => {
			window.removeEventListener("resize", onScroll);
			window.removeEventListener("scroll", onScroll, true);
		};
	}, [open, replace]);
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
		<span className={styles.promptIdeas} data-genui-prompt-ideas="" ref={pillRef}>
			<button
				aria-expanded={open}
				className={styles.promptIdeasButton}
				onClick={() => setOpen((was) => !was)}
				type="button"
			>
				✦ {t("ideasButton")}
			</button>
			{open ? (
				<div
					className={styles.promptIdeasPanel}
					data-genui-prompt-panel=""
					style={
						placed === null
							? { visibility: "hidden" }
							: {
									position: "fixed",
									insetBlockEnd: "auto",
									insetInlineStart: "auto",
									top: placed.top,
									left: placed.left,
									width: placed.width,
									maxHeight: placed.maxHeight,
								}
					}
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
				</div>
			) : null}
		</span>
	);
}
