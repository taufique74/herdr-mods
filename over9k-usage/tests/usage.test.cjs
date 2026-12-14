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

test("footer opens a cached popover without resizing or starting another collector", () => {
  const source = fs.readFileSync(path.join(__dirname, "../mods/over9k-usage/main.js"), "utf8")
    .replace(/^import .*$/gm, "")
    .replace("export default class Usage", "return class Usage");
  let config = {}, opened, closed;
  const clicks = new Map();
  const text = [];
  const element = () => {
    let id;
    const row = new Proxy({}, { get: (_, method) => (...args) => {
      if (method === "id") id = args[0];
      if (method === "child" && typeof args[0] === "string") text.push(args[0]);
      if (method === "on_click") clicks.set(id, args[0]);
      if (method === "when" && args[0]) args[1](row);
      return row;
    } });
    return row;
  };
  const names = [
    "View", "div", "v_flex", "h_flex", "theme", "props", "openOverlay", "closeOverlay",
    "checking", "layout", "run", "shared", "exec",
  ];
  const Usage = Function(...names, source)(
    class {}, element, element, element, () => ({}), () => config,
    (spec) => { opened = spec; }, (id) => { closed = id; },
    () => true, () => ({}), () => assert.fail("resized layout"), () => undefined,
    () => assert.fail("queried a provider"),
  );
  const cx = { spawn() { assert.fail("started another collector"); }, notify() {} };
  const view = new Usage();
  view.init({}, cx);
  view.claudeChecked = true;
  const now = Date.now() / 1000;
  view.all = [{ key: "codex", name: "Codex", plan: "Pro", at: now,
    limits: [{ label: "7d", used: 42, resetsAt: now + 86400, left: 86400 }] }];
  view.render(cx);
  clicks.get("strip-codex")();
  assert.equal(opened.kind, "popup");
  assert.equal(opened.props.usageDetails.limits[0].used, 42);
  config = { ...opened.props, overlay: "usage-overlay" };
  const popup = new Usage();
  popup.init({}, cx);
  popup.render(cx);
  assert.ok(text.includes("Codex usage"));
  assert.ok(text.includes("Pro · Last reading just now"));
  assert.ok(text.includes("42% used"));
  assert.ok(text.some((line) => line.startsWith("Resets in ")));
  clicks.get("usage-details-close")();
  assert.equal(closed, "usage-overlay");

  const codex = view.all[0];
  const claude = { key: "claude", name: "Claude", plan: "Team", at: now, limits: [
    { label: "5h", used: 23, left: 600, resetsAt: now + 600 },
  ] };
  view.all = [claude, codex];
  view.pick();
  for (let offset = 600; offset >= 0; offset -= 60)
    view.trackReadings([{ ...claude, at: now - offset }, codex]);
  view.trackReadings([claude, codex]);
  assert.equal(view.history.get("claude").length, 7);
  assert.equal(view.history.get("codex").length, 1);
  config = {};
  view.render(cx);
  clicks.get("usage-overview")();
  config = { ...opened.props, overlay: "overview-overlay" };
  const overview = new Usage();
  overview.init({}, cx);
  overview.render(cx);
  assert.ok(text.includes("Agent usage"));
  assert.ok(text.includes("5h 23%"));
  assert.ok(text.includes("7d 42%"));
  clicks.get("usage-provider-claude")({}, cx);
  text.length = 0;
  overview.render(cx);
  assert.ok(text.includes("Earlier readings"));
  assert.equal(config.usageOverview[0].recent.length, 6);
  let url;
  clicks.get("claude-usage-settings")({}, { open_url: (value) => { url = value; } });
  assert.equal(url, "https://claude.ai/settings/usage");
  clicks.get("usage-details-back")({}, cx);
  assert.equal(overview.overviewSelection, null);
});
