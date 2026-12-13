const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const mod = path.join(__dirname, "../mods/markdown");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "markdown-test-"));
process.env.HOME = tmp;
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

function load(name, api, expression) {
  const code = fs
    .readFileSync(path.join(mod, name), "utf8")
    .replace(/^import [^;]+;/gm, "")
    .replace(/export (default )?/g, "");
  return Function(
    ...Object.keys(api),
    code + "\nreturn " + expression,
  )(...Object.values(api));
}

test("opens the clicked machine and folder, including line numbers and remote home", async () => {
  const calls = [];
  let machine = "server";
  const handle = load(
    "link.js",
    {
      run: (...args) => calls.push(args),
      spaces: () => [{ id: "a", machine }],
      exec: async (cmd, args, opts) => {
        assert.equal(opts.on, "server");
        return { stdout: "/home/user\n" };
      },
    },
    "handleLink",
  );
  const source = { machine, space: "a", cwd: "/work" };
  const open = (raw, extra = {}) =>
    handle({ source, link: { kind: "file", raw, ...extra } });
  assert.equal(await open("./test.MD:3:5", { line: 3, column: 5 }), "handled");
  assert.deepEqual(calls[0], [
    "tab.new",
    {
      space: "a",
      name: "test.MD",
      mod: "markdown",
      props: { path: "/work/./test.MD", machine, line: 3, column: 5 },
    },
  ]);
  await open("~/guide.markdown");
  assert.equal(calls[1][1].props.path, "/home/user/guide.markdown");
  await open("file:///work/a%20b.md");
  assert.equal(calls[2][1].props.path, "/work/a b.md");
  for (const raw of [
    "file://elsewhere/a.md",
    "/tmp/f.md.sh",
    "https://site/a.md",
    "file:///a%00b.md",
  ])
    assert.equal(await open(raw), "pass");
  machine = null;
  await assert.rejects(open("/work/doc.md"), /original space/);
  source.machine = null;
  await open("doc.md", { path: "/local/doc.md" });
  assert.equal(calls[3][1].props.path, "/local/doc.md");
});

test("copy uses the full path without the machine label and resets feedback on repeat clicks", () => {
  const Markdown = load("main.js", { View: class {} }, "Markdown");
  const view = new Markdown();
  const clipboard = [];
  const timers = [];
  const cx = {
    write_to_clipboard: (text) => clipboard.push(text),
    timer: { after: (_ms, fn) => timers.push(fn) },
    notify() {},
  };
  view.copyPath(cx);
  assert.equal(timers.length, 0);
  view.machine = "server";
  view.file = "/home/user/long folder/notes and plans.md";
  view.copyPath(cx);
  view.copyPath(cx);
  assert.deepEqual(clipboard, [view.file, view.file]);
  timers[0](cx);
  assert.ok(view.copied);
  timers[1](cx);
  assert.equal(view.copied, null);
});

test("saving preserves edits made during a write, conflicts and cancelled reloads", async () => {
  let value = "",
    pending,
    fail = false;
  const editor = { value: () => value, set_value: (v) => (value = v), on() {} };
  const cx = {
    focus_handle: () => ({}),
    notify() {},
    spawn: (fn) => (pending = fn(cx)),
  };
  const Markdown = load(
    "main.js",
    {
      View: class {},
      EditorState: { new: () => editor },
      checking: () => false,
      props: () => ({ path: "/local/file.md" }),
      readTextFile: async () => "original",
      writeTextFile: async (file, text, expected) => {
        if (fail) throw Error("conflict");
        assert.equal(expected, "original");
        assert.equal(text, "first");
      },
    },
    "Markdown",
  );
  const view = new Markdown();
  view.init({}, cx);
  await pending;
  value = "first";
  view.save(cx);
  value = "second";
  await pending;
  assert.equal(view.base, "first");
  assert.ok(view.dirty());
  fail = true;
  view.save(cx);
  await pending;
  assert.equal(view.error, "conflict");
  assert.equal(value, "second");
  view.load(cx);
  assert.ok(view.discard);
  assert.equal(value, "second");
  view.load(cx);
  await pending;
  assert.equal(value, "original");
});

test(
  "Linux save checks content, preserves permissions and refuses symlinks",
  { skip: process.platform !== "linux" },
  () => {
    const file = path.join(tmp, "a ' $file.md");
    const save = (target, expected) =>
      spawnSync(
        "sh",
        [
          "-c",
          require("../mods/markdown/save.cjs").replace,
          "save",
          target,
          require("node:crypto")
            .createHash("sha256")
            .update(expected)
            .digest("hex"),
        ],
        { input: "edited" },
      ).status;
    fs.writeFileSync(file, "old", { mode: 0o640 });
    assert.equal(save(file, "old"), 0);
    assert.equal(fs.statSync(file).mode & 0o777, 0o640);
    assert.equal(save(file, "old"), 3);
    fs.symlinkSync(file, file + ".md");
    assert.equal(save(file + ".md", "edited"), 2);
    assert.equal(fs.readFileSync(file, "utf8"), "edited");
  },
);

test("Markdown, Sessions and Ports preserve other link handlers and refuse local edits", () => {
  const sessions = require("../../session-history/install-sessions.cjs");
  const ports = require("../../ports/install.cjs");
  const markdown = require("../install.cjs");
  const root = path.join(tmp, ".config/herdr-app");
  for (const f of ["layouts/mars-corp.json", "mods/tabs-plus/main.js"]) {
    const file = path.join(root, f);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.copyFileSync(path.join(__dirname, "../../session-history", f), file);
  }
  const layout = path.join(root, "layouts/mars-corp.json");
  fs.writeFileSync(
    layout,
    JSON.stringify({
      ...JSON.parse(fs.readFileSync(layout)),
      link_handlers: ["images"],
    }),
  );
  for (const m of [markdown, sessions, ports]) sessions.install(m.plan());
  for (const m of [ports, sessions, markdown]) assert.deepEqual(m.plan(), []);
  assert.deepEqual(JSON.parse(fs.readFileSync(layout)).link_handlers, [
    "markdown",
    "images",
  ]);
  fs.appendFileSync(path.join(root, "mods/markdown/main.js"), "// local");
  assert.throws(markdown.plan, /local edits/);
});
