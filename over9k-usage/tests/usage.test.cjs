const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { plan } = require("../install.cjs");
const { addUsage } = require("../layout.cjs");
const { collect } = require("../agy-statusline.cjs");

test("an install keeps the titlebar setting at the root and fills the terminal gap", () => {
  const layout = {
    type: "row", titlebar: "none", traffic_lights: [12, 16],
    children: [{ id: "work", children: [
      { id: "work-body", children: [{ id: "sheet-right-margin", type: "row", size: { px: 8 } }] },
      { id: "work-bottom", type: "row", size: { px: 8 } },
      { id: "auto-name", type: "block", size: { px: 1 }, content: { mod: "auto-name" } },
    ] }],
  };
  const { layout: installed } = addUsage(layout);
  assert.equal(installed.titlebar, "none");
  assert.deepEqual(installed.traffic_lights, [12, 16]);
  assert.equal(installed.children[1].size.px, 20);
  const [work] = installed.children[0].children;
  assert.deepEqual(work.children.map((node) => node.id), ["work-body"]);
  assert.equal(work.children[0].children[0].children[0].id, "auto-name");
  assert.deepEqual(addUsage(installed).layout, installed);
});

test("the installer adopts the old footer id and preserves other keys", (t) => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "over9k-usage-test-"));
  t.after(() => fs.rmSync(profile, { recursive: true, force: true }));
  fs.mkdirSync(path.join(profile, "layouts"));
  fs.writeFileSync(path.join(profile, "layouts/custom.json"), JSON.stringify({
    type: "column", children: [{ type: "row", titlebar: "none", children: [{ id: "work" }] },
      { id: "previous-id", size: { px: 30 }, content: { mod: "over9k-usage" }, hidden: true }],
  }));
  fs.writeFileSync(path.join(profile, "keys.json"), JSON.stringify({
    global: { "cmd-shift-u": "layout.toggle:previous-id", "cmd-l": "layout.toggle:todo" },
  }));
  const changes = plan("custom", profile, "cmd-shift-u");
  for (const [file, body] of changes) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  }
  assert.deepEqual(plan("custom", profile, "cmd-shift-u"), []);
  const keys = JSON.parse(fs.readFileSync(path.join(profile, "keys.json")));
  assert.equal(keys.global["cmd-l"], "layout.toggle:todo");
  assert.equal(keys.global["cmd-shift-u"], "layout.toggle:over9k-usage-footer");
  const layout = JSON.parse(fs.readFileSync(path.join(profile, "layouts/custom.json")));
  assert.equal(layout.titlebar, "none");
  assert.equal(layout.children[1].hidden, true);
  fs.writeFileSync(path.join(profile, "mods/over9k-usage/main.js"), "local edit");
  assert.throws(() => plan("custom", profile, "cmd-shift-u"), /Unexpected local edits/);
});

test("quota updates keep other live buckets and never turn missing quota into zero", () => {
  const old = { at: 100, plan: "pro", quota: {
    "gemini-weekly": { remaining_fraction: 0.2, reset_in_seconds: 300 },
    "3p-weekly": { remaining_fraction: 0.6, reset_in_seconds: 500 },
  } };
  assert.equal(collect({ plan_tier: "pro", quota: {} }, old, 200), null);
  const updated = collect({ plan_tier: "pro", quota: {
    "gemini-weekly": { remaining_fraction: 0.9, reset_in_seconds: 200 },
  } }, old, 200);
  assert.equal(updated.quota["gemini-weekly"].remaining_fraction, 0.2);
  assert.equal(updated.quota["3p-weekly"].reset_in_seconds, 400);
});
