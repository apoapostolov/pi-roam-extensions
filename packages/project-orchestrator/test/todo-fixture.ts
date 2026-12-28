// A stand-in for the todo plugin in the page tests: the real board contract (`@apoapostolov/pi-roam-todo`'s
// `TodoBoard`) served with a fixed list of tasks. Pi builds a plugin in its own folder, with the node_modules its
// package.json installs to, so the fixture is written to a folder of its own beside a copy of the todo package;
// `test/todo-fixture/server.ts` is its facet.
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { installed } from "./plugin-copy.ts";

const FACET = fileURLToPath(new URL("./todo-fixture/server.ts", import.meta.url));
const TODO_NAME = "@apoapostolov/pi-roam-todo";
const TODO = installed(TODO_NAME);

/** The fixture plugin's folder, and its removal. */
export async function todoFixture(): Promise<{ readonly dir: string; readonly remove: () => Promise<void> }> {
	// The todo package's version, as the plugin's manifest and the fixture's dependency name it.
	const VERSION = (JSON.parse(await readFile(join(TODO, "package.json"), "utf8")) as { readonly version: string })
		.version;
	const base = await realpath(await mkdtemp(join(tmpdir(), "pi-todo-fixture-")));
	const dir = join(base, "todo");
	await mkdir(join(dir, "node_modules", "@apoapostolov"), { recursive: true });
	await cp(FACET, join(dir, "server.ts"));
	await writeFile(
		join(dir, "plugin.json"),
		JSON.stringify({
			name: "apo.todo",
			version: VERSION,
			title: "Todo test fixture",
			description: "A stand-in for the todo plugin in the Project Orchestrator plugin's page tests.",
		}),
	);
	await writeFile(
		join(dir, "package.json"),
		JSON.stringify({
			name: "@apoapostolov/pi-roam-project-orchestrator-todo-fixture",
			private: true,
			type: "module",
			dependencies: { "@apoapostolov/pi-roam-todo": VERSION },
		}),
	);
	// `dereference`: in this monorepo the todo package is a workspace symlink; the fixture gets its files.
	await cp(TODO, join(dir, "node_modules", "@apoapostolov", "pi-roam-todo"), {
		recursive: true,
		dereference: true,
	});
	return { dir, remove: () => rm(base, { recursive: true, force: true }) };
}
