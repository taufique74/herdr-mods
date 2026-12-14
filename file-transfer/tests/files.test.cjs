const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { test } = require("node:test");
const { patchFiles } = require("../native.cjs");

const actions = fs.readFileSync(path.join(__dirname, "../actions.js"), "utf8")
  .replace(/^import .*;\n/gm, "").replaceAll("export ", "");
const load = new Function("exec", "globalThis", actions + "\nreturn createItem;");

test("exclusive creation preserves existing files, directories and symlinks", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "herdr create "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const run = load((command, args, options) => {
    assert.equal(options.on, "fixture");
    const { status, stderr } = spawnSync(command, args, { encoding: "utf8" });
    return { code: status, stderr };
  }, {});
  const create = (name, kind = "File") => run({ kind, path: root, on: "fixture" }, name, false, () => true);
  const name = "- ' 🐈 $(touch injected) ";
  await create(name);
  assert.equal(fs.statSync(path.join(root, name)).size, 0);
  fs.writeFileSync(path.join(root, name), "original");
  await create("folder", "Folder");
  fs.symlinkSync("missing", path.join(root, "dangling"));
  fs.symlinkSync("folder", path.join(root, "link"));
  for (const item of [name, "folder", "link", "dangling", ".", "..", "", "x/y", "x\0y", "x\ny"])
    for (const kind of ["File", "Folder"]) await assert.rejects(create(item, kind));
  assert.equal(fs.readFileSync(path.join(root, name), "utf8"), "original");
  assert.equal(fs.readlinkSync(path.join(root, "dangling")), "missing");
  assert.equal(fs.readlinkSync(path.join(root, "link")), "folder");
  assert.deepEqual(fs.readdirSync(path.join(root, "folder")), []);
  assert.deepEqual(fs.readdirSync(root).sort(), [name, "folder", "link", "dangling"].sort());
});

test("Windows fallback checks focus again and keeps user text out of commands", async () => {
  let current = true, calls = [];
  const request = { kind: "File", path: "C:/fixture", on: "fixture" };
  const run = load((cmd, args, opts) => {
    calls.push(cmd);
    if (cmd === "sh") {
      current = false;
      throw Error("cannot start sh: program not found");
    }
    assert.deepEqual(opts, { on: request.on, cwd: request.path });
    assert.match(args.at(-1), /^'[0-9a-f]+'$/);
    return { code: 0 };
  }, {});
  await run(request, "a", false, () => current);
  assert.deepEqual(calls, ["sh"]);
  await run(request, "a '🐈", false, () => true);
  assert.deepEqual(calls, ["sh", "sh", "powershell"]);
  await assert.rejects(run(request, "a\\b", true, () => true), /Invalid/);
});

const app = process.env.HERDR_APP_HOME || path.join(os.homedir(), ".config/herdr-app");
const source = path.join(app, "mods/files/main.js");
const generated = (name, fn) => test(name, { skip: !fs.existsSync(source) }, fn);

