const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { plan, retirementPlan } = require("../install.cjs");

const app = process.env.HERDR_APP_HOME || path.join(os.homedir(), ".config", "herdr-app");

test("clones installed Herdr layout and mods, converges and protects local edits", { skip: !fs.existsSync(path.join(app, "layouts/main.json")) }, t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-install-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const write = (file, body) => {
    const target = path.join(temp, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, body);
  };
  const shipped = [
    "layouts/main.json", "mods/files/main.js", "mods/files/mod.json",
    "mods/sheet-tabs/main.js", "mods/sheet-tabs/mod.json", "mods/sheet-tabs/sidebar.js",
  ];
  for (const file of shipped) write(file, fs.readFileSync(path.join(app, file)));
  write("layouts/mars-corp.json", '{"link_handlers":["personal-handler"]}');
  write("mods/mars-explorer/main.js", "// old explorer\n");
  const changes = plan(temp);
  for (const [file, body] of changes) write(file, body);
  const layout = JSON.parse(fs.readFileSync(path.join(temp, "layouts/herdr-files.json"), "utf8"));
  const layoutText = JSON.stringify(layout);
  assert.deepEqual(layout.link_handlers, ["markdown", "personal-handler"]);
  for (const mod of ["files-transfer", "transfer-tabs", "ports", "session-history", "auto-name"])
    assert.ok(layoutText.includes('"mod":"' + mod + '"'));
  assert.equal(layout.options.auto_name.default, true);
  assert.deepEqual(plan(temp), []);
  const main = "mods/files-transfer/main.js", manifest = "data/herdr-files-install.json";
  const generated = fs.readFileSync(path.join(temp, main), "utf8");
  assert.match(generated, /Search loaded paths/);
  assert.match(generated, /createItem\(choice/);
  assert.match(generated, /on_drop/);
  const previous = JSON.parse(fs.readFileSync(path.join(temp, manifest)));
  const old = "// managed previous release";
  write(main, old);
  previous[main] = require("node:crypto").createHash("sha256").update(old).digest("hex");
  write(manifest, JSON.stringify(previous));
  const upgrade = plan(temp);
  assert.deepEqual(upgrade.map(([file]) => file), [main, manifest]);
  for (const [file, body] of upgrade) write(file, body);
  assert.equal(fs.readFileSync(path.join(temp, main), "utf8"), generated);
  assert.deepEqual(plan(temp), []);
  const custom = layoutText + "\n";
  write("layouts/herdr-files.json", custom);
  assert.throws(() => plan(temp), /Unexpected local edits in layouts/);
  write("layouts/herdr-files.json", JSON.stringify(layout, null, 2) + "\n");
  assert.deepEqual(retirementPlan(temp), ["layouts/mars-corp.json", "mods/mars-explorer"]);
  write("layouts/other.json", '{"content":{"mod":"mars-explorer"}}');
  assert.throws(() => retirementPlan(temp), /Another layout refers/);
  write("mods/files-transfer/main.js", "// local edits\n");
  assert.throws(() => plan(temp), /Unexpected local edits/);
  for (const file of shipped)
    assert.deepEqual(fs.readFileSync(path.join(temp, file)), fs.readFileSync(path.join(app, file)));
});
