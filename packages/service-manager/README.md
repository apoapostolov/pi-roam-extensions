# Service Manager

Service Manager runs a project's web services from a session and previews them in a **Service artifact**: the project declares its
services in a `.pi-service.json` at its root, the plugin registers each service as an artifact in the session's "+"
dropdown (the session's things), and opening one shows that service's command and, once you start it with its
Start button, runs it on the conversation's machine inside Pi and renders it in a browser view. When a project has
more than one service (a frontend and a backend, or a monorepo's apps) each service is its own artifact, and the
view's header carries a dropdown to switch to its siblings.

## Screenshots

![A Service panel in a session: the header shows the green status dot, Web, Version 1, the service dropdown and its controls; below it the running Waymark page with two hero cards and Ridge loop and Lake trail rows](docs/screenshot-panel.png)

![A stopped Service panel: the Web Version 1 header, the command npm run dev and the Start service button](docs/screenshot-stopped.png)

![The session's + tab menu: Session info, Files, Terminals and Changes, then the session's Web and API service artifacts and New…](docs/screenshot-artifacts.png)

## New in 1.0.1

- **Preview proxy sandbox**: proxied responses add `sandbox` to their CSP (scripts and forms allowed, no
  `allow-same-origin`) with `Access-Control-Allow-Origin: *` and `Cross-Origin-Resource-Policy: cross-origin`,
  so the framed project page runs in an opaque origin and cannot call Pi as the signed-in person.
- **The command is shown before it runs**: opening a Service artifact no longer starts the service by itself; a
  stopped service lists its command and a Start button. A project that ships its own `.pi-service.json` is seen
  before anything runs.

## New in 1.0.0

The first release of Service:

- **Service artifacts** in the session's "+" dropdown, one per service in the project's `.pi-service.json`, that
  start the service in a kept terminal and render it in a full-pane browser view with a header row (status, name,
  version count, service dropdown, reload, start/restart, stop, open in a new tab).
- **Service detection** for Vite, Next, Nuxt, Astro, SvelteKit, React, Vue, Angular, Remix, Gatsby,
  webpack-dev-server, Express/Fastify/Koa/Hono/http-server/serve, workspace monorepos and Django, with a
  `ServiceDetectors` registry for other plugins.
- **Three agent tools** to register, modify/list or inspect the services in the conversation's project.
- **The preview proxy** at `/x/apo.service-manager/preview/<grant>/…` with root-absolute URL rewriting and a CSP, used by
  remote browsers and as the fallback when a page's CSP blocks framing the direct local address.

## What it adds

- **Service artifacts** (kind `apo.service-manager.service`, one thing per service of the project, living in the session):
  they appear in the session area's **+** dropdown with the session's things, named after their service. Selecting one
  opens its view: it reads `.pi-service.json`, shows the service's command while stopped (Start runs it, in a kept
  terminal) and renders it in a browser frame once it listens. A browser on the machine itself opens the service
  directly (`http://127.0.0.1:<port>`); another browser (a phone, a remote host) loads it through the preview proxy at
  `/x/apo.service-manager/preview/<grant>/…`, rewriting the service's root-absolute URLs under that prefix and
  sandboxing the page in an opaque origin. The view's header row carries the status dot, the service's name and the
  service file's **version count** (`Version 1`) on the left, and on the right the **service dropdown** (it opens the
  sibling service's artifact), reload, start/restart, stop and open in a new tab.
- **Registration keeps the artifacts in step**: an invisible part in the session's composer holds `Services` for the
  conversation's project and runs `sync` when it mounts, when the window gains focus and every 15 seconds: it reads
  (or registers) `.pi-service.json` and makes, renames or removes the session's service artifacts to match it.
- **`.pi-service.json`** at the project folder: `{ "version": 1, "services": [{ "id", "name?", "folder?", "command",
  "port", "open?", "env?" }] }`. `folder` is relative to the project folder; `open` is the path the preview opens
  (`/` by default); `env` is added to the command's environment. A malformed file is reported in the view with its
  problem, never overwritten.
- **Service detection for projects that are web services** (`ServiceDetectors`, `detect.ts`): Node packages with a
  `dev`, `start`, `serve` or `preview` script and a web framework or server dependency — Vite, Next, Nuxt, Astro,
  SvelteKit, React, Vue, Angular, Remix, Gatsby, webpack-dev-server, Express/Fastify/Koa/Hono/http-server/serve —
  including workspace monorepos (`pnpm-workspace.yaml`, `package.json` `workspaces`, `lerna.json`), and Django
  (`manage.py`). Each found service gets a stable id, its folder, a `npm run <script>` command with host and port
  pinned where the framework takes them (Vite/SvelteKit/Astro/Nuxt/Remix/Vue/Gatsby/Angular flags, Next `-H`/`-p`,
  React's `PORT`/`HOST`/`BROWSER=none` environment), and a free port from the framework's default upward. Another
  plugin may contribute its own detector to the `ServiceDetectors` registry (`@apoapostolov/pi-roam-service-manager/contract`).
- **Three agent tools** (`apo__service_manager__tools__register`, `__modify`, `__list`, behind code mode and the Service tools
  switches): a project that is a web service can register the services detected in it, modify or remove one service
  (`id`, `command`, `port`, `name`, `folder`, `open`, `env`, `remove`), or list the file and what detection
  finds. The tools act on the conversation's folder (its environment), so the project the agent works in is the one
  they read and write. A prompt section tells agents to use them instead of hand-writing the JSON.
- **Runs in a kept terminal**: a started service runs in a kept terminal of the machine's pi-env daemon (the terminals
  plugin's mechanism), through the user's login shell with Pi's Node folder first on `PATH`, so it outlives a page
  reload and a server restart (the restarted server adopts it and keeps the same preview grant), and stopping it ends
  the process and everything it started. Readiness polls the service's port; a command that exits prints its exit
  code and its output's tail is shown with the failure.

## Install

Install from npm:

```sh
pi-roam plugin install npm:@apoapostolov/pi-roam-service-manager
```

Or install from a checkout of this repository:

```sh
git clone https://github.com/apoapostolov/pi-roam-extensions.git
pi-roam plugin install ./pi-roam-extensions/packages/service-manager
```

After updating the source, run Apply on the Plugins page (or call `pi__control__plugins__apply({})`).

Requires Pi Roam `^1.12.0` (1.12.0 or newer).

## Setup

Install the extension (see [Install](#install)). Open a session in a project that is a web service: the plugin reads
the project's `.pi-service.json` and registers one artifact per service in the session's "+" dropdown (detecting and
writing the file first when it is missing). Pick a service's artifact: its view shows the service's command and a
Start button; press Start (or the header's start control) to run it and show it in a browser. With several services, the dropdown in the view's header switches to the sibling service's artifact. To
declare or change services by hand, edit `.pi-service.json` or ask the agent to call the service tools; the next sync
(on the session's next page load, window focus, or within 15 seconds) brings the artifacts in line. **Reload the
service file** in the view's header reads it again.

## What it runs, downloads and connects to

It downloads nothing. It runs each service's `command` from the project's `.pi-service.json` (or the one detection
wrote there) in a login shell on the conversation's machine, in the service's folder, with the service's `env`; the
view and the tools run nothing else. It connects to each started service on `127.0.0.1:<port>` from the machine that
runs it: readiness polling, and the preview proxy when the browser is not on that machine. The proxy's capability URL
is public on the Pi's address for up to 12 hours and reaches only that service's port.

## Limits

- The preview proxy handles `GET` (and `HEAD`) requests, not `POST` or other methods, and not WebSocket upgrades or
  streaming responses: a remote preview loads the page but its hot reload and form posts stay with the direct address
  (a browser on the machine). A single-page app whose router reads `location.pathname` may need the direct address or
  a port forward when previewed remotely; the direct address on the machine is always exact.
- A service binds `127.0.0.1` on its machine: reach it from another device through the preview proxy.
- Detection proposes services once, when `.pi-service.json` is missing; later detection (the agent tools) merges new
  ids into the file and never overwrites entries already there.
- The service artifacts are registered while the session's composer is mounted (a session shows chat); a session whose
  view is not the composer (for example an artifact opened alone) gets them on the next composer mount.

## More

The implementation lives beside this file: `contract.ts` (the file shape, the Service artifact kind, `Services` and
the `ServiceDetectors` registry), `detect.ts`, `service-file.ts`, `artifact-kind.ts` (the artifact kind's table
and server), `manager.ts` (kept terminals), `preview-route.ts` (the proxy), `services-object.ts` (sync, start,
stop), `tools.ts`, `service-pane.tsx` (the artifact view). Pi Roam's docs: `pi:recipes` ("I want a view for my
kind"), `pi:ui-extension-points`, `pi:environments`, `pi:terminals`.