function fixture(machine = "fixture") {
  let space = { id: "one", machine, folder: "/root", active: true };
  let pane = "a", query = "", task, menu;
  const io = [], labels = [], rightClicks = new Map();
  const element = () => {
    let id;
    const row = new Proxy({}, { get: (_, method) => (...args) => {
      if (method === "id") id = args[0];
      if (method === "on_mouse_down" && args[0] === "right") rightClicks.set(id, args[1]);
      if (method === "child" && typeof args[0] === "string") labels.push(args[0]);
      if (method === "when" && args[0]) args[1](row);
      return row;
    } });
    return row;
  };
  const cx = { notify() {}, stop_propagation() {}, spawn(fn) { task = () => fn(cx); } };
  const host = {
    View: class {}, globalThis: {}, spaces: () => [space], panes: () => [],
    focused: () => ({ pane }), checking: () => false, window: () => ({ platform: "macos" }),
    props: () => ({}), theme: () => ({}), openOverlay: spec => { menu = spec.props.menu; },
    h_flex: element, v_flex: element, div: element, svg: element,
    Input: { new: element }, exec: (...args) => { io.push(args); return { code: 0, stdout: "" }; },
    createItem: load((...args) => { io.push(args); return { code: 0 }; }, {}),
    deleteFile: (...args) => { io.push(args); return true; },
  };
  const body = patchFiles(fs.readFileSync(source, "utf8")).replace(/^import .*;\n/gm, "").replace("export default ", "");
  const view = new Function(...Object.keys(host), body + "\nreturn new Files();")(...Object.values(host));
  Object.assign(view, { saved: new Map(), search: { value: () => query }, name: { value: () => "new" } });
  view.refresh(cx);
  view.loading = false;
  view.context.pollAt = 0;
  view.entries.set("", [{ name: "Dir", dir: true }, { name: "other" }]);
  view.folders.add("Dir");
  view.entries.set("Dir", [{ name: "Child" }]);
  return { view, cx, io, space, switchPane() { pane = "b"; }, run: () => task(),
    search(value) { query = value; labels.length = 0; view.render(cx); return [...labels]; },
    openFileMenu(path) {
      view.render(cx);
      rightClicks.get("file-" + path)({}, cx);
      return menu;
    },
    open() {
      view.transferMenu("upload", "Dir", view.context, cx);
      view.form = { choice: { ...menu, kind: "File" }, context: view.context };
    },
  };
}

generated("search uses only loaded paths, bounds rows and clears results on root or machine switches", () => {
  const f = fixture();
  f.cx.spawn = () => assert.fail("search spawned work");
  assert.ok(f.search("ir/CH").includes("Dir/Child"));
  assert.ok(f.search("dir").includes("Dir"));
  assert.ok(f.search("missing").includes("No matches in loaded paths"));
  assert.ok(f.search("").includes("Child"));
  f.view.entries.set("Dir", Array.from({ length: 180 }, (_, i) => ({ name: "match" + i })));
  assert.ok(f.search("match").includes("First 150 matches in loaded paths"));
  assert.equal(f.view.tree({}).length, 151); // scope label plus 150 rows
  assert.deepEqual(f.io, []);
  f.cx.spawn = () => {};
  f.space.machine = "second";
  assert.ok(f.search("match").includes("No matches in loaded paths"));
  f.view.entries.set("", [{ name: "old" }]);
  f.space.folder = "/other";
  assert.ok(!f.search("old").includes("old"));
});

generated("creation checks queued focus, pins the parent and drops late responses", async () => {
  const f = fixture();
  f.open();
  f.view.submitFileAction(f.cx);
  f.switchPane();
  await f.run();
  assert.deepEqual(f.io, []);
  f.open();
  f.view.submitFileAction(f.cx);
  await f.run();
  assert.equal(f.io.length, 2);
  assert.equal(f.io[0][2].on, "fixture");
  assert.deepEqual(f.io[0][1].slice(-3), ["/root/Dir", "new", "File"]);
  assert.equal(f.io[1][1].at(-1), "/root/Dir");
  assert.equal(f.view.entries.get("").length, 2);
  f.open();
  f.view.submitFileAction(f.cx);
  const pending = f.run();
  f.space.machine = "second";
  f.view.refresh(f.cx);
  await pending;
  assert.equal(f.io.length, 3);
  assert.equal(f.view.entries.size, 0);
  assert.equal(f.view.form, null);
});

generated("file rows open a menu on the Mac and only delete after confirmation", async () => {
  const f = fixture(null);
  const menu = f.openFileMenu("Dir/Child");
  assert.equal(menu.kind, "download");
  assert.equal(menu.on, null);
  assert.equal(menu.path, "/root/Dir/Child");
  assert.deepEqual(f.io, []);
  f.view.form = { choice: { ...menu, kind: "delete" }, context: f.view.context };
  assert.ok(f.search("").includes("Permanently delete on this computer · /root/Dir/Child"));
  assert.deepEqual(f.io, []);
  f.view.submitFileAction(f.cx);
  await f.run();
  assert.equal(f.io[0][0].path, "/root/Dir/Child");
  assert.equal(f.io[1][1].at(-1), "/root/Dir");
  assert.equal(f.view.form, null);
});

