const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const root = path.join(__dirname, "../mods/auto-name");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "auto-name-"));
process.env.HOME = tmp;
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

function load(file, api, expr) {
  const code = fs
    .readFileSync(path.join(root, file), "utf8")
    .replace(/^import [^;]+;/gm, "")
    .replace(/export (default )?/g, "");
  return Function(
    ...Object.keys(api),
    code + "\nreturn " + expr,
  )(...Object.values(api));
}
const names = load("names.js", {}, "{shortName,candidates}");
test("short readable titles, no paths, IDs, status or folder placeholders", () => {
  const { shortName } = names;
  assert.equal(
    shortName("[ . ] Review fixture labels | repo"),
    "Review fixture labels",
  );
  assert.equal(shortName("OC | Fix\nlogin on the website"), "Fix login");
  assert.equal(shortName("✳ Update বাংলা notes"), "Update বাংলা notes");
  for (const s of [
    "Working…",
    "New Session",
    "host@box: ~/repo",
    "/tmp/file",
    "Codex | repo",
    "repo",
    "",
    null,
  ])
    assert.equal(shortName(s, "/home/repo"), "");
});

function fixture() {
  const tab = { id: "box/tab", panes: 1, named: false };
  const a = {
    address: "box/t1",
    tab: tab.id,
    pane: "box/p1",
    app: "codex",
    status: "working",
    title: "Fix audio | repo",
  };
  const term = { address: a.address, turn: 0, foreground: { pid: 42 } };
  const calls = [],
    timers = [];
  const api = {
    ...names,
    View: class {},
    div: () => {},
    agents: () => [a],
    spaces: () => [{ tabs: [tab] }],
    terminals: () => [term],
    layoutOptions: () => ({ auto_name: state.enabled }),
    checking: () => false,
    run: (...args) => calls.push(args),
    appHome: () => "/test",
    readTextFile: async () => "lookup",
    exec: (...args) => state.exec(...args),
  };
  const state = { tab, a, term, calls, enabled: true };
  const view = new (load("main.js", api, "AutoName"))();
  const cx = {
    timer: { after: (ms, fn) => timers.push(fn) },
    spawn: (fn) => {
      state.task = fn(cx);
    },
    notify: () => {},
  };
  view.init();
  return Object.assign(state, {
    render: () => view.render(cx),
    tick: () => {
      timers.shift()?.(cx);
      return state.task;
    },
  });
}

test("first working turn names both targets only once, even with a zero counter", async () => {
  const f = fixture();
  f.render();
  await f.tick();
  assert.deepEqual(f.calls, [
    ["pane.rename", { pane: "box/p1", name: "Fix audio" }],
    ["tab.rename", { id: "box/tab", name: "Fix audio" }],
  ]);
  f.a.title = "Later";
  f.term.turn++;
  f.render();
  await f.tick();
  assert.equal(f.calls.length, 2);
});
test("manual overrides, split tabs, idle shells and disabled setting", async () => {
  for (const change of [
    (f) => (f.tab.named = true),
    (f) => (f.tab.panes = 2),
    (f) => (f.a.pane_name = "mine"),
    (f) => (f.enabled = false),
    (f) => (f.a.app = "bash"),
    (f) => (f.a.status = "idle"),
  ]) {
    const f = fixture();
    f.render();
    change(f);
    await f.tick();
    assert.deepEqual(
      f.calls.map((c) => c[0]),
      f.tab.named || f.tab.panes === 2
        ? ["pane.rename"]
        : f.a.pane_name
          ? ["tab.rename"]
          : [],
    );
  }
});
test("remote late title cannot rename another process or a manually named pane", async () => {
  const f = fixture();
  f.a.app = "antigravity";
  f.exec = async (cmd, args, opts) => {
    assert.equal(opts.on, "box");
    f.term.foreground.pid++;
    return { code: 0, stdout: "Stale" };
  };
  f.render();
  await f.tick();
  assert.deepEqual(f.calls, []);
  f.exec = async () => {
    throw Error("offline");
  };
  f.render();
  await f.tick();
  f.exec = async () => {
    f.a.pane_name = "mine";
    return { code: 0, stdout: "Current conversation" };
  };
  await f.tick();
  assert.deepEqual(f.calls, [
    ["tab.rename", { id: "box/tab", name: "Current conversation" }],
  ]);
});

test("Antigravity uses only a current record or explicit resume ID", () => {
  const { lookup } = require("../mods/auto-name/lookup.cjs");
  const file = path.join(tmp, ".local/state/herdr-history/terminal-t1.json");
  const id = "01234567-1234-1234-1234-123456789abc";
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ agent: "agy", id }));
  const run = (cmd, args) => {
    if (cmd === "ps") return "01:01";
    assert.ok(args.at(-1).includes(id));
    return "My title";
  };
  assert.equal(lookup("t1", "42", "-", tmp, run), "My title");
  fs.utimesSync(file, 1, 1);
  assert.equal(lookup("t1", "42", "-", tmp, run), undefined);
  assert.equal(lookup("t1", "42", id, tmp, run), "My title");
  assert.equal(lookup("t1", "42", "bad", tmp, run), undefined);
});

test("repeat installs preserve panels and Markdown in either order and reject edits", () => {
  const sessions = require("../../session-history/install-sessions.cjs");
  const ports = require("../../ports/install.cjs"),
    md = require("../../markdown/install.cjs"),
    auto = require("../install.cjs");
  const app = path.join(tmp, ".config/herdr-app");
  for (const f of ["layouts/mars-corp.json", "mods/tabs-plus/main.js"]) {
    fs.mkdirSync(path.dirname(path.join(app, f)), { recursive: true });
    fs.copyFileSync(
      path.join(__dirname, "../../session-history", f),
      path.join(app, f),
    );
  }
  for (const m of [sessions, auto, ports, md]) sessions.install(m.plan());
  for (const m of [sessions, ports, md, auto]) assert.deepEqual(m.plan(), []);
  fs.appendFileSync(path.join(app, "mods/auto-name/main.js"), "// modified");
  assert.throws(auto.plan, /local edits/);
});

test("only a unique Antigravity presence lock can replace a missing hook", () => {
  const { lookup } = require("../mods/auto-name/lookup.cjs");
  const id = "01234567-1234-1234-1234-123456789abc";
  const lock = "n" + tmp + "/.gemini/antigravity-cli/presence/" + id + ".lock";
  const run = (cmd, args) =>
    cmd === "lsof" ? lock : args.at(-1).includes(id) ? "Exact" : "Wrong";
  assert.equal(lookup("t2", "42", "-", tmp, run), "Exact");
  assert.equal(
    lookup(
      "t2",
      "42",
      "-",
      tmp,
      () => lock + "\n" + lock.replace(id, id.replace("0", "a")),
    ),
    undefined,
  );
});


test("keeps the Auto Name block when Over9k Usage moves it into the side margin", () => {
  const { addNames, findLayoutNode } = require("../../layout.cjs");
  const { addUsage } = require("../../over9k-usage/layout.cjs");
  const work = { id: "work", type: "column", children: [
    { id: "work-body", children: [{ id: "sheet-right-margin", type: "row", size: { px: 8 } }] },
    { id: "work-bottom", type: "row" },
  ] };
  const layout = { id: "root", type: "row", children: [work] };
  addNames(layout);
  const wrapped = addUsage(layout).layout;
  const before = JSON.stringify(wrapped);
  addNames(wrapped);
  assert.equal(JSON.stringify(wrapped), before);
  assert.equal(findLayoutNode(wrapped, "sheet-right-margin").children[0].id, "auto-name");
});
