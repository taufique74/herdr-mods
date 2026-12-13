const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const body = fs.readFileSync(path.join(__dirname, "../actions.js"), "utf8")
  .replace(/^import .*;\n/gm, "").replaceAll("export ", "");
const load = new Function(
  "globalThis", "pickFiles", "notify", "upload", "download", "exec", "basename",
  body + "\nreturn { queue, work, lastUpload, jobLabel };",
);

test("picker cancellation and a space switch leave both machines untouched", async () => {
  const messages = [], uploads = [];
  let key = "first", selection = null;
  const actions = load({}, async () => selection, n => messages.push(n), (...args) => uploads.push(args));
  const request = { kind: "upload", on: "fixture", path: "/root", key };
  let task;
  const cx = { spawn: run => { task = run(); } };
  actions.queue(request);
  actions.work(cx, () => key);
  await task;
  assert.equal(actions.jobLabel(), "");
  assert.deepEqual(messages, []);

  selection = new Promise(resolve => {
    actions.queue(request);
    queueMicrotask(() => { key = "second"; resolve(["/tmp/test"]); });
  });
  actions.work(cx, () => key);
  await task;
  assert.equal(uploads.length, 0);
  assert.match(messages[0].body, /active file browser changed/);
  assert.equal(actions.jobLabel(), "");
});

test("a started upload batch keeps its explicit destination after the browser switches", async () => {
  let key = "first", task;
  const uploads = [], messages = [];
  const actions = load({}, null, n => messages.push(n), async (on, file, dir, progress) => {
    uploads.push([on, file, dir]);
    progress(12, 24);
    assert.match(actions.jobLabel(), /50%/);
    key = "second";
  }, null, null, path.basename);
  const request = { kind: "upload", on: "fixture", path: "/target", key, paths: ["/A", "/B"] };
  actions.queue(request);
  actions.queue({ ...request, on: "unrelated" });
  actions.work({ spawn: run => { task = run(); } }, () => key);
  await task;
  assert.deepEqual(uploads, [["fixture", "/A", "/target"], ["fixture", "/B", "/target"]]);
  assert.deepEqual(actions.lastUpload(), { key: "first" });
  assert.equal(messages[0].title, "A file transfer is already running");
  assert.equal(messages.at(-1).title, "Uploaded 2 files");
});
