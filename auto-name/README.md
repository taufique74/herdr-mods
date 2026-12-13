# Auto Name

Send a message in a Herdr agent pane. When a useful title arrives, the mod uses up to four words and 32 characters for the pane and its single-pane tab. A split tab keeps its shared name. Each pane gets its own title.

The mod also picks up running agents when you install it or reconnect. It leaves existing names alone, including names it assigned earlier. Double-click a tab to rename it. If you reuse a named pane for a different conversation, its old label stays until you rename or clear it. Herdr saves the names in the machine's layout. The original conversation title and session ID stay unchanged.

## Install

Use the [Session History setup](../session-history/README.md) for Mars Corp. On the desktop, run these commands from the repository root.

```sh
node --test auto-name/tests/*.test.cjs
node auto-name/install.cjs --dry-run
node auto-name/install.cjs
```

The installer checks the mod with Herdr Desktop, copies it to `~/.config/herdr-app/mods/auto-name`, adds a one-pixel block under the Mars Corp status bar and registers a switch under **Settings → Look → Mars Corp**. It records hashes in `~/.local/state/herdr-auto-name/install.json` and backs up replaced files under `~/.local/state/herdr-history/backup-*`. A repeat dry run should print no paths. Tested with Herdr Desktop 0.1.21 and Core 0.1.23 on macOS.

## Title sources

- Codex, Claude Code and OpenCode publish terminal titles. The mod removes common status marks and folder suffixes. Generic titles, paths and missing titles leave the label alone. Agents with terminal titles disabled may never supply a name.
- Antigravity uses the conversation ID from its running process's presence lock, an explicit `--conversation` argument or a recent [recovery record](../session-history/README.md). The helper queries the matching top-level conversation in `~/.gemini/antigravity-cli/conversation_summaries.db`. It skips ambiguous locks and retries slow lookups three times, then waits for a new turn or reconnect.
- On remote Antigravity machines, Herdr runs the bundled helper through its existing connection. It requires Node and either sqlite3 or Node with built-in SQLite. It uses lsof when available and ps for recovery record age checks. On systems where read-only SQLite cannot open the database, it can make a temporary private copy if no transaction is pending. The helper deletes the copy after reading. No remote installation or additional model call is required.

Titles can reveal the subject of a conversation to other clients sharing the layout. Disable **Auto-name agent tabs and panes** in Look to stop new renames. Existing labels remain. To uninstall, remove the `auto-name` block and `options.auto_name` from `layouts/mars-corp.json` under the app config, then remove the mod directory and its install manifest. Keep other options and link handlers.

## Verify

Start a new unnamed tab, send a short task, and check both the tab and pane after the title appears. Rename the tab manually and send a follow-up. The manual name should stay. Check a split tab and a remote agent, then run `herdr-app status` and inspect `errors`.
