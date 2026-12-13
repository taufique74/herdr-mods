# Markdown tabs for Herdr Desktop

⌘-click a path such as `./README.md` in a Herdr terminal. A new tab shows the rendered document in the terminal’s space. Ask agents to print an absolute path or include a slash. Herdr skips bare names like `README.md`. The mod accepts `.md` and `.markdown`, including paths on remote machines.

Choose **Edit** for Markdown source or **Split** to see the preview change as you type. Links with a line number such as `./README.md:5` open in Split with the cursor on that line. **Save** or **⌘S** writes to the machine and path in the toolbar. Save before closing the tab. Closing drops unsaved changes without a prompt.

**Reload** reads the latest version. If you have edits, it takes a second click to discard them. If another writer changed the file, copy your draft before reloading and merge manually. After a dropped connection, check the file before retrying a save.

Click the toolbar path to copy the full path to your Mac clipboard. A checkmark and **Path copied** appear briefly. For remote files, the clipboard contains the path on that machine without the machine name.

## Install on the Mac

Use a personal Mars Corp layout, Herdr Desktop with terminal link handlers (tested on 0.1.21) and Node 22. From the repository root run

```sh
node --test markdown/tests/*.test.cjs
node markdown/install.cjs --dry-run
node markdown/install.cjs
```

The installer copies the mod to `~/.config/herdr-app/mods/markdown`, adds `markdown` to the root `link_handlers` in `layouts/mars-corp.json` and records installed hashes in `~/.local/state/herdr-markdown/install.json`. It preserves other handlers and panels, backs up replacements under `~/.local/state/herdr-history/backup-*` and refuses unexpected mod edits. Herdr can register new handlers on other personal layouts too. Check `herdr-app status` if clicks do nothing.

To uninstall, save and close Markdown tabs, remove the handler from your layouts, then remove the installed mod directory and its hash manifest. Restore an installer backup only if the layout has no newer edits.

## File access

Herdr reads existing UTF-8 files up to 1 MiB. The preview displays embedded HTML as text. Local saves use Herdr’s expected-content check. Remote saves require Node and `hc` on the Mac’s app PATH and Linux with `sh`, GNU coreutils and `flock` on the destination. No remote installation or web server is needed.

The helper briefly stages both versions in a private Mac temporary directory (`herdr-md-*`). It sends the draft over `hc exec -i` and checks the original SHA-256 before replacing the file. The destination must be a writable regular file in a writable directory. The helper refuses remote symlinks, locks the directory against other mod saves and renames a temporary file into place. It preserves permission bits. Replacement can change ownership, ACLs and hard links. Other tools can still race the final check. An interruption can leave temporary files behind.

To verify, print `./README.md` in a local or remote checkout, ⌘-click it and try Split. Use a disposable file to test Save, then edit it externally and check that saving a stale draft fails.
