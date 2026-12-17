# Over9k Usage

A 20 px quota strip for a custom Herdr Desktop layout. Click a provider for its usage bars, reset times, and the age of the latest cached reading when available. Click **Usage** for all providers in one list. Provider details include up to six earlier readings gathered by the existing collector while this layout is open. The history is kept in memory and starts over on reload. Claude’s subscription details link to its Usage settings for model-specific quotas and credits. Hover for a quick summary. Press ⌘⇧U on macOS or Ctrl+Shift+U elsewhere to toggle the strip.

## Cache for the focused conversation

The right side of the footer follows the focused pane. **Hit** is the share of the last recorded request’s input tokens read from cache. Hover for exact counts. A tilde marks an estimated countdown. **Timer ended** means the estimate ran out. A later request can still reuse tokens. An em dash means the reader could not identify one conversation or find a usable measurement.

| Agent | What the footer shows | How it finds the conversation |
| --- | --- | --- |
| Codex | A 30-minute estimate after a cache read or write, plus context used | The open session file or an exact, unique conversation name and directory in the Codex index. A generic terminal title can use a current recovery record. |
| Claude Code | A 5-minute estimate, or 1 hour when the usage record shows only 1-hour writes. Mixed writes use 5 minutes. | The foreground process’s session file or a current recovery record |
| Antigravity (Agy) | Hit rate and time since the last measurement. The transcript supplies no expiry time. | The foreground process’s conversation lock or a current recovery record |

Claude and Agy also show the last input size. Codex includes cached reads in its input total. Claude and Agy report them separately, so the reader adds reads and cache writes to fresh input for those two agents. The duration estimates use the [OpenAI prompt cache guide](https://developers.openai.com/api/docs/guides/prompt-caching) and [Claude cache tiers](https://platform.claude.com/docs/en/build-with-claude/prompt-caching). The CLI does not give the reader a server expiry timestamp.

Switching panes clears the prior reading and starts a fresh lookup. The visible footer refreshes roughly every 5 seconds during work and every 15 seconds while idle. If an in-place chat switch leaves the title and process unchanged, the next refresh picks it up. Countdown math uses the original event time, so switching away or reopening Herdr cannot extend the cache window.

The desktop runs `chat-cache.cjs` on the selected machine through Herdr. It needs Node 18+, `hc`, and access to that user's agent files. Process checks use macOS `lsof` or Linux procfs. Codex index lookups need built-in Node SQLite or the sqlite3 CLI. For reliable Codex tracking, launch with `--no-daemon`. The reader examines up to the last 8 MiB of the selected transcript. Only numeric usage and timing fields return to the desktop. It installs nothing on remote hosts, saves no chat data and makes no model requests. No new hooks are needed.

## Install

Open your custom layout in Herdr and run from the repository root. You can also pass the layout's filename without `.json`.

```sh
node over9k-usage/install.cjs --dry-run
node over9k-usage/install.cjs
```

The installer needs Node.js and `herdr-app` on the path. The mod uses `sh` and `jq` to read quota snapshots and Python for optional Claude API cost estimates. The installer copies the mod, edits the selected layout and adds the keyboard shortcut. It keeps the window controls on the layout root. On the Files layout it removes the decorative bottom margin and shifts the background workers into the existing right margin. If a shortcut or mod file contains a conflicting edit, installation stops before writing files.

Install after layout updates that replace or regenerate the layout. To undo, restore the previous layout, keys and mod manifest from the installer's printed backup path. For a fresh install, remove the `mods/over9k-usage` folder after restoring the layout and keys. For a cache-only upgrade, restore the backed-up `main.js` and remove `chat-cache.cjs` if the upgrade added it. Existing Claude and Antigravity status-line settings are managed separately.

## Antigravity

On each machine where Antigravity CLI runs, install the quota helper from a checkout:

```sh
install -d ~/.local/bin
install -m 600 over9k-usage/agy-statusline.cjs ~/.local/bin/over9k-agy-statusline.cjs
node ~/.local/bin/over9k-agy-statusline.cjs --install
```

Antigravity calls the helper from its status line. The helper records quota and reset fields in `~/.cache/over9k/usage/antigravity.json` and forwards the original payload to an existing enabled status-line command. The config backup is next to `~/.gemini/antigravity-cli/settings.json`. Restore its prior `statusLine` to disconnect the helper. Existing agent sessions pick up the change when relaunched. With Antigravity CLI 1.5.22 or later, you can seed a reading immediately with `agy usage --json | node ~/.local/bin/over9k-agy-statusline.cjs`.

The footer displays Antigravity quota under **Gemini**, including separate third-party model windows when reported. Over9k reads the saved files on connected hosts and generally shows one Gemini entry.

## Verify

Run `node --test over9k-usage/tests/*.test.cjs`, `herdr-app check ~/.config/herdr-app/mods/over9k-usage` and `herdr-app status`. Compare the footer on two existing agent tabs, then a plain shell. The plain shell should show only account quotas. A missing host should leave no stale numbers. Run the installer again with `--dry-run` to check for unexpected changes.

## Source

The mod is vendored from [Over9k 0.5.0](https://github.com/herunan/herdr-over9k/tree/2fde4a4/over9k-usage) under the [MIT license](LICENSE). Its manifest places the mod through our installer. The footer popover uses the existing collectors. The Codex collector also retains the timestamp of its saved rate-limit event.
