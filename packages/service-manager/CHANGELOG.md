# Changelog

## [1.0.1]

### Fixed

- **The preview proxy serves the project's page in a sandboxed opaque origin.** Proxied responses add
  `sandbox allow-scripts allow-forms allow-modals allow-popups allow-downloads allow-pointer-lock` to
  their CSP (no `allow-same-origin`) with `Access-Control-Allow-Origin: *` and
  `Cross-Origin-Resource-Policy: cross-origin`, so the framed app's scripts and module scripts keep working
  while they can no longer call Pi as the signed-in person.
- **Opening a Service artifact no longer runs the project's command by itself.** A stopped service shows
  its command and a Start button; the person starts it from there (or the header's start control). A
  project that ships its own `.pi-service.json` is seen before it runs.

## [1.0.0]

The first release: a project's web services as Service artifacts that start and render inside a session, with a
preview proxy, service detection and agent tools. Service Manager is the renamed Service extension: the npm package
is `@apoapostolov/pi-roam-service-manager` (the `@apoapostolov/pi-roam-service` package is deprecated) and the plugin
is `apo.service-manager`.

### Added

- **Service artifacts** (`apo.service-manager.service`): one thing per service of the project, living in the session and
  listed in its "+" dropdown; opening one starts the service on the conversation's machine in a kept terminal and
  renders it in a browser frame (directly on the machine, through the proxy elsewhere), its header row carrying the
  status, name, version count and the service dropdown beside reload, start/restart, stop and open in a new tab. The
  composer's invisible part syncs them with `.pi-service.json`.
- **`.pi-service.json`** and its parser: version and services, optional name, folder, open path and env; clear
  problems for a malformed file.
- **Detection for web service projects**: Vite, Next, Nuxt, Astro, SvelteKit, React, Vue, Angular, Remix, Gatsby,
  webpack-dev-server and plain Node servers, workspace monorepos and Django, with a `ServiceDetectors` registry for
  other plugins.
- **Agent tools** `apo__service_manager__tools__register`, `__modify` and `__list` over the conversation's environment,
  the Service tools switches and Settings page, and a prompt section.
- **The preview proxy** (`GET /x/apo.service/preview/<grant>/…`): capability URLs, URL rewriting in HTML, CSS, JS and
  JSON, redirects rewritten, the frame's CSP.

### Fixed

- The artifact view fills its pane (a flex column: `flex: 1; min-block-size: 0`) and its browser frame fills the
  body, instead of collapsing to the frame's 150px default; the header's icon buttons and the open-in-a-new-tab link
  share one hit area and hover fill.
- The preview proxy's URL rewriting prefixes only root-absolute paths in values and `url()`: a self-closing tag's
  `/>`, a lone `"/"` and a URL already carrying the prefix stay as they are.
- A page whose CSP blocks framing the direct local URL (a document loaded before the plugin's frame grant) is caught
  through `securitypolicyviolation` and the view uses the same-origin preview proxy instead of a blank frame.
- A session pane holding a Service view drops its inset (`[data-coding-view]:has([data-service-pane])`), and the
  error slot draws only when there is an error, so the header runs edge to edge and the frame takes all the room below.

### Tests

- The service file: parsing, validation, formatting, merging detected services and modifying one.
- Detection over a real temporary project: a Vite monorepo, Next, React (environment port), Django, id and port
  allocation.
- The agent tools through a session's worker: register, modify, list and the file written at the conversation's
  folder.
- Service artifacts: `sync` making, naming and removing the session's artifacts and their state.
- The preview proxy's rewriting: root-absolute attributes, scripts and CSS prefixed; SVG self-closing tags and lone
  slashes untouched.
- The view in a real Chromium: the header, dropdown, hover fill on the controls, direct and proxied frames, the
  proxy fallback on a blocked frame, the session pane's inset dropped, and the file's states.
- The server object and runner: registering, starting a tiny Node service in a kept terminal, proxying its page with
  rewritten URLs, and stopping it.
