const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { randomBytes } = require("node:crypto");
const { execFile } = require("node:child_process");
const { test } = require("node:test");

const feature = path.resolve(__dirname, "..");
const transport = fs.readFileSync(path.join(feature, "transfer.js"), "utf8")
  .replace('import { exec, home } from "herdr";', "")
  .replaceAll("export ", "");
const load = new Function("exec", "home", transport + "\nreturn { upload, download };");

function fixture(t, on = process.env.HERDR_TRANSFER_TEST_MACHINE || "fixture") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-transfer-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const hc = path.join(root, "hc");
  if (on === "fixture") fs.writeFileSync(hc, [
    "#!/bin/sh",
    '[ "$1" = exec ] && [ "$2" = --on ] && [ "$3" = fixture ] || exit 20',
    'shift 3; if [ "$1" = -i ]; then shift; fi',
    '[ "$1" = --timeout ] && [ "$3" = -- ] || exit 21',
    'shift 3; exec "$@"',
  ].join("\n"), { mode: 0o700 });

  function run(program, args, options = {}) {
    if (options.on && on !== "fixture") {
      args = ["exec", "--on", options.on, "--timeout", "600", "--", program, ...args];
      program = "hc";
    }
    return new Promise((resolve, reject) => {
      execFile(program, args, { env: { ...process.env, PATH: root + ":" + process.env.PATH } },
        (error, stdout, stderr) => {
          if (error && typeof error.code !== "number") reject(error);
          else resolve({ code: error?.code ?? 0, stdout, stderr });
        });
    });
  }
  return { root, on, run, ...load(run, () => root) };
}

test("round trips binary data across multiple chunks, handles collisions and removes staging files", async t => {
  const { root, on, run, upload, download } = fixture(t);
  const remote = await run("mktemp", ["-d"], { on });
  assert.equal(remote.code, 0, remote.stderr);
  const dir = remote.stdout.trim();
  t.after(() => run("rm", ["-rf", "--", dir], { on }));
  const name = "test ' ; " + "$" + "(name).bin";
  const local = path.join(root, name);
  const contents = randomBytes(5 * 1024 * 1024 + 23);
  fs.writeFileSync(local, contents);
  const progress = [];
  await run("mkdir", [dir + "/" + name], { on });
  const remotePath = await upload(on, local, dir, (done, total) => progress.push([done, total]));
  assert.equal(remotePath, dir + "/" + name.replace(".bin", " (1).bin"));
  assert.equal(progress.length, 3);
  assert.deepEqual(progress.at(-1), [contents.length, contents.length]);
  const dest = await download(on, remotePath, () => {});
  assert.deepEqual(fs.readFileSync(dest), contents);
  const duplicate = await download(on, remotePath, () => {});
  assert.notEqual(duplicate, dest);
  assert.deepEqual(fs.readFileSync(duplicate), contents);
  assert.match((await run("ls", ["-a", dir], { on })).stdout, /test/);
  assert.doesNotMatch((await run("ls", ["-a", dir], { on })).stdout, /\.herdr-transfer/);
  assert.equal(fs.readdirSync(path.dirname(dest)).length, 2);
});

test("handles empty files and leaves the destination alone on failure", async t => {
  const { root, on, run, upload, download } = fixture(t);
  const dir = (await run("mktemp", ["-d"], { on })).stdout.trim();
  t.after(() => run("rm", ["-rf", "--", dir], { on }));
  const empty = path.join(root, "empty");
  fs.writeFileSync(empty, "");
  const remotePath = await upload(on, empty, dir, () => {});
  assert.equal(fs.statSync(await download(on, remotePath, () => {})).size, 0);
  await assert.rejects(upload(on, root, dir, () => {}), /Read file size failed/);
  await assert.rejects(download(on, dir + "/missing", () => {}), /Read file size failed/);
  assert.equal(fs.readdirSync(path.join(root, "Downloads")).length, 1);
});

test("cleans joined download ranges after a mid-transfer failure", async t => {
  const { root, on, run } = fixture(t, "fixture");
  const input = path.join(root, "in.bin");
  fs.writeFileSync(input, Buffer.alloc(2 * 1024 * 1024));
  const { download } = load((program, args, options) => {
    if (program === "/bin/bash" && args.includes("1048577"))
      return Promise.resolve({ code: 1, stdout: "", stderr: "Lost connection" });
    return run(program, args, options);
  }, () => root);
  await assert.rejects(download(on, input, () => {}), /Lost connection/);
  assert.deepEqual(fs.readdirSync(path.join(root, "Downloads")), []);
});

test("copies a local file to Downloads without replacing an existing copy", async t => {
  const { root, download } = fixture(t, "fixture");
  const file = path.join(root, "file with spaces.txt");
  fs.writeFileSync(file, "original");
  const first = await download(null, file, () => {});
  const second = await download(null, file, () => {});
  assert.equal(first, path.join(root, "Downloads", "file with spaces.txt"));
  assert.equal(second, path.join(root, "Downloads", "file with spaces (1).txt"));
  for (const name of [file, first, second]) assert.equal(fs.readFileSync(name, "utf8"), "original");
});
