# AGENTS.md

Repo rules for the `pi-roam-extensions` monorepo. Pi Roam's own rules live in its docs: `pi:plugins` (`docs/plugins.md`), `pi:writing-plugins` (`docs/writing-plugins.md`), `pi:names` (`docs/names.md`), `pi:testing` (`docs/testing.md`), `pi:data` (`docs/data.md`). This file adds what is true of this repository. When the two disagree, Pi Roam's docs win; fix this file in the same change.

## Windows bash/find performance and tool replacements (Pi Roam on Windows)

Pi Roam on Windows runs under MSYS2/Git Bash. The MSYS `find` and `grep -r` are POSIX-emulated and extremely slow on large directory trees (node_modules, user profiles, system directories). A single `find /` or `grep -r` over C:\ can take 10-30 minutes and return nothing useful. Use these Rust/Blood replacements instead:

| Slow (MSYS) | Fast replacement | Language | Notes |
|---|---|---|---|
| `find` | `fd` | Rust | Respects .gitignore, skips node_modules, 10-100x faster |
| `grep -r` | `rg` (ripgrep) | Rust | Respects .gitignore, skips node_modules, 10-100x faster |
| `ls` | `eza` or `lsd` | Rust | Better formatting, git status, icons |
| `cat` | `bat` | Rust | Syntax highlighting, line numbers |
| `sed` | `sd` | Rust | Simpler syntax: `sd 'old' 'new' file` |
| `du` | `dust` | Rust | Visual disk usage tree |
| `diff` | `delta` | Rust | Syntax highlighting, side-by-side |
| `wc -l` | `tokei` | Rust | Code stats by language |
| `curl` | `xh` | Rust | HTTP client with better output |
| `fzf` | `fzf` | Go | Fuzzy finder (already fast) |
| `jq` | `jq` | C | JSON processor (already installed) |

### Rules

- **Never use `find /` or `find /c`** — scope to a specific directory: `fd pattern /c/git/my-repo`.
- **Never use `grep -r` without exclusions** — use `rg` instead, which skips node_modules by default.
- **Prefer `rg` and `fd`** over `grep` and `find` for all searches.
- **Use `find <dir> -maxdepth N`** with low depth (2-4) if you must use find.
- **Never run `find` or `rg` on node_modules** — use `ls node_modules/<package>` or `fd` with `--exclude`.
- **Prefer `ls`/`eza`/`lsd`** for directory listing.
- **Add timeouts** — prefix long-running commands with `timeout 30` to prevent hangs.
- **When a command returns nothing after 30s**, kill it and try a more scoped approach. Do not wait minutes.
- **Blood language tools**: Hemoglobin (`hemo`) is available as a browser automation tool via MCP. No other Blood-written CLI replacements exist yet.

These rules apply to every bash command the agent generates, regardless of which repository is being worked on.

## What this repository is

- A public monorepo of Pi Roam extensions. Every folder under `packages/` is one extension: one Pi Roam plugin, one npm workspace, one publishable npm package (`@apoapostolov/pi-roam-<extension>`).
- The repo root is one Pi Roam plugin source in layout E of Pi Roam's `docs/plugins.md`: the root `package.json` carries the `workspaces` and `"chord": { "plugins": ["packages/*"] }`. Adding this folder as a source loads every extension in it, and the Plugins page turns each one on and off. There is no pack pin file: the repo is the pack.
- An extension also installs alone: `pi-roam plugin install npm:@apoapostolov/pi-roam-<extension>` once it is published, or a folder source pointing at `packages/<extension>`.
- Everything here is public. Nothing in this repo may depend on a particular Pi, its owners, a local path, or private data. No personal edition: an extension that only works on one machine belongs in that machine's Pi, not here.

## Layout

