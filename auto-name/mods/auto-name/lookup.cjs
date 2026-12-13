// Executed on the terminal's own machine. Return only the matching title.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

function activeLocks(home, pid, run) {
  const prefix = "n" + path.join(home, ".gemini/antigravity-cli/presence/");
  try {
    const files = run("lsof", ["-nP", "-a", "-p", pid, "-Fn"], {
      encoding: "utf8",
      timeout: 2000,
    });
    return [
      ...new Set(
        files
          .split("\n")
          .filter((line) => line.startsWith(prefix) && line.endsWith(".lock"))
          .map((line) => line.slice(prefix.length, -5)),
      ),
    ];
  } catch {
    return [];
  }
}

function lookup(terminal, pid, resumed, home, run = execFileSync) {
  if (!/^t[a-z0-9]+$/i.test(terminal) || !/^[1-9]\d*$/.test(pid)) return;
  const locks = activeLocks(home, pid, run);
  if (locks.length > 1) return;
  let id = locks[0] || resumed;
  if (id === "-") {
    const record = path.join(
      home,
      ".local/state/herdr-history/terminal-" + terminal + ".json",
    );
    const modified = fs.statSync(record).mtimeMs;
    const { agent, id: saved } = JSON.parse(fs.readFileSync(record, "utf8"));
    if (agent !== "agy") return;
    id = saved;
    // Recovery records outlive the process. Reject records from earlier launches.
    const elapsed = run("ps", ["-p", pid, "-o", "etime="], {
      encoding: "utf8",
    }).trim();
    if (!/^(?:\d+-)?(?:\d+:)?\d+:\d+$/.test(elapsed)) return;
    const seconds = elapsed
      .split(/[-:]/)
      .reverse()
      .reduce((s, n, i) => s + Number(n) * [1, 60, 3600, 86400][i], 0);
    if (modified < Date.now() - (seconds + 1) * 1000) return;
  }
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) return;
  const db = path.join(
    home,
    ".gemini/antigravity-cli/conversation_summaries.db",
  );
  const sql =
    "SELECT substr(title,1,240) AS title FROM conversation_summaries WHERE parent_conversation_id='' AND step_count>0 AND conversation_id='" +
    id +
    "'";
  try {
    return run("sqlite3", ["-readonly", db, sql], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch (e) {
    if (e.code !== "ENOENT") {
      // macOS SQLite can require writable WAL metadata even for a read-only query.
      const pending = () =>
        ["-wal", "-journal"].some((ext) => fs.existsSync(db + ext));
      if (!String(e.stderr).includes("unable to open database") || pending())
        throw e;
      const dir = fs.mkdtempSync(
        path.join(require("node:os").tmpdir(), "herdr-title-"),
      );
      try {
        const copy = path.join(dir, "summary.db");
        const before = fs.statSync(db);
        fs.copyFileSync(db, copy);
        const after = fs.statSync(db);
        if (
          before.ino !== after.ino ||
          before.mtimeMs !== after.mtimeMs ||
          pending()
        )
          return;
        const uri =
          require("node:url").pathToFileURL(copy).href + "?immutable=1";
        return run("sqlite3", ["-readonly", uri, sql], {
          encoding: "utf8",
        }).trim();
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
    const conn = new (require("node:sqlite").DatabaseSync)(db, {
      readOnly: true,
    });
    try {
      return conn.prepare(sql).get()?.title;
    } finally {
      conn.close();
    }
  }
}
module.exports = { lookup };
if (!require.main || require.main === module) {
  try {
    console.log(
      lookup(...process.argv.slice(-3), require("node:os").homedir()) || "",
    );
  } catch {
    process.exitCode = 1;
  }
}
