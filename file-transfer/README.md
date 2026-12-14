# Files with search, creation and transfers

In **Herdr + Transfers**, type part of a name or relative path in **Search loaded paths**. Search ignores case and shows the first 150 matches from the current tree. Expand folders to load more paths. Clearing the search restores the tree. The native limits of 500 entries per folder and 5,000 total still apply. Typing only filters memory. Herdr's existing watcher and refresh timer continue independently.

Choose **+** for the displayed root or right-click a folder, then choose **New File** or **New Folder**. Enter one name and press Enter or **Create**. The form shows the destination and closes on a focus or root switch. A command already sent can finish there. After a disconnect, check that folder before retrying. The current filter may hide a new item.

Creation uses Herdr's selected machine and requires write access to the parent. Existing entries, including symlinks, block creation. On POSIX systems, folders use `mkdir`. Files use `mktemp -d` and a hard link from a private staging folder in the parent. The filesystem must support hard links. An interruption can leave a `.herdr-new.*` folder. Check its contents and remove it once creation has stopped. Native Windows uses PowerShell with .NET CreateNew and Scripting.FileSystemObject. To undo a creation, remove the new empty item after verifying it is still unused.

## File actions

Right-click a file to open its Herdr preview or copy its path. **Delete…** shows the exact file and machine before permanently deleting it. The action deletes a single file. After confirming, a command already sent can finish on its original machine even if you switch spaces.

## Transfers

In **Herdr + Transfers**, open **Files** while working on a remote machine.

- Right-click a remote file and choose **Download to Mac**, or choose **Copy to Downloads** for a local file. Herdr saves a copy in `~/Downloads` and reveals it in Finder.
- Right-click a folder or the Files header and choose **Upload here…**. You can select several files.
- Drop Finder files on a folder row to upload there. Drop them elsewhere on the tree or header to upload to the browser’s root.

Transfers show progress in Files and report the result in a toast. The destination stays fixed while a transfer is running, even if you switch spaces or hide Files. An existing filename gets a numbered suffix. Uploading and downloading folders are outside the scope of this mod.

## Install on the Mac

Run these commands from the repository root with Herdr Desktop 0.1.21 and `hc` installed. The remote host needs a POSIX shell, gzip, base64 and standard file utilities. Transfers use the connected Herdr machine and the existing `hc` login.

```sh
node file-transfer/install.cjs --dry-run
node file-transfer/install.cjs
herdr-app do layout.switch '{"name":"herdr-files"}'
```

The installer uses the Files and tabs code from your installed Herdr build. It adds the layout and mods under `~/.config/herdr-app`, records installed content hashes, and rejects unexpected edits to those files. The layout includes Sessions, Ports, Auto Name and Markdown links. Existing hooks and the Ports service keep their configuration. On a fresh Mac, use the individual feature installers if you also need shell recovery hooks or the Ports service.

After verifying the new layout, archive the Mars Corp layout, its mods and its dedicated key bindings.

```sh
node file-transfer/install.cjs --retire-mars --dry-run
node file-transfer/install.cjs --retire-mars
```

The installer prints the backup path under `~/.config/herdr-app/backups`. To restore Mars Corp, copy the archived `layouts/` and `mods/` entries back into the app config, restore `keys.json` if it was archived, and select Mars Corp in Settings → Look. Review any key edits made since the backup before restoring the old file.

Completed files appear only after the full byte count is written. Keep the layout open until a transfer finishes. Quitting or switching layouts during transfer can leave a hidden `.herdr-transfer.*` directory in the destination. It can be removed after the transfer has stopped.

## Tests

```sh
node --test file-transfer/tests/*.test.cjs
HERDR_TRANSFER_TEST_MACHINE=dlbox node --test file-transfer/tests/transfer.test.cjs
```

The second command runs a binary round trip and empty-file tests using an isolated temporary directory on dlbox. It removes the fixtures when done.

The Files and tabs extensions apply to the Apache-2.0 modules shipped with Herdr. The transfer implementation is adapted from the MIT-licensed Mars Corp file-transfer branch at `282600a`.
