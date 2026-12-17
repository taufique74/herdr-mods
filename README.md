# Herdr mods

Keep custom [Herdr Desktop](https://herdr.dev/) mods here. Each directory contains one feature, its installer, its tests and the changes needed to connect it to a layout.

| Mod | What it does | Integration |
| --- | --- | --- |
| [File Transfers](file-transfer/README.md) | Search loaded paths, create files and folders, and transfer files on connected machines | Herdr Files panel |
| [Session History](session-history/README.md) | Search local and remote agent conversations, resume one by ID, or recover the last recorded conversation in a pane | Right sidebar |
| [Auto Name](auto-name/README.md) | Use agent conversation titles for unnamed tabs and panes | Settings → Look |
| [Markdown](markdown/README.md) | ⌘-click a local or remote Markdown path to preview, edit and save it | Terminal links and editor tabs |
| [Over9k Usage](over9k-usage/README.md) | See account quotas and the focused chat’s cache usage for Codex, Claude Code and Antigravity | Custom layouts, ⌘⇧U |
| [Ports](ports/README.md) | See local TCP listeners, forward remote web apps and accept requests from Herdr agents | Right sidebar and CLI |
| [Animated workspace characters](space-characters/README.md) | Replace the workspace dots with small bouncing characters | Herdr Spaces sidebar, Settings → Look |
| [To-do](todo/README.md) | Show the machine and project for each task | Standalone right panel |

## Start here

```sh
gh repo clone taufique74/herdr-mods
cd herdr-mods
node --test */tests/*.test.cjs todo/tests/*.test.mjs
node file-transfer/install.cjs --dry-run
```

See the [Files install and rollback guide](file-transfer/README.md) to set up the layout. Tests need Node 22.13 or newer, zsh and sqlite3 with JSON support. There are no npm dependencies.

After setting up your other mods, switch to your custom layout and install the compact usage footer from the repository root.

```sh
node over9k-usage/install.cjs --dry-run
node over9k-usage/install.cjs
```

## Add another mod

Read [AGENTS.md](AGENTS.md) for the worktree, development and verification workflow. Give the feature a new directory and add it to the table above. Keep the running app configuration and session data out of Git.