test("delete removes only the requested file or symlink and refuses directories", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "herdr delete "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const remove = new Function("exec", "globalThis", actions + "\nreturn deleteFile;")(
    (command, args) => {
      const { status, stderr } = spawnSync(command, args, { encoding: "utf8" });
      return { code: status, stderr };
    }, {},
  );
  const file = path.join(root, "file ' [1].txt");
  const link = path.join(root, "link");
  fs.writeFileSync(file, "contents");
  fs.symlinkSync(file, link);
  const del = (path, current = () => true) => remove({ path, on: null }, false, current);
  assert.equal(await del(file, () => false), false);
  await assert.rejects(del(root));
  assert.equal(await del(link), true);
  assert.ok(!fs.existsSync(link));
  assert.equal(fs.readFileSync(file, "utf8"), "contents");
  assert.equal(await del(file), true);
  assert.ok(!fs.existsSync(file));
});

test("popup keeps transfer controls and routes choices only to the initiating view", () => {
  const clicks = new Map();
  const div = () => {
    let click;
    const row = new Proxy({}, { get: (_, method) => arg => {
      if (method === "on_click") click = arg;
      if (method === "child" && click) clicks.set(arg, click);
      return row;
    } });
    return row;
  };
  const { renderMenu, takeChoice, jobLabel } = new Function(
    "globalThis", "theme", "div", "v_flex", "closeOverlay", "props",
    actions + "\nreturn { renderMenu, takeChoice, jobLabel };",
  )({}, () => ({}), div, div, () => {}, () => ({}));
  let key = "first";
  const show = (kind, on) => {
    clicks.clear();
    renderMenu({ kind, on, path: "/root/file", key: "first", token: "panel" }, () => key);
    return [...clicks.keys()];
  };
  assert.deepEqual(show("create"), ["New File", "New Folder"]);
  assert.deepEqual(show("upload"), ["New File", "New Folder", "Upload here…"]);
  clicks.get("New Folder")();
  assert.equal(takeChoice("other"), undefined);
  assert.equal(takeChoice("panel").kind, "Folder");
  assert.equal(takeChoice("panel"), undefined);
  key = "second";
  clicks.get("New File")();
  assert.equal(takeChoice("panel"), undefined);
  assert.deepEqual(show("file"), ["Open", "Copy path", "Delete…"]);
  assert.deepEqual(show("download"), ["Open", "Copy path", "Copy to Downloads", "Delete…"]);
  assert.deepEqual(show("download", "fixture"), ["Open", "Copy path", "Download to Mac", "Delete…"]);
  clicks.get("Download to Mac")();
  assert.equal(jobLabel(), "");
  key = "first";
  clicks.get("Open")();
  assert.equal(takeChoice("panel").kind, "open");
  clicks.get("Delete…")();
  assert.equal(takeChoice("panel").kind, "delete");
  let copied;
  clicks.get("Copy path")({}, { write_to_clipboard: path => { copied = path; } });
  assert.equal(copied, "/root/file");
});

test("permission and connection failures propagate without retrying elsewhere", async () => {
  const calls = [];
  const run = load((cmd, args, { on }) => {
    calls.push([cmd, on]);
    if (calls.length === 1) return { code: 1, stderr: "Permission denied" };
    throw Error("machine disconnected");
  }, {});
  const create = () => run({ kind: "File", path: "/root", on: "fixture" }, "a", false, () => true);
  await assert.rejects(create(), /Permission denied/);
  await assert.rejects(create(), /disconnected/);
  assert.deepEqual(calls, [["sh", "fixture"], ["sh", "fixture"]]);
});
