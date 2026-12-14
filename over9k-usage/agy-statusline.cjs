const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { randomUUID } = require("node:crypto");
const { spawnSync } = require("node:child_process");

const home = os.homedir();
const cache = path.join(home, ".cache/over9k/usage/antigravity.json");
const settings = path.join(home, ".gemini/antigravity-cli/settings.json");
const labels = ["gemini-5h", "gemini-weekly", "3p-5h", "3p-weekly"];
const quote = (text) => "'" + text.replaceAll("'", "'\\''") + "'";
const read = (file) => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;

function write(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = file + ".tmp-" + randomUUID();
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  try {
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

function collect(payload, old, at) {
  const previous = old?.plan === payload.plan_tier ? old : null;
  const quota = {};
  let received = false;
  for (const label of labels) {
    const incoming = payload.quota?.[label];
    const saved = previous?.quota?.[label];
    const expiry = (bucket, observed) => Date.parse(bucket?.reset_time) / 1000 ||
      (Number.isFinite(bucket?.reset_in_seconds) ? observed + bucket.reset_in_seconds : null);
    const savedReset = expiry(saved, previous?.at);
    const nextReset = expiry(incoming, at);
    const usable = Number.isFinite(incoming?.remaining_fraction);
    received ||= usable;
    const keep = savedReset > at && (!usable || savedReset > nextReset + 60 ||
      (Math.abs(savedReset - nextReset) <= 60 && saved.remaining_fraction < incoming.remaining_fraction));
    if (keep) quota[label] = { ...saved, reset_in_seconds: savedReset - at };
    else if (usable)
      quota[label] = { remaining_fraction: incoming.remaining_fraction,
        reset_in_seconds: nextReset === null ? null : Math.max(0, nextReset - at),
        reset_time: incoming.reset_time };
  }
  return received ? { at, plan: payload.plan_tier, quota } : null;
}

function usageResponse(payload, previous) {
  if (payload.status !== "SUCCESS" || typeof payload.response !== "string") return payload;
  const quota = {};
  for (const row of payload.response.split("\n")) {
    const [group, window, remaining, reset] = row.split("\t");
    const prefix = { "Gemini Models": "gemini", "Claude and GPT models": "3p" }[group];
    const suffix = { "Five Hour Limit Remaining": "5h", "Weekly Limit Remaining": "weekly" }[window];
    if (prefix && suffix && /^\d+(?:\.\d+)?%$/.test(remaining))
      quota[prefix + "-" + suffix] = { remaining_fraction: parseFloat(remaining) / 100, reset_time: reset || undefined };
  }
  return { quota, plan_tier: previous?.plan };
}

function install() {
  if (!fs.existsSync(path.dirname(settings))) throw Error("Antigravity has no settings directory");
  const config = read(settings) ?? {};
  const line = config.statusLine;
  const command = [process.execPath, __filename].map(quote).join(" ");
  if (line?.command?.includes("agy-statusline.cjs")) {
    if (!line.command.startsWith(command)) throw Error("Another Antigravity usage collector is configured");
    if (line.enabled === false) write(settings, { ...config, statusLine: { ...line, enabled: true } });
    return;
  }
  if (line != null && (line.type !== "command" || typeof line.command !== "string"))
    throw Error("Unsupported Antigravity status line configuration");
  if (fs.existsSync(settings)) {
    const backup = settings + ".before-over9k-usage-" + Date.now();
    fs.copyFileSync(settings, backup, fs.constants.COPYFILE_EXCL);
    fs.chmodSync(backup, 0o600);
  }
  config.statusLine = { ...line, type: "command", enabled: true,
    command: command + (line?.enabled !== false && line?.command ? " " + quote(line.command) : "") };
  write(settings, config);
}

if (require.main === module) {
  const argument = process.argv[2];
  if (argument === "--install") install();
  else {
    const input = fs.readFileSync(0);
    try {
      let previous;
      try { previous = read(cache); } catch {}
      const updated = collect(usageResponse(JSON.parse(input), previous), previous, Math.floor(Date.now() / 1000));
      if (updated) write(cache, updated);
    } catch (error) {
      process.stderr.write("Over9k quota cache: " + error.message + "\n");
    }
    if (argument) {
      const result = spawnSync("sh", ["-c", argument], { input, stdio: ["pipe", "inherit", "inherit"] });
      process.exitCode = result.status ?? 1;
    }
  }
}

module.exports = { collect };
