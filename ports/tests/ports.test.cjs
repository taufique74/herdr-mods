const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { execFileSync } = require("node:child_process");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-ports-"));
process.env.HOME = tmp;
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const { Manager, request, sshArgs } = require("../herdr-ports");
const machines = ["alpha", "beta"].map((name) => ({
  name,
  target: "user@" + name,
  id: name,
  state: "connected",
}));
const labels = { ports: "request", forward: "8080:18080" };
test("machine comes only from a remote terminal address", () => {
  assert.deepEqual(request("alpha/t4", labels), [
    "start",
    "alpha",
    8080,
    18080,
  ]);
  assert.deepEqual(request("alpha/t4", { ...labels, forward: "stop:18080" }), [
    "stop",
    "alpha",
    18080,
  ]);
  for (const v of [
    "80",
    "0",
    "65536",
    "-1",
    "80:22",
    "81:8080:9090",
    "80;id",
    "--help",
  ])
    assert.throws(() => request("alpha/t4", { ...labels, forward: v }));
  assert.throws(() => request("t4", labels));
});
test("SSH binds IPv4 loopback, requires a known host and fails on conflicts", () => {
  const args = sshArgs("user@alpha", 80, 9000, "/tmp/test");
  assert.ok(args.includes("127.0.0.1:9000:localhost:80"));
  assert.ok(args.includes("ExitOnForwardFailure=yes"));
  assert.ok(args.includes("StrictHostKeyChecking=yes"));
  for (const bad of ["-oProxyCommand=foo", "host;id", "-x", "a b"])
    assert.throws(() => sshArgs(bad, 80, 9000, "x"));
});
test("permission follows identity, duplicate requests share a tunnel and stops are scoped", async () => {
  const m = new Manager();
  let launches = 0;
  m.launch = async () => ++launches;
  const call = (args, agent = true) => m.handle(args, machines, agent);
  const req = request("alpha/t4", labels);
  await assert.rejects(call(req), /disabled/);
  await call(["allow", "alpha"], false);
  await call(["allow", "beta"], false);
  await assert.rejects(
    m.handle(req, [{ ...machines[0], target: "other" }], true),
    /disabled/,
  );
  await Promise.all([call(req), call(req)]);
  assert.equal(launches, 1);
  await assert.rejects(call(["start", "beta", 8080, 18080]), /in use/);
  await assert.rejects(call(["stop", "beta", 18080]), /matching/);
  await call(["stop", "alpha", 18080]);
  await call(req, false);
  await assert.rejects(call(["stop", "alpha", 18080]), /matching/);
  await call(["stop", "18080"], false);
  await call(["deny", "alpha"], false);
  await assert.rejects(call(req), /disabled/);
});
test("failed launches free ports and disconnected hosts can retry", async () => {
  const m = new Manager(),
    args = ["start", "alpha", 3000];
  await assert.rejects(
    m.handle(args, [{ ...machines[0], state: "offline" }]),
    /offline/,
  );
  m.launch = async () => {
    throw Error("SSH failed");
  };
  await assert.rejects(m.handle(args, machines), /SSH failed/);
  assert.equal(m.active.size, 0);
  m.launch = async () => "ok";
  assert.equal(await m.handle(args, machines), "ok");
});
test("instructions preserve existing content and linked guides on repeat installs", () => {
  fs.mkdirSync(tmp + "/.codex");
  fs.mkdirSync(tmp + "/.gemini");
  fs.writeFileSync(tmp + "/.codex/AGENTS.md", "Keep this\n");
  fs.symlinkSync(tmp + "/.codex/AGENTS.md", tmp + "/.gemini/GEMINI.md");
  const install = () =>
    execFileSync("sh", [path.join(__dirname, "../mods/ports/instruct.sh")], {
      encoding: "utf8",
    });
  install();
  assert.equal(install(), "");
  const text = fs.readFileSync(tmp + "/.codex/AGENTS.md", "utf8");
  assert.ok(text.startsWith("Keep this"));
  assert.equal(text.split("ports=request").length, 2);
});
test("Ports and Sessions installers converge and reject local edits", () => {
  const sessions = require("../../session-history/install-sessions.cjs");
  const ports = require("../install.cjs");
  const root = tmp + "/.config/herdr-app/";
  for (const f of ["layouts/mars-corp.json", "mods/tabs-plus/main.js"]) {
    fs.mkdirSync(path.dirname(root + f), { recursive: true });
    fs.copyFileSync(path.join(__dirname, "../../session-history", f), root + f);
  }
  sessions.install(sessions.plan());
  sessions.install(ports.plan());
  assert.deepEqual(ports.plan(), []);
  assert.deepEqual(sessions.plan(), []);
  for (const id of ["sessions", "ports"])
    assert.ok(
      fs
        .readFileSync(root + "mods/tabs-plus/main.js", "utf8")
        .includes('panelButton("' + id + '"'),
    );
  fs.appendFileSync(root + "mods/ports/main.js", "// local");
  assert.throws(() => ports.plan(), /local edits/);
});
