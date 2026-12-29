# Changelog

## [Unreleased]

### Changed

- **Artifacts open as normal Pi document tabs**: pressing an artifact in the Project panel's Files tab (Files & artifacts or Pinned Files) or in the artifact cards above the thread list opens it through Pi's normal document pane; no artifact click opens an internal panel tab anymore. `ThreadsSpot` no longer has a `{ kind: "view" }` variant and the panel route no longer parses or formats `view/<id>`; an old view address parses as malformed and lands on the panel's start, the threads.

### Removed

- **Default project row glyph removed**: project rows in the sidebar no longer render the orchestrator's `SmartToyIcon` in their lead column, leaving that column for the Session Highlight plugin's per-session glyphs; the Projects header keeps its glyph, and rows keep their existing alignment and waiting-dot column.
- **Custom-view artifact tabs removed from the Project panel**: the panel's tabs are now Threads, Context, Skills, Files and Machines plus the Settings gear. The **+** / Add tab menu, custom view tabs, the view options menu (Rename / Change artifact / Remove view), the Pin artifact / Ask Pi empty state (and the composer's Ask Pi handoff part), the artifact picker and rename sheets, `src/panel/custom-view.tsx` and their messages and CSS are gone.
- **Agents' `show_artifact` tool removed**: the worker no longer registers `apo__project_orchestrator__project__show_artifact`, and the orchestrator's prompt no longer says the person can give an artifact a custom-view tab. `docs/reference.md` drops the Custom views section and the tool's row, and the README dashboard section no longer promises a panel tab. The stored `views` project value and the dormant `addView` / `setView` / `removeView` / `showArtifact` contract and server methods stay for stored-data and ProjectKind v2 compatibility (same v2 fingerprint); neither the UI nor agent tools use them.

## [1.0.5]

### Fixed

- **Skills header and filter stay frozen**: the Skills tab no longer scrolls as a whole — only the skill list frame scrolls, so the **Skills** title with its counters and the filter search field remain fixed at the top while scrolling through the list to the bottom padding.

## [1.0.4]