```text
packages/<extension>/
  package.json       npm package: @apoapostolov/pi-roam-<extension>
  plugin.json        manifest: name apo.<extension>, title, description, version
  plugin.ts          the maker of every name the plugin declares
  contract.ts        data-only API other plugins may import
  messages.ts        every text a person reads
  server.ts          server facet (optional)
  worker.ts          worker facet (optional)
  web.tsx            page facet (optional)
  store.ts, own.ts   when the plugin needs them
  test/              one test file per source file
  docs/<topic>.md    optional, read by people and the agents' docs tools
  README.md          required: a `# Title` line and one paragraph
  CHANGELOG.md       one `## [<version>]` heading per release
  tsconfig.json      extends @earendil-works/pi-roam/tsconfig.plugin.json
  biome.json         `"root": true`, extends @earendil-works/pi-roam/biome.plugin.json
```

- One extension, one job, one plugin name. Never two plugins in one package.
- The folder name is the kebab case of the title (`reading-list` for "Reading List"). It names the npm package and the release tags, so pick it once and do not rename it after a publish.
- The plugin name is `apo.<extension>`: dot-separated kebab-case parts of our own (`pi.` and `earendil.` are Pi Roam's and refused). Every other name is `<name>.<short>` through `plugin(...)`. Prefer one-word parts: a dash reads `_` and a dot `__` in agent tool names.
- Start every extension from Pi Roam's own scaffold (`pi-roam plugin new`) and keep its configs: `tsconfig.json` and `biome.json` extend Pi Roam's and are never loosened or pointed at a checkout.
- Root `workspaces` is `["packages/*", "shared/*"]`; root `chord.plugins` stays `["packages/*"]` so a `shared/` package is never read as a plugin. A `shared/<name>/` workspace package exists only when two extensions need the same code: it is imported by package name, pinned like any dependency, never imported across packages by relative path. Do not create one before a second consumer exists.
- An extension's dependencies are those of `packages/<extension>/package.json`; one `npm install` at the repo root serves them all. Commit the root `package-lock.json`; never a per-package lockfile.

## Manifest and package rules

- `plugin.json`'s `version` equals `package.json`'s `version` in every commit. `title` is the name people see; `description` is one or two sentences and is the summary the agents' docs list shows (it is read without an apply, so keep it true).
- `requires` lists only plugin names the extension cannot work at all without. A type import, a schema from a contract, or a contribution to another plugin's registry is not a requirement.
- `package.json`: `"type": "module"`, `"keywords": ["pi-roam-plugin"]`, `"license": "MIT"`, a `repository` object pointing at this repo with `"directory": "packages/<extension>"`, and no `"private": true`. `exports` names the contract files only (`"./contract": "./contract.ts"`), never `own*.ts`.
- `@earendil-works/pi-roam` is a peer dependency (the `^` range you test against) and a dev dependency (pinned exactly), never in `dependencies`. React, React DOM, Elanor and the other host packages are never dependencies.
- No extension imports another extension's files or Pi Roam's internal `src/`. Another extension's contract comes as an npm dependency pinned to a version, and that extension must also be installed in the Pi for anything to serve it. Never ship a `pi.` or `earendil.`-named copy of a built-in.
- Stored data that shipped to any Pi changes only by a version bump and a migration, with a test that opens the old store (`pi:data`). Nothing stored is edited in place.
- Every `README.md` starts with the `# Title` line and a paragraph; `docs/<topic>.md` pages use headings that say what follows, because agents read a section by its heading.

## Configuration, secrets, programs and downloads

