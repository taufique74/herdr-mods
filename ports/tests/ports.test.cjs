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
test("forwards show their own optional service description and can be renamed", async () => {
  const manager = new Manager();
  let launches = 0;
  manager.launch = async () => ++launches;
  const list = async () => (await manager.handle(["list"], machines)).rows;

  await manager.handle(["start", "alpha", 8080, 18080, "  Eval dashboard  "], machines);
  await manager.handle(["allow", "alpha"], machines);
  const agentRequest = request("alpha/t4", {
    ...labels,
    forward: "8080:18081",
    "port-description": "Alex's preview",
  });
  await manager.handle(agentRequest, machines, true);
  await manager.handle(["start", "beta", 8080], machines);
  assert.deepEqual((await list()).map((row) => row.description), [
    "Eval dashboard",
    "Alex's preview",
    "",
  ]);

  await manager.handle(["describe", "18080", "Nightly evals"], []);
  await manager.handle(["describe", "18081", ""], []);
  await manager.handle(agentRequest, machines, true);
  assert.deepEqual((await list()).map((row) => row.description), ["Nightly evals", "", ""]);
  assert.equal(launches, 3);
  await assert.rejects(manager.handle(["describe", "12345", "Missing"], []), /No matching/);
  await assert.rejects(
    manager.handle(["describe", "alpha", 18081], machines, true),
    /describe LOCAL/,
  );
  for (const invalid of ["x".repeat(61), "two\nlines", "terminal\u001bcontrol"]) {
    await assert.rejects(
      manager.handle(["describe", "18080", invalid], []),
      /single-line service description/,
    );
    await assert.rejects(
      manager.handle(["start", "alpha", 8080, 18082, invalid], machines),
      /single-line service description/,
    );
  }
  assert.equal((await list())[0].description, "Nightly evals");
  assert.equal((await list()).length, 3);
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
test("Ports shows local listener addresses and keeps tunnel controls separate", async () => {
  const source = fs.readFileSync(path.join(__dirname, "../mods/ports/main.js"), "utf8")
    .replace(/^import .*$/gm, "")
    .replace("export default class Ports", "return class Ports");
  const clicks = new Map();
  const text = [];
  const inputs = [];
  const element = () => {
    let id;
    const proxy = new Proxy({}, {
      get: (_, method) => (...args) => {
        if (method === "id") id = args[0];
        if (method === "on_click") clicks.set(id, args[0]);
        if (method === "when" && args[0]) args[1](proxy);
        if (method === "child" && typeof args[0] === "string") text.push(args[0]);
        return proxy;
      },
    });
    return proxy;
  };
  const InputState = {
    new() {
      let value = "";
      return { on() {}, value: () => value, set_value: (next) => { value = next; } };
    },
  };
  const preferences = new Map();
  const Ports = Function(
    "View", "div", "h_flex", "v_flex", "InputState", "Input",
    "theme", "spaces", "checking", "exec", "shared", "setShared", source,
  )(class {}, element, element, element, InputState, {
    new: (state) => { inputs.push(state); return element(); },
  },
    () => ({}), () => [{ id: "space", machine: "alpha", active: true }],
    () => false,
    async (command, args, options) => {
      if (options.on) {
        assert.equal(command, "sh");
        assert.equal(args[0], "-c");
        assert.ok(args[1].includes("exec ss -H -ltnp"));
        return remoteScans[options.on];
      }
      assert.equal(command, "/usr/sbin/lsof");
      assert.deepEqual(args, ["-nP", "-iTCP", "-sTCP:LISTEN", "-Fpcnt"]);
      return scan;
    },
    (key) => preferences.get(key),
    (key, value) => preferences.set(key, value));
  const view = new Ports();
  const calls = [];
  let pending;
  let finishAlpha;
  const remoteScans = {
    alpha: new Promise((resolve) => { finishAlpha = resolve; }),
    beta: {
      code: 0,
      stderr: "",
      stdout: [
        "ss",
        'LISTEN 0 4096 127.0.0.1:6800 0.0.0.0:* users:(("MainThread",pid=33245,fd=50))',
        "LISTEN 0 4096 *:5432 *:*",
        "LISTEN 0 4096 :::8443 :::*",
      ].join("\n"),
    },
  };
  let scan = {
    code: 0,
    stderr: "",
    stdout: [
      "p42", "cnode", "f4", "tIPv4", "n127.0.0.1:17814",
      "f5", "tIPv4", "n127.0.0.1:17814",
      "f6", "tIPv6", "n*:17815",
      "f7", "tIPv4", "n*:17815",
      "f8", "tIPv6", "n[fe80::1%en0]:17816",
      "p43", "cssh", "f4", "tIPv4", "n127.0.0.1:18080",
      "f5", "tIPv4", "n127.0.0.1:18082",
    ].join("\n"),
  };
  const cx = {
    notify() {},
    timer: { every() {} },
    spawn: (run) => { pending = run(cx); },
    open_url: (url) => calls.push(url),
    write_to_clipboard: (command) => calls.push(command),
  };
  view.init({}, cx);
  view.update = (_cx, args, onSuccess) => {
    if (args) calls.push(args);
    onSuccess?.();
  };
  view.data = {
    machines: [
      { name: "alpha", allowed: true, state: "connected" },
      { name: "beta", allowed: false, state: "connected" },
    ],
    rows: [
      { name: "alpha", local: 18080, remote: 8080, state: "Listening", description: "Eval dashboard" },
      { name: "alpha", local: 18081, remote: 8081, state: "Listening" },
    ],
  };
  function click(id) {
    clicks.clear();
    view.render(cx);
    assert.ok(clicks.has(id), id);
    clicks.get(id)({}, cx);
  }
  click("label-18081");
  assert.ok(text.includes("Eval dashboard"));
  assert.ok(text.includes("Mac :18081 → alpha:8081"));
  view.editDescription.set_value("Metrics");
  click("save-label-18081");
  view.remote.set_value("8080");
  view.description.set_value("Alex's preview");
  click("start");
  click("request");
  assert.deepEqual(calls.slice(0, 2), [
    ["describe", "18081", "Metrics"],
    ["start", "alpha", "8080", "8080", "--description", "Alex's preview"],
  ]);
  // Parse the copied command's arguments without invoking hc.
  const shell = calls[2].replace(/^~\/\.local\/bin\/hc /, "set -- ") + '\nprintf "%s\\n" "$@"';
  const args = execFileSync("sh", ["-c", shell], { encoding: "utf8" });
  assert.ok(args.split("\n").includes("port-description=Alex's preview"));

  const staleAlpha = pending;
  click("host-beta");
  await pending;
  clicks.clear();
  text.length = 0;
  view.render(cx);
  assert.ok(text.includes("Listening on beta"));
  assert.ok(!inputs.includes(view.listenerSearch));
  assert.ok(text.includes("127.0.0.1:6800"));
  assert.ok(text.includes("MainThread · PID 33245"));
  assert.ok(text.includes("*:5432 · All interfaces"));
  assert.ok(text.includes("[::]:8443"));
  assert.ok(text.includes("Process unavailable"));
  assert.ok(![...clicks.keys()].some((id) => id?.startsWith("local-open")));
  click("use-port-33245-127.0.0.1-6800");
  assert.equal(view.remote.value(), "6800");

  finishAlpha({ code: 0, stderr: "", stdout: "lsof\np99\ncnode\nf4\ntIPv4\nn127.0.0.1:9999\n" });
  await staleAlpha;
  assert.ok(view.listeners.some((row) => row.port === 6800));
  assert.ok(!view.listeners.some((row) => row.port === 9999));

  remoteScans.alpha = { code: 127, stderr: "", stdout: "" };
  click("host-alpha");
  await pending;
  text.length = 0;
  view.render(cx);
  assert.ok(text.includes("Install ss or lsof on alpha to list TCP listeners"));
  assert.ok(!text.includes("127.0.0.1:6800"));

  click("host-local");
  await pending;
  text.length = 0;
  click("local-open-42-IPv4-127.0.0.1-17814");
  click("local-copy-42-IPv6-*-17815");
  assert.deepEqual(calls.slice(-2), [
    "http://127.0.0.1:17814",
    "http://[::1]:17815",
  ]);
  assert.equal(view.listeners.length, 6);
  assert.ok(text.includes("Listening on this Mac"));
  assert.ok(text.includes("5"));
  assert.ok(text.includes("node · PID 42"));
  assert.ok(text.includes("127.0.0.1:17815 · All interfaces"));
  assert.ok(text.includes("[fe80::1%en0]:17816"));
  assert.ok(!text.includes("127.0.0.1:18080"));
  assert.ok(clicks.has("stop-18080"));
  assert.ok(!clicks.has("local-stop-42-IPv4-127.0.0.1-17814"));

  function render() {
    clicks.clear();
    text.length = 0;
    inputs.length = 0;
    view.render(cx);
  }
  const threeForwards = [
    ...view.data.rows,
    { name: "beta", local: 18083, remote: 8083, state: "Listening", description: "Docs" },
  ];
  view.data.rows = threeForwards;
  render();
  assert.ok(!inputs.includes(view.forwardSearch));
  assert.ok(inputs.includes(view.listenerSearch));
  view.data.rows = [
    ...threeForwards,
    { name: "beta", local: 18084, remote: 8084, state: "Listening", description: "Preview server" },
  ];
  view.forwardSearch.set_value("preview BETA:8084");
  render();
  assert.ok(inputs.includes(view.forwardSearch));
  assert.ok(text.includes("1/4"));
  assert.ok(text.includes("Preview server"));
  assert.ok(!text.includes("Eval dashboard"));
  assert.ok(text.includes("127.0.0.1:17814"));
  view.forwardSearch.set_value("no such forward");
  render();
  assert.ok(text.includes("No matching forwards"));
  click("clear-forward-search");
  render();
  assert.ok(text.includes("Eval dashboard"));
  view.forwardSearch.set_value("Preview server");
  view.data.rows = threeForwards;
  render();
  assert.ok(!inputs.includes(view.forwardSearch));
  assert.ok(text.includes("Eval dashboard"));
  view.data.rows = threeForwards.slice(0, 2);

  const allListeners = view.listeners;
  view.listenerSearch.set_value("no such service");
  view.listeners = allListeners.slice(0, 4);
  render();
  assert.ok(inputs.includes(view.listenerSearch));
  assert.ok(text.includes("0/4"));
  view.listeners = allListeners.slice(0, 3);
  render();
  assert.ok(!inputs.includes(view.listenerSearch));
  assert.ok(text.includes("127.0.0.1:17814"));
  view.listeners = allListeners;

  view.listenerSearch.set_value("NODE 17814");
  render();
  assert.ok(text.includes("1/5"));
  assert.ok(text.includes("127.0.0.1:17814"));
  assert.ok(!text.includes("127.0.0.1:18082"));
  assert.ok(clicks.has("stop-18080"));

  view.listenerSearch.set_value("http://[::1]:17815/");
  render();
  assert.ok(text.includes("1/5"));
  assert.ok(text.includes("[::1]:17815 · All interfaces"));
  assert.ok(!text.includes("127.0.0.1:17814"));

  view.listenerSearch.set_value("pid 43");
  render();
  assert.ok(text.includes("127.0.0.1:18082"));
  assert.ok(!text.includes("127.0.0.1:18080"));

  view.listenerSearch.set_value("no such service");
  render();
  assert.ok(text.includes("0/5"));
  assert.ok(text.includes("No matching listeners"));
  click("clear-listener-search");
  render();
  assert.ok(text.includes("127.0.0.1:17814"));
  assert.ok(!text.includes("No matching listeners"));

  click("toggle-listeners");
  render();
  assert.equal(preferences.get("ports.collapsed.listeners"), true);
  assert.ok(text.includes("Listening on this Mac"));
  assert.ok(!text.includes("127.0.0.1:17814"));
  assert.ok(clicks.has("stop-18080"));

  click("toggle-forwards");
  click("toggle-listeners");
  render();
  assert.equal(preferences.get("ports.collapsed.forwards"), true);
  assert.ok(!clicks.has("stop-18080"));
  assert.ok(text.includes("127.0.0.1:17814"));
  click("toggle-forwards");

  scan = { code: 1, stderr: "", stdout: "" };
  click("refresh");
  await pending;
  text.length = 0;
  view.render(cx);
  assert.ok(text.includes("No other TCP listeners found"));
  assert.ok(!text.includes("127.0.0.1:17814"));

  scan = { code: 1, stderr: "Permission denied", stdout: "" };
  click("refresh");
  await pending;
  view.render(cx);
  assert.ok(text.includes("Could not list local TCP listeners"));
  assert.ok(text.includes("Active forwards"));
  assert.ok(text.includes("2"));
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
  fs.rmSync(root + "layouts/mars-corp.json");
  fs.rmSync(root + "mods/tabs-plus/main.js");
  const manifest = tmp + "/.local/state/herdr-ports/install.json";
  const managedHashes = JSON.parse(fs.readFileSync(manifest, "utf8"));
  const panel = root + "mods/ports/main.js";
  const oldPanel = "// Previously installed version";
  managedHashes[panel] = require("node:crypto").createHash("sha256")
    .update(oldPanel).digest("hex");
  fs.writeFileSync(panel, oldPanel);
  fs.writeFileSync(manifest, JSON.stringify(managedHashes));
  assert.deepEqual(ports.plan().map(([file]) => file), [panel, manifest]);
  ports.plan().forEach(([file, content]) => fs.writeFileSync(file, content));
  assert.deepEqual(ports.plan(), []);
  fs.appendFileSync(panel, "// local");
  assert.throws(() => ports.plan(), /local edits/);
});
