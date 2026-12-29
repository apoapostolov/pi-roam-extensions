import type { ModelRole } from "../../contract.ts";

export function roleProblem(roles: readonly ModelRole[]): string | undefined {
	const names = roles.map((r) => r.name.trim().toLowerCase());
	const seen = new Set<string>();
	for (const n of names) {
		if (seen.has(n)) return "projects: model role names must be unique";
		seen.add(n);
	}
	const defaults = roles.filter((r) => r.default === true);
	if (defaults.length > 1) return "projects: at most one model role may be the default";
	for (const r of roles) {
		if (!r.description.trim()) return "projects: every model role needs a description";
	}
	if (roles.length > 12) return "projects: at most 12 model roles";
	return undefined;
}
