const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const home = require("node:os").homedir();
const app = path.join(home, ".config/herdr-app");
const manifest = path.join(home, ".local/state/herdr-auto-name/install.json");
const read = (file) =>
  fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
const hash = (body) => createHash("sha256").update(body).digest("hex");

function plan() {
  const previous = JSON.parse(read(manifest) || "{}");
  const next = {};
  const changes = [];
  for (const name of ["lookup.cjs", "names.js", "main.js", "mod.json"]) {
    const relative = "mods/auto-name/" + name;
    const file = path.join(app, relative);
    const body = fs.readFileSync(path.join(__dirname, relative), "utf8");
    next[name] = hash(body);
    const current = read(file);
    if (current === body) continue;
    if (current !== null && hash(current) !== previous[name])
      throw Error("Unexpected local edits in " + file);
    changes.push([file, body]);
  }
  const file = path.join(app, require("../layout.cjs").activeCustomLayout(app));
  if (!read(file)) throw Error("Missing Mars Corp layout");
  const layout = JSON.parse(read(file));
  require("../layout.cjs").addNames(layout);
  const updated = JSON.stringify(layout, null, 2) + "\n";
  if (updated !== read(file)) changes.push([file, updated]);
  if (read(manifest) !== JSON.stringify(next))
    changes.push([manifest, JSON.stringify(next)]);
  // The shared installer writes in reverse order. Activate only after files exist.
  return changes.reverse();
}
if (require.main === module) {
  const changes = plan();
  if (process.argv.includes("--dry-run"))
    console.log(changes.map(([file]) => file).join("\n"));
  else {
    execFileSync(
      "herdr-app",
      ["check", path.join(__dirname, "mods/auto-name")],
      { stdio: "inherit" },
    );
    require("../session-history/install-sessions.cjs").install(changes);
  }
}
module.exports = { plan };
