# Over9k To-do for Herdr

The **All** view shows the machine and project on every task row. Hover over the label for the full project path. The panel keeps Over9k’s project files and storage format, so existing tasks and the optional agent setup continue to work.

## Install on the Mac

From this directory, run:

```sh
node install.cjs --dry-run
node install.cjs --apply
herdr-app check ~/.config/herdr-app/mods/over9k-todos
```

The installer accepts a fresh install, the upstream v0.5.0 standalone mod, or this copy. It saves the previous mod to the printed backup directory before updating. To roll back an upgrade, restore the backup’s `main.js` and remove `project-label.js` from the installed mod. Upgrades use the existing mod ID, so layout entries and shortcuts carry over.

## Agent access on remote machines

Run `sh install-remote.sh MACHINE` from the Mac for each machine listed by `hc machine ls`. It installs the CLI in the remote user’s `~/.local/bin` and stores the two helper files under `~/.local/share/over9k/cli`. Use `~/.local/bin/todo` if the directory is outside the session’s PATH. Remove those installed files to uninstall the CLI. Task files are stored under `${XDG_DATA_HOME:-$HOME/.local/share}/over9k/todos` on the project’s host.

Ask an agent to run `todo` in its project, or `todo all` to list projects on that machine. Refer to the item by its number and title when assigning it. This install leaves remote agent instructions and hooks alone.

## Source

Based on the MIT-licensed [Over9k To-do v0.5.0](https://github.com/herunan/herdr-over9k/tree/2fde4a48f99b94b7ccbc8240c6504e96e4ed7997/over9k-todo). See [LICENSE](LICENSE).
