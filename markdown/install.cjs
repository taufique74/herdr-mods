const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const home = require("node:os").homedir();
const app = path.join(home, ".config/herdr-app");
const manifest = path.join(home, ".local/state/herdr-markdown/install.json");
const read = (file) =>
  fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
const hash = (body) => createHash("sha256").update(body).digest("hex");

function plan() {
  const previous = JSON.parse(read(manifest) || "{}");
  const next = {};
  const changes = [];
  for (const name of ["save.cjs", "main.js", "link.js", "mod.json"]) {
    const relative = "mods/markdown/" + name;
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
  const options = layout.options;
  delete layout.options;
  layout.link_handlers ??= [];
  if (!layout.link_handlers.includes("markdown")) {
    layout.link_handlers.unshift("markdown");
    if (options) layout.options = options;
    changes.push([file, JSON.stringify(layout, null, 2) + "\n"]);
  }
  if (read(manifest) !== JSON.stringify(next))
    changes.push([manifest, JSON.stringify(next)]);
  return changes;
}
if (require.main === module) {
  const changes = plan();
  if (process.argv.includes("--dry-run"))
    console.log(changes.map(([file]) => file).join("\n"));
  else {
    execFileSync(
      "herdr-app",
      ["check", path.join(__dirname, "mods/markdown")],
      { stdio: "inherit" },
    );
    require("../session-history/install-sessions.cjs").install(changes);
  }
}
module.exports = { plan };
