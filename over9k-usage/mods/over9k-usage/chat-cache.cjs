// Runs on the terminal host. Only numeric usage data leaves this process.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const count = (n) => Number.isSafeInteger(n) && n >= 0;
const options = { encoding: "utf8", timeout: 1800, stdio: ["ignore", "pipe", "ignore"] };

function readUsage(agent, text, id) {
  let last = null,
    previous;
  for (const line of text.split("\n")) {
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    if (!row || typeof row !== "object") continue;
    const at = Date.parse(row.timestamp || row.created_at);
    let read,
      total,
      seconds = null,
      context = null;
    if (agent === "codex") {
      if (row.type === "compacted" || row.payload?.type === "context_compacted") {
        last = null;
        continue;
      }
      if (row.type !== "event_msg" || row.payload?.type !== "token_count") continue;
      const info = row.payload.info,
        usage = info?.last_token_usage;
      if (!usage) continue;
      const cumulative = info.total_token_usage?.total_tokens;
      if (count(cumulative) && cumulative === previous) continue;
      previous = cumulative;
      read = usage.cached_input_tokens;
      total = usage.input_tokens;
      if (read > 0 || usage.cache_write_input_tokens > 0) seconds = 1800;
      if (count(usage.total_tokens) && info.model_context_window > 0)
        context = Math.min(100, Math.round((100 * usage.total_tokens) / info.model_context_window));
    } else if (agent === "claude") {
      if (row.isSidechain || (row.sessionId && row.sessionId !== id)) continue;
      if (row.type === "system" && row.subtype === "compact_boundary") last = null;
      const usage = row.message?.usage;
      if (row.type !== "assistant" || !usage || row.message.model === "<synthetic>") continue;
      read = usage.cache_read_input_tokens;
      const write = usage.cache_creation_input_tokens ?? 0;
      if (!count(usage.input_tokens) || !count(write)) continue;
      total = usage.input_tokens + read + write;
      const tiers = usage.cache_creation;
      if (read > 0 || write > 0)
        seconds = tiers?.ephemeral_1h_input_tokens > 0 && !tiers.ephemeral_5m_input_tokens ? 3600 : 300;
    } else if (agent === "agy") {
      if (row.source !== "MODEL" || row.status !== "DONE" || !count(row.input_tokens)) continue;
      read = row.cache_read_tokens;
      total = row.input_tokens + read + (row.cache_write_tokens ?? 0);
    }
    if (Number.isFinite(at) && count(total) && total && count(read) && read <= total)
      last = { at, read, total, seconds, context };
  }
  return last;
}

