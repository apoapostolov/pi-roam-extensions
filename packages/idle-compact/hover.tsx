// The composer footer replacement: the built-in footer row (pickers, location, the conversation's figures) with a
// carrier around the figures and an injector that portals the idle-compact section into the context figure's popover
// while it is open. The figures, cache and cost stay the built-in ones; only the context popover gets the extra section
// and its Compact now button. No extra footer button is added, so the phone footer's button count is unchanged.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { ComposerFooterViewProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { isValidElement, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./hover.module.css";
import { IdleCompactInjector } from "./panel.tsx";

/** Where the context popover belongs: the session and conversation of the figures element. */
export type IdleFooterTarget = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
};

type FiguresElementProps = {
	readonly session?: unknown;
	readonly conversation?: unknown;
};

/**
 * Reads the session and conversation off the built-in figures element (`ConversationFigures` takes them as props; the
 * footer row's own props carry only the rendered node). Undefined when the page gave another node.
 */
export function idleFooterTarget(figures: ReactNode): IdleFooterTarget | undefined {
	if (!isValidElement(figures)) return undefined;
	const props = figures.props as FiguresElementProps;
	if (typeof props.session !== "string" || typeof props.conversation !== "string") return undefined;
	return { session: props.session as SessionId, conversation: props.conversation as ConversationKey };
}

/**
 * Replaces `ComposerFooterView` with itself: the built-in row is handed the same parts, with the figures wrapped in a
 * display-contents carrier our injector watches.
 */
export function IdleCompactFooter(props: ComposerFooterViewProps) {
	const target = idleFooterTarget(props.figures);
	const carrier = useRef<HTMLDivElement>(null);
	return (
		<>
			<props.BuiltIn
				{...props}
				figures={
					<div className={styles.carrier} ref={carrier}>
						{props.figures}
					</div>
				}
			/>
			{target === undefined ? null : (
				<ContextPopoverInjector carrier={carrier}>
					{(popup) => (
						<IdleCompactInjector conversation={target.conversation} popup={popup} session={target.session} />
					)}
				</ContextPopoverInjector>
			)}
		</>
	);
}

/**
 * Portals `children` into the context figure's popup while it is open. Finds the figure's trigger under `carrier`
 * (`[data-figure="context"]`), watches its open attributes, resolves the popup by the trigger's `aria-controls` id (the
 * Base UI popup id), and follows portal insertions while open.
 */
export function ContextPopoverInjector({
	carrier,
	children,
}: {
	readonly carrier: RefObject<HTMLElement | null>;
	readonly children: ReactNode | ((popup: HTMLElement) => ReactNode);
}) {
	const [popup, setPopup] = useState<HTMLElement | null>(null);
	useEffect(() => {
		const root = carrier.current;
		if (root === null) return;
		let trigger: HTMLElement | null = null;
		let bodyObserver: MutationObserver | undefined;
		const stopBody = () => {
			bodyObserver?.disconnect();
			bodyObserver = undefined;
		};
		const sync = () => {
			if (trigger === null || !trigger.isConnected) {
				trigger = root.querySelector<HTMLElement>('[data-figure="context"]');
			}
			if (trigger === null) {
				stopBody();
				setPopup(null);
				return;
			}
			const open = trigger.hasAttribute("data-popup-open") || trigger.getAttribute("aria-expanded") === "true";
			if (!open) {
				stopBody();
				setPopup(null);
				return;
			}
			if (bodyObserver === undefined) {
				bodyObserver = new MutationObserver(sync);
				bodyObserver.observe(document.body, { childList: true, subtree: true });
			}
			const controls = trigger.getAttribute("aria-controls");
			let node: HTMLElement | null = controls === null ? null : document.getElementById(controls);
			if (node !== null && !node.matches('[data-figure-detail="context"]')) {
				node = node.querySelector<HTMLElement>('[data-figure-detail="context"]');
			}
			if (node === null) {
				node = document.querySelector<HTMLElement>('[data-figure-detail="context"]');
			}
			setPopup(node);
		};
		const rootObserver = new MutationObserver(sync);
		rootObserver.observe(root, {
			attributes: true,
			attributeFilter: ["data-popup-open", "aria-expanded", "aria-controls"],
			childList: true,
			subtree: true,
		});
		sync();
		return () => {
			rootObserver.disconnect();
			stopBody();
		};
	}, [carrier]);
	if (popup === null) return null;
	return createPortal(typeof children === "function" ? children(popup) : children, popup);
}
