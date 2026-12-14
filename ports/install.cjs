const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { execFileSync: run } = require("node:child_process");
const { withPorts } = require("./panel.cjs");
const home = os.homedir(),
  app = path.join(home, ".config/herdr-app");
const bin = path.join(home, ".local/bin/herdr-ports");
const label = "local.herdr.ports",
  domain = "gui/" + process.getuid();
const plist = path.join(home, "Library/LaunchAgents", label + ".plist");
const manifest = path.join(home, ".local/state/herdr-ports/install.json");
const read = (file) =>
  fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
const hash = (body) =>
  require("node:crypto").createHash("sha256").update(body).digest("hex");
function plan() {
  const files = new Map();
  const previous = JSON.parse(read(manifest) || "{}"),
    next = {};
  function add(file, body, base) {
    const current = read(file);
    if (current === body) return;
    if (
      fs.existsSync(file) &&
      current.trim() !== base?.trim() &&
      hash(current) !== previous[file]
    )
      throw Error("Unexpected local edits or incompatible version in " + file);
    files.set(file, body);
  }
  const legacy = require("../layout.cjs").activeCustomLayout(app) === "layouts/mars-corp.json";
  const hasLegacy = legacy && fs.existsSync(path.join(app, "layouts/mars-corp.json"));
  if (legacy && !hasLegacy && (!previous[bin] || !previous[path.join(app, "mods/ports/main.js")]))
    throw Error("Install Session History first");
  for (const f of hasLegacy ? ["layouts/mars-corp.json", "mods/tabs-plus/main.js"] : []) {
    const base = read(path.join(__dirname, "../session-history", f));
    const file = path.join(app, f);
    if (!read(file)) throw Error("Install Session History first");
    const template = require("../layout.cjs").preserveHandlers(f,read(file),base);
    add(file, withPorts(f, template), template);
  }
  for (const f of ["main.js", "mod.json", "instruct.sh"])
    add(
      path.join(app, "mods/ports", f),
      read(path.join(__dirname, "mods/ports", f)),
    );
  add(
    bin,
    read(path.join(__dirname, "herdr-ports")).replace(
      "#!/usr/bin/env node",
      "#!" +
        (fs.existsSync("/opt/homebrew/bin/node")
          ? "/opt/homebrew/bin/node"
          : process.execPath),
    ),
  );
  const esc = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
  add(
    plist,
    `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>${esc(bin)}</string><string>--serve</string></array>
<key>EnvironmentVariables</key><dict>
<key>HERDR_PORTS_SERVICE</key><string>1</string>
<key>PATH</key><string>/usr/bin:/bin:${esc(home)}/.local/bin:/opt/homebrew/bin:/usr/local/bin</string>
</dict>
<key>KeepAlive</key><true/>
</dict></plist>
`,
  );
  for (const f of [
    bin,
    plist,
    ...["main.js", "mod.json", "instruct.sh"].map((x) =>
      path.join(app, "mods/ports", x),
    ),
  ])
    next[f] = hash(files.get(f) ?? read(f));
  const body = JSON.stringify(next);
  if (body !== read(manifest)) files.set(manifest, body);
  return [...files];
}
if (require.main === module) {
  const files = plan();
  if (process.argv.includes("--dry-run"))
    console.log(files.map(([f]) => f).join("\n"));
  else {
    if (process.platform !== "darwin") throw Error("Requires macOS");
    run("herdr-app", ["check", path.join(__dirname, "mods/ports")], {
      stdio: "inherit",
    });
    require("../session-history/install-sessions.cjs").install(files);
    fs.chmodSync(bin, 0o700);
    const loaded =
      require("node:child_process").spawnSync("launchctl", [
        "print",
        domain + "/" + label,
      ]).status === 0;
    const restart = files.some(([f]) => f === bin || f === plist);
    if (loaded && restart) run("launchctl", ["bootout", domain + "/" + label]);
    if (!loaded || restart) run("launchctl", ["bootstrap", domain, plist]);
  }
}
module.exports = { plan };
