import { useEffect } from "react";
import styles from "./imagemenu.module.css";
import { closeImageMenu, copyImageToClipboard, copyImageToPrompt, saveImage, useImageMenu } from "./imagemenu.ts";

export function ImageContextMenu() {
	const menu = useImageMenu();
	useEffect(() => {
		const onDoc = (e: MouseEvent) => {
			const target = e.target as HTMLElement | null;
			if (target?.closest("[data-image-menu]")) return;
			closeImageMenu();
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") closeImageMenu();
		};
		document.addEventListener("mousedown", onDoc);
		document.addEventListener("keydown", onKey);
		return () => {
			document.removeEventListener("mousedown", onDoc);
			document.removeEventListener("keydown", onKey);
		};
	}, []);
	if (!menu) return null;
	const { target, x, y } = menu;
	const left = Math.min(x, window.innerWidth - 260);
	const top = Math.min(y, window.innerHeight - 220);
	const run = (action: () => void | Promise<void>) => {
		void action();
		closeImageMenu();
	};
	return (
		<div data-image-menu="" className={styles.menu} style={{ left, top }} role="menu">
			<button
				type="button"
				className={styles.item}
				role="menuitem"
				onClick={() => run(() => saveImage(target.url, target.title))}
			>
				<span className={styles.icon}>💾</span>
				<span>Save</span>
			</button>
			<button
				type="button"
				className={styles.item}
				role="menuitem"
				onClick={() => run(() => saveImage(target.url, target.title, true))}
			>
				<span className={styles.icon}>📁</span>
				<span>Save as…</span>
			</button>
			<button
				type="button"
				className={styles.item}
				role="menuitem"
				onClick={() => run(() => copyImageToClipboard(target.url))}
			>
				<span className={styles.icon}>📋</span>
				<span>Copy to clipboard</span>
			</button>
			<button
				type="button"
				className={styles.item}
				role="menuitem"
				onClick={() => run(() => copyImageToPrompt(target.url, target.title))}
			>
				<span className={styles.icon}>💬</span>
				<span>Copy to prompt</span>
			</button>
		</div>
	);
}