Follow the table in `pi:writing-plugins` `5 in order; the first row that fits wins. Settings live in the app's own things. Files only through `defineConfigFile` and `keepThingsFrom`. A secret appears only as a reference (`"$NAME"` or `"!command"`), never as a value in a file, a log, a test fixture or this repo. Personal preferences, interactive sign-ins and data people make never go in a file or a policy.

A tool that can run a program the user did not start, or fetch and run a binary, asks first:

- A kind that runs a program or fetches from the network declares `policy: { restrict: { runs: { prepared, prepare, runsOf, recover } } }` so an admin's `allow`, `deny` and `make` bind it. No child process or fetch from a web facet, and none from a server or worker facet outside that declaration.
- Verify every download against a digest pinned in the plugin. Take the version from the plugin's own setting or constant, never from a tool argument, and never trust the release's own checksums file.
- The README and the manifest `description` say what the extension runs, downloads or connects to; the CHANGELOG says when the gate or the digest changed.
- Tests prove the restricted paths are declared and reachable, that an undeclared run is refused, and that a wrong digest is rejected before anything executes.

## Checks and tests

From the repo root: `npm install --ignore-scripts` once, then:

```sh
npm run format       # Biome writes Pi Roam's formatting
npm run check        # tsc, Biome with --error-on-warnings, pi-roam plugin check .
npm test             # server and pure tests, node --test through @earendil-works/pi-roam/v1/testing/register
npm run test:page    # component tests in a real Chromium (CHROMIUM_BIN names a browser)
```

- Each root script is `npm run <script> --workspaces --if-present`; it runs the same script in every package. Single extension: run the same commands inside `packages/<extension>`.
- One test file per source file in `test/`. A kind's server is tested with `kindServer`, a view with `componentPage`, an agent tool with `testHarness`, end to end with `testServer`. There is no fake server; do not add one.
- No commit with `npm run check` failing or formatting stale. `npm run test:page` is required for any change to a `web.tsx`, a component or a `contract.web` file.
- A change to a stored shape ships with its migration test (above).
- Before a release, run Humanizer's `check` over the extension's `README.md` and `CHANGELOG.md` (and the root `README.md` if the entry changed) with `apo__humanizer__tools__check({ paths: [...] })`: fix every `P0`, fix `P1`/`P2` findings or say in the release notes why a passage was kept. A finding is a signal to read, never a reason to weaken a fact.
- Lockfile changes come from `npm install` at the root, never hand-edited.
- When a change touches a `shared/` package, run the checks of every extension that depends on it.

## Versions and releases

- Each extension follows semver on its own. A change to one extension bumps that extension only. A change to a `shared/` package bumps every extension depending on it, in the same commit.
- A release commit sets the same version in `package.json` and `plugin.json`, adds the `## [<version>]` heading in that extension's `CHANGELOG.md` (newest first), and is titled `release(<extension>): <version>`. Bump only when asked or the change needs it; a README wording fix does not need one. Never lower a version and never reuse a published version.
- Tag the release commit `<extension>-v<version>` (for example `reading-list-v0.2.0`): the tag prefix is the folder name. Annotated tags. Never move or delete a tag that was pushed.
- Publish after the tag, only when asked: `npm publish --workspace packages/<extension>`. Packages ship as source: no build output, no lockfile, `@earendil-works/pi-roam` never in `dependencies`.
- The GitHub repo keeps the topic `pi-roam-plugin` and every package the keyword `pi-roam-plugin`, so Pi Roam's and npm's searches find them. Do not rename a published package; publish under a new name instead.
- Removing an extension: `git rm -r packages/<extension>`, drop its row from the root README, drop a `shared/` package only it used, and if it was published run `npm deprecate`. Tags and published versions stay. Its folder name and plugin name are not reused for a different extension.

### Release workflow — lessons from cutting GenUI 1.1.x

1. **Green first.** `npm run format`, `npm run check`, `npm test` and `npm run test:page` must pass on the release commit.
2. **Bump every stored-shape version in the same change.** Adding a switch to `GENUI_SWITCHES`, or changing a thing's state,
   methods or input, changes a stored schema: bump the value's/thing's declared `version` (and let `migrate` accept every older
   `from`, with a test). Pi's live reload refuses a changed schema with *"the schema changed without a version bump (version N)"*
   even when `plugin check` and all tests pass. After any server-side change run `pi__control__plugins__apply` and confirm the
   plugin is `state: "loaded"` with `failed: []` before calling it done. (GenUI history: switches v3→v4→v5→v6→v7, tools kind
   v1→v2→v3→v4, photos kind v2, photos store v2, after each was refused live at least once.)
