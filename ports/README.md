# Ports

Open **Ports** beside **Sessions** in Herdr Desktop. Pick the machine running your web app, enter its port and click **Forward**. Leave the Mac port blank to use the same number. Enter a short service label such as **Eval dashboard** to identify the forward in the list. Use **Add label** or **Rename** on an existing card. Save an empty label to clear it. If two machines serve on 8080, use 18080 on the Mac for the second one. **Open**, **Copy URL** and **Stop** work across all machines. Stopping a tunnel leaves the remote app running.

The machine picker also controls whose TCP listeners you see. Select **This Mac** for listeners visible to your macOS account or a connected machine such as **dlbox** for its listeners. The list refreshes every five seconds and shows the address, process name and PID when the machine reports them. Herdr runs `ss` or `lsof` on the selected remote machine through Herdr Core. This needs no extra daemon or elevated privileges.

Use **Open HTTP** or **Copy URL** for a local web server. For a remote listener, **Use port** fills in the **Remote port** field. Click **Forward** to create a tunnel. SSH forwards managed by this panel appear under **Active forwards**, which always lists forwards from all machines. The listener list reflects current activity, so a preview disappears after its server stops.

Click either section header to collapse or expand its list. Herdr remembers each setting. Each section shows a search field when it has four or more entries. Search forwards by label, machine, address or port, and listeners by port, address, process name or PID.

## Install on a Mac

If Ports is already installed and available in your layout, run `node ports/install.cjs --dry-run` and then `node ports/install.cjs` from the repository root to update it. When an update changes the forwarding service or its launch configuration, the installer restarts it and closes active tunnels. Reopen them from the panel.

You need access to this repository, a logged-in macOS desktop, Node 22.13+, OpenSSH and Herdr. Tested with Desktop 0.1.21 and Core 0.1.23. Use the default configuration path. Set up each machine in Herdr with an SSH target that works without prompts. The service uses your Mac SSH configuration and known hosts. Custom command transports and interactive logins are unsupported.

1. Clone with `gh repo clone taufique74/herdr-mods`. Install [Herdr + Transfers](../file-transfer/README.md). Ports is already in that layout. Use the steps below to set up the Mac service.
2. From the repository root, check the machine names and preview the install.

   ```sh
   hc machine ls
   node --test ports/tests/*.test.cjs
   node ports/install.cjs --dry-run
   node ports/install.cjs
   node ports/install.cjs --dry-run
   herdr-app check ~/.config/herdr-app/mods/tabs-plus
   herdr-app status
   ```

3. Put `~/.local/bin` on PATH. Open **Ports** or run `~/.local/bin/herdr-ports list --json`. Allow a moment for the login service to start. The second dry run should be empty.

The installer checks for local edits, backs up changed files under `~/.local/state/herdr-history/backup-*`. It installs `~/.config/herdr-app/mods/ports`, `~/.local/bin/herdr-ports` and `~/Library/LaunchAgents/local.herdr.ports.plist`. The service stores its socket, permissions, instruction queue and installation hashes under `~/.local/state/herdr-ports`. Reinstalling a changed service closes existing tunnels.

## Mac CLI

Replace `workbox` with the name from `hc machine ls`. Run one start example at a time.

```sh
herdr-ports start workbox 8080
herdr-ports start workbox 8080 18080 --description "Eval dashboard"
herdr-ports describe 18080 "Nightly eval dashboard"
herdr-ports list
herdr-ports list --json
curl -I http://127.0.0.1:18080/
herdr-ports stop 18080
```

The last number on start is the optional Mac port. Describe and stop take the Mac port. Labels are optional, can be up to 60 characters, and last as long as the tunnel. Use `describe LOCAL ""` to clear a label. Repeating an identical request returns the same URL. The list covers tunnels this service owns. SSH exits on bind failure. Closing the window leaves the service running. After SSH disconnects or the Mac restarts, start the tunnel again.

## Let agents forward web servers

For each trusted machine, run these on the Mac. Review [instruct.sh](mods/ports/instruct.sh) first.

```sh
herdr-ports allow workbox
herdr-ports instruct workbox
sh ports/mods/ports/instruct.sh mac
```

**Agent requests** in the panel toggles the same permission as `allow` and `deny`. It applies to any Herdr terminal on the approved machine. The machine can request up to ten simultaneous forwards to its own localhost and stop its own agent forwards. Any local process on the Mac can connect to those ports. Use trusted machines only. Permissions follow the machine ID and SSH target. Enroll new machines separately.

The second command appends instructions on that host through `hc exec`. Offline delivery retries once a minute while the Mac service runs. The third command installs Mac guidance once. Both check existing agent directories for Codex, Claude, Gemini/Antigravity and OpenCode. They preserve existing text and back it up under `~/.local/state/herdr-ports/instructions-*` on the affected machine. A shared Claude guide can supply OpenCode's fallback. Check the guide your agent loads if you customize instruction paths. Restart existing agent sessions to load changes. Agents should forward user-facing HTTP apps they launch and return a Mac link. A server started outside an agent needs a manual request.

### From a remote Herdr terminal

No extra remote daemon is required. Use **Copy remote agent command** or run the following with the remote server port. The example maps remote 8080 to Mac 18080. Use `forward=8080` for the same port.

```sh
~/.local/bin/hc label "$HC_TERMINAL_ID" ports=request forward=8080:18080 'port-description=Eval dashboard' port-result=
```

The `port-description` label is optional. Use a few words that identify the app. The Mac checks for requests every three seconds. Keep the terminal alive and wait for the reply before sending another request from that terminal. Read the result using jq or inspect the labels in the JSON.

```sh
~/.local/bin/hc get "$HC_TERMINAL_ID" --json | jq -r '.labels["port-result"]'
```

A URL means the tunnel is listening. Verify the web app separately. Use HTTPS or add a path as needed. To close this agent tunnel from the same machine, run

```sh
~/.local/bin/hc label "$HC_TERMINAL_ID" ports=request forward=stop:18080 port-result=
```

## Troubleshooting and removal

- **No result**. Check `HC_TERMINAL_ID`, the machine permission and the Mac login service with `launchctl print gui/$(id -u)/local.herdr.ports`. A request on a disabled machine can remain on the terminal. Clear it with `hc label "$HC_TERMINAL_ID" ports= forward= port-description=` before re-enabling if stale.
- **Failed or port-in-use**. Run the same start on the Mac to see SSH errors. Check noninteractive authentication to the exact SSH target. Choose an unused Mac port from 1024 through 65535. Confirm the app answers on remote localhost.
- **Remove**. Run `herdr-ports deny workbox` per host to cancel pending delivery and disable new requests. Remove the marked `herdr-ports-v1` sections from the affected instruction files. Run `launchctl bootout gui/$(id -u)/local.herdr.ports` to stop the service and its tunnels. Restore the original layout and tabs-plus files from the first backup, preserving later edits. Remove the installed Ports mod directory, CLI and plist listed above. Keep backups until you have verified Sessions still works. Remove the Ports state directory if you want to discard permissions and backups.
