// The plugin copied to a folder of its own for tests that build it. Pi Roam 1.12 refuses a built-in plugin's contract
// (`/v1/sessions`) as "outside the plugin's root" when the Pi under test lies in the plugin's own node_modules, as it
// does in this repository; from another folder it builds as in an installed Pi. The copy keeps node_modules out, but
// for what the plugin imports through npm (`dependencies`, the todo plugin's contract): a facet bundles those from the
// plugin's own node_modules, so the copy has them too. The base's packages stay outside it.
import { existsSync } from "node:fs";
import { cp, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const LEFT_OUT = new Set(["node_modules", "test", ".git"]);

/** Where npm installed `name`: the nearest `node_modules/<name>` at or above this package, as npm workspaces hoist it. */
export function installed(name: string): string {
	for (let at = ROOT; ; at = dirname(at)) {
		const dir = join(at, "node_modules", name);
		if (existsSync(join(dir, "package.json"))) return dir;
		if (dirname(at) === at) throw new Error(`${name} is not installed: run npm install at the repository's root`);
	}
}

/** The npm packages the plugin bundles from its own node_modules: each `dependencies` entry of package.json. */
async function dependencies(): Promise<readonly string[]> {
	const manifest = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8")) as {
		readonly dependencies?: Readonly<Record<string, string>>;
	};
	return Object.keys(manifest.dependencies ?? {});
}

/** A fresh copy's folder, and its removal. */
export async function pluginCopy(): Promise<{ readonly dir: string; readonly remove: () => Promise<void> }> {
	const base = await realpath(await mkdtemp(join(tmpdir(), "pi-projects-")));
	const dir = join(base, "pi-projects");
	await cp(ROOT, dir, {
		recursive: true,
		filter: (path) => join(path) === join(ROOT) || !LEFT_OUT.has(basename(path)),
	});
	for (const name of await dependencies()) {
		// `dereference`: a workspace dependency is a symlink in the repository's node_modules; the copy gets its files.
		await cp(installed(name), join(dir, "node_modules", name), { recursive: true, dereference: true });
	}
	return { dir, remove: () => rm(base, { recursive: true, force: true }) };
}