function json(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function openFiles(pid, run) {
  if (process.platform === "linux" && run === execFileSync) {
    const dir = "/proc/" + pid + "/fd/";
    try {
      return fs.readdirSync(dir).flatMap((fd) => {
        try {
          return [fs.readlinkSync(dir + fd)];
        } catch {
          return [];
        }
      });
    } catch {
      /* Codex can restrict procfs. */
    }
  }
  try {
    return run("lsof", ["-nP", "-a", "-p", String(pid), "-Fn"], options)
      .split("\n")
      .filter((s) => s.startsWith("n/"))
      .map((s) => s.slice(1));
  } catch {
    return [];
  }
}

function freshRecord(home, { terminal, pid, agent }, run) {
  const file = path.join(home, ".local/state/herdr-history/terminal-" + terminal + ".json");
  const saved = json(file);
  if (saved?.agent !== agent || !uuid.test(saved.id)) return;
  const elapsed = run("ps", ["-p", String(pid), "-o", "etime="], options).trim();
  if (!/^(?:\d+-)?(?:\d+:)?\d+:\d+$/.test(elapsed)) return;
  const age = elapsed
    .split(/[-:]/)
    .reverse()
    .reduce((v, n, i) => v + Number(n) * [1, 60, 3600, 86400][i], 0);
  if (fs.statSync(file).mtimeMs >= Date.now() - (age + 1) * 1000) return saved.id;
}

function query(db, sql) {
  if (!fs.existsSync(db)) return [];
  let DatabaseSync;
  try {
    ({ DatabaseSync } = require("node:sqlite"));
  } catch {
    /* Older Node */
  }
  if (!DatabaseSync)
    return JSON.parse(
      execFileSync("sqlite3", ["-readonly", "-json", db], {
        ...options,
        stdio: ["pipe", "pipe", "ignore"],
        input: sql + ";\n",
      }) || "[]",
    );
  const conn = new DatabaseSync(db, { readOnly: true });
  try {
    return conn.prepare(sql).all();
  } finally {
    conn.close();
  }
}

function codexFile(home, target, files, run) {
  const dir = path.resolve((home === os.homedir() && process.env.CODEX_HOME) || path.join(home, ".codex"));
  const base = dir + "/sessions/";
  const rollouts = [...new Set(files.filter((f) => f.startsWith(base) && f.endsWith(".jsonl")))];
  if (rollouts.length === 1) return rollouts[0];
  // Shared servers own their own file descriptors. Require a unique match
  // against the live terminal title, never the tab label or newest file.
  const name = (target.title || "")
    .replace(/^[⠁-⣿✦✳✋⏳●•✻✽✢✶✺✓✔\ufe0f\s]+/u, "")
    .split(" | ")[0]
    .trim();
  const quote = (s) => "'" + s.replaceAll("'", "''") + "'";
  const id = !name || /^codex$/i.test(name) ? freshRecord(home, target, run) : null;
  if (!id && (!target.cwd || !name || /^codex$/i.test(name))) return;
  const filter = id ? "id=" + quote(id) : "name=" + quote(name) + " AND cwd=" + quote(target.cwd);
  const rows = query(
    path.join(dir, "state_5.sqlite"),
    "SELECT id,rollout_path FROM threads WHERE archived=0 AND source IN ('vscode','cli') AND " +
      filter +
      " LIMIT 2",
  );
  if (rows.length !== 1 || !uuid.test(rows[0].id)) return;
  const file = path.resolve(rows[0].rollout_path);
  if (
    file.startsWith(base) &&
    file.endsWith("-" + rows[0].id + ".jsonl") &&
    (!rollouts.length || rollouts.includes(file))
  )
    return file;
}

function locate(home, target, run) {
  const { agent, pid } = target;
  if (agent === "claude") {
    const dir = (home === os.homedir() && process.env.CLAUDE_CONFIG_DIR) || path.join(home, ".claude");
    const session = json(path.join(dir, "sessions", pid + ".json"));
    const id = session ? session.pid === pid && session.sessionId : freshRecord(home, target, run);
    if (!uuid.test(id)) return;
    const projects = path.join(dir, "projects");
    const matches = fs
      .readdirSync(projects)
      .map((d) => path.join(projects, d, id + ".jsonl"))
      .filter((f) => fs.existsSync(f));
    if (matches.length === 1) return { file: matches[0], id };
  } else if (agent === "agy") {
    const dir = path.join(home, ".gemini/antigravity-cli");
    const locks = [
      ...new Set(
        openFiles(pid, run)
          .filter((f) => f.startsWith(dir + "/presence/") && f.endsWith(".lock"))
          .map((f) => path.basename(f, ".lock")),
      ),
    ];
    if (locks.length > 1) return;
    const id = locks[0] || freshRecord(home, target, run);
    if (uuid.test(id))
      return { file: path.join(dir, "brain", id, ".system_generated/logs/transcript.jsonl"), id };
  } else if (agent === "codex") {
    const file = codexFile(home, target, openFiles(pid, run), run);
    if (file) return { file };
  }
}

function collect(target, home, run = execFileSync) {
  if (!/^t[a-z0-9]+$/i.test(target.terminal) || !Number.isSafeInteger(target.pid) || target.pid < 2)
    return null;
  const found = locate(home, target, run);
  if (!found || !fs.existsSync(found.file)) return null;
  const fd = fs.openSync(found.file, "r");
  try {
    const { size } = fs.fstatSync(fd);
    // Most token events fit in the last block. Expand for long tool outputs.
    for (const limit of [131072, 1048576, 8388608]) {
      const buf = Buffer.alloc(Math.min(limit, size));
      const n = fs.readSync(fd, buf, 0, buf.length, size - buf.length);
      const text = buf.toString("utf8", 0, n);
      const stats = readUsage(target.agent, text, found.id);
      if (stats || size <= limit) return stats;
    }
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

function main([terminal, agent, expected]) {
  if (!/^t[a-z0-9]+$/i.test(terminal)) return null;
  const home = os.homedir();
  const hc = path.join(home, ".local/bin/hc");
  const live = JSON.parse(execFileSync(fs.existsSync(hc) ? hc : "hc", ["get", terminal, "--json"], options));
  const pid = live.foreground?.pid;
  const apps = {
    codex: ["codex"],
    claude: ["claude", "claude-code"],
    agy: ["agy", "antigravity", "antigravity-cli"],
  };
  if (!pid || (live.status?.app && !apps[agent]?.includes(live.status.app))) return null;
  if (live.address !== terminal || live.state !== "live" || (expected !== "-" && pid !== Number(expected)))
    return null;
  const stats = collect(
    { terminal, agent, pid, title: live.title, cwd: live.foreground.cwd || live.cwd },
    home,
  );
  // Use the remote clock for event age, then tick on the desktop.
  if (stats) return { ...stats, observed: Date.now() };
  return null;
}
module.exports = { collect, readUsage };
if (!require.main || require.main === module) {
  let result;
  try {
    result = main(process.argv.slice(-3));
  } catch {
    /* No trustworthy sample. */
  }
  console.log(JSON.stringify(result || null));
}
