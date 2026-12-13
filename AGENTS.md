# Instructions for Herdr agents

Use this repository for all future custom Herdr Desktop mods. The installed files under `~/.config/herdr-app` are deployment targets. Make edits in this repo and install from the worktree. The separate Mars Corp repository supplies the base layout.

## Before editing

1. Read the user's instructions, `~/.config/herdr-app/AGENTS.md`, any adjacent `AGENTS.local.md` and the feature README. Check `herdr-app --version`, `hc --version` and `herdr-app status`. Herdr rewrites its generated guide and type declarations on startup.
2. Start from a clean feature worktree. Replace the example name with a short description. Preserve any local edits you find.

   ```sh
   git fetch origin
   git worktree add -b peyash/herdr-example ../herdr-example origin/main
   cd ../herdr-example
   ```

3. Check the installed `herdr.d.ts` and `gpui-kit.d.ts` for actual API signatures. Inspect the active layout and a similar mod. A mod is a directory containing `mod.json` and a JavaScript entry point. A layout arranges mods. The desktop runs the UI. Herdr Core owns terminals.

## Build a feature

- Use `<feature>/mods/<mod-id>/main.js`, `mod.json`, and any icons. Keep related layout changes, helpers, tests and a README under the same feature directory. Register the feature in the root README.
- Copy a shipped mod under a new name before changing it. Preserve its provenance and license. Use a custom layout. For a new sidebar tab, follow the panel stack and button in [Session History](session-history/README.md#how-to-rebuild-the-sidebar). If two features edit one host file, merge their changes and test installing both in either order. Never replace another mod's controls.
- Use GPUI views for rendering. Node APIs belong in a separate helper. Guard side effects during `checking()`. Run async work via `cx.spawn` and notify after changes. Discard stale results after a space switch.
- Use the selected space's machine for remote operations. Pass data as separate arguments. Check the target again before launching a command. Avoid hardcoded hosts, account names and home directories. Keep hooks optional for browsing.
- Include an installer that previews changes, refuses unexpected local edits, backs up changed files and can run twice. Document all writes, prerequisites, permissions, remote effects, failure modes and rollback. Avoid committing generated SDK files, backups, transcripts, credentials, screenshots of real chats or private machine configuration.

## Verify and hand off

1. Test in a temporary home with synthetic data. Cover upgrades, malformed input, empty results, reconnection, a late response from another machine and failures of optional dependencies where relevant.
2. Run the feature tests, `git diff --check`, and `herdr-app check` on every changed mod. The native checker only exercises the initial render. Verify the installed feature in the actual layout when authorized. Check `herdr-app status` for errors. Keep screenshots private.
3. For Session History run the [verification checklist](session-history/README.md#verification) and record which live paths you exercised. Never reboot a host, launch a user's conversation or install remote hooks as a test without authorization.
4. Use scoped conventional commits such as `feat(sessions): add an agent filter`. Check `git log --stat -1`. Keep the feature README and the root catalog current.

## Ports

Read [the Ports guide](ports/README.md) before changing the Mac service or agent instructions. For a user-facing remote web server, use the Mac CLI or request a tunnel from its remote Herdr terminal. Verify the returned address before sharing it. Use synthetic machines in tests. Preserve the shared Sessions and Ports controls and test both installers. Never enable requests on a new machine without the owner's authorization.
