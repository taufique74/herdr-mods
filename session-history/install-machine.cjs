const {execFileSync} = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

function sources() {
  return ["recovery.cjs","mods/session-history/index.cjs"]
    .map(f => fs.readFileSync(path.join(__dirname,f),"utf8"));
}

function installLocal() {
  if (!["linux","darwin"].includes(process.platform)) throw new Error("Use Linux or macOS");
  if (Number(process.versions.node.split(".")[0]) < 18) throw new Error("Node 18+ required");
  console.log(require("./recovery.cjs").install(...sources()));
}

function installMachine(machine, run=execFileSync) {
  if (typeof machine !== "string" || !machine || /^-|[\x00-\x1f\/]/.test(machine))
    throw new Error("Expected a machine name from hc machine ls");
  // Herdr resolves the transport. Only the helper code travels to the host.
  const files = sources();
  const input = files[0] + `
if (!["linux","darwin"].includes(process.platform)) throw new Error("Use Linux or macOS");
if (Number(process.versions.node.split(".")[0]) < 18) throw new Error("Node 18+ required");
console.log(install(...${JSON.stringify(files)}));
`;
  run("hc",["exec","--on",machine,"-i","--","sh","-lc",
    `set -e
if ! command -v node >/dev/null 2>&1; then
  for runtime in "$HOME"/.nvm/versions/node/v*/bin/node; do
    [ -x "$runtime" ] || continue
    "$runtime" -e 'process.exit(parseInt(process.versions.node)<18?1:0)' || continue
    PATH="$(dirname "$runtime"):$PATH"
  done
fi
command -v node || { echo "Node 18+ required" >&2; exit 1; }
node -`],
    {input,stdio:["pipe","inherit","inherit"]});
}

if (require.main===module) {
  if (process.argv.length !== 3) throw new Error("Usage: node install-machine.cjs --local | <Herdr machine name>");
  if (process.argv[2] === "--local") installLocal();
  else installMachine(process.argv[2]);
}
module.exports = {installMachine};
