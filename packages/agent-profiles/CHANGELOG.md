# Changelog

## [Unreleased]

### Changed

- Adopted into `apoapostolov/pi-roam-extensions` as `apo.agent-profiles` (`@apoapostolov/pi-roam-agent-profiles`), targeting Pi Roam `^1.12.0`. Based on `ruter/pi-roam-plugins` (MIT; original credits preserved).
- In a working session, the profile selector now sits in the composer's footer before the model picker through the `footer` `ComposerParts` slot, instead of as a borderless chip above the composer beside the subagent summary. Its trigger uses the model selector's typography, bolds the selected profile's name, and keeps the icon and chevron dim.
- Added a focus halo and a 48px coarse-pointer touch target to the picker trigger.

### Tests

- Replaced the 1.10-era `pageStandIns` page test with a `componentPage` browser test asserting the footer trigger's typography and colors.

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
