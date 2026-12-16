# Session History

Open **Sessions** beside **Files** and **Changes** in Herdr + Transfers. Select a machine, choose **All** and refresh to see its indexed conversations. Clicking a title or preview opens a new tab in the saved directory with the exact session ID. Press Enter to open the first visible result. Click a folder header to collapse or expand its group. Expand a conversation row to see its ID, directory and **Copy command**.

## Install on the desktop

Use the default Herdr Desktop configuration directory on macOS. The reference setup used Herdr Desktop 0.1.21 and Core 0.1.23. Install Node 22.13 or newer, sqlite3 with JSON support and zsh for the full test suite. Install each agent CLI where its conversations live. No npm install is needed.

Install [Herdr + Transfers](../file-transfer/README.md) before running the commands below. The panel is already in the layout. Continue here to set up local session recovery.

### Legacy Mars Corp setup

If Mars Corp is already installed, go to the dry run. For a fresh installation, launch Herdr once and read its generated guide in `~/.config/herdr-app/AGENTS.md`. Obtain the matching [base layout](NOTICE.md) outside this checkout.

```sh
base=$(mktemp -d)
git clone https://github.com/taufique74/herdr-mars-corp.git "$base/mars"
git -C "$base/mars" checkout --detach ed6b8e7ba445eb1e53841929cbaadc772a3a95f2
```

Review the base README. On a fresh configuration, copy the base `mods/` and `layouts/` into the corresponding directories, preserving existing files. Merge any desired bindings from `keys.json` manually. Keep the other Mars Corp mods, including filetree and file-icons. This repo includes only the two integration targets and the new panel.

```sh
app="$HOME/.config/herdr-app"
mkdir -p "$app/mods" "$app/layouts"
cp -Rn "$base/mars/mods/." "$app/mods/"
cp -Rn "$base/mars/layouts/." "$app/layouts/"
for mod in "$base/mars/mods/"*; do
  herdr-app check "$app/mods/$(basename "$mod")" || break
done
```

Resolve any failed checks before continuing. Select your layout in Settings → Look.

### Preview and apply

Run these commands from the `session-history` directory of this repo.

```sh
node --test tests/*.test.cjs
node install-sessions.cjs --dry-run
node install-sessions.cjs
node install-sessions.cjs --dry-run
herdr-app status
```

Review the first preview. The installer checks the layout and tabs against the supported base or the integrated version, validates both mods with Herdr, backs up existing files, then installs the panel and local recovery hooks. The second preview should list no files. If a different Mars Corp version or local edit blocks installation, compare those two files with the pinned base. Port the integration changes and update the installer’s compatibility check in a worktree. Preserve local customizations.

Herdr reloads these files live. To show the panel from a terminal while your layout is active, run

```sh
herdr-app do layout.select --stack panel-body --child sessions
herdr-app do layout.show --id panel
```

## Browse a remote

Open a Herdr space on the host first. The machine picker selects an existing space and changes the active context. **Current folder** matches the focused terminal’s exact working directory. If Herdr has no live directory, the filter uses the space’s starting folder. **All** shows indexed sessions on the selected machine, including subfolders and other worktrees. In **Current folder**, search sits inside the folder card. In **All**, it sits above the folder groups and searches across them. Both match titles, previews, directories, IDs, agent names and models. The agent menu, sort order and collapsed folders affect which rows you see.

| Agent | History source | Resume command | Pane recovery |
| --- | --- | --- | --- |
| Claude Code | First and last 64 KiB of each Claude project JSONL | `claude --resume ID` | Yes |
| Codex | Unarchived CLI and VS Code threads in `state_5.sqlite` | `codex --no-daemon resume ID` | Yes |
| Antigravity | Top-level summaries in `~/.gemini/antigravity-cli/conversation_summaries.db` | `agy --conversation ID` | Yes |
| OpenCode on remotes | `opencode session list --format json` per known directory | `opencode --session ID` | Manual selection only |

Browsing requires no permanent remote installation. The desktop passes its scanner to the remote login shell through Herdr. Claude, Codex and Antigravity use Node 18+ there. SQLite reads use the sqlite3 CLI or built-in `node:sqlite` if the executable is absent. The scanner respects `CODEX_HOME` and `CLAUDE_CONFIG_DIR`. No full-text index is built. Titles, paths, previews and IDs return to the desktop over the existing connection. Avoid logging scanner output.

Remote OpenCode can run without Node. The scanner looks on PATH and in `~/.opencode/bin`. It queries the login directory, space folders and live pane directories, deduplicates IDs and reads up to 10,000 top-level sessions per project. OpenCode may start its own background service. Open a space in a missing project and refresh.

## Recover a pane after a reboot

The desktop installer enables local recovery. From this directory, run the recovery-only installer on the current machine or send it to a connected Linux or macOS host. Replace `my-host` with a name shown by Herdr.

```sh
node install-machine.cjs --local
hc machine ls
node install-machine.cjs my-host
```

This sends an installer to the remote Node process over `hc exec`. Start a fresh Herdr terminal and approve hook changes if prompted. Open or resume a conversation once so a hook can record its ID. For Codex, use a CLI that supports `--no-daemon`. Herdr’s agent menu and Session History both pass this flag so the hook runs under the correct terminal ID. When starting Codex from a shell, use `codex --no-daemon` or `codex --no-daemon resume ID`. A shared server may run hooks outside the pane. Already running sessions keep their original launch options.

