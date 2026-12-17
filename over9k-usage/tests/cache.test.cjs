const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const mod = path.join(__dirname, "../mods/over9k-usage");
const { readUsage, collect } = require(path.join(mod, "chat-cache.cjs"));

const at = "2026-12-17T12:00:00.000Z";
const now = Date.parse(at);
const a = "aaaaaaaa-1234-1234-1234-123456789012";
const b = "bbbbbbbb-1234-1234-1234-123456789012";
const jsonl = (...items) => items.map((row) => JSON.stringify(row)).join("\n") + "\n";
const codex = (read = 900, write = 50) => ({
  timestamp: at,
  type: "event_msg",
  payload: {
    type: "token_count",
    info: {
      model_context_window: 2000,
      total_token_usage: { total_tokens: 10000 },
      last_token_usage: {
        input_tokens: 1000,
        cached_input_tokens: read,
        cache_write_input_tokens: write,
        total_tokens: 1100,
      },
    },
  },
});
const claude = (tier, id = a) => ({
  type: "assistant",
  sessionId: id,
  timestamp: at,
  message: {
    usage: {
      input_tokens: 10,
      cache_read_input_tokens: 80,
      cache_creation_input_tokens: 10,
      cache_creation: { [tier]: 10 },
    },
  },
});
const agy = {
  source: "MODEL",
  status: "DONE",
  created_at: at,
  cache_read_tokens: 900,
  input_tokens: 100,
  content: "private",
};

test("Codex counts cached input once and ignores repeated usage on quota events", () => {
  const usage = readUsage(
    "codex",
    jsonl(codex(), { ...codex(), timestamp: "2026-12-17T12:01:00Z" }) + "{",
    a,
  );
  assert.deepEqual(usage, { at: now, read: 900, total: 1000, seconds: 1800, context: 55 });
  assert.equal(readUsage("codex", jsonl(codex(0, 0)), a).seconds, null);
  assert.equal(readUsage("codex", jsonl(codex(0, 100)), a).seconds, 1800);
  assert.equal(readUsage("codex", jsonl(codex(), { type: "compacted" }), a), null);
  assert.equal(readUsage("codex", jsonl(codex(1200)), a), null);
});

test("Claude separates cache creation and reads, honors the shorter mixed tier, and skips sidechains", () => {
  const hour = claude("ephemeral_1h_input_tokens"),
    short = claude("ephemeral_5m_input_tokens");
  assert.deepEqual(readUsage("claude", jsonl(hour, { ...short, isSidechain: true }, claude("x", b)), a), {
    at: now,
    read: 80,
    total: 100,
    seconds: 3600,
    context: null,
  });
  assert.equal(readUsage("claude", jsonl(short), a).seconds, 300);
  hour.message.usage.cache_creation = { ephemeral_5m_input_tokens: 1, ephemeral_1h_input_tokens: 9 };
  assert.equal(readUsage("claude", jsonl(hour), a).seconds, 300);
});

test("Agy reads model input and cache tokens separately and leaves unknown lifetime unset", () => {
  const row = readUsage("agy", jsonl(agy, { ...agy, source: "USER", input_tokens: 80 }), a);
  assert.deepEqual(row, { at: now, read: 900, total: 1000, seconds: null, context: null });
  assert.equal(readUsage("agy", "{}\n{", a), null);
});

function homeDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "chat-cache-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name, data) => {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
    return file;
  };
  return { dir, write };
}

test("same folder and terminal, Claude /resume changes session and a missing transcript clears the reading", (t) => {
  const { dir, write } = homeDir(t);
  const target = { agent: "claude", pid: 123, terminal: "t3" };
  const session = (id) => write(".claude/sessions/123.json", JSON.stringify({ pid: 123, sessionId: id }));
  session(a);
  write(".claude/projects/-one/" + a + ".jsonl", jsonl(claude("ephemeral_1h_input_tokens")));
  assert.equal(collect(target, dir).seconds, 3600);
  session(b);
  assert.equal(collect(target, dir), null);
  write(".claude/projects/-one/" + b + ".jsonl", jsonl(claude("ephemeral_5m_input_tokens", b)));
  assert.equal(collect(target, dir).seconds, 300);
});

