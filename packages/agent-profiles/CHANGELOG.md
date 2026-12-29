# Changelog

## [1.0.2]

### Added

- **Reorder profiles in settings**: each profile row in **Settings → Agent tools → Agent Profiles** now has **Move up**
  and **Move down** actions (plus an edit button); the saved list order is the order the composer profile menu shows.
- **Order the profile menu by usage**: a new **Order menu by usage** switch (off by default) sorts main-capable
  profiles by how often they were bound, most used first (ties keep the list order). Usage is counted on the server on
  every successful profile bind or switch; resetting to **No profile** is not counted, and counting is best-effort so
  it never blocks a switch. Stored shapes bumped: the `profiles` kind is version 3 (adds `sortByUsage`, `usage`,
  `setSortByUsage` and `recordUse`) and the `catalog` value is version 4; `migrateCatalog` accepts versions 1–3,
  defaulting older catalogs to manual order with no usage.

### Changed

- The per-profile button on the right of the composer profile menu now opens the plugin settings page to edit that
  profile (edit icon) instead of starting a new session with that agent; the fresh-only message points to the project
  home page instead of a row new-session button.
- The **Fallback model** row in the profile editor uses the same searchable model picker popup as the main model
  (search, provider grouping, recent ordering, phone drawer) with no thinking-level row, keeping a saved model that is
  no longer offered visible for replacement.
- The composer footer's profile chip has no leading padding and the same compact trailing padding as Elanor's ghost
  triggers, so the spacing to the model picker matches the model-to-thinking gap; the profile menu panel is now two
  dropdown widths (24rem) instead of a modal width.

### Tests

- Added tests for usage ordering (`orderProfiles`), the fallback picker rows (`fallbackModelRows`), `switchProfile`
  usage counting and the sort switch, the catalog version 3 → 4 migration, and the row edit/reorder hooks; updated the
  README (EN and zh-Hans).

## [1.0.1]

### Added

- **Fallback model on a profile**: a profile may now name an optional `fallbackModel` (`{ provider, model }`, requires a
  primary `model`), edited in the profile editor's **Fallback model** picker under **Model and thinking** (None by
  default; clearing the primary model clears the fallback). `resolve` uses the fallback when the profile's primary model
  is not offered in the session, clamping `thinking` to the nearest level the fallback model supports (the higher level
  on a tie, `off` on a non-reasoning model) and adding a "Model fallback: …" note to the prepared task naming the
  primary model, the model used and its thinking level. When neither model is offered, `resolve` refuses naming both.
- **Catalog export and import tools**: `apo__agent_profiles__profiles__export` (`use` + `read` + `edit`, replay-safe)
  returns `{ json }`, a validated, pretty-printed `apo.agent-profiles.catalog` version 1 document holding every profile
  (including disabled ones) and the normalized `defaultId`; `apo__agent_profiles__profiles__import` (`use` + `read` +
  `edit`) validates such a document (format and version, closed shape, 100-profile limit, profile validation with
  localized messages, 16,000,000-character limit) and replaces the current list and default through `setProfiles` with
  the live `expected`/`expectedDefaultId` CAS snapshots, failing without overwriting on concurrent changes. Both are
  exposed only with live edit permission and use the same generation, liveness and nearest-list checks as the CRUD
  tools.
- **Tool allowlist validation on `resolve`**: a profile's `tools` allowlist is now checked against the tools and Code
  Mode namespaces actually available to the calling agent. Direct tool names, `codemode`, whole Code Mode namespace
  names and always-kept tools (`reply`, subagent `send`/`answer`/`list`) are accepted; an unknown or main-only name
  refuses `resolve` with an actionable message naming `api()` and `update`. `update` accepts `fallbackModel` as an
  object or `null` (remove).

### Changed

- **Stored shapes bumped for `fallbackModel`**: the `profiles` kind is version 2 (profiles gain the optional field),
  the stored `catalog` value is version 3 (`migrateCatalog` carries version 2 values over unchanged and still upgrades
  version 1 seeds field by field), and the `snapshots` document is version 2 (`migrate` carries version 1 snapshots
  over unchanged). Version 1 and 2 data read unchanged.
- Validation messages for a list that is full, a duplicate or reserved profile ID, and an invalid catalog are localized
  in English and Simplified Chinese, and the allowed-tools setting note says names are checked on `resolve`.
- **Archive all** in the subagent summary bar is now a small (10px) dim uppercase text action at the heading's end, like
  the todo list's heading actions, instead of a filled button, and a subagent row's archive/restore glyph uses
  `icon-secondary` so it stays quiet beside the row's words.

### Tests

- Added `test/catalog-io.test.ts` (export/import round-trip, default normalization, format/version/shape/profile
  validation limits, en and zh-Hans messages) and `test/tool-allowlist.test.ts` (direct tools, model-only tools, Code
  Mode namespaces, kept tools, main-only refusal and the refusal message).
- Extended `test/policy.test.ts` (fallback model resolution and thinking clamping, `fallbackModel` validation),
  `test/storage.test.ts` (catalog v1/v2 → v3 and snapshots v1 → v2 migrations), `test/worker.test.ts` (fallback
  usage and clamping, allowlist refusal), `test/write-tools.test.ts` and `test/write-harness.test.ts`
  (`fallbackModel` patches, export/import round-trip and validation failures).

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
