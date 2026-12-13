const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { homedir } = require("node:os");
const path = require("node:path");

const [option] = process.argv.slice(2);
if (process.argv.length > 3 || (option !== "--dry-run" && option !== "--apply")) {
  console.error("Usage: node install.cjs --dry-run|--apply");
  process.exit(2);
}

const home = process.env.HERDR_APP_HOME || path.join(homedir(), ".config/herdr-app");
const name = "over9k-todos";
const source = path.join(__dirname, "mods", name);
const mods = path.join(home, "mods");
const destination = path.join(mods, name);
const main = "main.js";
const label = "project-label.js";
const upstreamMain = "34eeef77c8f78cd204c418ff8a086a2bb054b20ec85df2ab5cee18591807a821";
const read = (dir, file) => fs.readFileSync(path.join(dir, file));
const hash = (data) => createHash("sha256").update(data).digest("hex");

if (!fs.statSync(mods).isDirectory()) throw new Error(`Missing Herdr mods directory: ${mods}`);
const existing = fs.lstatSync(destination, { throwIfNoEntry: false });
const changed = [];
if (existing) {
  if (!existing.isDirectory()) throw new Error(`Expected a mod directory at ${destination}`);
  for (const file of fs.readdirSync(source)) {
    const target = path.join(destination, file);
    const info = fs.lstatSync(target, { throwIfNoEntry: false });
    if (file === label && !info) {
      changed.unshift(file);
      continue;
    }
    if (!info?.isFile()) throw new Error(`Unexpected file at ${target}`);
    const installed = read(destination, file);
    if (read(source, file).equals(installed)) continue;
    if (file !== main || hash(installed) !== upstreamMain) {
      throw new Error(`Local edits or a different release at ${target}`);
    }
    changed.push(file);
  }
}

if (existing && !changed.length) {
  console.log(`Already installed: ${destination}`);
} else {
  console.log(`${existing ? "Update " + changed.join(", ") + " in" : "Install at"} ${destination}`);
  if (option === "--apply") {
    const stage = fs.mkdtempSync(path.join(home, ".over9k-stage-"));
    try {
      if (!existing) {
        const stagedMod = path.join(stage, name);
        fs.cpSync(source, stagedMod, { recursive: true });
        fs.renameSync(stagedMod, destination);
      } else {
        const backups = path.join(home, "backups");
        fs.mkdirSync(backups, { recursive: true });
        const backup = fs.mkdtempSync(path.join(backups, "over9k-todos-"));
        fs.cpSync(destination, backup, { recursive: true });
        console.log(`Previous mod saved to ${backup}`);
        for (const file of changed) {
          const stagedFile = path.join(stage, file);
          fs.copyFileSync(path.join(source, file), stagedFile);
          fs.renameSync(stagedFile, path.join(destination, file));
        }
      }
    } finally {
      fs.rmSync(stage, { recursive: true });
    }
  }
}