test("Codex matches a unique live title and folder, refuses duplicates and stale recovery files", (t) => {
  const { dir, write } = homeDir(t);
  const target = { agent: "codex", pid: 123, terminal: "t4", title: "⠰ Project's task | repo", cwd: "/repo" };
  const file = write(".codex/sessions/2026/12/17/rollout-" + a + ".jsonl", jsonl(codex()));
  write(".local/state/herdr-history/terminal-t4.json", JSON.stringify({ agent: "codex", id: b }));
  const db = path.join(dir, ".codex/state_5.sqlite");
  const sql = (stmt) => execFileSync("sqlite3", [db, stmt]);
  sql(
    "CREATE TABLE threads(id,name,cwd,rollout_path,archived,source);INSERT INTO threads VALUES('" +
      a +
      "','Project''s task','/repo','" +
      file.replaceAll("'", "''") +
      "',0,'vscode')",
  );
  assert.equal(collect(target, dir, () => "no locks").read, 900);
  assert.equal(
    collect({ ...target, cwd: "/other" }, dir, () => "no locks"),
    null,
  );
  sql("INSERT INTO threads SELECT '" + b + "',name,cwd,rollout_path,archived,source FROM threads");
  assert.equal(
    collect(target, dir, () => "no locks"),
    null,
  );
  assert.equal(collect(target, dir, () => "n" + file + "\n").read, 900);
});

test("Agy honors only the current process lock and returns no private content", (t) => {
  const { dir, write } = homeDir(t);
  const target = { agent: "agy", pid: 123, terminal: "t4" };
  const lock = (id) => "n" + path.join(dir, ".gemini/antigravity-cli/presence", id + ".lock") + "\n";
  write(".gemini/antigravity-cli/brain/" + a + "/.system_generated/logs/transcript.jsonl", jsonl(agy));
  const result = collect(target, dir, () => lock(a));
  assert.equal(result.read, 900);
  assert.doesNotMatch(JSON.stringify(result), /private|aaaa/);
  assert.equal(
    collect(target, dir, () => lock(a) + lock(b)),
    null,
  );
  assert.equal(
    collect({ ...target, terminal: "../bad" }, dir, () => lock(a)),
    null,
  );
});

function fixture() {
  const src = fs
    .readFileSync(path.join(mod, "main.js"), "utf8")
    .replace(/^import .*$/gm, "")
    .replace("export default class Usage", "return class Usage");
  const pane = { pane: "p1", terminal: "t1", app: "codex", program: { key: "codex" }, title: "one" };
  const term = { address: "t1", foreground: { pid: 123 }, created_ms: 1 };
  const machines = [
    { name: null, layout: "ready" },
    { name: "lab", layout: "ready" },
  ];
  const jobs = [],
    requests = [];
  const exec = (cmd, args, opts) => new Promise((resolve) => requests.push({ cmd, args, opts, resolve }));
  const Usage = Function(
    "View",
    "checking",
    "focused",
    "panes",
    "terminals",
    "machines",
    "appHome",
    "readTextFile",
    "exec",
    "window",
    src,
  )(
    class {},
    () => false,
    () => pane,
    () => [pane],
    () => [term],
    () => machines,
    () => "/app",
    async () => "helper",
    exec,
    () => ({ visible: true }),
  );
  const view = new Usage();
  const cx = {
    spawn(fn) {
      jobs.push(fn(cx));
    },
    notify() {},
  };
  return { view, pane, term, machines, requests, jobs, cx };
}

