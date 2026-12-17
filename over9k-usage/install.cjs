const fs = require("node:fs");
const path = require("node:path");
const { homedir } = require("node:os");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { addUsage, footerId, mod } = require("./layout.cjs");
const { install } = require("../session-history/install-sessions.cjs");

const app = path.resolve(process.env.HERDR_APP_HOME || path.join(homedir(), ".config/herdr-app"));
const source = path.join(__dirname, "mods", mod);
const read = (file) => fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
const json = (value) => JSON.stringify(value, null, 2) + "\n";

function plan(name, appDir = app, shortcut = process.platform === "darwin" ? "cmd-shift-u" : "ctrl-shift-u") {
  if (!/^[\w-]+$/.test(name) || ["main", "terminals", "win98"].includes(name))
    throw Error("Select or clone a custom layout first");
  const layoutFile = path.join(appDir, "layouts", name + ".json");
  const currentLayout = read(layoutFile);
  if (!currentLayout) throw Error("Missing layout " + layoutFile);

  const { layout, oldId } = addUsage(JSON.parse(currentLayout));
  const keysFile = path.join(appDir, "keys.json");
  const keys = JSON.parse(read(keysFile) || "{}");
  keys.global ??= {};
  const action = "layout.toggle:" + footerId;
  const current = keys.global[shortcut];
  if (current && current !== action && !(oldId && current === "layout.toggle:" + oldId))
    throw Error(shortcut + " is already assigned to " + JSON.stringify(current));
  keys.global[shortcut] = action;

  const changes = [[keysFile, json(keys)], [layoutFile, json(layout)]];
  for (const name of ["chat-cache.cjs", "api-cost.py", "claude-statusline.sh", "main.js", "mod.json", "setup.sh"]) {
    const target = path.join(appDir, "mods", mod, name);
    const body = read(path.join(source, name));
    const installed = read(target);
    const upstreamManifest = name === "mod.json" && installed &&
      JSON.stringify(JSON.parse(installed)) === '{"place":"bottom","size":30}';
    const previousFooter = name === "main.js" && installed !== null && [
      "91020dd8514ad7b616f0b02b3ee727a386a86edcaf1be7e19d700d58bd4c357c",
      "be40bb6f8af90286d092e02be5f1a92502b2a7228b34210248858ee08f456b43",
      "4c3a1055011a615d160fa98a9bdf76d476defd64c5090152686d91efb4ae1398",
    ].includes(createHash("sha256").update(installed).digest("hex"));
    if (installed !== null && installed !== body && !upstreamManifest && !previousFooter)
      throw Error("Unexpected local edits in " + target);
    changes.push([target, body]);
  }
  return changes.filter(([file, body]) => read(file) !== body);
}

if (require.main === module) {
  const args = process.argv.slice(2).filter((arg) => arg !== "--dry-run");
  if (args.length > 1) throw Error("Usage: node install.cjs [layout-name] [--dry-run]");
  const name = args[0] || JSON.parse(execFileSync("herdr-app", ["status"], { encoding: "utf8" })).layout;
  const changes = plan(name);
  if (process.argv.includes("--dry-run")) console.log(changes.map(([file]) => file).join("\n") || "Already installed");
  else if (changes.length) {
    execFileSync("herdr-app", ["check", source], { stdio: "inherit", timeout: 30000 });
    if (path.relative(homedir(), app).split(path.sep)[0] === "..")
      throw Error("HERDR_APP_HOME must be inside your home directory for backups");
    install(changes);
  } else console.log("Already installed");
}

module.exports = { plan };