3. **Never move or delete a pushed tag.** `git tag -f` on an already-pushed release tag (we did it repeatedly on `genui-v1.1.0`)
   makes "what is in that release" unknowable — npm had 1.1.0 cut from an earlier commit than the tag then pointed at. Once a
   release commit is tagged and pushed, any later change is a **new patch version** (1.1.1) with its own commit and tag; the
   changelog of the patch says what the missed commit adds.
4. **One release commit:** same version in `package.json` and `plugin.json`, `## [<version>]` at the top of the extension's
   `CHANGELOG.md`, its README "What's new", and the root `README.md` "What's new" entry **replaced** for that extension (never
   two entries) — run `python3 scripts/check_whats_new.py`. Title `release(<extension>): <version>`, annotated tag
   `<extension>-v<version>`, push branch and tag.

   Then make the GitHub Release for the tag before publishing to npm:
   `gh release create <extension>-v<version> --title "<Extension> <version>" --notes-file <file>` with the
   extension's `## [<version>]` CHANGELOG section as the notes (title in title case: `GenUI 1.1.3`).
   **Every release gets a GitHub Release, always made before `npm publish`, never after.** Backfilling an older
   tag later can move GitHub's "Latest" badge to it: re-run `gh release edit <newest tag> --latest` and check
   `gh release list` shows the newest version as Latest.
5. **npm publish only after the tag, only when asked, from `packages/<extension>`.** On this Mac Pi's runtime `node/bin`
   contains only `node` (no `npm` symlink), so a plain `npm publish` fails with *"command not found: npm"* even after adding it
   to PATH. In `tools.bash` use:
   ```zsh
   R="$HOME/Library/Application Support/Pi/runtime/<runtime-id>/node"
   export PATH="$R/bin:$PATH"
   npm() { node "$R/lib/node_modules/npm/bin/npm-cli.js" "$@"; }
   ```
   In a Pi terminal window call node with its full path (above, item 6). `npm pack --dry-run` first and note the file count and
   shasum to compare after.
