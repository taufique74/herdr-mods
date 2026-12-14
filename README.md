# Herdr mods

Keep custom [Herdr Desktop](https://herdr.dev/) mods here. Each directory contains one feature, its installer, its tests and the changes needed to connect it to a layout.

| Mod | What it does | Integration |
| --- | --- | --- |
| [Session History](session-history/README.md) | Search local and remote agent conversations, resume one by ID, or recover the last recorded conversation in a pane | Mars Corp right sidebar |
| [Auto Name](auto-name/README.md) | Use agent conversation titles for unnamed tabs and panes | Mars Corp, Settings → Look |
| [Markdown](markdown/README.md) | ⌘-click a local or remote Markdown path to preview, edit and save it | Terminal links and editor tabs |
| [Over9k Usage](over9k-usage/README.md) | See Claude, Codex and Antigravity quotas in a 20 px footer | Custom layouts, ⌘⇧U |
| [Ports](ports/README.md) | Forward remote web apps to the Mac, manage tunnels and accept requests from Herdr agents | Mars Corp right sidebar and CLI |

## Start here

```sh
gh repo clone taufique74/herdr-mods
cd herdr-mods/session-history
node --test tests/*.test.cjs
node install-sessions.cjs --dry-run
```

The dry run expects a compatible Mars Corp installation. See the [setup and rollback guide](session-history/README.md) for a fresh machine. Tests need Node 22.13 or newer, zsh and sqlite3 with JSON support. There are no npm dependencies.

After setting up your other mods, switch to your custom layout and install the compact usage footer from the repository root.

```sh
node over9k-usage/install.cjs --dry-run
node over9k-usage/install.cjs
```

## Add another mod

Read [AGENTS.md](AGENTS.md) for the worktree, development and verification workflow. Give the feature a new directory and add it to the table above. Keep the running app configuration and session data out of Git.