For automatic recovery, the kept terminal needs a core supporting [OSC 7577](https://control-codes.page/proposals/osc-7577/). Check for a token with `test -n "$OSC7577_TOKEN" && echo ready`. Keep the agent running through the interruption. Its hook identifies the interactive process, reports the PID, working directory and signed resume arguments to Core, and saves the last conversation for that terminal. Normal exit ends native recovery. Older local zsh setups can prefill Claude and Codex commands.

With `~/.local/bin` on PATH, use the short command at the restored shell prompt:

```sh
herdr-resume --show
herdr-resume
```

If the pane has no saved ID, interactive `herdr-resume` lists up to 20 recent Codex, Claude Code and Antigravity conversations from the exact working directory. Choose a number to resume in this pane or press Enter to cancel. The agent hook records the ID when the agent starts. Use **Sessions** for older conversations, other directories and OpenCode. The helper never picks a session by recency. Neither `--show` nor a noninteractive call opens the picker.

Preview the command before resuming. **Restore pane** checks for a saved ID first and directs you to the session list if none is available. Use it only at an empty prompt. The button sends the command and Enter. It cannot detect a partially typed draft. Saved IDs have no timeout and can outlive normal exit. Check the preview if the terminal was reused. Changed terminal IDs, missing folders and deleted conversations can prevent recovery. A reboot ends running jobs and unsaved process state.

### Restore several panes

In Sessions, select a machine and click **Restore saved panes**. Herdr previews the saved agent for each eligible shell on that machine. Review the list, then click **Restore**. Panes that are busy, have no saved conversation, or show a prompt the app cannot verify are left alone. The action also rechecks the terminal and saved conversation before sending each command. The result reports sends and skipped panes. Agent authentication or a deleted conversation can still prevent an agent from starting after a send.

## How to rebuild the sidebar

1. Start with the pinned base. In `layouts/mars-corp.json`, add a block named `sessions` to the `panel-body` stack alongside Files and Changes. Set its content mod to `session-history`.
2. In `mods/tabs-plus/main.js`, include `sessions` in the enabled panel list and add its button. The button selects the child and shows or hides `panel`.
3. Install `mods/session-history/{main.js,mod.json,history.svg,index.cjs,recover.zsh}`. The GPUI view owns search, grouping, filtering and launch. It checks the machine again before `tab.new` and ignores late scan responses. The Node scanner reads agent-specific files. The shell adapter handles remote OpenCode.
4. Keep `recovery.cjs` separate from history discovery. It handles Claude and Codex SessionStart and UserPromptSubmit events plus Antigravity SessionStart and PreInvocation. It validates IDs, excludes subagents, uses Linux procfs or macOS ps for process ownership and launches an allowlisted argument vector. Adding another provider requires its own tests for discovery, ID validation and launch. Implement automatic recovery only with a reliable hook or process association.

## Verification

- Run `node --test tests/*.test.cjs`, `herdr-app check mods/session-history` and `herdr-app check mods/tabs-plus`. Tests use temporary homes and synthetic sessions. CI runs the Node suite on Linux.
- Open the panel and confirm a known test session appears. Change scopes, collapse a group and check that Enter targets the first visible row. Switch machines during a refresh. Confirm the folder, ID and host before opening a disposable conversation.
- With approval, use two kept test panes in the same directory with different sessions. Record their IDs privately. After an authorized reboot, check each resumed ID. Try the manual command in an empty shell if needed. A successful scan or a passing signature test alone cannot verify live recovery.
- For an empty list, clear the search, reset the agent filter, select **All** and refresh. Check `herdr-app status`. Inspect tools with `hc exec --on my-host -- sh -lc 'command -v node; command -v sqlite3; command -v opencode || test -x "$HOME/.opencode/bin/opencode"'`. The login shell can differ from an interactive shell. Check that the selected account owns the history. Herdr limits command output to 8 MiB and the default timeout is 30 seconds.

## Files and rollback

On Herdr + Transfers, the desktop installer updates the session-history mod and a source line in `~/.zshrc`. Each recovery installation writes `~/.local/bin/herdr-resume`, `~/.local/share/herdr-history/{index.cjs,recovery.cjs}` and hook entries in `~/.codex/hooks.json`, `~/.claude/settings.json` and `~/.gemini/config/hooks.json`. The generated commands reference the Node executable used at install time. Review hooks after changing Node installations.

Desktop backups live in `~/.local/state/herdr-history/backup-*`. Remote backups live in `~/.local/share/herdr-history/backup-*`. They preserve home-relative paths for files that already existed. Backups can contain sensitive configuration. Per-terminal records under `~/.local/state/herdr-history/` contain the agent, ID and working directory. Treat them as private.

To roll back, compare the backups from the relevant install with the current files. Restore the original layout and tabs first. Remove the added zsh source line and the commands referencing this helper from the Claude and Codex hooks. Remove the Antigravity `herdr-history` entry. Preserve later edits and unrelated hooks. Remove only files created by this installation once nothing references them. Repeat on any opted-in remote, then open a fresh shell. Leave agent history databases and transcripts intact.

### Linux recovery checks

The scanner and installer look under `~/.nvm/versions/node` when the login shell has no Node on PATH. Reinstall the hooks if you remove the Node version they use. For Linux agents that redirect stdout or restrict access to process links, the hook reads the controlling terminal from `/proc/<pid>/stat` and falls back to the hook's working directory.

After resuming each agent, check its saved command from a separate Mac shell. Substitute the correct machine and terminal ID from `hc ls`.

```sh
hc exec --on my-host 'HC_TERMINAL_ID=t11 ~/.local/bin/herdr-resume --show'
```

A saved command verifies manual recovery. Check that the terminal also has keep enabled with `hc get my-host/t11`. Review new hooks in the agent if requested. Never share the OSC token or the full Core state file.
