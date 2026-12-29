// Folders as the panel and the worker compare them: a folder's last part, whether two spell the same folder, and
// whether one is a worktree a thread made. Plain strings, no file system.

/** The folder a thread's worktrees are made under, on its machine (see `src/agents/worktrees.ts`). */
const WORKTREES = ".pi-projects";

/** A folder's parts: never empty, whatever the separators (`/w/films/` is `["w", "films"]`, `C:\w` is `["C:", "w"]`). */
function partsOf(folder: string): readonly string[] {
	return folder.split(/[\\/]+/).filter((part) => part !== "");
}

/** A folder's name: its last part (`/w/films/` is `films`), or nothing. */
export function folderName(folder: string): string {
	return partsOf(folder).at(-1) ?? "";
}

/** A worktree folder's branch name: its last part, with the encoded branch separators (`~`) read as `/` again. */
export function worktreeBranchName(folder: string): string {
	return folderName(folder).replaceAll("~", "/");
}

/** `folder` without the separators at its end. */
export function trimFolder(folder: string): string {
	return folder.replace(/[\\/]+$/, "");
}

/** Whether two folders are one: the same path, less any separator at its end. */
export function sameFolder(a: string, b: string): boolean {
	return trimFolder(a) === trimFolder(b);
}

/**
 * Whether `folder` is a worktree a thread made: one under the worktrees' own root, as
 * `$HOME/.pi-projects/<repo-key>/<encoded-branch>` (a clone kept there beside them, in `.clones`, is no worktree).
 */
export function isWorktreeFolder(folder: string): boolean {
	const parts = partsOf(folder);
	const at = parts.indexOf(WORKTREES);
	if (at === -1 || parts.length !== at + 3) return false;
	return !parts[at + 1]!.startsWith(".");
}
