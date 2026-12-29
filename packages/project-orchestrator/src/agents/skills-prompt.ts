// What a project's curated skills say to its agents: the orchestrator (the suggestions, which skills workers are told
// to read first, and not to repeat the instruction, forward paths or copy bodies) and every thread (read first if
// offered here, suggested when relevant). Exact names only, XML-escaped; no paths, descriptions or skill bodies are
// stored or sent. No curated skills gives no section at all, so Pi's prompt stays exactly as it was.

import type { ProjectSkill } from "../../contract.ts";
import { sortProjectSkills, unsafeSkillChar } from "../shared/skills.ts";

/** One exact skill name as data in the prompt: unsafe characters replaced, XML entities escaped, in quotes. */
function nameLine(name: string): string {
	let clean = "";
	for (const ch of name) clean += unsafeSkillChar(ch) ? "?" : ch;
	const escaped = clean
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&apos;");
	return `- "${escaped}"`;
}

/** The honest boundary every skills section ends with: guidance, never discovery selection or permissions. */
const BOUNDARY =
	"This is guidance only: it does not hide other skills Pi offers, change tools or permissions, or send any skill file.";

/** The formatter's instruction for threads and the orchestrator alike. */
const MATCH = "Match these exact names in the skills your current conversation lists.";
const READ_FIRST_GUIDANCE =
	'For each skill under "Read first if offered here", read its listed file before relying on its instructions: use the path Pi lists for it, resolve references relative to that file, and do not guess a location. If a skill is not offered here or is unavailable, mention its name and pause only work that needs it; re-check after a move.';

/**
 * The `project-skills` section for `role`: `undefined` when the project curates no skills (no change to Pi's prompt).
 * Threads are told to read worker-start skills first when their own Pi list offers them, and that the rest are
 * suggested; the orchestrator sees the same list as suggestions and is told workers receive the read-first instruction
 * automatically (so it neither repeats it nor forwards paths or copies bodies). Names are sorted deterministically and
 * escaped; paths and bodies are never included.
 */
export function projectSkillsPrompt(
	role: "orchestrator" | "thread",
	skills: readonly ProjectSkill[],
): string | undefined {
	if (skills.length === 0) return undefined;
	const ordered = sortProjectSkills(skills);
	const readFirst = ordered.filter((skill) => skill.delivery === "worker-start");
	const suggested = ordered.filter((skill) => skill.delivery === "suggested");
	const lines: string[] = [
		"The project's curated skills: exact Pi skill names a person chose in the project's Skills tab.",
	];
	if (role === "thread") {
		const guidance =
			readFirst.length > 0 ? READ_FIRST_GUIDANCE : "Suggested skills are optional: use one when relevant.";
		lines.push(`${MATCH} ${guidance} ${BOUNDARY}`);
		if (readFirst.length > 0) {
			lines.push("Read first if offered here:");
			lines.push(...readFirst.map((skill) => nameLine(skill.name)));
		}
		if (suggested.length > 0) {
			lines.push("Suggested, use when relevant:");
			lines.push(...suggested.map((skill) => nameLine(skill.name)));
		}
		return lines.join("\n");
	}
	lines.push(
		`${MATCH} The plugin already tells every thread which skills marked read first to read first when its own Pi list offers them, so do not repeat that instruction in a thread's task, forward absolute paths, or copy a skill's instructions. ${BOUNDARY}`,
	);
	if (readFirst.length > 0) {
		lines.push("Told to read first when workers start (sent automatically):");
		lines.push(...readFirst.map((skill) => nameLine(skill.name)));
	}
	if (suggested.length > 0) {
		lines.push("Suggested for the project (recommended, optional):");
		lines.push(...suggested.map((skill) => nameLine(skill.name)));
	}
	return lines.join("\n");
}
