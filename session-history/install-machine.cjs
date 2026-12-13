const {execFileSync} = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

function installMachine(machine, run=execFileSync) {
  if (typeof machine !== "string" || !machine || /^-|[\x00-\x1f\/]/.test(machine))
    throw new Error("Expected a machine name from hc machine ls");
  // Herdr resolves the transport. Only the helper code travels to the host.
  const files = ["recovery.cjs","mods/session-history/index.cjs"].map(f=>fs.readFileSync(path.join(__dirname,f),"utf8"));
  const input = files[0] + `
if (!["linux","darwin"].includes(process.platform)) throw new Error("Use Linux or macOS");
if (Number(process.versions.node.split(".")[0]) < 18) throw new Error("Node 18+ required");
console.log(install(...${JSON.stringify(files)}));
`;
  run("hc",["exec","--on",machine,"-i","--","sh","-lc",
    'set -e; command -v node; command -v sqlite3 || echo "Install sqlite3 for Codex and Antigravity history"; node -'],
    {input,stdio:["pipe","inherit","inherit"]});
}

if (require.main===module) {
  if (process.argv.length !== 3) throw new Error("Usage: node install-machine.cjs <Herdr machine name>");
  installMachine(process.argv[2]);
}
module.exports = {installMachine};
