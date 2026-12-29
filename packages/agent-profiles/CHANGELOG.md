# Changelog

## [1.0.0]

Agent Profiles is adopted into `apoapostolov/pi-roam-extensions` as `apo.agent-profiles`
(`@apoapostolov/pi-roam-agent-profiles`, folder `packages/agent-profiles`), targeting Pi Roam `^1.12.0`. Based on
`ruter/pi-roam-plugins` (MIT; original credits preserved). This is the first release under the new id, and it folds
in 0.1.0 and 0.2.0 below.

### Added

- **Assigned project role in the composer footer**: Agent Profiles reads the session-scoped `ThreadRoles` remote
  (`apo.project-orchestrator.thread-roles`, version 1) that the Project Orchestrator worker writes on spawn/update
  (explicit role name, classifier, default role) and shows the role name as a read-only label in the composer's footer
  when the conversation has no explicit profile binding; the main-conversation picker keeps its behaviour. The remote
  declaration lives in `thread-roles-contract.ts` and is verified against the worker's real writes in
  `test/thread-roles.test.ts`.
- **Session agent catalog** (`apo.agent-profiles.session-agent-catalog`, version 1): the picker now knows which
  profile list the session's agent is actually given, so it can tell a person when the agent only reaches a different,
  nearer list.

### Changed

- In a working session, the profile selector sits in the composer's footer before the model picker through the
  `footer` `ComposerParts` slot, instead of as a borderless chip above the composer beside the subagent summary. Its
  trigger uses the model selector's typography, bolds the selected profile's name, and keeps the icon and chevron dim.
- Added a focus halo and a 48px coarse-pointer touch target to the picker trigger.
- The picker and session bar use Elanor's semantic tokens, failure rows show readable failure words with the raw reason
  as a native tooltip, and row icon actions carry localized tooltips.
- Gate and refusal messages from the server are rendered in the caller's language instead of plain English, and the
  picker surfaces a refused/unavailable catalog and the nearest-list gate mismatch with dedicated messages.

### Fixed

- **`resolve` compares the re-read profile by value** (`sameProfile`) instead of object identity, so a valid spawn
  delegation no longer fails with "The profile has changed. Call resolve again." after the catalog is re-read, and the
  spawn arguments are built from the latest profile.
- Refused catalogs, a gate mismatch between the person's nearest list and the agent's list, and localized errors are
  surfaced instead of being swallowed or shown in English.

### Tests

- Replaced the 1.10-era `pageStandIns` page test with a `componentPage` browser test asserting the footer trigger's
  typography and colors.
- Added tests for the project-role label and thread-roles contract (`composer-binding.test.ts`, `role-label.test.tsx`,
  `thread-roles.test.ts`), the session bar and footer (`session-bar.test.tsx`, `profile-footer.test.tsx`), the
  picker's refusal and gate states (`picker.test.tsx`), the server's catalog/error paths (`server.test.ts`), and
  `resolve`'s value comparison (`worker.test.ts`).

## [0.2.0]

- Add main-only agent write tools (`create`, `update`, `delete`) under `apo__agent_profiles__profiles`, exposed and executed only when the nearest effective profile list grants `use`, `read`, and `edit` together. Write tools are non-replay-safe, validate arguments strictly before Durable coercion, and use optimistic concurrency via `expected` and `expectedDefaultId`.
- Add an optional `includeDisabled` parameter on `list` and `get` when `edit` is granted so agents can discover, inspect, re-enable, update, or delete disabled profiles; default `list({})` and `get({ id })` output and behavior stay backwards-compatible.
- Enforce nearest-list authorization on worker-originated `setProfiles` writes on the server (never falling back past a nearer override list lacking `use` or `edit`), and invalidate stale worker tool callbacks with per-exposure generation tokens plus live agent/place checks.
- Update the English and Simplified Chinese READMEs with agent write-tool documentation, step-by-step `edit` permission setup, and ready-to-use prompts for asking an agent to create and manage profiles directly.

## [0.1.0]

- Initial open-source release.
- Plugin ID `apo.agent-profiles` with four editable built-in presets (Orchestrator, Architect, Developer, Code Reviewer) and custom roles for main conversations and subagents.
- Choose the new-session default profile in Agent Profiles; workspaces can inherit or override it.
- Pick a profile on the Coding start screen and in the session footer, with three switching policies: allow switch, prefer fresh conversation, and fresh-only.
- Bind a role snapshot to each conversation and keep up to 50 profile-switch history entries.
- Delegate to native subagents through the read-only `apo__agent_profiles__profiles` tools (`list`, `get`, `resolve`), returning arguments ready for `pi__subagents__tools__spawn`.
- Localized UI and plugin metadata in English and Simplified Chinese, with English fallback.
