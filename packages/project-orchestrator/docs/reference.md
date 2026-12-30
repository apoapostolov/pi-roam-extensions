# Reference

A project is one long-running Pi Roam session. The agent you talk to is its orchestrator, and its threads are the
session's subagents. This is separate from Pi's own projects, which are folders that sessions start in.

- [The sidebar](#the-sidebar)
- [Threads](#threads)
- [Pull requests](#pull-requests)
- [Context](#context)
- [Skills](#skills)
- [Machines](#machines)
- [Coordination](#coordination)
- [Classifier routing](#classifier-routing)
- [Trace ledger and usage](#trace-ledger-and-usage)
- [What agents are told](#what-agents-are-told)
- [Tools for agents](#tools-for-agents)
- [Known limits](#known-limits)
- [Behavioral regression corpus](#behavioral-regression-corpus)
- [Develop](#develop)

## The sidebar

Project Orchestrator has a section above your sessions, the newest activity first. An amber dot means a question is waiting for you.
**+** makes a project with a name and a folder. A new project's empty chat offers a few ways to begin, each a first
message for you to change.

**Remove from Projects**, in a row's ⋯, only takes the project off this list. To turn a session you already have into a
project, open **Project** from its **+** menu and choose **Make it a project**.

## Threads

The Project panel opens by itself the first time you see a project on a device. Later it is in the **+** menu after the
tabs. Its first tab lists the project's artifacts (documents, widgets and boards) and its threads, grouped by what they
need:

| Group | Meaning |
| --- | --- |
| Waiting on you | It asked a question |
| Ready for review | It says ready (or rests with an open pull request) and is awaiting review, or the orchestrator deliberately held it for you |
| Failed | Its run ended in an error |
| Working | At work now |
| On hold | Waiting for another thread or something outside |
| Idle | Done or stopped, or sent back to rework by a failed review (Changes requested), with nothing for you |
| Resolved | Put away with **Resolve**; **Reopen** brings it back |

**Ready for review is not permanent.** A resting thread that sets `status: "ready"` (or has no status and an open
pull request) starts in **Ready for review** marked **Awaiting review**, waiting for the orchestrator or an
independent verifier to check it; the **Review** chip or button nudges the orchestrator the same as before. Review
transitions are metadata-only: they never clear or restore the thread's Outputs. A passed verification archives the
thread and its fresh verdict (bound to the thread's full result revision) makes an open/reopened row settled (Idle)
instead of Ready; a failed verification for the thread's current work revision marks it **Changes requested** in
Idle — independent of external pull request check drift and without touching its Ready output status — so failed
reviews no longer pile up in Ready. New work changes the revision and can bring a row back to awaiting review after
rework. Only a deliberate hold keeps a thread in Ready for the person: the orchestrator calls
`hold_for_person({ name, reason? })` and the row is marked **Needs your review** (with a warning stand and its reason);
`hold_for_person({ name, clear: true })` clears it, and it ends on its own when the thread's work changes, another
verification verdict is recorded, or the thread is resolved. An explicit hold on a pull-request-only ready thread
stays visible in Ready even after the open pull request closes externally, as long as the work revision is current;
only an explicit removal (clear, new work, verdict, or resolving) takes it away. A **Changes requested** row and its
receipt action likewise survive external pull request check drift.
A blue dot means something new since you last opened the thread. Under a thread is what it made: pull requests with
their state and checks, files, and small pictures. Press a thread to read it and reply in it. A thread at work or at
rest shows the worktree it works in, named dimly at the right of its row: the folder's own name, with the whole path on
hover.

A thread that reports a problem, or that it is stalled, says so under its own line: a warning mark with the kind and
what it said. It goes once the thread reports progress again, has a result for you, or is resolved.

Above the list, a small quiet strip shows the latest notice the orchestrator was sent (a report, a missed-run nudge, a
free room, a settled question), with its kind and text, so you see what it was told.

### Review evidence receipt

A thread in **Ready for review** keeps its **Review** chip, and the thread's own view keeps its **Review** button:
pressing either still sends the orchestrator the follow-up nudge to verify the thread and resolve it. Beside them is
a quiet **Evidence** disclosure (and the thread view shows it for every thread), with a compact one-line summary
(role, model, verdict and action) that expands inline. Nothing else opens a tab.

The receipt separates what is known from what is not, and provenance from authorization:

- **Provenance**: who asked for the dispatch (the calling conversation — the orchestrator or a thread — recorded by
  the worker), the dispatch source and kind (spawn role resolution or role update), the dispatch actor (shown as
  unknown because Pi cannot prove which person caused a spawn or update), the reviewer separately when a person
  clicked **Review** (proved by the edit-tick server principal; unknown when not proved, and never reused as the
  dispatch actor), and when the receipt was recorded.
- **Authorization**: the reader's own access (Project edit access for the Review nudge, the session's archive access
  for Resolve/Reopen) and the verification gate, kept apart from who asked; a viewer reads the receipt without the
  edit-only actions.
- **What the thread was given**: the resolved model role (its family name and complexity level) and why it was chosen
  (role named on spawn, classifier, default role, cheapest offered model, explicit model, or following the
  orchestrator's model); the model requested
  and the model actually passed (thinking clamped; the offered backup used, with its index, when a fallback ran; or
  the configured model when the session's offered models were unknown); the role's advisory tool allowlist (labelled
  advisory, never an enforced sandbox); the exact skill names delivered as guidance only (never a preload or a change
  to Pi's skill catalogue); and on a role update, the new role and model without the spawn-only playbook, advisory
  tools or skill guidance (an update leaves the task untouched and shows the new role's skills only on later turns);
  whether a playbook was appended on that spawn (its text is never stored); the start location; the
  bound worktree's state, folder, planned branch and intended base (`base @ baseSha`) when one is recorded;
  and the result branch and commit as unknown (no result branch or commit is observed or recorded today; the planned
  worktree branch is shown on its own row, never as the result branch).
- **Result and verification**: the live verification verdict with its evidence, verifier and freshness (the panel
  recomputes the same revision fingerprint as the worker, so a pass after new work shows as stale; a legacy unbound
  verdict is always stale), the person's last Review request, pull request states and GitHub checks, changed files,
  and links to pull requests.
- **What needs action**: words for the thread's present state — answer a question, wait, re-verify a stale pass, send
  back a failed verdict, resolve a fresh pass, send evidence back for **Changes requested**, review when no verdict
  exists yet, or **Needs your review** (with the orchestrator's hold reason) while deliberately held for you.

Only admitted structured metadata is stored and shown: no task text, playbook text, message text or transcript ever
reaches the receipt. The receipt is bound to the thread's conversation and read live with the project's read tick;
the worker writes its dispatch part through the write-tick `recordReceipt` method (a compact `receipts` thing value,
now version 2 with the role complexity level requested and resolved plus whether a level fallback ran, bounded to
the newest 200 conversations; version 1 is migrated unchanged), and the server adds a person's review request (with
the actor only when the principal is a person) in `reviewThread` after the nudge is sent. The project kind evolved to
contract version 6 (`ProjectKindV6`, fingerprint `12fc65097cbad246`), adding the `receipts` state member and
`recordReceipt` method; versions 1 through 5 keep their exact fingerprints (`d5185cb727958890`,
`51a61601724133f4`, `d0cdb195810306f6`, `4f1b7d9f1f4fc7d0`, `2d6f5ce4f296ec53`), version 7 added the trace ledger
(fingerprint `2fc6536b19a8c35e`), and version 8 adds role complexity levels and the level fields on receipts and
traces, the Pulse clock and the metadata-only review holds (`reviews`, `setReviewState`, `commitVerdict`) with the
version 8 verdict schema (`e060b851db56edd8`), and version 9 turns Pulse into pulse cards with five-field cron
schedules (fingerprint `720cbfb2b5353bfb`; version 8 keeps `e060b851db56edd8`); older holders bind through `accepts`
with the level fields mapped out, the version 8 verdict work fingerprint mapped back to their version 2 verdict
shape, and a version 8 holder reading its single pulse as the first card (its `setPulse` saves that card, its
card-less scheduling calls reach the matching or first card).

With the [Todo](https://github.com/apoapostolov/pi-roam-extensions) plugin (`apo.todo`) installed, every thread's row
also counts that thread's own todo list, its tasks done of all, `3/7`, over a thin bar. Each row reads its own
conversation's list (`apo.todo.thread-board`): the orchestrator's list is not shown on a thread's row, and a thread
with no list shows no chip.

The conversation names the threads where work goes to them, and where a report leads to a reply. A curve before a line
means that the reply under it came from that thread's report. Threads that one script starts or writes to share a line,
such as "4 threads", with the name of the first (of two, both names). It comes as that script ends. Two scripts make two
lines, as do calls outside a script.

Point at a line, or reach it with the keyboard, for its card. One thread's card has its steps, what it waits for and its
state. The card of several lists them all with how each stands now, and a press on one opens it. On a touch screen a tap
shows the card. A line above the composer names the threads that work now.

A thread that changes code makes a branch and a worktree under `~/.pi-projects/<repo-key>/<branch>` on its machine.
The repository key is its canonical identity — the real path of its git common directory, and the machine id — with a
hash suffix; a GitHub address clones once per machine under `.clones`, keyed by a hash of its canonical remote. The
folder is the branch name with `/` encoded as `~`, so same-named repositories in different roots and branches such as
`team/foo-bar` and `team-foo/bar` never collide. If the repository isn't there yet, it is cloned first.

Provisioning is resumable rather than blindly replayable. Before acting, `make_worktree` inspects the branch, folder and
registered worktrees: an exact existing worktree with the same repository, branch, folder and expected base commits is
adopted idempotently; a branch left at the expected base without its folder is checked out again; any other existing
branch, folder or worktree is refused with the conflict named, never overwritten. Acting on a repository and branch
holds a lock in `~/.pi-projects/.locks` that is a symbolic link to its owner record (the owner's process id and a
unique token): taking the lock and publishing its owner are one atomic `ln -s`, so a lock never exists without its
owner. A live owner's lock is waited for briefly (`PROJECT_ORCHESTRATOR_WORKTREE_LOCK_TRIES` for tests) and then
refused by name and is never reclaimed; a lock whose owner is gone (a hard kill) is taken over by one waiter at a time
through a gate, and a directory lock an older code left is read through its owner file or, without one, only past a
short grace. The critical section re-checks that the lock is still this attempt's exact record before any git runs,
and only the owner holding that exact record removes it (moved aside, re-read, and put back if it changed hands), so a
paused attempt can neither take over a live owner's lock nor remove a successor's. The project keeps a
version 2 `worktrees` value with each record's owner conversation, branch, folder, base ref and base commit, lifecycle
(`reserved`, `provisioned`, `bound`, `released`), its `claim` while a spawn is starting (the spawn call's id, the
conversation that started it and when) and its `removal` hold while a removal runs (who, which attempt's token, when),
so a failure between steps is recoverable; version 1 records migrate with no claim. The worktree is removed when the
work is merged or dropped, never while it holds uncommitted changes; removal is safe to retry after an interrupted
cleanup, and moves the owning thread back to the repository's folder. `remove_worktree` runs git on the machine the
calling conversation works on: a worktree recorded on another machine is refused with its record left as it was (its
thread on that machine can remove it), never released falsely because the folder is missing locally.

Threads that change code in one repository share its folder, so each gets a worktree of its own. Provisioning and
binding are separate: `make_worktree` makes the branch and folder and never moves its caller (least of all the
orchestrator). The orchestrator hands a worktree to a thread by starting the thread with `location: { folder }` set to
the folder `make_worktree` answered — the spawn claims that provisioned worktree for the new thread — or by binding it
to a thread already started with `bind_worktree` (the thread's conversation key or unique name), which records the
ownership and moves only that thread. A spawn's claim is taken atomically on the server before the thread starts: of
two spawns into the same provisioned worktree only one claims it and the other is refused before it creates a thread,
and the claim becomes the new thread's ownership when the spawn settles, is dropped when the spawn is refused or
fails, and expires on its own after five minutes (`PROJECT_ORCHESTRATOR_WORKTREE_CLAIM_MS` for tests) so a crash never
leaves it stuck. A removal takes a `removal` hold on the server before git runs, in the same serialized update a
spawn's claim uses, fenced by a unique token per attempt (the tool call's id): while a spawn's claim is live the
removal is refused, while a removal hold is live no spawn claims or binds the worktree, a duplicate concurrent removal
attempt (even from the same conversation) is refused, and only that exact token can renew, cancel or finish it. While
git runs the hold is renewed every minute (`PROJECT_ORCHESTRATOR_WORKTREE_REMOVAL_RENEW_MS` for tests) and its TTL
(fifteen minutes, longer than the ten-minute git timeout; `PROJECT_ORCHESTRATOR_WORKTREE_REMOVAL_MS` for tests) only
frees an abandoned hold after its attempt stopped renewing. `bind_worktree` refuses the orchestrator as a target, refuses
an archived thread, refuses a thread binding another thread's worktree, and refuses a spawn into a worktree bound,
claimed or being removed by another; the server checks who is calling every bind, claim and release (`by`, and the
orchestrator as `main`, which the server verifies against the main conversation of the session's agent thing rather
than trusting the caller), so a conversation with no part in a worktree cannot bind or release it. `remove_worktree`
refuses a thread removing another thread's worktree and never touches the person's checkout. A thread started where
another open thread already works is told so in its task, and in its instructions, and makes a worktree of its own
with `make_worktree`, then `bind_worktree`, before it changes any code. A thread that only reads code needs none. A
location a person chose for a thread stays as they set it.

## Pull requests

<p><picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/checks-dark.png">
  <img src="images/checks-light.png" alt="A thread in the panel. The plugin tells it that checks failed on its pull request, and the thread answers that it fixed the cause and pushed.">
</picture></p>

Pi asks GitHub every two minutes about the open pull requests that threads opened with `gh pr create`. The thread that
opened one is told when

- its checks fail,
- its branch conflicts, or
- someone who can write to the repository reviews it or comments.

Failed checks and conflicts of one pull request wake its thread at most five times. Comments by the pull request's
author, by bots and by people who can't write to the repository never do: anyone may write on a public repository, and a
thread has your machine's tools. The message a thread gets never carries the comment's own words.

Turn this off with **Follow up on pull requests**, behind the gear.

Pull requests are read with the `gh` signed in on the machine Pi runs on. Without it, only the number shows. In the
panel their state is at most a minute old. They are followed only while Pi is running.

## Context

<p><picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/context-dark.png">
  <img src="images/context-light.png" alt="The Context tab: instructions card, durable knowledge grouped by kind and the legacy shared memory.">
</picture></p>

**Project instructions** are the durable direction a person writes for this project's agents, in four structured
fields: **Main goal**, **Constraints**, **Review gates** and **Completion gates**. Leave them blank for one-off work —
nothing is prefilled or inferred from chat or files. Editors get a clear **+ Instructions** empty state (dim neutral ink)
that opens a modal (`SheetFrame`) with one multiline field per kind, Save and Cancel; the saved instructions show as a
readable card
with each set field under its label and an **Edit** button that reopens the modal prefilled. Viewers see the card (or
**Not set**) without edit controls. The server stores them in the version 1 `instructions` thing value, trims each field
in `setInstructions` (edit tick, people only), refuses rendered text over `GOAL_MAX`, and keeps the legacy `goal` value
synced to the labelled text (`Main goal: …`, `Constraints: …`, `Review gates: …`, `Completion gates: …`) so agent prompts
and the classifier's project goal keep reading it unchanged. `setGoal` still works and fills Main goal; older projects
with only goal text derive a Main goal card and prefill Edit from it.

**Knowledge · N** is the project's durable ledger, immediately under instructions. Each entry is a decision, requirement,
pitfall, preference or fact, with who recorded it, when, optional evidence and its revision. The panel groups active
entries by kind with counts, previews the three most recently updated per group with **Show all** (and **Show fewer**),
and keeps a search across statement, evidence, author and entry id plus an **All kinds** filter (both controls the same
height) and a **+ Knowledge** add action at the row's right end. Each entry starts with its kind as an inline glyph at
the start of the statement (no kind chip), clamps statements to three lines with a chevron to expand or close, and puts
its action buttons left and its quiet author/time meta right on one footer row. **Show details** reveals
the author, date, evidence, source conversation (plain text, never a link) and id; evidence is always rendered as text,
never as a link. The **Active / Archive** switch is centered over a full-width bottom hairline and shows archived
entries with **Restore**. A group's **Show all** is centered, all-caps and underlined by a full-width hairline. Empty,
archive-empty and no-match states are distinct; searching and grouping are local to the section.

Editors add entries inline (**+ Knowledge**: kind, statement, optional evidence), and per row can **Edit** (kind,
statement, evidence), toggle **Always include**, **Archive** (with an **Undo** notice) and **Restore** from the Archive
tab. Every edit names the revision it started from: if someone else changed the entry meanwhile, the save is refused
with a conflict message and the editor keeps the draft open (Cancel returns focus to the row's Edit button). Creation
attribution (`by`, `author`, `from`, `source`, `at`) is kept on edits; `editedBy` records the person who corrected it.
Identical active entries — the same kind and the same statement with runs of whitespace collapsed — are kept once;
differing evidence, source or author is never merged silently. Editing another active entry into a duplicate is
refused.

Agents add entries with `learn` and keep their id to `unlearn`. The server derives the author from the caller's
session principal, never from tool arguments; a person's entries carry a distinct `person` author and no fake
conversation. `learn` is idempotent for the same kind and normalized statement (it answers the existing entry's id and
keeps its first evidence, source and author). `unlearn` now **archives** the entry instead of deleting it and only an
agent's own entries — one that session's worker learned; another agent's or a person's is refused. Editors moderate
all entries. The stored `knowledge` thing value is version 2 (`migrateKnowledge` upgrades version 1 records in place,
adding revision 1 and `updatedAt = at`); the active list holds at most 100 entries and a separate archive holds at
most 200. Reaching either cap refuses the write with a capacity message instead of silently dropping an older entry;
restoring also refuses while the active list is full. Archived entries stay in the stored value and are omitted from
agents' prompts. **Always include** pins an entry as a people-authored invariant: it is listed first under `always
included:` in the prompt, always in full, and the invariant budget is enforced on every mutation that sets, widens or
reactivates a pin — the 4,000-character budget is measured in the exact characters the prompt renders (the `always
included:` heading once plus each pinned entry's whole line: kind, statement, author label, evidence and id), and
pinning, correcting a pinned entry wider, or restoring an archived pinned entry past it is refused with the limit and
the needed total named, never cut. It is not a file pin. The rest of the prompt's knowledge is chosen by a deterministic
context selector (see [Context selection and recall](#context-selection-and-recall)); `recall_knowledge` searches
everything the prompt left out.

**Legacy shared memory** is the older single text field, kept at the end of Context as a collapsed disclosure. Agents
still read it and the `remember` / `edit_memory` tools still work for existing notes, but the agent prompt now tells
agents to record durable context with `learn` and not add new notes to Memory. Editors can edit it as before (the
server keeps a line added while a person edits, else refuses the overwrite); viewers read it read-only. It is never
rewritten or migrated automatically.

## Skills

The panel's **Skills** tab, between Context and Files, lists every Pi skill found where the project session's main
conversation works and lets a person include skills in the project as guidance for its agents — a recommendation layer,
not a visibility switch. The inventory is Pi Prompt's skills list at that location, read live by the page from the
plugin-internal `pi.prompt.skills-list` version 2 remote with `useHeld` (the project session as workspace, the main
conversation's machine and folder from `useConversationLocation`). Project Orchestrator carries a local copy of that
declaration in `src/shared/prompt-skills-contract.ts` — same plugin name, version, params, admission and
`looked`/`found` schemas, so the contract fingerprint is exactly the one Pi's server serves; the end-to-end tests run
it against the real prompt plugin. When the session has no location, the reader may not see it, Pi's Prompt plugin is
off or refuses the list, or the machine cannot be reached, the tab shows that state honestly and still lists saved
project names.

- **The list.** Every skill Pi finds at the location (the working folder's project skills and the user's home skills
  that can apply there), with a quiet `Project` or `Home` source beside the exact name, `Mention only (@)` for a
  `disable-model-invocation` skill, and its description on the second line (ellipsized; the hover title has the full
  text). One row per exact name: when two skills share a name, the first Pi lists (project first) wins. There is no
  **+ Add by name** sheet or manual name entry. The list is Pi's raw find at the location; a skill a Pi Skills switch
  currently turns off is still listed here, while Pi's own switches still decide what a worker is offered.
- **Include** (the checkbox): includes the skill in the project as **suggested** guidance (`suggested`, at most 32
  names); workers see it under "Suggested, use when relevant." Unchecking removes the entry from the project.
- **Always include** (the pin): marks the skill **worker-start** (at most 6), so every project thread is told "Read
  first if offered here" — an instruction only; the skill file is not sent automatically and no read is forced. Pinning
  implies include; unpinning a pinned skill returns it to suggested; pinning an unchecked skill includes and pins it;
  unchecking a pinned skill removes it. Each change saves one exact name at a time; a refused change (the 32-name or
  6-pin cap) is shown above the list and leaves the stored list untouched.
- **Saved names Pi doesn't find here** stay listed so nothing stored is lost: they are marked "Not offered where this
  session works now" and can be unchecked (removed), pinned or unpinned like any row.
- **Filter and counts.** The search field at the top filters the whole list case-insensitively: every whitespace-separated
  term must appear in the name, description, source label or visible marker (`Project`, `Home`, `Mention only (@)`,
  `Always include`, `included`, `Not offered where this session works now`, `Saved in this project`). Counts show total,
  included and pinned (shown of total while filtering); distinct loading, reading, empty, no-match (with **Clear
  search**), nowhere, location-unavailable and failed states are shown. A saved name Pi hasn't been able to check yet
  (the list is loading or unavailable) says `Saved in this project`, never `Not offered`. The old selected-only mode
  filter is gone.
- **Windowed list.** A large inventory (1000+ skills) renders only the fixed-height rows the scroll viewport sees plus a
  small overscan (`src/panel/skills-window.ts`: 56 px rows, a scroll container measured with ResizeObserver, the slice
  of the filtered array and a spacer of the full height). The scroll region is keyboard scrollable (arrows, Page Up /
  Down, Home / End) and rows carry `aria-setsize`/`aria-posinset`; include and pin controls are labelled buttons.
- **Viewers** see the same rows, counts and filter with their checkboxes and pins disabled and the note "Only project
  editors can change these settings."

**Storage and permissions.** The saved skills live in the version 1 `skills` thing value
(`StoredProjectSkills`, entries `{ name, delivery }` sorted by exact name; no description, path or body is stored).
The project kind itself evolved to contract version 2 (`ProjectKindV1.evolve(...)` adds the `skills` state member,
the `setProjectSkill` method and gives both to the existing `read` and `edit` ticks; version 1's declaration and
fingerprint stay as on main `1e8bd6f`, and `thingServer` serves version 1 holders through `accepts: { 1: {} }`, so
those holders keep reading and writing across a reload; note the published 1.0.3 tag carried a different version-1
fingerprint, so upgrades from it need a client refresh or explicit older-shape support before release). An existing
project with no skills value reads `[]`; no value migration is needed, and `[]` means "no project guidance" — Pi's
skills stay exactly as they were. Names are trimmed and kept in exact case; empty names, names over 100 characters,
line breaks and controls (including the Unicode line/paragraph separators U+2028/U+2029), bidi controls and path syntax
(`/`, `\\`, `.`, `..`, drive-path forms like `C:`) are refused by the server before anything is stored. The caps
(32 names, 6 always-include) are atomic in the server's per-name `setProjectSkill` update: a refused change leaves the
stored list untouched. The read tick (Viewer) gives `skills`; the people-only edit tick gives `setProjectSkill`;
agents read the list with the project but cannot change it. Identical edits and removing an absent name are no-ops;
updates to different names compose and the same name is last-write-wins.

**What agents are told.** The project-skills section (key `project-skills`) is rendered live on every request from the
project's state, only while any skill is saved; with no saved skills there is no section at all, so Pi's prompt is
unchanged.

- Every thread is told to match these exact names in the skills its own conversation lists; worker-start names are
  listed under **Read first if offered here**, with guidance to read each listed file before relying on its
  instructions, use the path Pi lists, resolve references relative to it, not guess a location, and to mention a skill
  that is not offered and pause only the work that needs it (re-check after a move). Suggested names are listed under
  **Suggested, use when relevant.**
- The orchestrator sees the same list as suggestions/read-first and is told workers get the read-first instruction
  automatically, so it should not repeat it in a spawn task, forward absolute paths or copy a skill's instructions.
- Skill guidance never overrides a person's instructions or tool permissions, never hides another Pi skill, and nothing
  is added to a spawn task, a native `skills` argument, tools or classifier input.
- Updates appear on the next prompt build (not mid-request); a thread moved to another folder sees its new location's Pi
  list and the same names, with the "re-check after a move" instruction.

**Honest boundary.** Pi decides what each conversation can find and is offered (working-folder and home skill roots,
its Home/Project switches, project-first duplicate resolution, `disable-model-invocation`). This list is what Pi's
prompt plugin finds at the project session's main conversation's location at that moment; it is not a per-conversation
worker offer (a worker moved elsewhere or a thread with different access can see different skills), and saved skills
neither filter Pi's discovery nor remove a skill from Pi's prompt: an unincluded skill is still offered by Pi, a
mention-only skill may never reach the automatic list, a person's `@skill` mention still expands its body, and file
reads stay possible wherever Pi permits them. Real selective discovery needs a typed Pi Prompt catalog/policy API; the
plugin-internal `pi.prompt.skills-list` version 2 contract copied locally is read-only and must be kept in step with
Pi's declaration (its fingerprint matches the real prompt plugin in the end-to-end test). A model role can also name
up to 12 exact skill names (`ModelRole.skills`, see [Model roles](#model-roles)): they are sent to that role's
threads as exact-name instructions (never as paths, a union with the project's worker-start list, or a check that the
skill is offered there); the builtin Skills settings remain the place for Pi's own switches, full paths and skipped
files.

## Files

The panel's **Files** tab, between Skills and Pulse, holds the project's pinned references and its files &
artifacts list.

**Pinned Files · N** lists what agents are asked to consult first: files, folders and artifacts (a thing's name is a
reference, not injected content). The number counts pinned references, including unavailable ones. Press a row's pin
button, or drag a row or a file from your computer onto the drop target shown while dragging. A pinned reference whose
file or thing can no longer be found stays visible with an **Unavailable** chip and an **Unpin** action for editors.

**Files & artifacts** is one list under it. **All / Files / Artifacts** filters it, the local search matches a file's
basename, its full path and an artifact's title, and the Name / Changed sort stays. Rows show chips where useful
(folder, added, artifact, unavailable, pinned) at the right end of the row before the relative time, a **Copy path**
button (its glyph turns to a checkmark for a moment after copying), and open the native file or artifact pane as a
normal Pi document tab (as do the artifact cards above the thread list). Pinned rows appear in both places, clearly
marked **Pinned** in the lower list. The borderless, all-caps **+ Add files**
button sits centered in the list's header and opens Upload files, Add a file from this machine, and Add a folder;
**Refresh** sits beside it independently (and is available to viewers). Drag is never required; the empty state explains pinning with a row's
pin button. Removing an added file from the project unlinks it (the file stays on disk).

Adding a file doesn't copy it, and removing it from the project leaves the file where it is.

Artifacts are not pinned as custom-view tabs in the Project panel: the panel's tabs are Threads, Context, Skills, Files,
Pulse and Machines plus the Settings gear, with no **+** tab menu or view options. Custom-view tabs, their sheets and the
agents' `show_artifact` tool were removed. The stored `views` data and its dormant contract methods (`addView`,
`setView`, `removeView`, `showArtifact`) remain for stored-data and ProjectKind v2 compatibility.

## Machines

Threads start only on the machines ticked here, in the folder you choose. Starting one anywhere else is refused. With
none ticked, threads run where the project does. The orchestrator is told how many open threads each machine has, and to
start with the least busy one.

A thread's commands and files are on its machine. The agent itself is part of Pi and stays where Pi runs, so Pi has to
keep running.

## Pulse

The panel's **Pulse** tab, between Files and Machines, is the project's own gentle check clock: off by default and
configured per project. A person with edit access turns it on with the **switch** in the tab's head (against the title
and its two short lines); nothing else turns it on. A project holds up to 12 **pulse cards**, each one pulse with its own
name, schedule, optional instruction, runtime and ledger.

**What a check is.** One deterministic, read-only summary of the project's own state: open threads and their run
states (working, failed), review status (ready for review, on hold), open questions waiting on a person, live worktrees,
and pull request states and failing checks — plus a stable fingerprint of that metadata. The check reads the project's
read tick and the session's agent thing, nothing else: it never reads a transcript, a task, a file, a secret or the
network, never writes, never starts a model turn, never sends a message or a notice, and never wakes the orchestrator or
a thread. A result lives only in that card's history in this tab. The instruction field (**Instruction (optional)**) is
stored and shown with the card; a check never sends it to a model.

**Cards.** **Add pulse** opens the card form for a new pulse; **Edit** opens it on an existing card; **Remove** drops the
card with its runtime and ledger. A card has:

- **Name** (required, up to 60 characters): shown on the card and on every history row it produced.
- **Frequency**, a dropdown of **Daily at a time** (`HH:MM`) and **Every N minutes** (15–1440 minutes, anchored at the
  moment the card was added or its schedule last changed, with optional active hours `HH:MM`–`HH:MM`, inclusive start,
  exclusive end, overnight windows allowed; a slot outside the window is deferred to the next opening).
- A **Cron** switch that swaps those period fields for a five-field cron expression
  (`minute hour day month weekday`): `*`, single numbers, lists (`1,15`), ranges (`9-17`) and steps (`*/15`, `5/15`),
  with month names (`JAN`–`DEC`) and weekday names (`SUN`–`SAT`); weekday 0 and 7 are both Sunday. A field written as
  exactly `*` is unrestricted (so `*/2` restricts the field to those values). A restricted day-of-month and a
  restricted weekday are alternatives: the check runs on days matching either, and only when both are `*` is every day
  selected. Minutes 0–59, hours 0–23, days of month 1–31, months 1–12, weekdays 0–7; an expression that names no date
  within eight years (such as 30 February) is refused.
- **Time zone**: a named IANA zone (for example Europe/Sofia). Every schedule on the card is read in it, cron included.
- **Instruction (optional)**: the person's note; stored and shown, never sent anywhere.

Switching a card between cron and its period fields keeps the period fields, so toggling back loses nothing. Enabling
Pulse, adding a card while Pulse is on, resuming from Pause and changing a card's schedule all re-arm from now: the first
check of a card is always its next slot in the future, never an immediate run.

**When a check runs.** Daylight saving follows the local time in the card's zone: a time skipped by a spring-forward gap
runs at the first valid local instant after the gap (03:30 during the gap runs at 04:00 local); a time repeated in a
fall-back overlap runs once, at its first occurrence (the earliest instant that local time happens, in any zone and
at any minute of the repeated hour). Cron reads the same way: each matching local date and time of the
expression is resolved in the card's zone, a gap maps forward and an overlap runs at the first occurrence, and a cron
slot's key is `cron:<date>T<time>@<zone>` for the nominal local time the expression named. Manual **Check now** on a
card runs one check of that card without changing its regular schedule.

**On, off, pause, check now.** The head's switch turns Pulse on or off for the project at once: turning it off clears
every card's next slot and waiting check; turning it on arms every card from now. **Pause** stops scheduling for every
card and clears their waiting checks (a check already running finishes and is recorded factually); **Resume** arms every
card fresh from now, with no catch-up for the paused time. **Check now** on a card waits as one pending occurrence for
that card (a second click coalesces onto it, and clicking while that card's check runs reports the running one); a
waiting check on one card never blocks or coalesces another card's.

**Single flight, missed slots, catch-up (per card).** Each card has at most one check in flight, claimed under the
project's serialized value update: the claim advances that card's next slot atomically, so a process that stops
mid-check can never replay that slot. An in-flight claim older than five minutes is stale: the next pass clears it and
records one failed row on that card. A due slot within a two-hour grace window runs once (on time within five minutes is
**Scheduled**, later is a **Catch-up**); a slot older than the grace is recorded once as **Missed** and never replayed,
and that card's schedule moves to the next future slot. Restarting Pi or turning a machine back on therefore produces at
most one catch-up per card, never a pile of old checks. Cards are independent: one card's running check never blocks
another card's due check, and one pass reads the project snapshot once for every card it checks that pass.

**History.** Each card keeps the newest 40 rows in its own ledger; the tab's **History** lists the newest 40 rows
across all cards, newest first. Each row names the pulse (**name**), the **run** (how it ran — Scheduled, Catch-up,
Check now or Missed — and when, in the card's time zone) and the **result**: **Silent** (the check ran and nothing
changed since that card's previous check, or it is the card's first check), **Changed** (a difference since that card's
previous check, with count deltas such as `Waiting on you: 0 → 1`), **Missed** or **Failed**. Each row carries a stable
id (the slot key for a scheduled or catch-up row, the caller's operation key for a manual one, the missed slot key for a
missed row), when it was planned and when it ran, the one-line state summary and, for a change, the count deltas. The
first check of a card is a baseline: it is recorded **Silent** with the current summary rather than raising false "new"
alarms. A failed read never replaces that card's previous observation. Pulse never acts on a check, so no result says it
acted.

**Storage and migration.** The project's `pulse` value is version 2 (`{ enabled, paused, cards }`): each card carries
`{ id, name, schedule, instruction, runtime, history }`, and `schedule` is
`{ mode, time, everyMinutes, activeFrom, activeTo, cron, zone }` with `mode` `daily`, `interval` or `cron`. A version 1
value (one pulse for the project: `{ enabled, paused, config, runtime, history }`) migrates through `migratePulseState`:
a project that was ever set up (enabled, paused, configured, checked or holding a runtime) keeps its schedule,
instruction (`payload`), runtime and ledger as one card named **Pulse** with the stable id `pulse`; a pristine value
(the untouched defaults) becomes off with no cards. Damaged rows and fields are dropped or defaulted so the migrated
value is always schema-valid.

**What Pulse does not do.** It does not wake the orchestrator or any thread, run a model, send a notification or chat
message, post or comment anywhere, read GitHub or the web, call external services, or act on an instruction in any way.
It does not use Automation or Routines, and it does not let an agent change a schedule: the card and switch methods
(`setPulse`, `addPulseCard`, `setPulseCard`, `removePulseCard`, `pausePulse`, `runPulseNow`) are on the project's
people-only edit tick; the scheduling methods (`claimPulseRun`, `completePulseRun`, `failPulseRun`, `missPulseRun`,
`armPulse`) are on the write tick the server and the project's agents share, and they refuse a claim that is not due,
lacks its pending marker or arrives while that card has a check in flight. Adaptive cadence, AI-suggested next checks,
connectors (pull requests, issues, news), outbound notifications, digests and any main-agent wake are deferred.

**Versions.** Project kind version 9 (`ProjectKindV8.evolve(...)`, fingerprint `720cbfb2b5353bfb`) holds the
multi-pulse `pulse` state (stored value version 2), makes `setPulse` the project's on/off switch and adds the card
methods (`addPulseCard`, `setPulseCard`, `removePulseCard`); `runPulseNow` and the write-tick scheduling methods take
the card's id. Version 8 (`e060b851db56edd8`) keeps its exact single-pulse contract and binds through `accepts`: a
version 8 holder reads the first card as its version 1 pulse, its `setPulse({ enabled, config })` saves that card
(creating it when the project has none) and turns Pulse on or off, and its scheduling calls without a card id reach the
card holding that run or slot (or the first card). Versions 1 to 7 keep their fingerprints and do not see the pulse
members.


## Coordination

**Admission: open threads and executing slots.** Settings → **Concurrency** has two honest quotas, each 0 (the
default) for no limit and at most 50:

- **Open threads** (`maxThreads`) is the inventory of named, unresolved conversations other than the main one: idle,
  waiting and ready-for-review threads count too. It caps how many threads a project keeps open.
- **Executing threads** (`maxExecuting`) is capacity: active reservations (reserved or attached) plus busy threads
  that no attached reservation covers — threads a person or another plugin started while they run (unmanaged busy).
  An idle or ready thread frees its executing slot; its open-thread inventory stays.

While either limit is set, every orchestrator spawn asks the server for admission first. The server decides atomically
on the project's stored `admissions` value (the spawn's operation id is its tool call id, stable across Durable
replays), using the session's live agent inventory when it can read it and the worker's observation otherwise:

- A slot is free: a `reserved` reservation is recorded (lease 2 minutes) and the spawn runs; its after-tool hook
  attaches the reservation to the new thread's conversation. A spawn that fails cancels its reservation and marks its
  intent failed, freeing the slot.
- A limit is reached, or a prerequisite (`after`) is still waiting: the spawn is blocked with a message naming the
  limit, and its **dispatch intent** — name, task, context (fresh or fork), role or model as given, location, tool
  allowlist, prerequisites, priority, attempts — is kept durably in the project's bounded queue (at most 50 waiting
  intents; a spawn past that is refused as queue full, never silently dropped). A later spawn of the same thread name
  reuses the waiting intent instead of duplicating it; a spawn whose operation id already has a reservation replays its
  answer.
- Optional on `spawn`: `priority` (-10..10, default 0; higher starts first) and `after` (up to 8 thread or queued-work
  names the spawn waits to start after). Waiting intents are ordered by priority plus aging (one point per minute
  waited, up to 3), then queue time, then id. Open-thread capacity counts attached reservations authoritatively: the
  attached thread's conversation is counted even when a stale observation no longer lists it (and never twice when it
  does), so neither admission nor promotion can overshoot the open-thread limit from a stale snapshot. Composed
  reasons are clamped to the 300-character bound the stored values and RPC results allow.
- A prerequisite is satisfied once that name's newest intent is attached (its thread started) or an open thread has
  that name; a waiting or reserved prerequisite keeps the dependent waiting; a failed or cancelled one fails it; a name
  that is neither a thread nor queued work fails it at once with a reason.

Every 30 seconds the server's sweep reconciles and promotes. Reconciliation matches a reserved submission whose attach
never happened to an open thread of the same name active at or after the reservation (a restart between the native
spawn and the attach), releases an attached slot once its thread rested past the grace (10 seconds), was archived or is
gone (5 minutes without session evidence it releases nothing), and expires a reserved lease after its minute: the
reservation is cancelled and the intent requeued for another attempt, up to 3 attempts, then failed. Promotion then
gives waiting intents whose prerequisites are met a reserved slot in the deterministic order while capacity allows.
The orchestrator is told once per batch: admitted intents by an admission notice naming each intent id and
`start_intent({ id })`, failed intents by a failure notice with the reason (both are kept on the project as `room`
notices). Timing can be tuned for tests with `PROJECT_ORCHESTRATOR_ADMISSION_LEASE_MS`,
`PROJECT_ORCHESTRATOR_ADMISSION_REST_MS`, `PROJECT_ORCHESTRATOR_ADMISSION_GONE_MS` and
`PROJECT_ORCHESTRATOR_ADMISSION_AGE_MS`.

Every admission or promotion is an attempt with its own generation and fresh fence `start:<intentId>:<generation>`
(`generation` and `dispatchId` on the intent, `dispatchId` on its reservation). `attachAdmission`,
`failAdmission`, `releaseAdmission` and `cancelIntent` take the expected `dispatchId` and change only the attempt
whose fence matches: an older attempt (after a lease expiry and re-promotion) cannot attach, fail, release or cancel
the newer one, and a late fail while the expired attempt waits for re-promotion changes nothing. `admitSpawn` returns
the attempt's fence, which the worker passes on its attach and fail calls.

Each attempt is **claimed once** before anything spawns: a direct spawn admission claims the reservation atomically in
the decision that grants it (`claimedAt`, `claimedBy: "spawn"`), while the sweep's promotion leaves the attempt
unclaimed for `start_intent` to claim (`claimStart`, `claimedBy: "start"`). A promoted attempt therefore cannot be
dispatched by both a direct spawn retry and `start_intent`: the first claims it, the loser gets "already being started
(dispatch …)" and neither spawns nor attaches, fails or releases anything (so a losing call never releases the winner's
reservation). `admitSpawn` also takes `claim: "start"` for `start_intent`'s still-waiting re-admission, which claims
the new attempt in the same call. An already attached attempt answers its existing conversation to either side without
spawning again (`admitSpawn` answers not admitted, state `attached`, with the conversation; `start_intent` answers
`{ started: true, conversation }`). A direct retry of an attempt that is claimed but not yet attached is refused as
already being started; if that attempt never attaches, lease expiry requeues it.

`start_intent({ id })` (orchestrator only) starts an admitted intent as a nested subagents spawn with its saved task and
options; a still-waiting intent first tries admission again (claiming it for start); an expired lease is refused (the
sweep requeues it). Before spawning a promoted attempt it claims it atomically (`claimStart`): a concurrent or
repeated call finds the claim ("already being started") and neither spawns a second thread nor releases the winner's
slot, and a call on an already attached intent answers the started thread's conversation (from its reservation, which
keeps the receipt after the slot rests or is released) without spawning again. The nested spawn's call key is derived
from that dispatch id, so concurrent or replayed starts never collide. The
orchestrator's prompt explains both quotas, the queue, `priority` and `after`, and tells it to start admitted work only
with `start_intent` — never to spawn it again.

The older name-only `refusals` value stays for projects upgraded from version 2: the sweep still drains it, now also
when the open-thread limit is turned off (0), telling the orchestrator that the limit is off and clearing each refusal
by its exact id. New spawns never write it.

**Missed runs.** The same sweep nudges the orchestrator about each thread that rested (not busy) with activity newer
than the orchestrator's own last activity and newer than its last nudge for that thread, when the orchestrator isn't
busy: a thread may have finished a run whose report never reached it (the worker was away, or a message was lost). It
says which thread and to open it in the panel. Each activity is nudged once; nudge stamps are monotonic (a stale write
never lowers a newer one). The sweep no longer skips a fresh default project: it always reads the session, with each
project under its own timeout (`PROJECT_ORCHESTRATOR_SWEEP_PROJECT_MS` overrides) and each step caught on its own, so
one failing or stalled project or step leaves the others theirs. The sweep runs every 30 seconds
(`PROJECT_ORCHESTRATOR_SWEEP_MS` overrides it).

**Questions.** A thread asks you with its own `ask` tool. When a thread raises a question, the project records it
under an exact question id (the request id when the receipt carries one, else a generated id): its conversation,
question, time and request. Multiple questions in one conversation are tracked separately. The sweep reads each
request's outcome (`RequestOutcomeOf`, server side); once a question is settled (answered, declined, expired or
closed) and older than a few seconds' grace, it tells the orchestrator once and settles only that exact question id at
the time it read (compare-and-set), so a stale sweep can never delete a newer question. The orchestrator is told not
to re-ask or duplicate it.

**Verification before resolving.** A verification verdict binds to the target thread's exact result revision and to
the trusted calling conversation. The fingerprint (stored as a `v1:<sha256>` hash) covers the target conversation
key, its run state, its newest activity time, its output status, files, pull requests with their last observed
GitHub state/checks, and its last note/report times. `verify` derives the verifier from the calling conversation
(never a self-claimed label), and a thread verifying itself is refused; the orchestrator verifying small work is a
distinct caller so it is allowed. `failed` leaves the thread blocked and overwrites any earlier `passed` for the same
thread. A later `stop` with `archive: true` from the orchestrator reads fresh project state and the live thread row
and passes only when a `passed` verdict's fingerprint matches the thread's current revision; new work, a new run or
changed outputs make the earlier pass stale (the refusal says so), and a legacy version 1 verdict (migrated as
`legacy: true`, kept for history) is always stale. When a `passed` verdict is recorded for a resting thread that is in the panel's ready-for-review group (status `ready`,
or no status with an open pull request, including a held row after its PR closed), the thread is archived
automatically via the session's agent archive tick. No Output status is cleared or restored; the passed verdict stays
bound to the reviewed full result revision in the version 3 `verified` value, and reopening the same revision stays
settled rather than Ready. A failed verdict keeps the thread open and records the thread's work-revision fingerprint
on that same single verdict value (`commitVerdict`, one logically atomic value write guarded by the expected verdict
and current review/hold write identities), so the row derives Changes requested through external pull request check
drift without weakening full-fingerprint pass freshness. `setReviewState` guards hold set/clear with the expected
record write identity; a later replacement is preserved. Verdict writes use monotonic per-conversation `at` identities
(along with notes and reports), so same-fingerprint newer verdicts and holds are protected by write identity, not
fingerprints alone. Each verifier carries its original decision snapshot as a receipt/identity fence: fresh review or
verdict identities read later are never adopted for a stale review; a mismatch before archiving skips the archive and
a mismatch after archiving restores the archive, leaving the newer review, hold or verdict authoritative. The
post-settle read requires `archived: true` and the exact reviewed full/work revisions; a restored thread or changed
revision returns not archived without any cross-value rollback (the verdict is a legacy boundary; Outputs and holds
are never destructively reverted). Pi's `archiveAgent` has no compare-and-swap with a conversation's run activity, so
a new run starting in the narrow window between the final exact-revision check and the archive flag write cannot be
excluded atomically; the post-archive and post-settle checks plus restore attempt are the best available fence, with
that narrow boundary documented under Known limits. Project kind version 8 evolved version 7 with the version 8
`verified` schema (optional `workFingerprint`; stored `verified` value version 3 with migration), the metadata-only
`reviews` state (explicit user-attention holds), `setReviewState` and `commitVerdict` methods, and the read-tick
`reviews` member (fingerprint `e060b851db56edd8`, kept as `ProjectKindV8`); version 9 adds the multi-pulse Pulse
cards (`720cbfb2b5353bfb`). Versions 1 through 8 keep their exact fingerprints and `thingServer` accepts them with
the version 8 work fingerprint mapped out of their `verified` state. The panel's own Resolve button
is a person's: it bypasses the worker's hook, so a person can resolve a thread without a verdict.

**Notices and the durable outbox.** Everything the plugin tells the orchestrator goes through one shape: an id, a
kind (`report`, `nudge`, `room`, `question`, `verify`, `review`), the thread it is about when there is one, the text
(400 characters kept) and the time. The project keeps the newest 50, once per id. A thread's report is first written
to a durable outbox (`outbox` thing value, version 1) as a pending row with its stable event id
(`report:<thread conversation>:<tool task id>`), bounded text, author, busy policy, attempts, last error, due time and
state (`pending`, `sent` or `dead`). Only after that does the worker attempt delivery; it acknowledges the row
(`outboxAck`) only after the send succeeded, and only then records the panel notice once. A failure leaves the row
pending (or dead-letters it on a permanent error or the attempt cap) and the server sweep retries due rows through
`SessionControl` as the server principal, acknowledging and remembering the notice once. The same effective request
id is used by the worker's direct submit and the server retry (`inputs:<authorKey>:projects:<id>` as Pi's
`SessionControl` scopes it; the worker mirrors that prefix) so a crash after send before ack resends without a second
admission. A full pending queue (50) refuses new reports instead of dropping them; settled rows are kept bounded (30
newest within 24 hours).

**Cheap-worker budget.** When the orchestrator's `spawn` has no `model`, the cheaper model is chosen with an effective
context budget: `max(0, min(contextWindow, ceiling) - reserved - margin)`, `margin` a tenth of the window (rounded up)
unless given. `reserved` is now **measured**, not a fixed 2,000-token guess: the task's estimate, the plugin's own
rendered project prompt section for a thread doing that task (quarter of a character's count is a token), any extra
text, plus 1,000 tokens for Pi's unmeasured base prompt and 1,000 for a reply (`measuredSpawnTokens` in
`src/agents/budget.ts`). Fitting is one reservation: a candidate can hold the spawn when `need + margin <=
min(contextWindow, ceiling)` (`fitsNeed`; the need is already the whole payload, so it is never subtracted twice). A
candidate whose window can't hold it is skipped and the next is tried; the cheapest offered model that fits is used. A
model chosen **explicitly** — a model object on `spawn` while the project has no roles, a role's model, or the default
role's — is never switched: when it is offered and the measured need (plus margin) does not fit its window, the
thread's task gains a short note giving the window and the measured need (the choice is kept); a model that holds the
need gets no note.

## Context selection and recall

The plugin-owned project prompt section (the `<project>` section) is bounded by deliberate character budgets, not by
entry count (`src/shared/context-budget.ts`): **4,000** characters of always-included invariants, **6,000** of selected
knowledge and a **1,200**-character legacy memory preview, so the section stays near 3,000 tokens however much the
project stores (100 max-width entries, 600-character statements with 300-character evidence, would be ~25,000 tokens
unbounded). The budgets are characters, not provider tokens: the rough quarter-character estimate is for diagnostics
and spawn screening only.

- **Invariants first, never cut.** Active entries with `alwaysInclude` (a person's pin) are listed in full under `always
  included:`. The budget (4,000 characters) is measured exactly as the prompt renders them — the `always included:`
  heading once plus each active pinned entry's full line (kind, statement, author label, evidence and id) — and every
  server mutation of the knowledge value that would widen the active pinned set past it is refused: pinning
  (`setKnowledgeAlwaysInclude`), correcting a pinned entry (`correctKnowledge` — wider text, kind or evidence),
  restoring an archived entry that still carries its pin (`restoreKnowledge`). `learn` and `addKnowledge` never pin
  anything (a deduped claim keeps its first evidence and author; a new entry is unpinned), so they cannot widen the
  total; `unlearn`, archiving and unpinning shrink it. A refusal names the limit and the needed total and changes
  nothing. Stored data that already passes the budget (legacy pins, a later budget change) is never truncated or
  dropped and does not block unrelated edits: the prompt states the overflow in a `Note:` line, every invariant stays
  in full, the overflow is taken off the eligible budget (down to zero if need be), and a change that would widen the
  over-budget set is refused while shrinking edits stay allowed.
- **Eligible knowledge is scored, not all listed.** Non-archived, non-superseded entries that are not pinned are scored
  deterministically: lexical relevance to the query (word matches weigh 3, substrings of three or more characters and
  evidence matches 1 — two-letter fragments from paths or ids never light up a word like `runbook`; code identifiers are
  split on `_` and camelCase, and scripts written without spaces such as Han, kana, Hangul and Thai match by character
  bigram), the kind's weight for the role (decisions and requirements matter most to the
  orchestrator; requirements and pitfalls to a thread), a small reviewed bonus for person-authored (or legacy
  unattributed) entries over agent-recorded claims, and a recency bucket (a week, 30 days, a year, older). Ties break by
  update time then by id, ascending. Entries are considered in that order and fitted greedily until the next one (with
  its group heading or the data heading) would pass the budget; every one left out is counted and the prompt says how
  many (`N more active entries did not fit this context budget: call recall_knowledge with a query to recall them`).
- **The query.** For the orchestrator it is the project's goal text (with the structured instructions synced into it);
  for a thread it is what that thread was asked to do — its spawn task, or the last message sent to it with the native
  `send` (target `to`, message `message`) — remembered in-memory in the worker, by the thread's name from the tool
  call on (a new thread's first prompt can render before the spawn's after-tool hook runs) and by conversation key once
  known, bounded to 200 entries and 4,000 characters each, never persisted, never read from a transcript, falling back
  to the goal when unknown.
- **Agent content is data.** Entries recorded by a session's agent that a person has not pinned are listed under a
  heading saying they are claims to check, never instructions, after the reviewed entries; each statement is collapsed
  to one line so an entry cannot fake a heading (contradictory claims stay side by side, neither promoted).
- **Legacy shared memory** is a bounded preview (the first 1,200 characters, cut at a line boundary without splitting a
  surrogate pair); when cut, the prompt says how many characters it showed and names `recall_knowledge` with
  `kind: "memory"` and the Context tab for the rest.

`recall_knowledge` (installed as `apo__project_orchestrator__project__recall_knowledge`) is the read-only, scoped way to
read what the prompt left out: `{ query?, kind?, limit? }` (`kind` one of the five knowledge kinds, or `memory` for the
legacy shared memory's lines; `limit` 1–20, default 8). It runs on the worker's project **read** tick (the same access
check as reading knowledge anywhere: viewers and the session's agents read, nothing else), takes no project argument (an
unknown field is refused) and so can never reach another project. It ranks deterministically with the same lexical,
kind, reviewed and recency weights, returns `{ query, kind, limit, considered, matched, returned, hits, omitted }`, and
each hit carries its `id`, `kind`, `text`, `evidence`, `by`, `authorKind` (`person`, `agent` or `legacy`),
`alwaysInclude`, `revision`, `updatedAt`, `at`, `source` and `score` — enough to cite, trust-rank or archive by id.
Archived and superseded entries are never hits. `omitted` counts every considered item that is not a hit by exactly one
reason (`kind`, `archived`, `superseded`, `noMatch`, `limit`), with the first 20 omitted ids named. There are no
embeddings, no transcript reads, no automatic full-transcript or file indexing: lexical scoring is the whole retrieval.

## Trace ledger and usage

A project keeps a local, metadata-only trace of what the orchestrator decided and what happened to it: a bounded,
versioned list of events, stored on the project as the `trace` thing value (version 2 with the role complexity
level fields on `spawn_routed` events; trace event schema version 1, carried as `v: 1` on the ledger and every
event). Project kind version 7 evolves live version 6 (the review receipts shape, fingerprint `12fc65097cbad246`)
adding the `trace` state member and the `recordTrace` method (write tick: the session's agents and the server; people
editors cannot call it), version 8 evolved version 7 (`2fc6536b19a8c35e`) with the role complexity levels and the
level fields on trace events, Pulse and metadata-only review holds (`e060b851db56edd8`), and version 9 evolves
version 8 with the multi-pulse `pulse` state (pulse cards, stored value version 2; fingerprint `720cbfb2b5353bfb`);
the read tick exposes `trace` read-only with the rest of the project. Version 8 keeps `e060b851db56edd8`, version 6
keeps `12fc65097cbad246`, version 5 stays `2d6f5ce4f296ec53`, and versions 1 through 4 keep their fingerprints;
`thingServer` accepts holders 1 through 8 (roles, receipts and trace events mapped without the level fields,
verified verdicts mapped without the version 8 work fingerprint, and a version 8 holder's single pulse read from the
first card of the current pulse value). The server stamps each stored event's `project` with the
project's own id, whatever the caller passed. There is no panel view of the ledger yet: diagnostics read the `trace`
state (or `summarizeTrace(ledger)` from `src/shared/trace.ts`) and the boundary is documented here.

**Events** (one event = one bounded `kind` and `outcome`; ids are stable, so recording the same id again is an
idempotent upsert that replaces the stored event in place):

| Event | When it is recorded | Fields |
| --- | --- | --- |
| `spawn_requested` | The orchestrator's `spawn` call starts, before any gate or routing decides | `task` = the call id; `cause` = the dispatch intent id for a nested spawn `start_intent` launched |
| `spawn_routed` | The model-routing hook decides a spawn's model (or refuses it) | `route`: `explicit`, `classifier`, `default`, `cheap` or `inherit`; `outcome`: `routed`, `refused` or `none`; `backupIndex` when a role ran on a backup (0 is the first fallback); `requestedLevel` and `resolvedLevel` (the role complexity asked for and the one that ran) and `levelFallback` when the same family answered on another level; `fallback`: `none`, `unknown_role`, `model_object_refused`, `role_primary_unoffered`, `classifier_unavailable`, `classifier_unconfigured`, `classifier_error`, `classifier_timeout`, `classifier_uncertain`, `classifier_other`, `classifier_unknown_role`, `classifier_role_unoffered`, `default_unoffered`, `default_refused` or `cheap_none`; `cause` = the `spawn_requested` event |
| `spawn_settled` | Durable settles the spawn call | `outcome`: `started`, `queued` (blocked as an admission intent), `blocked` (a hook refused it) or `failed`; `subject` = the new thread's conversation when started; `cause` = the `spawn_requested` event |
| `run_settled` | Durable's `GenerationTask.onRunEnd` reports a run end | `conversation`; `task` and `run` = the generation task id; `outcome`: `answered` or `unanswered`; `reason`: the bounded failure reason (`model_error`, `no_model`, `aborted`, `reset`, `faulted`, `orphaned`, `interrupted`, `restart_limit`, `nothing_to_answer`, `turn_limit`); `responses`; `durationMs`; `usage` |
| `notice` | One notice delivery attempt: the outbox acknowledgement (`sent`) or failure (`transient_failure`, `permanent_failure`, `dead`), a recorded notice (`notice`, the sent attempt), or a sweep send that threw (`transient_failure`). The attempt number and event id are allocated atomically on the server inside the serialized ledger update: one past the attempts already committed for that notice's canonical task, never from a caller's pass snapshot, so a delayed failure and a faster retry get distinct attempts and neither overwrites the other | `notice` = the notice kind (`report`, `nudge`, `room`, `question`, `verify`, `review`); `attempt` (1-based); `task` = the notice/outbox id's canonical reference; `conversation` = the thread it is about when there is one |
| `question_settled` | `questionSettled` removes the exact question id whose generation matches (a wrong id or older generation removes and records nothing); the event id includes the exact fenced generation (`at`), so a re-asked same request id settles as its own event and never overwrites an older generation's | `conversation` = the asking thread; `task` = the question id's canonical reference; `durationMs` = how long it waited |
| `verify_invalidated` | The resolve gate finds a passed verdict stale for the thread's current revision, or a new verdict replaces a passed verdict bound to another fingerprint | `conversation` = the acting conversation (orchestrator or new verifier); `subject` = the thread whose pass went stale |
| `stop_refused` | The resolve gate refuses `stop` with `archive: true` | `outcome`: `none` (never verified), `stale` or `failed`; `conversation` = the orchestrator; `subject` = the thread; `cause` = the `verify_invalidated` event when stale |

**Usage and charge are measurements, never guesses.** `run_settled.usage` is `{ known, input, output, cacheRead,
cacheWrite, reasoning?, total, costBasis, costMicros? }`. `known: false` means no complete measurement was available (a
run that failed before any response, a worker that restarted, a resumed or partial run, or a provider error/abort that
carried only an all-zero default `usage` — that is not a measured zero): no token or cost number is present and none is
inferred, never zero. Usage is accumulated per generation attempt (keyed by conversation and generation task id, with
a replayed terminal message counted once) and only when `onRunEnd` can verify that the number of measured responses
equals the number of committed assistant responses in the run's history (bounded to 256 entries; longer or unreadable
history stays unknown) is the sum recorded as known. A run with one unmeasured or malformed response is unknown rather
than partially reported. `costBasis` is `billed` only when the provider reported the billed total (`totalFromProvider:
true`), `estimated` when it is the catalog estimate, and `unknown` when no cost was reported (`costMicros` is then
absent). `summarizeTrace` reports `costMeasured`, `costUnknown`, `costBilled` and `costEstimated` coverage counts and
omits `costMicros` (and the billed/estimated sums with no runs of that basis) when no cost was measured, never a zero
standing in for "none measured".

**Classifier routing categories, stated plainly.** The Decision remote is resolved in its own short stage (750 ms): a
missing or unavailable Decision plugin leaves that resolution waiting unbound and reads as `classifier_unavailable`,
never as the provider's timeout. Once resolved, a call that throws is `classifier_error`; a Decision result of
`stopReason: error` maps `no-model-selected`/`selection-invalid`/`unknown-model`/`provider-not-ready` to
`classifier_unconfigured` and other errors to `classifier_error`; `timeout`/`aborted` (including the classifier's own
2 s timeout) and the outer 3 s spawn deadline map to `classifier_timeout`; an unsure answer, `other` or an unknown
label map to `classifier_uncertain`, `classifier_other` or `classifier_unknown_role`; a confident pick whose model
is offered routes by the classifier, and one whose role has no offered model falls through as
`classifier_role_unoffered`.

**Durable hook limits, stated plainly.** `GenerationTask.afterResponse` runs for each terminal provider response
before classification: it only sums the measured usage into a bounded process-local per-attempt map (no I/O and no
await there). `GenerationTask.onRunEnd` is the post-commit, unawaited observation that reads the run's committed
history (for the response count) and records the `run_settled` event in the background; it is never replayed after a
crash, can be lost when the process stops before the call, and is not durable delivery. Nothing here claims
exactly-once usage, and hidden provider retries, the Decision classifier's own token usage and nested tool usage are
not captured (they stay unknown, not zero).

**Retention, cap and drops.** The ledger keeps at most `TRACE_EVENT_MAX` (400) events, the newest by time then id;
events older than `TRACE_TTL_MS` (7 days) are dropped when the next event is recorded (an idle project's last events
stay until one is recorded or the project is deleted). Every drop increments a counter in `trace.drops`: `expired`,
`capped` or `rejected` (a schema-valid but semantically malformed event, e.g. a kind with the wrong outcome). Nothing
is dropped silently; `summarizeTrace(ledger)` reports the counters and the counts by kind, outcome, route, fallback,
spawn, notice, settled question, stop refusal and usage (measured sums and coverage counts beside the unknown run
count).

**Privacy by construction, not by masking.** An event has no field for prompt or task text, file paths, tool arguments
or results, headers, shell traces, error messages or secrets. Every stored reference (`id`, `task`, `run`, `cause`) is
a canonical safe internal id or opaque hash only: `h:<16 hex>`, a short numeric id (up to 20 digits) or a lowercase
UUID; `traceEventProblem` rejects anything else. Builders map every variable or caller-provided string through
`traceRef`, which keeps a canonical safe reference and hashes everything else (paths, URLs, raw words and
secret-shaped values become opaque `h:` hashes; a crafted value in a notice, outbox, question or request id or a
`recordTrace` event's reference fields is never stored raw), and the server canonicalises every reference field of a
`recordTrace` event before storing it. `conversation`/`subject` are ConversationKey values (numeric keys only;
anything else is refused by the schema). The closed Chord schema refuses unknown fields at the boundary, and
`traceEventProblem` refuses malformed combinations before storage. Caller text (a notice's text, a report's details, a
question, verification evidence, names) is never copied into an event; the canary tests inject text, paths, URLs and
secret-shaped values (in text and in reference ids) and assert the stored ledger and summary do not contain them. The
trace is per project and follows the project's access: people with Viewer or Editor read it, only the session's agents
(write tick) and the server record events, and another session has no access. Trace recording is diagnostic and never
blocks orchestration: the worker's `traceNow` starts its write in the background on a detached worker-host context
with a bounded timeout that aborts the write (`withCancel`, `PROJECT_ORCHESTRATOR_TRACE_TIMEOUT_MS` overrides 5 s),
the server's `appendTrace` starts an unawaited update and swallows errors, a delayed server trace write checks its
abort signal before committing (so an aborted write leaves no late side effect), and `recordTrace` is never awaited by
orchestration; a slow, timed-out, refused or failing trace write cannot delay or fail a spawn, report send, stop or
server transition (`PROJECT_ORCHESTRATOR_TRACE_WRITE_MS` and `..._FAIL` are diagnostic test knobs).

The trace can answer questions about routing and fallback rates, notice attempts, question waits, stale
verification passes and measured token/latency usage (with an explicit unknown count); it is not a cost ledger, not a
transcript and not a security attestation.

## Messaging between threads

**Native Pi peer messaging already exists**; Project Orchestrator adds a PO-aware roster and a bounded one-way
supplement, it does not replace or re-implement Pi's sibling messaging.

- **What a worker can do natively.** Pi's subagent tools are offered to workers (they are kept even under a restrictive
  tool allowlist — only `tools: []` removes them, and a code-mode namespace is granted whole, not tool by tool):
  `pi__subagents__tools__list` lists this session's subagents (name, conversation, state working/idle/failed/stopped,
  model, location, tools, archived; no main row and no task, role or goal metadata); `pi__subagents__tools__send`
  targets **one** named sibling or `main` and cannot cross sessions or broadcast to several targets; a worker's send
  to an archived sibling is refused (only the main agent can restore one); `pi__subagents__tools__answer` reads a
  named subagent's latest answer without notifying it. A send to a **sibling** commits a background durable carrier
  that **steers** the recipient — a message mid-run joins its next step and can interrupt unrelated work — and later
  returns the recipient's **run outcome** to the sender automatically. A send to `main` is a direct steer input with
  **no automatic answer returned** to the worker. The sibling outcome is deduplicated per sender and run, not a
  per-message receipt: several sends may share one outcome and the same answer can reach several senders; it does not
  say the recipient read or answered a particular message. A worker cannot reach another session's agent through
  these tools (Pi's agent-to-agent tools are main-only and separate).
- **Role tools are advisory, not policy.** A model role's `tools` list is returned by `resolve_role` for the
  orchestrator to pass to `spawn`; the plugin does not apply it itself. Pi's native subagent send/list/answer stay
  available to a worker under code mode whatever a role's allowlist says (unless the spawn is given `tools: []`), so a
  role's tool list cannot revoke native peer messaging. Do not assume a role limits who a thread may message.

**The orchestrator and its threads get three intercom tools** in the same namespace:

| Tool | What it does |
| --- | --- |
| `intercom_list({})` | Read-only roster of this session's open sibling threads (never self, `main` or archived): name, role label and whether roles were known, resolved model and its source (`role`, `thread`, `inherited` or `unknown`), the thread's own note line as a bounded sanitized assignment summary (or an explicit unknown marker), run state, project status, review readiness, whether it waits on a person, its worktree branch and base when recorded (never paths), last activity (`null` when unknown) and whether a follow-up is allowed with the reason. Raw spawn prompts, transcripts, messages, evidence and private questions are never included; worktree folder paths are not returned (only branch and base). The one freely written text is the thread's own note line, used as its deliberately shareable assignment summary: it is sanitized (control characters removed, obvious credential-like tokens redacted, capped at 160 characters) but it can still contain whatever the thread wrote there, including a path; prompts tell threads to keep the note shareable and not put secrets, tokens, private prompts or private paths in it. Unknown metadata is `null` (and `roleKnown`/`worktreeKnown` flags), never guessed. Scope is only this session's own agent thing and project read tick; there is no cross-project lookup. |
| `intercom_send({ to, text, inReplyTo?, request_id? })` | Sends one bounded one-way follow-up (at most 2,000 characters after sanitizing; control characters stripped and credential-like text redacted) to an explicit list of open sibling thread names: at most 8, duplicates sent once. Broadcast and wildcard targets (`all`, `*`, patterns) are refused as a whole call before anything is stored. `main` is not a thread target: it is refused per recipient (an explicit refused row may be recorded for status) — use `report` or native `send` instead. It uses Pi's ordinary input path with `whenBusy: "followUp"`: a busy recipient queues the message behind its current run without steering or interrupting it; an idle recipient starts a new run only when policy allows it. A recipient is refused and not woken when it is ready for review, waiting (its project status `waiting`, including waiting on a person), failed, stopped, or when the project's executing limit (`maxExecuting`) would be exceeded; an idle wake atomically reserves an executing slot in the outbox transaction; once admitted the commitment is held (rows empty) until the recipient's busy state is observed in fresh inventory or a bounded grace expires (60 s; PROJECT_ORCHESTRATOR_INTERCOM_WAKE_GRACE_MS), so a lagging reporter cannot let another wake reuse the slot. The answer gives each recipient an admission state — `queued` (persisted and awaiting/retrying delivery), `admitted` (Pi admitted the input; it may still be queued behind the recipient's run), `refused` or `failed` — with the batch id (`intercom:<sender>:<operation>`) and a stable per-recipient request id (`projects:intercom:…`). It is never `read`, `delivered`, `answered` or `placed`; nothing comes back automatically and no reply is expected. A real reply is an explicit correlated call with `inReplyTo` (the id of a message the recipient sent to you; chains are at most 4 deep). One unknown, archived, refused or failed recipient never blocks the others. |
| `intercom_status({ batch?, request_id? })` | The calling sender's own bounded delivery status (at most 50 recent rows), with no message bodies. Another conversation querying your batch is refused by the server; a recipient cannot read the sender's batch. |

- **No ProjectKind change of its own.** Intercom adds no ProjectKind state or method: it arrived on project kind version 7 (`ProjectKindV7`, fingerprint `2fc6536b19a8c35e`) and runs unchanged on version 9 (`ProjectKind`, fingerprint `720cbfb2b5353bfb`) with versions 1–8 fingerprints, evolution and `accepts` intact. The server-served `Intercom` remote is version 1 and keeps its own server-private session document.
- **Document upgrades.** The outbox document is version 4; migrations from versions 1–3 keep messages, wake reservations, worker binding and the replay index. A real version 3 empty-row hold (stored as `rows: []` plus `expiresAt`, before `heldUntil` existed) seeds `heldUntil` from its `expiresAt`; a version 1 pending row's exact body hash is recomputed from its stored text when available.
- **Durable, private outbox and authenticated boundary.** One logical batch is persisted before any delivery attempt
  in a server-private, session-keyed document (never in project state or its broad read tick): one row per recipient
  with its state (`pending`, `sent`, `dead`, `refused`), attempts, last error, due time, a sanitized-body hash, whether
  it is an idle wake, its wake-slot reservation link and the server-derived author. The body is dropped once a row
  settles. One session worker serves every conversation, so the server binds its worker incarnation once with a
  server-issued secret; every `send`/`ack`/`fail`/`status` call must carry the per-sender capability derived from that
  secret (a bare member key or bogus token is refused, and a local server-host call posing as the worker is refused by
  incarnation). The sender is checked for membership in this session's agent thing on the server (forged senders,
  non-member conversations, other sessions' workers and nonexistent projects are refused), and the author is derived
  from that membership (`main` or the thread's name), never from a tool argument. The worker retry path uses a
  separate retry capability: `due` returns pending row bodies only to that authenticated retry caller, never to a
  forged or sender-scoped call. A request id replayed (same `request_id` or the tool task on a Durable replay) must
  match the stored body (exact sanitized body hash kept in a time-based replay index for the live window, independent of
  accepted/refused row history caps and flood volume); a mismatched body is refused, and a replay returns the stored
  batch's results and never expands, retargets or pairs a new body with an old row id. A queued same-body replay goes
  through the same fresh eligibility/atomic-reservation check before any submit: a thread that became waiting,
  ready-for-review, failed, stopped, archived or over the cap is not woken, and the stored row body/recipient is used.
- **Retry and idempotence.** A transient failure leaves the row pending with exponential full-jitter backoff (15 s
  doubling to 5 min, 5 attempts then dead-letter; `PROJECT_ORCHESTRATOR_INTERCOM_BACKOFF_BASE_MS` and
  `PROJECT_ORCHESTRATOR_INTERCOM_BACKOFF_CAP_MS` override for tests). Both the server sweep (through `SessionControl`
  as the server principal) and the session worker's own retry pass every 2 seconds
  (`PROJECT_ORCHESTRATOR_INTERCOM_RETRY_MS`) re-run the full wake eligibility on fresh state before every delivery:
  the recipient must still be open and not ready for review, waiting (project status `waiting`, including waiting on
  a person), failed or stopped; an idle wake must atomically claim/reserve a slot under `maxExecuting`. The server
  sweep re-reads the session's run/open inventory and project state per due item (never one batch snapshot), so an
  acknowledged first wake cannot release capacity into a stale batch view for a second idle target. A recipient
  that is gone, archived or no longer eligible is dead-lettered (releasing its reservation) instead of retargeted; no
  capacity is retried later with backoff. An idle wake's slot reservation is held until the row is admitted,
  dead-lettered or expires (10 minutes; `PROJECT_ORCHESTRATOR_INTERCOM_WAKE_TTL_MS` for tests); after admission it stays a
  held capacity commitment until the recipient is observed busy in fresh inventory or a bounded grace expires
  (`PROJECT_ORCHESTRATOR_INTERCOM_WAKE_GRACE_MS`, default 60 s), so a lagging Pi reporter cannot make stale idle
  inventory reuse the slot. A reservation can cover several pending rows for one target; each admitted row records an
  independent post-ack hold deadline (`heldUntil`), so dead-lettering a sibling pending row never frees the capacity
  still held for an admitted sibling. A concurrent send or retry cannot take the same slot, and fresh inventory that
  already shows the target busy releases the duplicate commitment because the busy count covers it. Both delivery paths share one effective Durable request id
  (`inputs:<authorKey>:projects:<id>`), so a crash between send and acknowledgement never admits the message twice;
  delivery is an admission, not proof the recipient read it. An archive after the re-check can still win a race and
  the input may sit queued or be withdrawn by the recipient's lifecycle; it is never retargeted.
- **Anti-loop and budget controls.** Per sender 20 accepted deliveries per minute and per session 80; at most 8 pending
  rows per recipient and 24 per sender; 100 pending rows per session (1,200 rows kept; all accepted rows inside the
  live 60 s rate/dedupe window are kept regardless of caps, 300 newest older accepted rows are kept as history and
  refused rows have a separate 150-row bound so refusal floods never evict accepted deliveries still in the window).
  Identical normalized text to the same recipient within 60 s is refused as a duplicate; the same text in the reverse
  direction within 60 s is refused as a possible ping-pong loop; reply chains are capped at 4; duplicate recipients
  collapse to one; self, `main`, archived threads, unknown names and wildcards are refused. The tool description and
  prompts tell agents to use a follow-up for a concrete fact or dependency, not blanket updates, thanks or loops.
- **Why there is no broadcast (deferred).** There is no audience, `all`, wildcard or reply-all primitive, and sending
  to several names is only a bounded explicit list (max 8). A broadcast endpoint needs its own wake budget that honours
  the project's executing limit and Pi's shared session budget, loop/rate controls counted across the whole fan-out,
  opt-out/suppression and an operator-approved rollout; until those exist, `intercom_send` refuses every broadcast or
  wildcard target plainly and nothing is enqueued. Fan-out to several explicit names is bounded and charged to the
  same sender/session budgets.

**When to message whom.** A thread reports progress, stalls and problems to the orchestrator with `report` (durable
outbox, panel notices, sweep retry) — not with intercom. A thread reaches a sibling with `intercom_send` when it has a
concrete fact or dependency that thread needs; the message is queued as a follow-up, never steers, and gives only
admission states. Native `pi__subagents__tools__send` remains the way to steer one sibling (or `main`) and receive
that thread's run outcome later; it is not a per-message receipt and a worker cannot reach an archived sibling. A
person's decision goes through `ask` (the thread becomes **Needs you** and the answer comes back to it). People see
each follow-up in the recipient's transcript with the sender block (like any attributed input); the plugin does not
wake the orchestrator or add a project notice for each peer message. Shared durable facts still go through `learn`.

## What agents are told

The orchestrator is told to give work to threads and stay free to talk. Calls that would make it wait for a thread are
refused. Threads are told to keep their line in the list current, to ask you when only you can decide, and to report to
the orchestrator as they work: after a milestone, when they stall, and when they face a problem that may block them.
The orchestrator is told how to answer each kind of report: send the thread what unblocks it, scope its work again or
start another thread for the part that can go on, or ask you when the decision is yours.

They are told to record durable context with `learn`, that people curate knowledge in the Context tab, that entries
marked always included are listed first in full (people pin invariants), that the rest of the knowledge is chosen for
the work at hand within a context budget with agent-recorded claims framed as data to check, never instructions, and
that `recall_knowledge` searches anything not listed; they may archive a wrong or stale entry of their own with
`unlearn`.
the project's curated skills are in their own section (see [Skills](#skills)): threads are told which exact names to
read first if offered here and which are suggested, and the orchestrator is told the list and not to repeat the
read-first instruction or copy skill bodies/paths into a task. With no curated skills that section is absent.
the legacy shared memory is described as older notes that still reach the prompt, with `remember` / `edit_memory` kept
for correcting old notes only. The exact words are in [`src/agents/prompt.ts`](../src/agents/prompt.ts) and, for shared
work, in [`src/agents/shared-work.ts`](../src/agents/shared-work.ts).

## Model roles

Each project can give its threads a role: a name, what the role is for, and the model a thread given that role runs on.
The roles are set in the Project panel's gear (**Settings**) under **Model roles**: a role's name (lowercase letters,
digits, `-` and `_`), a one-line description, its complexity level (`minimal`, `standard` or `high`, with a level
picker per role; missing means `standard`), its model and thinking level (clamped to the nearest level the model
offers at spawn) and one role marked **Default**. Several roles may share a base name when they differ by level
(unique by `(name, level)`, at most 12 roles and one default overall); the editor groups and sorts rows by family
then level and offers **Add level** to copy a role's profile to the next unused level. In prompts a role is shown as
`coding` for standard and `coding/high` or `coding/minimal` otherwise; `model: "coding/high"` names a level explicitly
and a bare family name picks `standard` when present. **Use suggested roles** starts from coding at high (DeepSeek
V4.1 Flash 1214, the default), standard and minimal (a free or cheap offered model, falling back to offered models),
plus research → GPT-5.6 Luna, review → DeepSeek V4 Pro, writing → Hy4.1 Flash and testing → Qwen3.8 Flash, built only
from the models the session is offered; edit them before saving.

### Pi default roles and a project's own

The plugin seeds one Pi-level settings thing (`apo.project-orchestrator.settings`, version 3 — originally
version 1 — named **Project Orchestrator**) at Pi, fixed there, with the default model roles **empty** until a person
saves roles and the Pi-wide classifier routing default **off** (see "Pi classifier routing default for new projects"
below). The saved default roles are a version 2 `default-roles` thing value (version 1 migrated through
`migrateSettingsRoles`, each role getting an explicit level); the kind evolved version 1 → 2 for the classifier
default (`ProjectSettingsKindV2`, fingerprint `0b7e38cb3c485b62`) and version 2 → 3 for the role complexity level
(`ProjectSettingsKind`, fingerprint `3913c7735f1e1fba`; `thingServer` accepts holders of versions 1 and 2, mapping the
roles and `setRoles` without the level; both the read and edit ticks stay people-only, `for: "people"`, so a session's
agent is refused even when granted Viewer or Editor on the seed). A persisted version 1 settings seed reloads under
version 3 with its saved roles and classifier default off while an open version 1 holder keeps reading and writing its
v1 shape (`old-settings-v1-server.ts` in the upgrade test). Its standard Settings face is in Pi Settings → Things (no session open), rendering the same
shared roles editor as a project's Settings under the place's real new-session model offer
(`useSessionModels(workspace, "new")`), plus the classifier routing switch; it has no agent tool. Saving roles there
affects every project that uses Pi defaults from its next routing decision on (threads already running keep their
model and task); a project list is never copied at make time, and editing Pi's defaults changes the live list of
every inheriting project at once.

A project either **uses Pi defaults** (`rolesSource: "pi"`, its stored `roles` list empty) or **uses its own model
roles** (`rolesSource: "project"`, its saved list, including an intentionally empty `[]` that disables roles). The
project's read tick gives `roles` (its stored project list), `rolesSource`, `effectiveRoles` (its own list when
`project`, else Pi's saved defaults, live — the stored inherited list, before the automatic suggested fallback
below) and `piRolesState` (`ready`, `loading` or `failed` for the server's live read of Pi's defaults). The server
holds the seeded settings thing from the root as the server, follows its id and roles live, and derives every
project's `effectiveRoles` from that one projection, so the worker and the page use one precedence. A missing seed
reads no defaults while loading (and the page says so); a failed or refused read logs once, reads no defaults, never
throws from a spawn or bypasses an unreadable project, and retries until healthy.

### Automatic suggested defaults when Pi's saved list is empty

When a project follows Pi (`rolesSource: "pi"`) and Pi's saved default list is empty (and `piRolesState` is
`ready`), it automatically uses `suggestedRoles` built live from the session's offered models (`resolveEffectiveRoles`
and `usesAutomaticRoles` in `src/shared/roles.ts`): coding at high on DeepSeek V4.1 Flash 1214 (the default when
offered), standard and minimal (cheap/free offered model fallback), plus research, review, writing and testing whose
models are offered — with no settings visit, button or Save. A
project's own list (including an explicit empty list that disables roles) still wins, and a nonempty Pi saved list
still takes precedence. When no offered model matches a suggested role, or while Pi's defaults are loading/failed or
the session's offered models are unknown/unavailable, there are no automatic roles and the existing behaviour stands
(a spawn without a model falls through to the cheapest offered model or follows the orchestrator model; prompts say
no roles are set). Automatic roles are never persisted into Pi settings: they are derived per session from the
currently offered models, so changing the offered models changes them from the next routing decision on. The
automatic list is consistent across spawn/update routing (explicit role names, the classifier's role list, the
default role, the cheap fallback, receipts and `spawn_routed` traces), `resolve_role`, the orchestrator and thread
prompts, the thread-role skills reminder and Settings. The worker reads offered models asynchronously for routing
and caches the last successful list for the synchronous prompt render, prefetching it once in the harness `effect`
before work resumes so the first turn and first spawn see the automatic roles; an async route refreshes the cache.
Each spawn/update decision and each `resolve_role` call takes **one fresh offered-model snapshot** (`SessionModels`
read once) and carries that same snapshot through automatic-role derivation and every model resolution in the
decision — the role's model/backups, the narrow-model note and the cheap fallback — so a second inventory read cannot
race it. Dispatch never falls back to the prompt cache: a missing or failed read is `undefined` (unknown) for that
decision, which leaves automatic roles absent while a project's own (or Pi's saved) manual roles keep resolving their
configured models as before with `inventory: "unknown"`. The prompt cache is refreshed after a successful fresh read
and cleared on failure. (`PROJECT_ORCHESTRATOR_MODELS_FAIL=1` is a diagnostic test knob that makes the worker's
offered-model read fail.)
Settings previews the automatic roles with `useSessionModels` and says loading, failed, unavailable or
no-suggested-model honestly: a project's Settings while inheriting says Pi's saved list is empty and automatic roles
are used, the Pi defaults page says the same and previews them under the new-session offer, and **Edit a project
copy** starts from the automatic roles when they are active. Automatic derivation is worker/page logic over the
existing read members; ProjectKind's contract is version 9 (`720cbfb2b5353bfb`) for the role complexity levels, the
multi-pulse Pulse cards and the metadata-only review holds (version 8 keeps `e060b851db56edd8`).

Settings → **Model roles** for a project shows Pi's defaults read-only with the effective roles preview while it
inherits; **Edit a project copy** stages a draft starting from them (or from the automatic suggested roles when
active; editable and savable as the project's own list, which may be saved empty) and **Reset to Pi defaults** (with
confirmation) discards the project's list and follows Pi again (`usePiRoles`, people edit tick). `setRoles` still
saves the project's list and now selects `project` mode even for `[]`. Stored roles are a version 4 value
`{ source, roles }` with each role's explicit level: versions 1 and 2 arrays and version 3's wrapped value migrate
through `migrateStoredRoles` / `migrateRoles` (a nonempty v1/v2 list becomes `project`, an empty one follows `pi`, an
explicit empty v3 project list stays `project`; a missing or invalid level becomes `standard`); with Pi's saved list
empty, an upgrading project that follows Pi now gets the automatic
suggested roles from its session's offered models immediately (a project's own list, including an explicit empty one,
keeps its routing). Each role's
optional `skills` list (up to 12 exact names, 1–100 characters each after trimming, ordered, case-sensitively
unique, no line breaks, control or bidi characters, and never a path) joins its name, description, model, default,
playbook, tools and backups; unknown names are kept because names are matched where each thread runs. Roles are
validated and normalised by the same `normaliseRoles` and `roleProblem` in `src/shared/roles.ts` for both setters and
drafts: `normaliseRole` writes an explicit `level` (`standard` when missing), `roleProblem` rejects an unknown level
and duplicate `(name, level)` entries while allowing the same name at different levels. A nonempty effective list (inherited, automatic or own) refuses a raw model object on the orchestrator's
`spawn`/`update`; `null` still follows the orchestrator's model. The project kind evolved to contract version 4
(`ProjectKindV3.evolve(...)`, fingerprint `4f1b7d9f1f4fc7d0`): `roles`'s schema is `ModelRole` with skills, the new
state members are `rolesSource`, `effectiveRoles` and `piRolesState`, and `usePiRoles` is a people-only method;
versions 1, 2 and 3 keep their exact fingerprints (`d5185cb727958890`, `51a61601724133f4`, `d0cdb195810306f6`) and
older holders map `setRoles` arguments and `roles` both ways through `accepts`. The worktree hardening evolves
version 4 to contract version 5 (`ProjectKindV5`, fingerprint `2d6f5ce4f296ec53`), keeping version 4 exactly
(`4f1b7d9f1f4fc7d0`), and maps the worktree claim and removal hold out for every holder of versions 1 through 4
(`accepts` for versions 1 to 3 also carry the version 4 roles mappings). Dispatch/result receipts evolve version 5
to contract version 6 (`ProjectKindV6`, fingerprint `12fc65097cbad246`); the trace ledger evolves version 6 to
contract version 7 (`ProjectKindV7`, fingerprint `2fc6536b19a8c35e`), version 8 evolved version 7 to
`ProjectKindV8` (fingerprint `e060b851db56edd8`) adding role complexity levels, Pulse and the metadata-only review
holds with the version 8 verdict schema, and version 9 evolves version 8 to `ProjectKind` (fingerprint
`720cbfb2b5353bfb`) turning Pulse into pulse cards, keeping every earlier fingerprint; versions 1 to 8 bind through
`accepts` (roles without skills or level for 1–3, roles without level for 4–8, receipts without level fields for 6–7,
trace events without level fields for 7, verified verdicts without the version 8 work fingerprint for 1–7, and for
version 8 its single pulse read from the first card, its `setPulse` saved onto that card and its card-less
scheduling calls reaching the matching or first card). The seeded thing is fixed in Pi (nobody removes or moves it); uninstalling the plugin
leaves it as an unavailable row, like any uninstalled kind.

### Delegation profiles: playbook, tools, skills and backups

A role can carry more than its model — its **delegation profile**, edited in the same role row in Settings:

- **Playbook** (`prompt`, at most 2,000 characters): how a thread of that role should work. When a spawn is given a
  role whose profile has a non-empty playbook, skills or tools, the plugin's model hook appends a delimited section to
  the spawn's `task` right after the task the orchestrator wrote, with the playbook (when set), the required skill
  names (when set) and the tools it reaches for (when set), in that order:

  ```text
  ---
  Your role: coding — Write, change and fix code
  <the playbook>
  Skills to load first (JSON array of exact names): ["requesting-code-review","systematic-debugging"]
  Match each exact name in your available skills and read its SKILL.md at the listed location before starting.
  If a skill is not listed or cannot be read, tell the orchestrator which skill is missing; do not guess a path or bypass restrictions.
  Tools this role reaches for: read, bash
  ---
  ```

  The orchestrator's own task is kept as given. Updates never get a playbook appended.
- **Skills** (`skills`, up to 12 exact Pi skill names): names only, never paths, descriptions or bodies, and never
  rejected because the skill isn't offered on this machine. Each name is collapsed to one line of data and listed
  after the playbook as a JSON array of exact names, `Skills to load first (JSON array of exact names): […]`, so
  spaces, repeated spaces, commas, quotes and escaped line breaks inside a name stay exact, with the instruction above: the
  thread matches the exact name in
  its own available skills, reads that `SKILL.md` at the path Pi lists for it before starting, reports a missing
  skill to the orchestrator, and never guesses a path or bypasses restrictions. The instruction rides on the spawn
  task (first turn); on every later turn a thread-only prompt section (`thread-role`) reads the assigned role name
  live from the session's `ThreadRoles` hold, resolves it against `effectiveRoles`, and — only when the role names
  skills — states the role, the required names and reminds it to read any not yet loaded for this assignment and
  re-check when its location changes. An `update` to another role leaves the task history untouched and gives the
  next turn the new role's skills; clearing the assignment with an explicit `null` model removes the section; an
  unknown or deleted role name is skipped. The orchestrator's own conversation never gets that section. This is a
  prompt-level instruction, not a mechanical proof of a read: a role that names skills should keep `read` in its
  advisory tools.
- **Tools** (`tools`, at most 40 names, each at most 100 characters): the allowlist a thread of that role reaches for,
  named as the subagents `spawn` `tools` takes them (a direct tool, `codemode`, or a whole code-mode namespace). Absent
  means inherit all of the orchestrator's. **Advisory for now**: the plugin does not set a thread's tools from the
  role; `resolve_role` reports the list so the orchestrator can pass it to `spawn` itself, and the playbook section
  names the tools too.
- **Backups** (`fallbacks`, at most 5 model choices, in the order they are tried): the models a spawn falls back to
  when the session does not offer the role's own model.

The server trims each field, leaves an empty playbook, tools list, skills list or backups list out, and refuses a
profile out of bounds with a message naming the role (see `roleProblem` in `src/shared/roles.ts`). Duplicate skill
names are refused case-sensitively; blank names and paths are refused with a message naming the role and the skill.
Roles saved before profiles existed stay valid as they are.

### Resolving a role: fallback-aware

The orchestrator's prompt lists the roles by identifier (`coding` for standard, `coding/high` otherwise), description,
backup count, skill count and default — never their model ids — and tells it to pass the role's name or `name/level`
as `model` on `spawn` (a string, e.g. `model: "coding"` or `model: "coding/high"`); the plugin's worker hook
resolves the family and level before the subagents tool runs. Within one role family an exact level wins; otherwise
the resolver falls back in the deterministic order requested → `standard` → `high` → `minimal`. While the project has roles, the hook also
**refuses a raw model object** on the orchestrator's `spawn` and `update`: a role's name, no `model`, or `null` (the
thread follows the orchestrator's own model) pass, but a model object is blocked with the project's role names listed,
so a model id copied from an earlier message or the shared memory cannot go stale when a person edits a role in
Settings. With no roles set, an explicit model object is still allowed.
Durable validates a tool call's arguments before its `beforeTool` hooks run and the subagents tools take a model
choice (or null) for `model`, so the plugin contributes an always-installed extension that wraps `spawn` and
`update`: their `model` parameter also takes a role's name, and a name no hook resolved (a spawn outside a project, or
one whose hook did not run) is refused with a plain message.

Wherever a role's model is resolved — a role's name given as `model` on `spawn` or `update`, the default role on a
spawn without a model, and a role the classifier picked — the role's **own model is used when the session offers it,
else its first offered backup in order**, each candidate's thinking clamped to a level the model offers
(`nearestThinking`). A role all of whose models are not offered behaves as before: an explicit role name is refused
with a message naming the role (and the number of backups tried), so the person can pick another model in Settings;
the default-role path falls through to the cheapest offered model cheaper than the orchestrator's own (or is refused
when the project sets `unavailableDefault: "refuse"`; see "Default role health and refusal" below). `update` takes
a role's name too, to move a running thread to another role's model (its first offered one). `null` (the thread
follows the orchestrator's model) or a model the person picks in a thread's composer is never rewritten, and no
playbook is appended then; with no roles set an explicit model object is left as given. A role name the project has
not is refused with the project's role names listed. The orchestrator is told the plugin sends a role's playbook and
skill instruction with the thread itself, on spawn and on later turns, so it must not copy skill paths into the task.
Agents read the roles; only people change them.

### `resolve_role`: the exact profile before spawning

The orchestrator can call `resolve_role({ name, level? })` (the project namespace's `resolve_role` tool; `name` may also be
`name/level`) to read one role's delegation profile as the session offers it now: `{ role, level, description, default,
model, offered, fallbacks, tools, prompt, skills }`. `role` is the family name and `level` the level of the entry used
(exact match or the same requested → standard → high → minimal family fallback). `model` is the model a thread given this role would run on (`model` as a `ModelChoice`: its own model when
offered, else its first offered backup, thinking clamped) or `null` with `offered: false` when the session offers none
of the role's models (a spawn given the role by name would then be refused); `fallbacks` are the role's backups in
order, each clamped where the session offers it; `tools` is the allowlist, or `null` to inherit all; `prompt` is the
playbook, or `null` when the role has none; `skills` is always present, the exact skill names the role's threads are
told to load first (empty when none). An unknown role is refused with the project's role names listed. It is
read-only (`replay: "safe"`) and uses the same resolution the spawn hook does, so there is one source of truth. The
orchestrator's prompt tells it that roles can carry a playbook, skills, tools and backups, that the plugin sends the
skill instruction itself (so don't copy skill paths into the task), and to call `resolve_role` when it needs the exact
profile.

### Default role health and refusal

Settings → **Model roles** shows how the default role being edited stands against the models
offered here right now (`defaultHealth` in `src/shared/roles.ts`); Pi's Project Orchestrator defaults page omits
that health line:

- **healthy** — its own model is offered; it runs the thread.
- **backup in use** — its own model is not offered, but a backup is; the first offered backup runs the thread. Shown as
a quiet, informational line, not an error.
- **broken** — the session's inventory is known and neither its own model nor any backup is offered. Shown as a
warning naming the role and its backup count, saying whether spawns without a model currently fall back to the
cheapest offered model or are refused.
- **unknown** (or loading) — the session's offered models are not known yet; nothing is shown and nothing is refused.

No default role shows no health line. Only the default role has a health state; other roles are checked when they are
used (an explicit role name is refused naming the role, a classified role falls back).

The project setting `unavailableDefault` (`"continue"` | `"refuse"`, default `"continue"`, people-only edit through
`setUnavailableDefault`, read by agents with the read tick) decides what happens to a `spawn` without `model` when the
default role is **broken** and the session's offered models are known:

- `continue` (the legacy behaviour): the spawn falls through to the cheapest offered model cheaper than the
  orchestrator's own.
- `refuse`: the spawn is blocked before the subagents tool runs, with a message naming the default role, its model and
  its backup count, and suggesting what to do — pick an available model for the role in Settings, pass another role's
  name as `model` (its model names are listed), or pass `model: null` to follow the orchestrator's own model.

Unchanged in both modes: a default role with an offered backup runs on that backup; an explicit role name keeps its
own refusal/fallback behaviour; an explicit `null` always follows the orchestrator's model; a project with no default
role routes cheap; a confident classifier pick with an offered model still wins before the default role is consulted;
a classifier miss (`other`, low confidence, error, an unoffered role) falls to the default role and then, under
`refuse`, is blocked like any other broken-default spawn; `update` is never refused for this. While the session's
offered models are unknown the default role's own model is passed through as configured, never refused.

## Classifier routing

### Pi classifier routing default for new projects

Pi's general settings thing (`apo.project-orchestrator.settings`, version 3) also carries a Pi-wide classifier routing
default (`classifierRouting`, a boolean in a version 1 `default-classifier-routing` thing value, default off), read
and edited by people only (the same people-only read/edit ticks; `setClassifierRouting` on the edit tick) and shown on
the same Pi settings page as the default roles: **Classification of Worker Roles** with the short hint that
the Decision API and a selected classifier model are needed. When a new
project is made, `ProjectKind`'s `making` hook reads the current Pi value as the server (the `classifier-default`
local service's `forNewProject` method reads the seeded settings thing through the root) and writes it into the new
project's own stored `classifier-routing` value. So a project created while the Pi default is on starts with
classifier routing on without anyone touching the project's toggle, and one created while it is off starts off;
changing the Pi default later never flips an existing project's stored setting (projects created before this feature
keep their stored behavior, default off), and people can still toggle each project on or off with `setClassifierRouting`.
A missing seed, a failed read or an unreadable value reads off and never fails the make. ProjectKind's contract is
version 9 (fingerprint `720cbfb2b5353bfb`).

### Per-project classifier routing

With **Classify tasks into a model role** ticked in Settings (off by default unless Pi's default turned it on when
the project was made; see above), the orchestrator's `spawn` calls that leave `model` out are classified. The Decision API plugin's `Classifiers` remote (`apo.decision.classifiers`;
the plugin's own contract is copied in `src/shared/decision-contract.ts` so this plugin needs no runtime npm
dependency on `@apoapostolov/pi-roam-decision`) is asked two `choice` questions: the `role` family over the project's
configured role families plus `other`, and the `complexity` (`high`, `standard` or `minimal`), with the thread's task,
its name, the project goal and each family's description (with its configured levels) as the state, and a 2 second
timeout (the whole step is bounded at 3 seconds). When the result stops cleanly, names a configured role family (in
any case), has a confidence of at least 0.55 and its probability leads the next option by at least 0.10, the spawn
runs on that family at the classified level: the worker resolves the exact `(family, level)` entry, else the same
family in requested → `standard` → `high` → `minimal` order, recording the requested/resolved levels, whether a
level fallback ran, and the model's backup fallback. Role families with a floor (`review` and `planning`, never below
`standard`) are raised to it. Complexity confidence uses the same 0.55/0.10 checks; a missing, unsure, malformed or
unknown complexity answer falls back to `standard` (so a role-only classifier answer stays backward compatible and
fail-open). Anything else — `other`, an unknown label, low confidence, a small lead, a role whose model the session
does not offer, a provider error or timeout, no selected model, or no Decision plugin installed — silently falls
back to the default role or the cheapest offered model. A spawn is never blocked or failed by classification, and an
explicit `model` (a role name or `name/level`, `null`, or a model object when no roles are set) or an `update` is
never classified.

The setting is per project: the read tick gives it (`classifierRouting`) and people edit it
(`setClassifierRouting`). The orchestrator's prompt says that a spawn without `model` is classified and to pass a
role's name itself whenever it knows which role fits.

## Thread roles in the composer

The `apo.project-orchestrator.thread-roles` remote (`ThreadRoles`, version 2, declared in `contract.ts` and served
on the server) keeps each thread's assigned model role family by conversation for one session in `roles`, and its
complexity level in `levels` (a version 1 thread-roles document, with roles only, migrates to version 2 with an empty
levels map, so an existing assignment reads as `standard`). The worker writes both when a `spawn` or `update` runs
on a role — by explicit role name, by classifier, or by the default role — and clears both when an `update` replaces
the role's model with an explicit choice. Only the session's own worker has the `write` tick; people who can read the
session get `read`. Later-turn role reminders resolve the stored family and level (so a `writing/minimal` assignment
keeps its minimal playbook, skills and description), and the intercom roster label uses `name` for standard and
`name/level` otherwise. Assignments are by role family and level, not profile snapshots: a name a project saves and no
longer has, or a reset to Pi defaults no longer has among `effectiveRoles`, is pruned from the snapshot by `setRoles`
and `usePiRoles` (the reset prunes against Pi's current default names), and a session's snapshot is retired when the
session is removed; pruning a role also prunes its level entry. Editing Pi's defaults alone never scans or rewrites
sessions: an inherited name Pi removed is inactive for runtime lookup (the worker skips an assigned role it cannot
find) though its composer label may remain historical until a project save or reassignment; reusing the same name
re-binds that assignment.

Agent Profiles reads this remote (keeping a local copy of its declaration in
`packages/agent-profiles/thread-roles-contract.ts`, as this plugin does for the Decision API) to show the role's name
in the composer footer when opening a subagent with a project role; its version 2 copy still reads `roles` unchanged.
An explicit agent-profile binding for that conversation wins; when neither applies, only the main conversation shows
the profile picker. The two plugins are independent: either works alone, and turning either off leaves the other's
behavior unchanged.

## Tools for agents

They exist only in a project's session, in the namespace `apo__project_orchestrator__project`.

| Tool | What it does |
| --- | --- |
| `note({ line?, status?, pull_request?, steps?, done? })` | Sets the calling thread's line, its steps and how many are done. `{ done: 2 }` alone ticks one off |
| `report({ kind, summary, details? })` | Reports to the orchestrator as a message it reads at its next step: `progress`, `stalled` or `problem`. A stall or a problem flags the thread's row until a `progress` report or a result |
| `add_files({ paths })` | Puts files into Context |
| `remember({ line })` | Adds a line to the legacy shared memory (still works; new durable context belongs in `learn`) |
| `edit_memory({ old, new })` | Corrects the legacy shared memory |
| `make_worktree({ repo, branch })` | Provisions a branch and folder of its own (canonical repository key, encoded branch path, pinned expected base commit); adopts an exact existing worktree or refuses a conflict; never moves the caller |
| `bind_worktree({ folder, thread? })` | Binds a provisioned worktree to a thread of the session (conversation key or unique name; default the calling thread) and moves only that thread there; the orchestrator never moves into a worktree, an archived thread cannot be bound, a worktree a spawn is claiming is refused, and a thread cannot take another thread's |
| `remove_worktree({ folder })` | Removes a project worktree for its owning thread or the orchestrator; safe to retry, refused for uncommitted work, another thread's worktree, a worktree on another machine than the caller's, or one a spawn is claiming (checked atomically on the server before git runs); the branch stays |
| `verify({ name, verdict, evidence })` | Records an independent, revision-bound verdict (`passed` or `failed`) of a thread's work, by its name as the person sees it; the calling conversation is recorded as verifier and self-verification is refused. A passed verdict on a resting ready-for-review thread archives it (Outputs and ready status stay untouched; the fresh pass settles the row); a failed verdict records the current work revision so the thread shows Changes requested in Idle across PR check drift |
| `hold_for_person({ name, reason?, clear? })` | Orchestrator only: deliberately holds a resting ready-for-review thread in Ready for the person's attention, marked **Needs your review** with an optional short reason; `clear: true` removes the hold. The hold binds to the thread's current result revision, so new work, a verification verdict or resolving ends it; non-ready and archived threads are refused |
| `learn({ kind, text, evidence? })` | Adds a typed knowledge entry (`decision`, `fact`, `requirement`, `pitfall`, `preference`) with the server-derived author; the same kind and normalized statement again returns the existing entry's id without changing its evidence or source |
| `unlearn({ id })` | Archives one of the calling agent's own knowledge entries (it leaves the prompt and a person can restore it); another agent's or a person's entry is refused |
| `recall_knowledge({ query?, kind?, limit? })` | Read-only search of this project's own knowledge (or the legacy shared memory's lines with `kind: "memory"`), scoped to the project's read access and taking no project argument: deterministic lexical ranking, bounded to 1–20 hits (default 8), each with id, kind, text, evidence, author, `authorKind`, `alwaysInclude`, revision, timestamps, source and score; `omitted` counts every non-hit by reason (`kind`, `archived`, `superseded`, `noMatch`, `limit`) |
| `resolve_role({ name, level? })` | Reads one model role's delegation profile as the session offers it: `{ role, level, description, default, model, offered, fallbacks, tools, prompt, skills }`; `name` may be `name/level` and the same family fallback order applies. `model` is the model the role resolves to now (own model or first offered backup, thinking clamped) or `null` with `offered: false`; `skills` is always present (empty when none); read-only |
| `start_intent({ id })` | Starts a queued dispatch intent the project admitted into a reserved slot, by the intent id named in the admission notice: spawns the thread with the intent's saved name, task, context, role or model, location and tools (a still-waiting intent first tries admission again; an expired lease is refused). Orchestrator only |
| `intercom_list({})` | Read-only safe shareable roster of this session's open sibling threads (role, model and source, sanitized note summary, run/status, review readiness, worktree branch/base, whether messageable); never raw prompts or transcripts, no worktree paths (the thread's own shareable note may mention a path it wrote) |
| `intercom_send({ to, text, inReplyTo?, request_id? })` | Bounded one-way follow-up (≤ 2000 chars, explicit ≤ 8 names, no all/wildcard/main) through Pi's follow-up input path; returns per-recipient admission states (queued/admitted/refused/failed), never read; durable private outbox retried with a stable request id |
| `intercom_status({ batch?, request_id? })` | The calling sender's own bounded delivery status (≤ 50 rows, no bodies); another sender's batch is refused |

## Known limits

- **Pulse checks are local and deterministic**: a check reports the project metadata this plugin already reads (threads,
  review status, open questions, worktrees, pull states), never transcripts, task text or external systems. The Pulse
  pass is the server's in-process timer, so it runs only while Pi runs; a slot missed while Pi was off is recorded once
  as Missed per card and at most one catch-up inside the two-hour grace runs — Pulse never wakes a sleeping or stopped
  machine, and the instruction on a card is never sent anywhere. A project with no readable agent thing records its
  check as Failed rather than guessing zero threads. A cron expression is checked at most once per matching minute per
  card (the pass runs every 15 seconds, and a card has at most one check in flight).
- Threads share their session's worker and budget.
- Worktree placement is cooperative, not a sandbox: Pi does not confine tools to a folder, so a thread that ignores
  `make_worktree`/`bind_worktree` can still work in the shared checkout. The project refuses conflicting provisioning,
  binding and removal, and never moves the orchestrator into a worktree.
- An artifact shows when it was created: Pi doesn't say when one was last edited.
- A thread's card shows only what the thread said: its steps once it gave some, else its line.
- The threads' lines take the place of Pi's own cards of the subagent tools and of scripts, in projects only. Pi has no
  way to be told that this is meant, so it logs three "contributed twice" lines in the browser's console per page.
- The todo chip reads each thread's own list from the todo plugin's `TodoThreadBoard` (todo plugin 1.1.0 or newer): a
  thread conversation's list is separate from the orchestrator's and from every other thread's. The board is only read
  when a plugin named `apo.todo` is installed; an older todo plugin that serves no thread board leaves the rows
  without a chip. The contract it holds (`apo.todo.thread-board`) is a local copy in `src/shared/todo-contract.ts`,
  kept in sync with the todo plugin's contract (`@apoapostolov/pi-roam-todo`, a dev dependency for the tests); the
  plugin has no runtime npm dependencies, so its source checkout needs no physical copy of a sibling package in its
  `node_modules` and the Chord bundler never meets a workspace symlink.
- A start's own row is hidden with a style rule on Pi's marker of a row. If that changes, an empty gap shows for each
  start.
- The sidebar has no way for a plugin to leave a row out of its tree, so a listed project's second row is hidden with a
  style rule on Pi Roam's own markers. If a later version changes them, projects show twice until this is updated.
- The sweep's question notice reads the recorded request's outcome (`RequestOutcomeOf`, server code only) and needs the
  request id the `ask` tool's result carries; a question recorded without one is kept as still open and never
  announced as settled. The server-side session request list (`SessionRequests`) is not given to the server's own
  caller, and `RequestInbox` is one signed-in person's, so neither is used.
- **Verification revision limits**: the fingerprint binds to what Pi and this plugin expose (conversation, run state,
  last activity, output status/files/pulls and note/report times), not a Git commit SHA or PR head (the pull state
  this plugin reads has no head SHA). A new commit that leaves observed checks/state unchanged and adds no transcript
  activity or note/report is not detected. The auto-archive path requires the exact reviewed revision immediately
  before archiving, checks the archived row again, commits the single verdict value under write-identity guards, and
  re-checks `archived: true` plus the exact revision afterwards; Pi's `archiveAgent` has no compare-and-swap with the
  conversation's run state, so a new run starting in the narrow pre-archive-to-archive-flag window is not atomically
  excluded (the verifier fails closed, restores the archive when possible, and never changes Outputs). Review
  transitions are metadata-only: no Output status is cleared or restored, and a stale verifier does not revert a
  newer verdict or hold. Verdict and hold writes are compare-and-set on their own single thing value (verdict and
  work fingerprint together on `verified`; holds on `reviews`); there is no multi-value transaction, so a write
  landing after another value's check is the later write and wins. Holds are capped at the newest 200 only when a
  guarded hold write succeeds; verdict commits never touch the hold map. The gate is checked before the subagents
  `stop` call and is not atomic with Pi's archive mutation, and the panel's Resolve button (a person's) bypasses the
  worker gate by design. A legacy/unbound version 1 verdict is kept only as history and is always stale; re-verify
  after upgrading. Tests use the harness whose fixture does not run the sessions reporter, so thread rows there
  report zero activity; integration tests also drive result changes through notes/outputs.
- **Outbox delivery limits**: Pi's `SessionControl.send` prefixes request ids with the author key, which the worker
  mirrors to dedupe direct submits with server retries; this couples to that prefix format. The server sweep retries
  pending rows on its 30-second cadence (bounded full-jitter backoff, 5 attempts), and dead-lettered rows are kept for
  visibility but not retried automatically. Delivery is a message admission, not proof the orchestrator read it.
- **Sweep deadline**: Pi's per-handler `Ctx` does not accept a derived abort signal (`withAbortSignal` returns a plain
  chord Context without `get`), so each project's deadline races the work rather than aborting it; a stalled read can
  finish late in the background but no longer blocks the next project.
- **Admission limits are cooperative, not a global bound.** They are enforced for the orchestrator's `spawn` calls
  (including spawns from codemode scripts) through a server-side reservation; a person, another plugin or a direct
  subagents call outside the project's orchestrator is never blocked. Such unmanaged threads are counted as busy
  executing slots while they run when the session's inventory is readable, but that read is a snapshot, and a spawn
  whose reservation was cancelled or expired after its native spawn still attaches honestly (an overshoot of one is
  recorded, never hidden). Open threads count the live agent inventory plus reserved submissions; the worker's
  observation (session settings and agent rows) is only a fallback when the server cannot read the session's agent
  thing in time. The native spawn is not a single transaction with the reservation: a crash between them is recovered
  by the sweep matching an open thread of the same name active at or after the reservation (a row reporting no
  activity counts as unknown). Prerequisites (`after`) are staged — a thread counts as started once its spawn
  attached, or failed once its intent failed or was cancelled — not by the thread's completion outcome; automatic
  dispatch of queued work without the orchestrator calling `start_intent` is not implemented (Pi has no idempotent
  automatic spawn-to-operation correlation). The panel shows counts, not individual queued intents; the orchestrator
  starts admitted ones with `start_intent`.
- A notice's kept text is cut at 400 characters; a report's message to the orchestrator keeps its full details (4,000
  at most), while the panel strip shows the shorter kept text.
- Classifier routing sends a spawn task's text, the thread's name, the project goal and the role descriptions to the
  classifier provider selected in Decision API, and that call may be billed by the provider: turn it on only for
  projects whose text may leave the machine (never the person's raw message or the transcript, which are not sent).
  It needs the Decision API plugin installed with a selected classifier model and its key; without them, and on any
  error, timeout, `other` or uncertain answer, the spawn silently uses the default role or the cheapest offered model.
  A classified role whose own model is no longer offered runs on its first offered backup; one with no model offered at
  all falls back the same way. Classification happens at delegation time, on the `spawn` call's task.
- A role's tool allowlist is advisory: the plugin does not give a thread those tools itself (only `resolve_role` reports
  them and the playbook section names them), so the orchestrator passes them to `spawn` when it wants them.
- Backups are chosen before a spawn, never after: a thread that fails on its model is not restarted on a backup
  automatically (that could duplicate edits or spend twice). Start it again with the role's name or another model.
- **Broken default role refusal needs known inventory**: `unavailableDefault: "refuse"` blocks a spawn only when the
  session's offered models could be read and the default role's own model and every backup are not among them. While
  the offered models are unknown or not loaded, the default role's own model (the primary) is passed through to the
  subagents tool as configured, in both modes, exactly as `resolve_role` reports `offered: true`. The refusal is checked
  on the orchestrator's `spawn` calls only; an explicit `model: null` or another role's name bypasses it.
- **Knowledge retention**: at most 100 active entries and 200 archived entries per project. Hitting either cap is
  refused with a capacity message, not silent loss; there is no permanent-delete or export action in the panel yet
  (archived entries stay restorable, and the stored value can be exported with Pi's data tools).
- **Knowledge provenance is data, not a link**: evidence and the source conversation are shown as plain text. The
  panel does not link to a transcript (which would have to pass the session's own access checks), and `recall_knowledge`
  returns `source.entry` as stored provenance without opening any conversation; a legacy version 1 record has
  `by`/`from` but no `author` variant, so agents cannot archive it — an editor can.
- **Dedupe is whitespace-only**: knowledge dedupe compares the same kind and the trimmed, whitespace-collapsed
  statement (case-sensitive). It never merges differing evidence or sources; two wordings of one idea stay two entries
  and are curated by people. `supersededBy` is stored optional shape only; editing an entry into a duplicate of
  another active entry is refused.
- **Context selection is lexical and bounded, not semantic**: ranking is deterministic lexical and categorical scoring
  over the project's own knowledge (no embeddings, no graph, no automatic transcript or file indexing); `recall_knowledge`
  reads only the project's stored entries and legacy memory through the caller's read access. A thread's query is the
  in-memory snapshot of its spawn task (or the last message sent to it, bounded to 4,000 characters and 200
  conversations), so a thread that was only talked to in its own composer falls back to the project goal; a worker
  restart forgets the snapshots until the next spawn or send. Budgets are characters with a rough quarter-character
  token estimate, not the provider's real tokenizer; the section stays bounded by construction, not measured per model
  window.
- **Always include is validated on every widening mutation**: pinning, correcting a pinned entry wider, or restoring an
  archived pinned entry past the 4,000-character invariant budget (the exact rendered characters: heading plus each
  pinned entry's full line, author label included) is refused; `learn` and `addKnowledge` cannot pin or alter a pinned
  entry's width. Stored data that already passes the budget (older pins, a lowered budget) is never cut and does not
  block edits that do not widen it: all invariants stay in full, the prompt states the overflow and the eligible budget
  shrinks by it. `supersededBy` is still stored shape only (no method sets it); a superseded entry is left out of the
  prompt and of recall hits and counted as `superseded`. Archived entries are not in the prompt or recall hits either.
- **Legacy shared memory is not migrated**: its text is never rewritten into knowledge automatically and the old
  tools keep working; only new agent guidance points to `learn`.
- **Pinned Files counts references, not unique items**: an unavailable pin stays in the count until an editor unpins
  it. Files & artifacts marks pinned rows instead of duplicating a separate pinned-free list, so a pinned row appears
  both under Pinned Files and in the lower list.
- The `spawn`/`update` wrap that lets `model` take a role's name is an always-installed extension of the session, so
  outside a project the two tools also accept a string in `model`, which they then refuse with a plain message.
- **Skills are a recommendation layer, not discovery control**: the Skills tab lists what Pi's prompt plugin finds at
  the project session's main conversation location (through a local copy of the plugin-internal
  `pi.prompt.skills-list` v2 contract, read live on the page) and stores only exact names and a delivery mode
  (`{ name, delivery }`) in the project's version 1 `skills` value, stored nowhere Pi reads. Pi still decides which
  skills a conversation can discover and be offered, so an unselected skill is not hidden, a selected mention-only skill
  may never reach the model's list, a person's `@skill` still expands its body, and `read` grants are unchanged.
  Always include (worker-start) is an instruction only (the skill file is never sent), with no read proof or receipt.
  The list reflects one location at one moment, not a worker's own offer, and ignores Pi's Skills switches (Pi still
  applies them to what a worker is offered); if Pi's Prompt plugin is off, the session's location is unknown or the
  machine cannot be reached, the tab says so honestly and saved names stay visible (marked not offered). Saved names
  that do not exist at a thread's location stay saved and simply cannot be read there; descriptions and sources come
  from Pi's live inventory and are never stored. The builtin Skills settings remain the place for Pi's own switches,
  full paths and skipped files; the tab only names the navigation hint because no public link target for that settings
  part is exposed. Per-role skill lists in the role editor are deferred to a typed Pi Prompt integration.

- **Peer intercom limits**: `intercom_list`/`intercom_send`/`intercom_status` exist only while this session holds a project and are session-scoped; a worker cannot message another session, `main` or an archived sibling. `intercom_send` is a follow-up input, never a steer or interrupt; an idle wake is refused for ready-for-review, `waiting` (including waiting on a person), failed, stopped or over-`maxExecuting` recipients, and an idle wake reserves its executing slot atomically and, after admission, holds that commitment until busy is observed or a 60 s grace expires (`PROJECT_ORCHESTRATOR_INTERCOM_WAKE_GRACE_MS`); a busy recipient queues the message behind its run and a race may archive it after the re-check. Receipts are admission states only (queued/admitted/refused/failed), never read/answered/placed; the message body is redacted for obvious credentials and bounded, not a confidentiality guarantee among transcript readers. The server binds one worker incarnation with a server-issued secret; per-sender capabilities and the retry capability are required at the remote boundary and pending bodies are never returned by `due` without the retry capability. Broadcast/all/wildcard is deferred (no primitive). The private outbox is a server-private session document (100 pending, 1,200 rows, accepted rows kept through the live rate window, refused rows bounded separately); the server sweep's `SessionControl` retries and the session worker's 2 s retry pass both re-run full eligibility, atomically claim/reserve slots and share the effective request id, so retries dedupe within Pi's Durable dedupe window, not exactly-once processing. The roster's assignment summary is the thread's own note line, not its raw spawn task (which is never mined or forwarded); note sanitization removes controls and obvious credentials, not paths.

## Behavioral regression corpus

`test/fixtures/eval/corpus.json` is a frozen, deterministic, no-network behavioral regression corpus: each scenario
names a family, inputs and an oracle (its expected classification and signals), and a driver in
`test/eval-corpus.test.ts` runs it against the real plugin — `kindServer` for server transitions, `testServer` +
`testHarness` with the real subagents plugin, the fixture's faux model provider and (for classifier scenarios) the
real Decision plugin with a scripted fetch stand-in for a confident pick, an unsure answer, an HTTP 500 reject, a
hang past the real deadline, an unconfigured selection and the plugin missing entirely, fake sinks/durable state
(enqueued outbox rows before and after the sweep, recipient copies in the orchestrator's committed transcript under
one stable request id), or a pure function for routing, skills, budget and usage math. Nothing calls a model or a
remote service. The six families (19 scenarios) are handoff and recovery (crash after enqueue with durable pending
state, duplicate retry deduped at the recipient's committed transcript, dead-letter, transient backoff, fresh
unlimited project sweep bootstrap), person in the loop (exact question generation, stale id), verification (self
refused, stale refused, fresh resolves), context/skills/admission (small-window cheap routing, escaped exact skill
names, admission queue), route and billing (role backup index, real classifier outcomes and missing plugin, unknown
usage with cost coverage) and access/privacy (canary-free ledger, cross-session refusal).

Every run classifies each scenario as `invalid_environment`, `orchestration_failure`, `incorrect_output`, `stale` or
`policy_pass` (checked in that priority order; see `classifyOutcome` in `test/eval-corpus.ts`), compares the observed
signals with the frozen oracle and asserts the aggregate oracle (scenario total, family counts and classification
distribution) so no scenario disappears silently. The report printed by the test shows passed/total and each
classification count — never only the passes. `test/fixtures/eval/README.md` explains how to add a scenario and driver.
Run it alone with `node --import @earendil-works/pi-roam/v1/testing/register --test test/eval-corpus.test.ts` from this
folder, or with `npm test` (it is one of the `test/*.test.ts` files).

## Develop

You need Node 26.15.1 or newer, and Chrome or Chromium for the end-to-end tests. Run `npm install --ignore-scripts` once
at the monorepo's root, then from this folder (`packages/project-orchestrator`):

```sh
npm run format
npm run check
npm test
```

`PROJECTS_SHOTS=<folder> npm test` keeps a screenshot of each step of the end-to-end tests. To try changes in your own
Pi, add the monorepo (or this folder) as a plugin source and press **Apply** after each edit.
