const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { ID, TABS, LAYOUT, patchFiles, patchTabs, nativeLayout } = require("./native.cjs");

const legacyLayout = "layouts/mars-corp.json";
const legacyMods = [
  "file-icons", "filetree", "mars-chrome", "mars-explorer", "mars-pane", "mars-status",
  "new-menu-plus", "source-control", "t3-inbox", "t3-new-menu", "t3-picker", "tabs-plus",
];
const supportingMods = {
  "auto-name": "../auto-name",
  markdown: "../markdown",
  "session-history": "../session-history",
  ports: "../ports",
};
const read = file => fs.readFileSync(file, "utf8");
const json = value => JSON.stringify(value, null, 2) + "\n";
const hash = body => createHash("sha256").update(body).digest("hex");
const appPath = () => process.env.HERDR_APP_HOME || path.join(os.homedir(), ".config", "herdr-app");

function plan(app) {
  const manifest = "data/" + LAYOUT + "-install.json";
  const existing = file => fs.existsSync(path.join(app, file)) ? read(path.join(app, file)) : null;
  const previous = JSON.parse(existing(manifest) ?? "{}");
  const changes = [];
  const next = {};
  const add = (file, body) => {
    const current = existing(file);
    next[file] = hash(body);
    if (current === body) return;
    if (current !== null && hash(current) !== previous[file])
      throw Error("Unexpected local edits in " + file);
    changes.push([file, body]);
  };

  for (const [mod, base, patch] of [[ID, "files", patchFiles], [TABS, "sheet-tabs", patchTabs]]) {
    const dir = path.join(app, "mods", base);
    add("mods/" + mod + "/main.js", patch(read(path.join(dir, "main.js"))));
    add("mods/" + mod + "/mod.json", json({ ...JSON.parse(read(path.join(dir, "mod.json"))), title: mod === ID ? "Files with transfers" : "Herdr tabs with extra panels" }));
  }
  add("mods/" + TABS + "/sidebar.js", read(path.join(app, "mods/sheet-tabs/sidebar.js")));
  for (const file of ["actions.js", "transfer.js", "LICENSE"])
    add("mods/" + ID + "/" + file, read(path.join(__dirname, file)));

  for (const [mod, feature] of Object.entries(supportingMods)) {
    const source = path.join(__dirname, feature, "mods", mod);
    for (const file of fs.readdirSync(source, { withFileTypes: true })) {
      if (!file.isFile()) continue;
      const relative = "mods/" + mod + "/" + file.name;
      // Existing feature installers own installed copies and their data.
      if (existing(relative) === null) changes.push([relative, read(path.join(source, file.name))]);
    }
  }

  const layoutFile = "layouts/" + LAYOUT + ".json";
  const old = JSON.parse(existing(layoutFile) ?? existing(legacyLayout) ?? "{}");
  add(layoutFile, nativeLayout(existing("layouts/main.json"), old.link_handlers ?? []));
  if (existing(manifest) !== json(next)) changes.push([manifest, json(next)]);
  return changes;
}

function write(app, changes) {
  for (const [relative, body] of changes) {
    const file = path.join(app, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + ".new-" + process.pid;
    fs.writeFileSync(tmp, body, { flag: "wx", mode: 0o600 });
    fs.renameSync(tmp, file);
  }
}

function retirementPlan(app) {
  const otherLayouts = fs.readdirSync(path.join(app, "layouts"))
    .filter(name => name.endsWith(".json") && name !== "mars-corp.json")
    .map(name => read(path.join(app, "layouts", name)));
  for (const mod of legacyMods) {
    if (otherLayouts.some(layout => layout.includes(JSON.stringify(mod))))
      throw Error("Another layout refers to " + mod);
  }
  return [legacyLayout, "layouts/mars-corp.png", "layouts/.state/mars-corp.json", ...legacyMods.map(mod => "mods/" + mod)]
    .filter(relative => fs.existsSync(path.join(app, relative)));
}

function retire(app, files, backup) {
  for (const file of files) {
    const destination = path.join(backup, file);
    fs.mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 });
    fs.renameSync(path.join(app, file), destination);
  }
  const keyFile = path.join(app, "keys.json");
  if (!fs.existsSync(keyFile)) return;
  const keys = JSON.parse(read(keyFile));
  const removed = legacyMods.filter(mod => Object.hasOwn(keys, "mod:" + mod));
  for (const mod of removed) delete keys["mod:" + mod];
  if (removed.length) {
    fs.copyFileSync(keyFile, path.join(backup, "keys.json"));
    write(app, [["keys.json", json(keys)]]);
  }
}

function install(app) {
  const archive = process.argv.includes("--retire-mars");
  const changes = plan(app);
  const retired = archive ? retirementPlan(app) : [];
  if (process.argv.includes("--dry-run")) {
    for (const [file] of changes) console.log("Write " + file);
    for (const file of retired) console.log("Archive " + file);
    return;
  }

  const stage = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-files-check-"));
  const backup = path.join(app, "backups", LAYOUT + "-" + Date.now());
  try {
    write(stage, changes.filter(([file]) => file.startsWith("mods/")));
    for (const mod of [ID, TABS, ...Object.keys(supportingMods)]) {
      const staged = path.join(stage, "mods", mod);
      const active = path.join(app, "mods", mod);
      if (fs.existsSync(staged) && fs.existsSync(active))
        for (const name of fs.readdirSync(active)) {
          const target = path.join(staged, name);
          if (!fs.existsSync(target) && fs.statSync(path.join(active, name)).isFile())
            fs.copyFileSync(path.join(active, name), target);
        }
      execFileSync("herdr-app", ["check", fs.existsSync(staged) ? staged : active], { stdio: "inherit", timeout: 30000 });
    }
    for (const [file] of changes) {
      const source = path.join(app, file);
      if (!fs.existsSync(source)) continue;
      const dest = path.join(backup, file);
      fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
      fs.copyFileSync(source, dest);
    }
    write(app, changes);
    if (archive) {
      execFileSync("herdr-app", ["do", "layout.switch", json({ name: LAYOUT })], { stdio: "inherit" });
      const status = JSON.parse(execFileSync("herdr-app", ["status"], { encoding: "utf8" }));
      if (status.layout !== LAYOUT || status.errors?.length)
        throw Error("New layout has not loaded cleanly. Mars Corp is still installed.");
      if (retired.length) retire(app, retired, backup);
    }
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
    if (fs.existsSync(backup)) console.log("Backup in " + backup);
  }
}

if (require.main === module) install(appPath());
module.exports = { plan, retirementPlan };
