# Skills Folder Manager

Opt into skill folders from other agentic harnesses (Claude Code, Codex, Gemini, Hermes, and more) in Pi Roam.

Each candidate folder gets a switch in **Global Settings → Skill Folders**. Turn a switch on and its skills are added to Pi Roam's discovery, counted per folder. Off by default.

## Installation

```
pi-roam plugin install npm:@apoapostolov/pi-roam-skills-folder-manager
```

Or add the monorepo as a plugin source.

## How it works

Pi Roam reads enabled folders from `~/.config/pi/skills-folders.json` (a JSON array of paths). The plugin manages this file through its settings page.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
```
