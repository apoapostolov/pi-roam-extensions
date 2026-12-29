// The project's files and artifacts as one list: what is the same, how it is found and sorted. No page or server code.

import { type EpochMs, lastName, type ThingId } from "@earendil-works/pi-roam/v1";
import type { Pin, ProjectFile } from "../../contract.ts";

/** Whether two files are the same place on the same machine. */
export function sameFile(a: ProjectFile, b: ProjectFile): boolean {
	return a.machine === b.machine && a.path === b.path;
}

/** Whether two pins pin the same thing; a thing's name plays no part. */
export function samePin(a: Pin, b: Pin): boolean {
	if (a.kind === "file") return b.kind === "file" && sameFile(a.file, b.file);
	return b.kind === "thing" && a.thing === b.thing;
}

/** One row of the project's list. */
export type Item = {
	/** The row's name in the list, the same for a file listed twice (in the project's folder and added). */
	readonly key: string;
	readonly name: string;
	readonly pin: Pin;
	readonly at: EpochMs | undefined;
} & (
	| {
			readonly kind: "file" | "folder" | "missing" | "unread";
			readonly file: ProjectFile;
			readonly size: number;
			/** Added by hand or by an agent, so it can be taken off again; the project's folder and what is in it can't. */
			readonly added: boolean;
			/** The folder the project works in. */
			readonly own?: true;
	  }
	| { readonly kind: "thing"; readonly thing: ThingId; readonly thingKind: string }
);

/** A file's row key. */
export function fileKey({ machine, path }: ProjectFile): string {
	return `file:${machine}:${path}`;
}

/** A thing's row key. */
export function thingKey(thing: ThingId): string {
	return `thing:${thing}`;
}

/** A pin's row key: the item it pins. */
export function pinKey(pin: Pin): string {
	return pin.kind === "file" ? fileKey(pin.file) : thingKey(pin.thing);
}

/** An upload as Pi stores it: `uploads/<session>/<8 hex>-<name>`. */
const UPLOADED = /[\\/]uploads[\\/][^\\/]+[\\/][0-9a-f]{8}-([^\\/]+)$/;

/** What a file's row is called: its last name (an upload's own, without Pi's prefix), or the path itself for a root. */
export function fileName(path: string): string {
	const uploaded = UPLOADED.exec(path)?.[1];
	if (uploaded !== undefined) return uploaded;
	const name = lastName(path);
	return name === "" ? path : name;
}

export type SortBy = { readonly by: "name" | "changed"; readonly down: boolean };

/** Which rows the Files & artifacts filter shows: every row, files and folders, or artifacts (things) only. */
export type ItemKindFilter = "all" | "files" | "artifacts";

/** Whether `item` is an artifact (a thing with a page in the session) rather than a file or folder. */
export function isArtifact(item: Item): boolean {
	return item.kind === "thing";
}

/** The text a local file search looks in: the row's name, the file's full path, and an artifact's title. */
export function itemSearchText(item: Item): string {
	return item.kind === "thing" ? item.name : `${item.name}\n${item.file.path}`;
}

/** Whether every whitespace-separated term of `query` appears in the row's name, path or artifact title. */
export function itemMatches(item: Item, query: string): boolean {
	const terms = query
		.toLowerCase()
		.split(/\s+/)
		.filter((term) => term !== "");
	if (terms.length === 0) return true;
	const text = itemSearchText(item).toLowerCase();
	return terms.every((term) => text.includes(term));
}

/** `items` shown under `filter`, matching `query`, each key once (the first wins), folders first, then by `sort`. */
export function listItems(
	items: readonly Item[],
	query: string,
	{ by, down }: SortBy,
	filter: ItemKindFilter = "all",
): readonly Item[] {
	const seen = new Set<string>();
	const shown = items.filter((item) => {
		const { key } = item;
		if (seen.has(key)) return false;
		if (filter === "files" && isArtifact(item)) return false;
		if (filter === "artifacts" && !isArtifact(item)) return false;
		if (query.trim() !== "" && !itemMatches(item, query)) return false;
		seen.add(key);
		return true;
	});
	const sign = down ? -1 : 1;
	return shown.sort((a, b) => {
		const folders = Number(b.kind === "folder") - Number(a.kind === "folder");
		if (folders !== 0) return folders;
		const changed = by === "changed" ? (a.at ?? 0) - (b.at ?? 0) : 0;
		return sign * (changed !== 0 ? changed : a.name.localeCompare(b.name));
	});
}
