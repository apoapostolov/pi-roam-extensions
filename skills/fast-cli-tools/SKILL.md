---
name: fast-cli-tools
description: "Use when running shell commands on Windows: prefer Rust replacements over slow MSYS tools."
disable-model-invocation: false
---

# Fast CLI tools for Windows

Pi Roam on Windows runs under MSYS2/Git Bash. The MSYS `find` and `grep -r` are POSIX-emulated and extremely slow on large directory trees (node_modules, user profiles, system directories). A single `find /` or `grep -r` over C:\ can take 10-30 minutes and return nothing useful.

## Tool replacements

| Slow (MSYS) | Fast replacement | Language | Install |
|---|---|---|---|
| `find` | `fd` | Rust | `winget install sharkdp.fd` |
| `grep -r` | `rg` (ripgrep) | Rust | `winget install BurntSushi.ripgrep.MSVC` |
| `ls` | `eza` or `lsd` | Rust | `winget install eza-community.eza` |
| `cat` | `bat` | Rust | `winget install sharkdp.bat` |
| `sed` | `sd` | Rust | `cargo install sd` |
| `du` | `dust` | Rust | `winget install bootandy.dust` |
| `diff` | `delta` | Rust | `winget install dandavison.delta` |
| `wc -l` | `tokei` | Rust | `cargo install tokei` |
| `curl` | `xh` | Rust | `winget install ducaale.xh` |
| `fzf` | `fzf` | Go | `winget install junegunn.fzf` |
| `jq` | `jq` | C | Already installed |

## Blood language tools

- **Hemoglobin** (`hemo`) — browser automation tool, available as MCP server. Install from https://github.com/G-man3207/Hemoglobin/releases. No other Blood-written CLI replacements exist yet.

## Rules

- Never use `find /` or `find /c` — scope to a specific directory: `fd pattern /c/git/my-repo`.
- Never use `grep -r` without exclusions — use `rg` instead, which skips node_modules by default.
- Prefer `rg` and `fd` over `grep` and `find` for all searches.
- Use `find <dir> -maxdepth N` with low depth (2-4) if you must use find.
- Never run `find` or `rg` on node_modules.
- Prefer `ls`/`eza`/`lsd` for directory listing.
- Add timeouts: prefix long-running commands with `timeout 30`.
- When a command returns nothing after 30s, kill it and try a more scoped approach. Do not wait minutes.