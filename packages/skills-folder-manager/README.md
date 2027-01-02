# Skills Folder Manager

Extends Pi Roam's skill discovery so skills installed for other agentic harnesses (Claude Code, Codex, Gemini, Hermes, and others) can be opted into. Off by default.

## How it works

Pi Roam reads extra skill folders from `~/.config/pi/skills-folders.json` on the machine a session works on. The file is a JSON array of folder paths:

```json
["/home/you/.claude/skills", "/home/you/.codex/skills"]
```

Each listed folder is scanned like Pi's own skill folders and its skills are offered under the existing `user` switch. Folders not listed are never scanned, so nothing is pulled in unless you opt in.

Candidate folders on a typical machine:

- `~/.claude/skills`
- `~/.codex/skills`
- `~/.gemini/skills`
- `~/.hermes/skills`
- `~/.config/agents/skills`
- `~/.config/crush/skills`
- `~/.config/goose/skills`
- `~/.config/opencode/skills`
- `~/.copilot/skills`
- `~/.minimax/skills`
- `~/.omh/skills`
- `~/.pine/skills`
- `~/.roo/skills`
- `~/.zcode/skills`

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
```
