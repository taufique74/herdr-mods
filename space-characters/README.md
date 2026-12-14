# Animated workspace characters

Replace the colored dots in Herdr Desktop's Spaces list with small bouncing characters. Herdr picks a character and bounce speed from each space's ID, so the mark stays familiar when you rename or reorder the space. The same character appears in the expanded list and the folded rail.

The mod uses Herdr's native animation and runs on the Desktop. Local and remote spaces use the same display logic. A leading emoji in a space name still takes precedence, and nested worktrees keep their branch icons in the expanded list.

## Install

Use Node 22.13 or newer and a personal layout with the shipped `sheet-side` Spaces block. The installer reads the shipped code from the current Herdr installation. It was tested with Herdr Desktop 0.1.21.

```sh
node space-characters/install.cjs herdr-files-skillshare --dry-run
node space-characters/install.cjs herdr-files-skillshare
node --test space-characters/tests/*.test.cjs
```

Pass your personal layout name in place of `herdr-files-skillshare`. The installer clones the shipped sidebar into `~/.config/herdr-app/mods/sheet-side-characters`, checks it with `herdr-app check` and changes the Spaces block in the selected personal layout. The installed mod records file hashes to detect local edits. The shared installer backs up overwritten files under `~/.local/state/herdr-history/backup-*`. If an upgrade changes the shipped sidebar's mark code, the installer stops before writing.

## Appearance and rollback

Choose **Color** or **Letter** under **Settings → Look → Space marks** to disable the animation. To remove the customization, restore the backed-up layout or point its Spaces block back to `sheet-side`, then remove `Animated characters` from the choices and set the default to `color`. The custom mod folder can then be removed.

## Provenance

The installer copies the sidebar from [Herdr Desktop](https://herdr.dev/) at installation time and patches the two workspace-dot render sites. The shipped sidebar is covered by the Apache 2.0 license supplied with the Herdr Desktop application. This repository contains the patch and character selection code.