test("switching hosts, chats, or foreground processes clears cache and discards late replies", async () => {
  const { view, pane, term, machines, requests, jobs, cx } = fixture();
  const response = (read) => ({
    code: 0,
    stdout: JSON.stringify({ at: now, observed: now, seconds: 1800, total: 100, read, context: 35 }),
  });
  view.syncChat(cx);
  await Promise.resolve();
  assert.equal(requests[0].cmd, "node");
  pane.terminal = term.address = "lab/t1";
  view.syncChat(cx);
  await Promise.resolve();
  assert.equal(requests[1].opts.on, "lab");
  assert.equal(requests[1].args.at(-3), "t1");
  requests[1].resolve(response(12));
  await jobs[1];
  requests[0].resolve(response(98));
  await jobs[0];
  assert.equal(view.chat.sample.read, 12);
  pane.title = "another";
  view.syncChat(cx);
  assert.ok(!view.chat.sample);
  await Promise.resolve();
  term.foreground.pid = 145;
  requests[2].resolve(response(75));
  await jobs[2];
  assert.ok(!view.chat.sample);
  machines[1].layout = "unavailable";
  view.syncChat(cx);
  assert.ok(!view.chat);
  machines[1].layout = "ready";
  view.syncChat(cx);
  await Promise.resolve();
  requests[3].resolve({ code: 1, stdout: "bad" });
  await jobs[3];
  assert.ok(!view.chat.sample);
  pane.app = null;
  pane.program = { key: "shell", shell: true };
  view.syncChat(cx);
  assert.ok(!view.chat);
});

test("a countdown follows elapsed time even when a chat was hidden, and never invents an Agy deadline", () => {
  const { view } = fixture();
  const sample = { read: 96, total: 100, seconds: 1800, at: now, observed: now + 5000, received: now };
  assert.match(view.cacheText(sample, now + 55000), /~29:00/);
  assert.doesNotMatch(view.cacheText(sample, now + 1800000), /~|-[0-9]/);
  assert.doesNotMatch(view.cacheText({ ...sample, seconds: null }, now), /~|expired|cold/i);
});

test("a new selection loads once even behind another window and hidden panes do not poll", async () => {
  const { view, cx, jobs, requests } = fixture();
  view.syncChat(cx, false);
  assert.equal(requests.length, 1);
  requests[0].resolve({ code: 0, stdout: "null" });
  await jobs[0];
  view.chat.next = 0;
  view.syncChat(cx, false);
  assert.equal(requests.length, 1);
  view.syncChat(cx, true);
  assert.equal(requests.length, 2);
  requests[1].resolve({ code: 0, stdout: "null" });
  await jobs[1];
});

test("an open Agy lock selects the matching transcript even after switching in the same process", (t) => {
  const { dir, write } = homeDir(t);
  const home = fs.realpathSync(dir);
  const target = { terminal: "t4", agent: "agy", pid: process.pid };
  for (const [id, read] of [
    [a, 900],
    [b, 500],
  ]) {
    const base = ".gemini/antigravity-cli/";
    const lock = fs.openSync(write(base + "presence/" + id + ".lock", ""), "r");
    try {
      write(
        base + "brain/" + id + "/.system_generated/logs/transcript.jsonl",
        jsonl({ ...agy, cache_read_tokens: read }) + jsonl({ source: "TOOL", content: "x".repeat(140000) }),
      );
      assert.equal(collect(target, home).read, read);
    } finally {
      fs.closeSync(lock);
    }
  }
});

test("latest cache measurement never rounds partial reuse to 100 percent", () => {
  const { view } = fixture();
  assert.equal(view.cachePercent({ read: 9999, total: 10000 }), ">99%");
  assert.equal(view.cachePercent({ read: 1, total: 10000 }), "<1%");
  assert.equal(view.cachePercent({ read: 500, total: 500 }), "100%");
  assert.equal(view.cachePercent({ read: 37, total: 100 }), "37%");
});
