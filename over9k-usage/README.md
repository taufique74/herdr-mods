# Over9k Usage

A 20 px quota strip for a custom Herdr Desktop layout. Click a provider for its usage bars, reset times, and the age of the latest cached reading when available. Click **Usage** for all providers in one list. Provider details include up to six earlier readings gathered by the existing collector while this layout is open. The history is kept in memory and starts over on reload. Claude’s subscription details link to its Usage settings for model-specific quotas and credits. Hover for a quick summary. Press ⌘⇧U on macOS or Ctrl+Shift+U elsewhere to toggle the strip.

## Install

Open your custom layout in Herdr and run from the repository root. You can also pass the layout's filename without `.json`.

```sh
node over9k-usage/install.cjs --dry-run
node over9k-usage/install.cjs
```

The installer needs Node.js and `herdr-app` on the path. The mod uses `sh` and `jq` to read quota snapshots and Python for optional Claude API cost estimates. The installer copies the mod, edits the selected layout and adds the keyboard shortcut. It keeps the window controls on the layout root. On the Files layout it removes the decorative bottom margin and shifts the background workers into the existing right margin. If a shortcut or mod file contains a conflicting edit, installation stops before writing files.

Install after layout updates that replace or regenerate the layout. To undo, restore the previous layout, keys and mod manifest from the installer's printed backup path. For a fresh install, remove the `mods/over9k-usage` folder after restoring the layout and keys. Existing Claude and Antigravity status-line settings are managed separately.

## Antigravity

On each machine where Antigravity CLI runs, install the quota helper from a checkout:

```sh
install -d ~/.local/bin
install -m 600 over9k-usage/agy-statusline.cjs ~/.local/bin/over9k-agy-statusline.cjs
node ~/.local/bin/over9k-agy-statusline.cjs --install
```

Antigravity calls the helper from its status line. The helper records quota and reset fields in `~/.cache/over9k/usage/antigravity.json` and forwards the original payload to an existing enabled status-line command. The config backup is next to `~/.gemini/antigravity-cli/settings.json`. Restore its prior `statusLine` to disconnect the helper. Existing agent sessions pick up the change when relaunched. With Antigravity CLI 1.5.22 or later, you can seed a reading immediately with `agy usage --json | node ~/.local/bin/over9k-agy-statusline.cjs`.

The footer displays Antigravity quota under **Gemini**, including separate third-party model windows when reported. Over9k reads the saved files on connected hosts and generally shows one Gemini entry.

## Source

The mod is vendored from [Over9k 0.5.0](https://github.com/herunan/herdr-over9k/tree/2fde4a4/over9k-usage) under the [MIT license](LICENSE). Its manifest places the mod through our installer. The footer popover uses the existing collectors. The Codex collector also retains the timestamp of its saved rate-limit event.