6. **npm auth friction — run it in a Pi terminal window (`pi__terminals__tools`).** An expired token surfaces as **E404 Not
   Found on PUT** (not "unauthorised"); `npm whoami` shows 401. Fix with `npm login --auth-type=web` in an interactive
   terminal, approve the link, then `npm publish`. A non-interactive shell (`tools.bash`) only gets EOTP ("This operation
   requires a one-time password") with the auth URL masked, and the person's own terminal may have no `npm` on PATH either
   (Pi's runtime `node/bin` holds only `node`), so a hand-off command like `cd … && npm publish` fails for them. Run the
   interactive command yourself in a terminal window the person watches — `pi__terminals__tools__open` (in
   `packages/<extension>`, with `"<runtime>/node/bin/node" "<runtime>/node/lib/node_modules/npm/bin/npm-cli.js" publish
   --access public`, `match`-ing the output for `npmjs\.com/auth|ERR!`), send `Enter` to open the auth URL in their browser (or
   hand the URL over), and poll `pi__terminals__tools__read` until `+ @apoapostolov/pi-roam-<extension>@<version>` prints
   (then check `dist-tags.latest` and the shasum on the registry as item 7 says). Interactive `npm publish` prints
   "Authenticate your account at https://www.npmjs.com/auth/cli/… Press ENTER" and completes by itself after approval. The
   same window works for any other interactive command (`npm login`, a CLI prompt, a dev server).
7. **The registry lags.** After "+ package@version" the registry may keep serving the old `latest` for 1–2 minutes
   ("being processed"). Poll `https://registry.npmjs.org/@apoapostolov%2fpi-roam-<ext>` with `Cache-Control: no-cache` until
   the version and `dist-tags.latest` show, then verify `dist.shasum` and `dist.fileCount` match the pack dry run.
8. **Live Pi runs the repo folder directly.** After server/web edits run the plugins `apply` (worker/server/web reload; confirm
   loaded); a browser reload picks up web changes. Web tuning (the ideas chip position/portal/z-order) needed several quick
   live iterations — keep those edits small and verify geometry in `componentPage` tests (real Chromium layout) rather than
   guessing CSS.

## Follow and ingest progress from upstream

Several extensions here were adopted from someone else's repository. We keep our own identity
(`apo.<extension>`, `@apoapostolov/pi-roam-<extension>`, our UI, fixes and local features), but we do not
let them drift from upstream development unnoticed: fixes, security work, Pi Roam compatibility changes and
new features that upstream ships should be reviewed and ported where they fit. This section is the registry
of those originals and the procedure for regularly checking and ingesting them.

### Ingested plugins (original repositories and baselines)

| Folder / plugin | Upstream repository | Original id and version at ingest | Ingested baseline (upstream commit → local commit) | Last checked |
| --- | --- | --- | --- | --- |
| `packages/agent-profiles` (`apo.agent-profiles`) | [ruter/pi-roam-plugins](https://github.com/ruter/pi-roam-plugins) | `ruter.agent-profiles` 0.2.0 | adopted in `4269203` (local fork of `ruter/pi-roam-plugins`); upstream HEAD `991397b` on 2026-12-29 | 2026-12-29 |
| `packages/conversation-navigation` (`apo.conversation-navigation`) | [ruter/pi-roam-plugins](https://github.com/ruter/pi-roam-plugins) | `ruter.conversation-navigation` 0.1.0 | adopted in `4269203`; upstream HEAD `991397b` on 2026-12-29 | 2026-12-29 |
| `packages/coordinator` (`apo.coordinator`) | [badlogic/pi-roam-coordinator](https://github.com/badlogic/pi-roam-coordinator) | `badlogic.coordinator` 0.2.0 | `88d1c8` → `f090f40` (renamed to `apo.coordinator`) | 2026-12-29 |
| `packages/project-orchestrator` (`apo.project-orchestrator`) | [benvinegar/pi-roam-projects](https://github.com/benvinegar/pi-roam-projects) | `benv.projects` (`@benvinegar/pi-roam-projects`) 0.7.0 + fork `dev` `def2395` | fork `def2395` → `7df4a94`; upstream HEAD `aa94373` on 2026-12-29 | 2026-12-29 |
| `packages/routines` (`apo.routines`) | [IgorWarzocha/howaboua-agent-stuff](https://github.com/IgorWarzocha/howaboua-agent-stuff) | `apo.routines` (`@howaboua/pi-roam-routines`) 0.1.0 | `@howaboua/pi-roam-routines` 0.1.0 → `bd19d19`; upstream HEAD `a18740f` on 2026-12-29 | 2026-12-29 |
| `packages/context-reminder` (`apo.context-reminder`) | [socaseinpoint/pi-roam-context-reminder](https://github.com/socaseinpoint/pi-roam-context-reminder) | `socaseinpoint.context-reminder` 0.2.0 | `b997f31` → `f62ba5f` (release `context-reminder-v1.0.0`) | 2026-12-29 |
| `packages/genui` (`apo.genui`) | [sagarmainkar/hermes-genui](https://github.com/sagarmainkar/hermes-genui) | `hermes-genui` 0.6.0 | upstream `308d18b` → ported in `eeef168`; reviewed and selectively ported 0.6.1 `8aade1d` | 2027-01-02 |
| `packages/humanizer` (`apo.humanizer`) | [hermes-agent-awesome-plugins](https://github.com/apoapostolov/hermes-agent-awesome-plugins) (Apo's own Hermes pack) | `voice-gate` 1.5.0 (`public/voice-gate`, MIT) | upstream `1c3142c` → ported into `packages/humanizer` (rules engine, catalog and reader checks; the turn-time gate becomes a tool) | 2026-12-30 |
| `packages/inline-images` (`apo.inline-images`) | [codyde/pi-roam-inline-images](https://github.com/codyde/pi-roam-inline-images) | `codyde.inline-images` 0.1.1 | upstream `7b10124` → adopted into `packages/inline-images` (renamed to `apo.inline-images`) | 2026-12-31 |

### Checking upstream regularly

Run this check on a schedule (weekly, and before a release of an ingested extension) and update the **Last
checked** column and the upstream HEAD SHA even when nothing new appears:

1. For each git upstream, `git ls-remote <repo> HEAD` and `git ls-remote --tags <repo>`. Use `git ls-remote`
   rather than the GitHub REST API, which is often rate-limited on a shared IP. For an npm-origin ingest, also
   `npm view <upstream-package> version` with the runtime npm CLI (see item 5 of "Versions and releases").
2. Compare the upstream SHA/tag with the **Ingested baseline** above. Equal means no new upstream work.
3. When upstream moved, shallow-clone or fetch into a scratch folder outside this repo (for example
   `~/.pi-projects/<upstream-name>`), never into `packages/`. Read `git log <baseline>..<upstream HEAD>`
   and `git diff` to find fixes, schema/migration changes, compatibility updates and features worth porting.
4. Report what moved and what is worth ingesting; do not copy files blindly over our packages.

### Ingesting upstream changes without losing our work

Our packages intentionally differ from upstream in plugin id, npm name, tool prefixes (`apo__<extension>__*`),
stored kind/thing names, attribution, target Pi Roam version (`^1.12.0`), Elanor UI conformance and local
features. Those are ours; upstream commits are inputs, not replacements.

1. Port each selected upstream change as a small, scoped commit into the affected `packages/<extension>`,
   adapting identifiers and keeping our improvements. If an upstream change conflicts with one of ours, decide
   explicitly which behaviour wins and say so in the commit message and CHANGELOG.
2. Any change to a stored shape needs a version bump, a `migrate` accepting every older `from`, and a
   migration test that opens the old store; live Pi refuses a changed schema without a version bump. Remember
   that a plugin-name rename gives a new identity, so stored data under the old id does not follow.
3. Keep attribution and credits in the package README/LICENSE, and keep this table's baseline SHA and check
   date in step with the last ingested commit in the same change.
4. Verify before tagging: `format`, `check`, `npm test`, `npm run test:page` for the touched extension, the
   repo's `check_whats_new.py` and script tests, then `pi__control__plugins__apply` and confirm the plugin is
   `loaded` with no failures. Release only per "Versions and releases" and only when asked.

## Gallery layout

The root `README.md` gallery is **strictly two rows**. Each extension contributes at most one thumbnail per row; rows are filled left-to-right, top-to-bottom. New screenshots are appended as additional thumbnails (never replacing an existing one) and the existing ones keep their slot.

## What's new

`README.md` carries one "What's new" section: a rolling 7-day record of newly added extensions and extension releases tagged in this repo, with one paragraph per new product or update version and one entry per extension.

Edit it in the same commit as every tagged release in this repo:

- If the released extension has no entry, add one at the top of the section.
- If it already has an entry, replace that entry with the new version. Never leave the old version beside the new one.
- After that, drop every entry whose release is older than 7 days. Age comes from the release tag's date (`git for-each-ref --format='%(creatordate:unix)' refs/tags/<extension>-v<version>`, read in UTC). An extension tagged more than once inside the window keeps only its newest entry.

Each entry opens `**<Extension Title> <version>**` (the title's words are the folder name's words) and says what the release adds for someone who already has it installed. Do not repeat install or update instructions in an entry; those live in the extension's own README. Name a version that exists as a tag. Keep the closing sentence of the section even when no entry survives the 7-day cut.

### Keep each entry to 4–5 lines

The section is a front page, not a changelog. Every entry is **one plain paragraph of 4–5 README lines at most** — wrapped at 96 characters, about 480 characters including the bold lead. Aim for 2–4 lines on a small release and never go past 5.

- Lead with what a person using the extension will notice: the new thing it lets them do, the behaviour that changed, or the fix they were waiting for. Keep the one or two most important user-facing items; everything else belongs in the extension's `CHANGELOG.md`.
- Cut what a user cannot see: internal file, function, kind and test names, schema and storage versions, migration notes, adoption credits, test coverage, refactor lists and enumerations of every switch. Fold an "Includes X.Y.Z: …" older release down to the one user-facing change that still matters, or drop it.
- No headings, bullet lists or code blocks inside an entry: one paragraph of plain sentences. Exact UI labels, keyboard keys, command names and tool names may stay in inline code.
- If a release has more than two user-facing changes, name the strongest ones and let the CHANGELOG carry the rest. Count the wrapped lines before saving; when an entry runs past 5 lines, move detail to the CHANGELOG instead of tightening words.

Before adding or editing an entry in `README.md`, pass the entry text through **Hemmingway** (the writing model — the `hemmingway` skill, not the editor). Use the Level 1 preservation pass: `scripts/hemmingway-pass.js` from the `hemmingway` skill (model `hemmingway-1`, thinking off) on the description, one entry per call, keeping the bold `**<Extension Title> <version>**` lead outside the call. Check the pass by hand against the draft: the title, version, feature and setting names, numbers, keyboard keys, commands, inline code and negations must survive; strip a first-person slip ("I added…") and put back any inline code the pass removed. Keep the Hemmingway wording when it holds the facts; otherwise repair it from the draft. Never add an unpassed paragraph to the README.

Run `python3 scripts/check_whats_new.py` before tagging. It fails on a duplicate extension, an entry with no tag, an entry older than 7 days, or an entry that wraps past 5 lines at README width. The `what's new` workflow runs the same check on every push and pull request, and `python3 -m unittest discover -s scripts/tests -t scripts -v` runs the checked-in cases. A release that stacks a second entry for one extension, leaves a stale version in place, keeps an entry past its 7th day, or pastes the changelog into an entry is a release defect, not a copy edit.

## Root README

The root `README.md` lists every extension in one table: the title linking to `packages/<extension>/README.md`, what you get in a sentence or two, and the install line. Update it in the same change that adds, renames, removes or releases an extension. Do not list an extension before its package exists.

The README opens with the centered `docs/icon.png` (512 × 512, the Pi Roam blocks symbol on a night tile), the title and tagline, then `docs/hero.png` (1200 × 600, the Pi symbol and ROAM wordmark lockup, also the GitHub social preview). Both are drawn from Pi Roam's own logo tokens (`semantic-color-logo-symbol-1..3`, the night canvas and the ROAM wordmark paths), never from an outside logo. Keep them on the brand; do not replace them with a screenshot.

## Working here

- For parallel work, use a branch in a worktree: `python3 scripts/worktree.py new <branch>` creates `/Users/apoapostolov/git-public/pre-wt--<branch slug>`; `ls`, `path <branch>` and `rm <branch>` manage them. Do not edit the main checkout while a worktree holds the branch.
- Before pushing: `python3 -m unittest discover -s scripts/tests -t scripts -v`, `python3 scripts/check_whats_new.py`, and the touched extension's `npm run format`, `npm run check`, `npm test` (`npm run test:page` when a view changed).
- Never commit `node_modules`, `dist`, `.env*`, tokens, keys, Pi runtime folders or `.DS_Store`.
- Commit messages name the scope: `feat(<extension>): …`, `fix(<extension>): …`, `release(<extension>): <version>`, `chore(repo): …`, `docs(<extension>): …`. State the behaviour change first.

