// Pictures in the chat: one alone at its own size within the column, several as an album (one large, the rest
// beside it, the last counting how many more); a press opens the darkroom over all of them, Escape closing it.
// They load as they come near the screen.

import { Button } from "@earendil-works/elanor-react";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import { useMessages, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { MentionTypes } from "@earendil-works/pi-roam/v1/web/mentions";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Darkroom } from "./darkroom.tsx";
import styles from "./gallery.module.css";
import { openImageMenu } from "./imagemenu.ts";
import { ImageContextMenu } from "./imagemenu.tsx";
import { Load, type Picture, type Reading } from "./load.tsx";
import { messages } from "./messages.ts";
import { FILE_MENTION, type Source } from "./pictures.ts";

/** How many of several pictures show at first. */
const SHOWN = 6;
const NO_FOLDERS: readonly string[] = [];

export function Gallery(props: {
	readonly sources: readonly Source[];
	readonly where: MentionWhere;
	readonly folders?: readonly string[];
	readonly align?: "start" | "end";
	readonly none?: () => void;
}) {
	const { sources, where, folders = NO_FOLDERS, align = "start", none: noneProp } = props;
	const { t } = useMessages(messages);
	const [reading, setReading] = useState<Reading>();
	const [loaded, setLoaded] = useState<ReadonlyMap<string, Picture | null>>(new Map());
	const [openIndex, setOpenIndex] = useState<number | null>(null);
	const origin = useRef<HTMLSpanElement>(null);
	const location = useRef(where);
	location.current = where;
	const keep = useCallback((key: string, picture: Picture | null) => {
		setLoaded((before) => new Map(before).set(key, picture));
	}, []);
	const none = useEffectEvent(() => noneProp?.());
	const nothing = sources.every((source) => loaded.get(source.key) === null);
	useEffect(() => {
		if (nothing) none();
	}, [nothing]);
	const items = useMemo(
		() =>
			sources.flatMap((source): { src: string; width: number; height: number; alt: string; filename: string }[] => {
				const picture = loaded.get(source.key);
				return picture == null ? [] : [{ ...picture, alt: source.name, filename: source.name }];
			}),
		[sources, loaded],
	);
	const reads = sources.some((source) => source.kind === "path");
	const album = items.length >= 3;

	return (
		<>
			<span hidden ref={origin} />
			{reads ? <Reader report={setReading} where={where} /> : null}
			{sources.map((source) => (
				<Load folders={folders} key={source.key} loaded={keep} reading={reading} source={source} where={where} />
			))}
			{items.length === 0 ? null : items.length === 2 ? (
				<div
					className={styles.gallery}
					data-align={align}
					data-inline-images={items.length}
					style={{
						display: "grid",
						gridTemplateColumns: "1fr 1fr",
						gridAutoRows: "minmax(0, 1fr)",
						aspectRatio: "2 / 1",
						gap: "var(--semantic-dimension-space-gap-small)",
						alignItems: "stretch",
						justifyItems: "stretch",
						margin: "12px 0 12px 0",
						maxWidth: "100%",
						minWidth: 0,
					}}
				>
					{items.map((item, i) => (
						<button
							type="button"
							key={item.src}
							className={styles.picture}
							onClick={() => setOpenIndex(i)}
							onContextMenu={(e) => {
								e.preventDefault();
								openImageMenu({ url: item.src, title: item.alt }, { x: e.clientX, y: e.clientY });
							}}
							style={{
								position: "relative",
								overflow: "hidden",
								padding: 0,
								margin: 0,
								borderRadius: 12,
								minWidth: 0,
								minHeight: 0,
							}}
						>
							<img
								alt={item.alt}
								draggable={false}
								src={item.src}
								style={{
									width: "100%",
									height: "100%",
									objectFit: "cover",
									display: "block",
									maxHeight: "none",
									maxWidth: "none",
									borderRadius: 12,
								}}
							/>
						</button>
					))}
				</div>
			) : album ? (
				<div
					className={styles.gallery}
					data-align={align}
					data-inline-images={items.length}
					style={{
						display: "grid",
						gridTemplateColumns: "2fr 1fr 1fr",
						gridAutoRows: "minmax(0, 1fr)",
						aspectRatio: "2 / 1",
						gap: "var(--semantic-dimension-space-gap-small)",
						alignItems: "stretch",
						justifyItems: "stretch",
						margin: "12px 0 12px 0",
						maxWidth: "100%",
						minWidth: 0,
					}}
				>
					<button
						type="button"
						key={items[0]!.src}
						className={styles.picture}
						onClick={() => setOpenIndex(0)}
						onContextMenu={(e) => {
							e.preventDefault();
							openImageMenu({ url: items[0]!.src, title: items[0]!.alt }, { x: e.clientX, y: e.clientY });
						}}
						style={{
							gridColumn: "1",
							gridRow: "1 / span 2",
							position: "relative",
							overflow: "hidden",
							padding: 0,
							margin: 0,
							borderRadius: 12,
							minWidth: 0,
							minHeight: 0,
						}}
					>
						<img
							alt={items[0]!.alt}
							draggable={false}
							src={items[0]!.src}
							style={{
								width: "100%",
								height: "100%",
								objectFit: "cover",
								display: "block",
								maxHeight: "none",
								maxWidth: "none",
								borderRadius: 12,
							}}
						/>
					</button>
					{items.slice(1, 5).map((item, i) => {
						const rest = items.length - 5;
						const showMore = i === 3 && rest > 0 ? rest : 0;
						const col = i % 2 === 0 ? 2 : 3;
						const row = Math.floor(i / 2) + 1;
						return (
							<button
								type="button"
								key={item.src}
								className={styles.picture}
								onClick={() => setOpenIndex(i + 1)}
								onContextMenu={(e) => {
									e.preventDefault();
									openImageMenu({ url: item.src, title: item.alt }, { x: e.clientX, y: e.clientY });
								}}
								style={{
									gridColumn: String(col),
									gridRow: String(row),
									position: "relative",
									overflow: "hidden",
									padding: 0,
									margin: 0,
									borderRadius: 12,
									minWidth: 0,
									minHeight: 0,
								}}
							>
								<img
									alt={item.alt}
									draggable={false}
									src={item.src}
									style={{
										width: "100%",
										height: "100%",
										objectFit: "cover",
										display: "block",
										maxHeight: "none",
										maxWidth: "none",
										borderRadius: 12,
									}}
								/>
								{showMore ? (
									<span
										style={{
											position: "absolute",
											inset: 0,
											display: "flex",
											alignItems: "center",
											justifyContent: "center",
											background: "rgba(0,0,0,0.55)",
											color: "#fff",
											fontSize: 24,
											fontWeight: 600,
										}}
									>
										+{showMore}
									</span>
								) : null}
							</button>
						);
					})}
				</div>
			) : (
				<div
					className={styles.gallery}
					data-align={align}
					data-inline-images={items.length}
					data-lone={items.length === 1 ? "" : undefined}
					style={{ justifyContent: "center", margin: "12px 0 12px 0" }}
				>
					{items.slice(0, SHOWN).map((item, index) => (
						<button type="button" key={item.src} className={styles.picture} onClick={() => setOpenIndex(index)}>
							<img alt={item.alt} draggable={false} height={item.height} src={item.src} width={item.width} />
						</button>
					))}
					{items.length > SHOWN ? (
						<Button density="compact" hierarchy="secondary" onClick={() => setOpenIndex(SHOWN)}>
							{t("more", items.length - SHOWN)}
						</Button>
					) : null}
				</div>
			)}
			<ImageContextMenu />
			<Darkroom
				index={openIndex ?? 0}
				items={items}
				onClose={() => setOpenIndex(null)}
				onIndex={setOpenIndex}
				open={openIndex !== null}
				origin={origin}
				location={location}
			/>
		</>
	);
}

function Reader({ where, report }: { readonly where: MentionWhere; readonly report: (reading: Reading) => void }) {
	const Paths = useRegistry(MentionTypes)?.get(FILE_MENTION)?.value.page.pathReader;
	return Paths === undefined ? null : <Paths report={report} where={where} />;
}

export function useNear(element: Element | null): boolean {
	const [near, setNear] = useState(false);
	useEffect(() => {
		if (element === null || near) return;
		const watch = new IntersectionObserver((seen) => seen.some((each) => each.isIntersecting) && setNear(true), {
			root: element.closest("[data-transcript-scroller]"),
			rootMargin: "800px 0px",
		});
		watch.observe(element);
		return () => watch.disconnect();
	}, [element, near]);
	return near;
}
