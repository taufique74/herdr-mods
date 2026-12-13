const fs = require("node:fs");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const home = require("node:os").homedir();
const app = path.join(home, ".config/herdr-app");
const mod = "mods/session-history";
const read = f => fs.existsSync(f) ? fs.readFileSync(f,"utf8") : "";
const json = value => JSON.stringify(value,null,2) + "\n";

function plan() {
  const files = new Map();
  const legacy = require("../layout.cjs").activeCustomLayout(app) === "layouts/mars-corp.json";
  for (const f of legacy ? ["layouts/mars-corp.json","mods/tabs-plus/main.js"] : []) {
    const target = path.join(app,f);
    const current = read(target);
    const updated = require("../layout.cjs").preserveHandlers(f,current,read(path.join(__dirname,f)));
    if(current.trim()===require("../ports/panel.cjs").withPorts(f,updated).trim()) continue;
    const old = f.endsWith(".js") ? updated.replace(/^ +\.child\(panelButton\("sessions".*\n/m,"")
      .replace('[...(shared("workspace.panels") ?? ["files", "changes"]), "sessions"]','shared("workspace.panels") ?? ["files", "changes"]')
      : json(removeSession(JSON.parse(updated)));
    if (!current || (current.trim() !== updated.trim() && current.trim() !== old.trim()))
      throw new Error("Unexpected Mars Corp version or local edits in " + target);
    files.set(target,updated);
  }
  for (const f of ["main.js","mod.json","history.svg","index.cjs","recover.zsh"])
    files.set(path.join(app,mod,f),read(path.join(__dirname,mod,f)));
  const {machinePlan} = require("./recovery.cjs");
  for (const [file,body] of machinePlan(read(path.join(__dirname,"recovery.cjs")),
    read(path.join(__dirname,mod,"index.cjs")),home)) files.set(file,body);
  const rc = path.join(home,".zshrc");
  const line = '[[ -r "$HOME/.config/herdr-app/mods/session-history/recover.zsh" ]] && source "$HOME/.config/herdr-app/mods/session-history/recover.zsh"';
  if (!read(rc).includes(line)) files.set(rc,read(rc)+"\n"+line+"\n");
  return [...files].filter(([file,body])=>read(file)!==body);
}

function removeSession(layout) {
  layout.children[1].children[1].children[1].children[0].children.pop();
  return layout;
}

function install(files) {
  const backup = path.join(home,".local/state/herdr-history","backup-"+Date.now());
  for (const [file] of files) {
    if (!fs.existsSync(file)) continue;
    if (!fs.lstatSync(file).isFile()) throw new Error("Expected regular file at "+file);
    const dest = path.join(backup,path.relative(home,file));
    fs.mkdirSync(path.dirname(dest),{recursive:true,mode:0o700});
    fs.copyFileSync(file,dest);
  }
  for (const [file,body] of files.reverse()) {
    fs.mkdirSync(path.dirname(file),{recursive:true});
    const next = file+".new-"+process.pid;
    fs.writeFileSync(next,body,{flag:"wx",mode:file===path.join(home,".local/bin/herdr-resume") ? 0o700 : fs.existsSync(file)?fs.statSync(file).mode & 0o777:0o600});
    fs.renameSync(next,file);
  }
  if (files.length) console.log("Backups in "+backup);
}

if (require.main===module) {
  const files = plan();
  if (process.argv.includes("--dry-run")) console.log(files.map(([file])=>file).join("\n"));
  else {
    const legacy = require("../layout.cjs").activeCustomLayout(app) === "layouts/mars-corp.json";
    for (const dir of legacy ? [mod,"mods/tabs-plus"] : [mod]) execFileSync("herdr-app",["check",path.join(__dirname,dir)],{stdio:"inherit",timeout:30000});
    install(files);
    console.log("Open your Herdr layout and select Sessions. Start new shells and approve the new SessionStart hook in Codex if prompted.");
  }
}
module.exports = {plan,install};
