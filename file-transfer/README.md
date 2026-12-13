# Files with uploads and downloads

In **Herdr + Transfers**, open **Files** while working on a remote machine.

- Right-click a file and choose **Download to Mac**. Herdr saves it in `~/Downloads` and reveals it in Finder.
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