### Added
- **Skills tab lists Pi's skill inventory**: between Context and Files, the Skills tab now lists every skill Pi Prompt finds where the project session's main conversation works (project and home skills, first of a duplicate name, mention-only marked, description on a second line) instead of only saved names with an Add-by-name sheet; the add-by-name button, sheet and manual name entry are removed. The inventory is read live on the page with `useHeld` from Pi Prompt's plugin-internal `pi.prompt.skills-list` version 2 remote at the session's main conversation location, through a local contract copy in `src/shared/prompt-skills-contract.ts` with the exact name, version, fingerprint and schemas Pi's server serves (tested against the real prompt plugin in the end-to-end suite); when the session has no location, the reader may not see it, the prompt plugin is off/refuses or the machine can't be reached, the tab shows an honest unavailable state and still lists saved names. Each row has a checkbox to include the skill in the project (`suggested` guidance) and an **Always include** pin (`worker-start`, at most 6: workers are told to read it first when Pi lists it; the skill file is not sent); pinning implies include, unpinning returns to suggested, unchecking removes it, and pinning an unchecked skill includes and pins it. Saved names Pi doesn't find here stay listed (marked "Not offered where this session works now" only once the inventory resolved; while it is loading or unavailable they show the neutral "Saved in this project") and removable, and a server refusal (32-name or 6-pin cap) is shown above the list. A top search field filters the full list case-insensitively over name, description, source labels and every visible marker (Project, Home, Mention only, Always include, included, not offered, saved), with total/included/pinned counts and distinct loading, reading, empty, no-match and unavailable states; the old selected-only segmented filter is gone. Large inventories render through a fixed-row-height windowed list (`src/panel/skills-window.ts`: visible slice plus overscan, ResizeObserver on the scroll container, full-height spacer, keyboard scrolling and `aria-setsize`/`aria-posinset`, only the visible rows mounted; unit-tested and e2e-tested with 1005 real skill files). Viewers see the same list with disabled checkboxes and pins and the read-only note. The stored shape stays the version 1 `{ name, delivery }` `skills` value with the same validation, caps, permissions and `setProjectSkill` method; the project-skills prompt section is unchanged. `docs/reference.md` updates the Skills section and honest boundary.
- **Managed write placement and resumable worktree provisioning**: `make_worktree` now only provisions — it never moves its caller, including the orchestrator — and a new `bind_worktree({ folder, thread? })` tool binds a provisioned worktree to a thread of the session (conversation key or unique name) and moves only that thread there. A spawn started at a provisioned worktree's folder claims it for the new thread; a spawn into a worktree bound to another thread, or still provisioning, is refused. Worktrees have canonical identity (canonical machine plus real path of the git common directory; GitHub URLs clone once keyed by a hashed canonical remote) and collision-free folder keys (repository slug and hash, branch `/` encoded as `~`), stable worktree ids and an expected base commit. Provisioning is resumable: an exact existing worktree (same repository, branch, folder and base) is adopted idempotently, a branch left at the expected base is resumed, and any other branch/folder/base conflict is refused with the conflict named; removal is safe to retry, keeps uncommitted work, moves the owning thread back, and never touches the person's checkout. Binding and removal are ownership-checked (a thread cannot take or remove another thread's worktree; the orchestrator never moves into one). Records live in a new version 1 `worktrees` project value with lifecycle `reserved`/`provisioned`/`bound`/`released` (owner conversation, branch, folder, base ref and commit). Prompts, the thread task note and `docs/reference.md` describe the provision-then-bind flow; `folders.ts` decodes `~` back to `/` for the panel's worktree label.
- **Worktree glyph in thread rows**: a thread's worktree entry in the panel now shows a fork/branch glyph before its name.
- **Files tab**: the Project panel now has a **Files** tab between Context and Machines that holds **Pinned Files · N** and **Files & artifacts** — pin/unpin, unavailable pins, artifacts, All/Files/Artifacts filters, path/title search, chips, Copy path, Add files (Upload / Add a file / Add a folder), Refresh, drag/drop uploads and the machine files hooks. The Context tab sheds those sections, their hooks and their file data reads, keeping Project instructions, Knowledge and Legacy shared memory; `ThreadsSpot` gains `{ kind: "files" }` and the panel route parses/formats `files`.
- **Structured project instructions card and modal**: Project instructions are now four structured fields — **Main goal**, **Constraints**, **Review gates** and **Completion gates** (`Instructions` schema in `contract.ts` with `EMPTY_INSTRUCTIONS`, `instructionsEmpty` and `instructionsText`) edited in a modal `SheetFrame` opened from **+ Instructions** / **Edit** (prefilled, Save/Cancel, pending and error handling) and shown as a readable card in Context. Editors see **Edit**; viewers see the card read-only with no edit controls; unset shows **Not set**. The server stores a version 1 `instructions` thing value, trims fields in `setInstructions` (edit tick; people only), refuses text over `GOAL_MAX` with a clear message, and keeps the legacy `goal` value synced to the formatted instructions text so agent prompts and classifier input are unchanged. Legacy `setGoal` still works and fills Main goal; older projects with only goal text derive a Main goal card and prefill Edit from it.
- **Context tab polish**: the project instruction triggers read **+ Instructions** in dim neutral ink (never the link colour; **Edit** on the card follows), and knowledge controls were tightened: **+ Knowledge** is the third, rightmost element on the search / **All kinds** row; the **All kinds** select matches the search field height exactly; the Active / Archive switch is centered over a full-width bottom hairline; kind chips are replaced by an inline kind glyph at the start of the statement (accessible label and title); statements clamp to three lines with an ellipsis and a chevron toggle when they overflow; row actions sit left and the quiet author/time meta right on the same footer row; and each group's **Show all** is centered, all-caps, over a full-width hairline.
- **Files filter as centered segmented tabs**: All / Files / Artifacts now sits centered over a full-width bottom hairline, matching the Knowledge Active / Archive switch.
- **Files tab row polish**: row chips (folder, added, artifact, unavailable, pinned) now sit at the right end of the row before the relative time; the **Show path** disclosure is replaced by a **Copy path** button whose glyph turns to a checkmark for a few seconds after copying; row action icons (copy, remove, pin) are dimmed with a pinned row's pin kept bright; and **+ Add files** is a borderless, all-caps, smaller text button centered in the header row.

### Fixed
- **Ready-for-review threads can be resolved from the row circle**: the panel row's two-step Resolve/Reopen circle is now offered on **Ready for review** threads as well as idle ones, and its armed state stays valid across the idle/ready groups.
- **Always included pill sits inline in the statement**: an always-included knowledge entry shows its **Always included** pill inside the paragraph right after the kind glyph instead of in a squeezed right-hand column.

## [1.0.3]

### Added

- **Review button on ready-for-review threads**: every thread in the panel's **Ready for review** group now shows a **Review** chip under its row (and the thread's own view has a **Review** button beside Resolve). Clicking it sends the orchestrator a follow-up notice naming the thread and asking it to verify the result and resolve the thread if it is done (or send it back with what is missing), and keeps a **Review requested** notice on the project. The person-only `reviewThread({ conversation, name })` edit-tick method delivers the message as the server through `SessionControl`; the stored notices value is version 2 (`migrateNotices`) with the new `review` notice kind.
- **Default role health warning and opt-in refusal**: Settings → **Model roles** now shows how the default role stands against the session's offered models (`defaultHealth` in `src/shared/roles.ts`: healthy; backup in use, informational; broken, a warning naming the role and its backup count and saying what spawns do now; unknown inventory or loading, nothing) and adds a people-only tick **Refuse spawns when the default role has no available model** (`unavailableDefault: "continue" | "refuse"`, default `continue`, read by agents with the read tick, edited by people through `setUnavailableDefault`). Under `continue` behaviour is unchanged: a broken default role falls through to the cheapest offered model. Under `refuse`, a `spawn` without `model` whose default role's own model and every backup are not offered while the session's inventory is known is blocked before the subagents tool runs, with a message naming the role and its backups and suggesting a model in Settings, another role's name (the project's roles are listed) or `model: null` to follow the orchestrator's model. Unchanged in both modes: an offered backup runs the default role; an explicit role name keeps its refusal/fallback; explicit `null`, `update`, no default role, a confident classifier pick with an offered model and unknown inventory (its own model passes through) behave as before; a classifier miss under `refuse` falls to the broken default and is blocked. The orchestrator's prompt mentions the refusal when it is on. Docs: `docs/reference.md` "Default role health and refusal" and Known limits.
- **Context tab shows and curates Knowledge**: the tab now reads the project's `knowledge` and renders **Knowledge · N** after Project instructions: entries grouped by kind (Decisions, Requirements, Pitfalls, Preferences, Facts) with counts, the recent few per group with **Show all**, a local search over statement, evidence, author and id, an **All kinds** filter, distinct empty/archive-empty/no-match states, safe text-only provenance (evidence and source conversation are never links) and an Active/Archive switch. Editors get **Add knowledge** inline (kind, statement, optional evidence) and per-row **Edit**, **Always include**, **Archive** (with **Undo**) and **Restore**; viewers read only. Every edit sends the revision it started from (`revision` CAS) and a stale save shows the conflict message while keeping the draft; Cancel returns focus to the row's Edit button. Creation attribution stays on edits (`editedBy` records the person).
- **Durable knowledge ledger**: `contract.ts` defines one shared `KnowledgeEntry` schema with `revision`, `updatedAt`, optional trusted `source: { conversation, entry? }`, `editedBy`, `archivedAt`, `supersededBy` and `alwaysInclude: true`, keeping `by`/`from`/`at`/`evidence`. The stored `knowledge` thing value is version 2 with `migrateKnowledge` (version 1 records keep every field and gain revision 1 / `updatedAt = at`). The active list keeps 100 entries and a separate archive keeps 200; reaching either cap refuses with a capacity message instead of silently evicting the oldest. Identical active entries (same kind and whitespace-normalized statement) are kept once without merging differing evidence/source; editing into a duplicate is refused. People-only edit-tick methods: `addKnowledge`, `correctKnowledge`, `archiveKnowledge`, `restoreKnowledge`, `setKnowledgeAlwaysInclude`; the server derives the author from the caller's principal, so a person's record has a `person` author and no fake conversation and an agent's record carries its worker session.
- **Legacy shared memory at the end of Context**: the old single text field stays editable for editors (still guarded against overwriting a line added meanwhile) and read-only for viewers, collapsed under **Legacy shared memory**; it remains reachable when empty and is never rewritten or migrated automatically.
- **Pinned Files and Files & artifacts**: **Pinned** is now **Pinned Files · N** with explanatory copy, keeps artifacts pinnable, and shows an unavailable reference (missing file or gone thing) with its name, an **Unavailable** chip and an **Unpin** action. The **Files & artifacts** list below has **All / Files / Artifacts** filters, local search over basename, full path and artifact title, type/source chips (folder, added, artifact, unavailable, pinned), an expandable **Show path** (path and machine), a labeled **Add files** menu (Upload / Add a file / Add a folder) and an independent **Refresh**. Pinned rows appear in the list marked **Pinned** rather than being silently hidden or duplicated on search; a short empty state explains pinning without requiring drag; controls wrap at narrow widths and distinct loading, no-project, read-only, empty and filtered-empty states show.
- **Context save feedback**: Project instructions (renamed from Instructions title copy, same `goal` field) explain their scope ("a goal or rules that apply across threads; leave blank for one-off work"), give editors an **Add instructions** empty state with optional Outcome / Constraints / Done when hints that are never prefilled and show **Saving… / Saved** feedback with errors; viewers see **Not set**.
- **Delegation profiles on model roles**: a model role can now carry more than its model. Its **playbook** (`prompt`, at most 2,000 characters: how a thread of that role should work) is appended to the task of a spawn given that role (by name, as the default role, or chosen by the classifier) as a delimited `Your role: <name> — <description>` section, after the task the orchestrator wrote; the orchestrator's task itself is never overridden. Its **tools** (`tools`, at most 40 names, each at most 100 characters: the allowlist a thread reaches for, absent = inherit all) and its **backups** (`fallbacks`, up to 5 model choices, tried in order) complete the profile. Settings → **Model roles** edits all three per role (a playbook box, a comma-separated tools field, backup model pickers with add/remove); the server trims each field, leaves empty ones out (`setRoles`), and `roleProblem` refuses a profile out of bounds with a message naming the role and the limit. Roles saved without a profile stay valid; suggested roles stay as they are. The stored roles value is now version 2 (`migrateRoles` keeps version 1 roles as they were).
- **Fallback-aware role resolution before spawn**: wherever a role's model is resolved — a role's name given as `model` on `spawn`/`update`, the default role on a spawn without a model, or a role the classifier picked — the role's own model is used when the session offers it, else its first offered backup in order, each candidate's thinking clamped to a level the model has (`offeredChoice`/`offeredRole` in `src/shared/roles.ts`, with `roleCandidates` and `roleProfile`). A role with no model offered behaves as before: an explicit role name is refused naming the role (and its number of backups), and the default-role path falls through to the cheapest offered model. A classified role with a stale primary now runs on its offered backup instead of the default role.
- **`resolve_role({ name })` agent tool** (`apo__project_orchestrator__project__resolve_role`, read-only, `replay: "safe"`): answers one role's delegation profile as the session offers it — `{ role, description, default, model, offered, fallbacks, tools, prompt }`. `model` is the model a thread given the role would run on now (its own model, else its first offered backup, thinking clamped) or `null` with `offered: false` when none of the role's models is offered; `fallbacks` are its backups (clamped where offered); `tools` is `null` when it inherits all; `prompt` is `null` when it has no playbook. An unknown role is refused with the project's role names listed. The orchestrator's prompt now says that roles can carry a playbook, tools and backups and to call `resolve_role` when it needs the exact profile. Tools remain advisory: a spawn is not given the role's tool allowlist automatically.

### Fixed

- **Revision-bound independent verification and auto-resolve**: `verify` now records a verdict bound to the target thread's exact result revision (a `v1:<sha256>` fingerprint of conversation, run state, last activity, output status/files/pulls, and note/report times) and the trusted calling conversation, refuses self-verification, and a `failed` verdict overwrites/invalidates any earlier pass. The `stop` archive gate reads fresh state and accepts only a `passed` verdict whose fingerprint matches the thread's current revision: new work, a new run or changed outputs make the pass stale with a clear message; migrated version 1 verdicts are `legacy: true` and stale (the `verified` thing value is version 2 with `migrateVerified`). A passed verdict on a resting thread in the ready-for-review group (status `ready` or an open pull request) archives it automatically through the agent archive tick and keeps the verdict; busy threads and failed verdicts stay open. The orchestrator prompt and `docs/reference.md` describe the new gate, the human Resolve bypass and the revision limits.
- **Durable report outbox and sweep fixes**: thread reports are written to a new versioned `outbox` thing value (`v1`) as pending rows before any send, delivered immediately by the worker with the stable request id and acknowledged only after success (the panel notice records once on acknowledgement), and retried due rows by the server sweep through `SessionControl` (bounded attempts, full-jitter backoff, permanent/max-attempt dead-lettering, 50-pending cap, 30 settled rows within 24h). The worker mirrors SessionControl's author-scoped request-id prefix so a crash after send before ack resends without a second admission. The sweep no longer exits early on a default quiet project, runs each project under its own deadline and each step in its own catch (one stalled/failing project or step no longer blocks the rest). Thread questions are keyed by exact question id with compare-and-set settlement, refusals carry ids cleared only by exact id and only as many as fit free slots, and nudge stamps are monotonic (`asked` and `refusals` thing values are version 2 with `migrateAsked`/`migrateRefusals`).
- **No silent loss of knowledge or hidden pins**: a 101st active knowledge entry or a 201st archived entry is refused with a capacity message instead of evicting the oldest; an agent can no longer remove another author's entry with `unlearn`; and a pinned reference whose file or artifact is gone stays visible in Pinned Files with an Unpin action instead of disappearing from the panel.
- **Context file list and search**: file search now matches the full path and artifact titles, not just row names; adding/removing and pinning controls are labelled and reachable without hover or drag; the hidden file list no longer drops pinned matches silently or shows the same item twice in search.
- **A role's name given as `model` on `spawn` or `update` now reaches the model hook with the real subagents plugin**: Durable validates a tool call's arguments before `beforeTool` hooks run, and the subagents tools' `model` parameter takes a model choice or null, so a role's name (`model: "coding"`) was refused there before the plugin's hook could swap it for the role's model (the earlier tests used a stand-in spawn tool that took any `model`). The plugin now contributes an always-installed extension (`src/agents/role-model-args.ts`) that wraps the subagents' `spawn` and `update` tools: their `model` parameter also takes a role's name, and a string no hook resolved (outside a project, or a role the project does not have) is refused with a plain message.
- **A thread's own view reads only what it uses**: the thread view (with the Review button) now reads just the project's `outputs` and `pulls`, so its Review button no longer subscribes the view to every change of `notes`, `reports` or `notices` (Pi's unused-read warning in the page tests).

### Changed

- **Agent guidance now sends durable context to `learn`, not Memory**: the project prompt lists active knowledge first (always-included entries under an `always included:` heading, archived entries omitted), then describes the legacy shared memory as older notes that still reach the prompt and says not to add new notes to it; `remember` and `edit_memory` remain listed for correcting old notes only. `unlearn` archives the calling agent's own entry (another agent's or a person's is refused) instead of deleting it, and `learn` is idempotent for the same kind and normalized statement, returning the existing id and keeping its first evidence and source. The `learn` / `unlearn` tool descriptions say the same. The classifier's goal input is unchanged.
- **The orchestrator can no longer copy a model id from its prompt**: the role lines in the orchestrator's prompt now show only `name — description` (plus backup count and `default`), never the model id or thinking; and while a project has roles, the worker's model hook refuses a raw model object on the orchestrator's `spawn` and `update` (a role's name, no `model`, or `null` are accepted; an explicit model object still works when no roles are set). `resolve_role` reports the model a role runs on now. Fixes a stale model chosen from memory after a person edits a role's model in Settings.
- **Projects list sits right under its header**: in the coding rail the project rows now render in the header actions stack directly below the **Projects** header (0 gap, as a folder's sessions follow its row) instead of in a body section separated by the rail's 8 px gap; the body contribution now only hides the listed projects from the sessions tree.
- **Save roles keeps the editor in place**: after saving, the role drafts re-sync from the stored roles but keep their existing row keys (roles and their backups), so React updates the inputs in place instead of remounting every row — no panel redraw, no lost focus, no jump to the top of the panel.
- **Context files search flush with the panel**: the files search field in the Context tab no longer carries the shared search field's focus-ring padding, so it isn't indented on the left and lines up with the rows beneath it.
- **Concurrency heading**: the Settings panel gives the **Most threads at once** option its own section heading, **Concurrency** (same title style as **Model roles**, with padding above and below it and the row spaced beneath).
- **Roles editor layout**: the model roles in Settings are separated by a visible rule (border-primary, room above and below) between roles, never above the first; a role's backup models sit directly under its main model, in order, and the add-backup control is a borderless `+` glyph button on the main model row; each role's model picker (and its backups) stretches to the width left on the form row beside the model-row controls — the add-backup `+` glyph and the Default checkbox always keep their space on that same row (no wrapping); the Default checkbox is a bare checkbox on the role's name row (beside the name and the remove-role glyph), with a native hover hint saying what it means: "Default role: threads spawned without a role use this role's model and playbook."
- **No runtime npm dependencies**: the `Classifiers` (Decision API) and `TodoThreadBoard` (Todo) remotes are declared locally in `src/shared/decision-contract.ts` and `src/shared/todo-contract.ts`, identical in name, version and shape to the plugins that serve them (same `plugin("apo.decision")` / `plugin("apo.todo")` makers), and the two packages moved from `dependencies` to `devDependencies` (used by the tests only). This fixes the "Needs install" state on the Plugins page after a `package.json` change on the monorepo source checkout, and the Chord bundler's `resolves outside the node_modules its package.json installs to` build failure that came from importing sibling workspace packages through the root `node_modules` symlinks.
- **Row menu label and glyph**: the project row's menu item is now **Remove from Projects** (was "Remove from Project Orchestrator") and carries a `KeepOffIcon` glyph like the rail's other unlist actions.

## [1.0.2]

### Added

- **Coordination**: the orchestrator and its threads get a few cooperative mechanisms (see `docs/reference.md` "Coordination"):
  - **Run-keyed idempotent notices**: a thread's report is delivered once per run (`claimNotice` on the project; message request id `projects:<id>`), so a replay or retry never tells the orchestrator twice.
  - **Missed-run sweep**: every 30 s (`project-orchestrator` server, `PROJECT_ORCHESTRATOR_SWEEP_MS` override) a thread that rested with activity newer than the orchestrator's last is nudged once ("open it in the panel"), for runs whose report never arrived.
  - **Thread limit (backpressure)**: Settings → **Most threads at once** (0 = no limit, up to 50). A spawn past the limit is refused and the refused name remembered (20 at most); when a room frees up the orchestrator is told once, naming them. The prompt tells the orchestrator to start everything anyway: the system holds the rest.
  - **Thread questions**: a thread's own `ask` to a person is recorded (`recordAsked`) and, once the request settles, the orchestrator is told once that the question is answered and the thread carries on.
  - **Verification gate**: the orchestrator's `stop` with `archive: true` is refused until `verify({ name, verdict, evidence })` recorded a `passed` verdict for that thread (orchestrator or verifier thread; the panel's own Resolve button is a person's and bypasses it).
  - **Typed knowledge**: `learn({ kind, text, evidence? })` / `unlearn({ id })` add decisions, facts, requirements, pitfalls and preferences with who/where they came from; the prompt renders them by kind (newest 100 kept) and prefers `learn` to `remember`.
  - **Budget-aware cheap routing**: the fallback cheap model skips candidates whose effective context budget (`src/agents/budget.ts`) cannot hold the spawn task.
  - **Unified notices**: every message the plugin sends the orchestrator (report, nudge, room, question, verify) has one shape, deduped by id, newest 50 kept on the project; the panel shows the latest notice as a quiet strip above the thread list.
- **Model roles**: each project gives its threads a role by name — `coding` (DeepSeek V4.1 Flash 1214 on OpenCode Go by default when suggested), `research`, `review`, `writing`, `testing` — and a role decides the model a thread runs on. The orchestrator passes `model: "<role name>"` as a string on `spawn` (or `update`); a `beforeTool` hook swaps it for the role's model, clamping the thinking level to one the model offers, and refuses an unknown role or one whose model is no longer offered. With no `model` on spawn the default role's model is used, else the cheapest offered model cheaper than the orchestrator's. People edit the roles in the Project panel's Settings: name, description, model picker, default tick, add/remove/save, and **Use suggested roles** built from the session's offered models. Agents read the roles; only people change them.
- **Classifier role routing** (off by default, per project): Settings → **Classify tasks into a model role** sends the orchestrator's `spawn` calls that omit `model` to the Decision API plugin's `Classifiers` remote (`@apoapostolov/pi-roam-decision`, a new dependency `^1.0.0`; the plugin stays optional at runtime) as one `choice` question over the project's roles plus `other`, with the task, thread name, project goal and role descriptions as the state and a 2 s timeout (3 s bound). A `stop` answer with confidence at least 0.55 naming a configured role at least 0.10 ahead of the next option runs the spawn on that role's model; `other`, an unknown label, low confidence, a small lead, an unoffered role, a provider error or timeout, no selected model, or no Decision plugin installed fall back silently to the default role or cheapest model, never blocking a spawn. Explicit models (a role name, a model object, `null`) and `update` are never classified. The project read tick gives `classifierRouting`; people edit it with `setClassifierRouting`; the orchestrator's prompt says so when it is on with roles configured. See `docs/reference.md` "Classifier routing".

## [1.0.1]

### Fixed

- **Each thread's row counts that thread's own todo list**: the todo chip now holds the todo plugin's `TodoThreadBoard` for the thread's own conversation (`{ session, conversation }`) instead of the session's `TodoBoard`, so a thread no longer shows the orchestrator's tasks done of all; a thread with no list shows no chip. Needs the Todo plugin 1.1.0 or newer (its `apo.todo.thread-board`).

## [1.0.0]

Project Orchestrator: the plugin formerly called Projects (`benv.projects`, package `@benvinegar/pi-roam-projects`) is
renamed and moved into the pi-roam-extensions monorepo as `apo.project-orchestrator`
(`@apoapostolov/pi-roam-project-orchestrator`, folder `packages/project-orchestrator`), with everything the fork's
`dev` branch added over upstream 0.7.0.

- **Renamed to Project Orchestrator**: the plugin is `apo.project-orchestrator`, its project kind is
  `apo.project-orchestrator.project`, its selections are `apo.project-orchestrator.sessions`, `…projects` and
  `…session-items`, and its agent tools are `apo__project_orchestrator__project__*` (they were
  `benv__projects__project__*`). The sidebar header, the row menu's **Remove from Project Orchestrator** and the
  README name the product; the panel is still the Project panel, the kind still **Project** and one project still a
  project. Data stored under the old kind (`benv.projects.project`) is not read by the new kind: a project made before
  the rename shows as a plain session again.
- **Boxery VM option removed**: the machines no longer offer "Run builds and tests in Boxery VMs" and threads are no
  longer told about Boxery; a thread's commands and files are on its machine.
- **Cheap-worker model routing**: the orchestrator's `spawn` calls without a `model` start their thread on the
  cheapest offered model that is cheaper than the orchestrator's own, chosen live from the session's provider cost
  data (`cost.input + cost.output`), at that model's cheapest thinking level, never from a hard-coded model id. An
  explicit `model` on `spawn`, or `null` (inherit the orchestrator's), always wins, and `update` is never rewritten.
  The orchestrator's prompt tells it about the default and to compare models with `pi__providers__model_provider__models`.
- **Two-step Resolve/Reopen on the thread's circle**: the circle before an idle or resolved thread arms on the first
  press (light green Resolve, light amber Reopen, distinct in the dark and light themes) and confirms on the second,
  without opening the thread; pressing elsewhere, arming another circle or leaving the row drops the arming.
- **Shared-folder worktrees**: threads that change code in one repository share its folder, so the orchestration gives
  each a worktree of its own (`make_worktree` for the branch, then `spawn` with `location.folder`). A thread started
  where another open thread already works is told so in its task and in its prompt, and makes a worktree before it
  changes code. A working or resting thread's row names the worktree it works in dimly at the end, the folder's own
  name with the whole path on hover.
- **Todo chip per thread row**: with the Todo plugin (`apo.todo`) installed, each thread's row shows the session's
  tasks done of all (`3/7`) with a glyph, over a hairline progress bar, in one aligned column; nothing shows without a
  todo list.
- **Thread reports**: threads report to the orchestrator as they go with `report`: a milestone (`progress`), a stall
  (`stalled`) or a problem (`problem`). The report reaches the orchestrator as a message it reads at its next step
  (steered into a turn already running) and the project keeps the last kind and summary. A stall or a problem flags
  the thread's row until the thread reports progress or has a result; the orchestrator is told what to do about each
  kind.
- **Project Orchestrator sidebar header**: the header sits among the rail's header actions beside + New, Search and
  Routines, in their tertiary style with the project kind's glyph, folds the list closed and open, and keeps the
  reader's fold per person in the browser. Each project row shows the orchestrator glyph (`SmartToyIcon`) where other
  sessions show a folder.
- **Thread row layout**: the todo chip sits in its own aligned column with its glyph, the thread's name runs up to it
  and is cut with an ellipsis instead of wrapping, and no empty worktree column is reserved.
- **Thread lines in the conversation**: the conversation shows where work goes to a thread and which thread a reply
  comes from, as a line with the thread's name that opens it (pointing at it shows the thread's steps and state).
  Threads started or given more work together share one line whose card lists them all with their state, and only a
  thread's report line has a curve, down to the reply it led to.
- **Working threads above the composer**: a line names the threads that work now, on a chip of its own that the
  conversation scrolls under.
- **Thread steps**: threads give their steps with their line and tick them off as they finish, with the note they
  write already.

## [0.7.0]

- The panel beside the conversation is called Project, as it holds more than the threads.
- The machines threads run on have their own tab, Machines, beside Threads and Context. The gear keeps the other settings.
- Custom views: **+** after the tabs adds a tab that shows one artifact, whole. Pin one yourself or ask Pi to make it.
- Context and Machines show everything again: Instructions, Memory, the place to pin and each machine's settings are open,
  and only a long text is cut, with **Show more**.
- A tall picture's thumbnail shows its top, not its middle, which on a phone's screenshot was often empty.

## [0.6.0]

- A quieter Context: Instructions and Memory are a line each until opened, and pinned files show once.
- The project's settings moved behind a gear, with one line per machine.

## [0.5.1]

- The ways to begin a project show in the empty conversation instead of under the composer.

## [0.5.0]

- Choose which machines threads run on. Threads show the machine they run on.
- Threads make their own worktree, on any machine, from a folder or a GitHub address.
- Files and pictures made on any machine show in the project.

## [0.4.0]

- Threads follow up on the pull requests they open: failed checks, conflicts and reviews wake them. Switch it off in
  Context.
- Projects have a shared memory that agents and people add to.
- Threads that change code get a git worktree and branch of their own.

## [0.3.0]

- Threads are grouped by what they need: Ready for review, Waiting on you, Working, On hold, Idle. Groups fold.
- Threads show their pull requests with live state and checks, their files and pictures, and a dot for new activity.
- Artifacts show as previews.
- New projects suggest ways to begin, and the empty Threads list says what will show there.

## [0.2.0]

- Context lists the project's files and artifacts, with picture thumbnails, search and sorting. Add files by upload, drop
  or from the machine, and pin what threads should read first.
- Agents add files they make to the project.
- The goal is now called Instructions and saves as you type.
- The Threads tab counts the threads that need you.

## [0.1.0]

- Projects in the sidebar, the Threads panel, and instructions for a project's orchestrator and threads.
- An orchestrator never waits for a thread, so your messages reach it while threads run.
