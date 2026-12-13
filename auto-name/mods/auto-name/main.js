import { View, div } from "gpui-kit";
import {
  agents,
  appHome,
  checking,
  exec,
  layoutOptions,
  readTextFile,
  run,
  spaces,
  terminals,
} from "herdr";
import { candidates, shortName } from "./names.js";

async function conversationTitle(row) {
  const [terminal, machine] = row.address.split("/").reverse();
  const file = appHome() + "/mods/auto-name/lookup.cjs";
  const args = [terminal, String(row.pid), row.resumed];
  const result = machine
    ? await exec(
        "sh",
        [
          "-lc",
          `
      if ! command -v node >/dev/null; then
        for node in "$HOME"/.nvm/versions/node/v*/bin/node; do
          [ -x "$node" ] && PATH="$(dirname "$node"):$PATH"
        done
      fi
      exec node -e "$1" -- "$2" "$3" "$4"`,
          "title",
          await readTextFile(file),
          ...args,
        ],
        { on: machine, timeout: 5000 },
      )
    : await exec("node", [file, ...args], { timeout: 5000 });
  return result.code ? "" : shortName(result.stdout);
}

function pending() {
  return layoutOptions().auto_name
    ? candidates(spaces(), agents(), terminals())
    : [];
}

export default class AutoName extends View {
  init() {
    this.jobs = new Map();
  }

  render(cx) {
    if (checking()) return div();
    const rows = pending();
    const keys = new Set(rows.map((r) => r.key));
    for (const key of this.jobs.keys())
      if (!keys.has(key)) this.jobs.delete(key);
    for (const row of rows) {
      if (!row.name && !(row.agy && row.pid)) continue;
      const prev = this.jobs.get(row.key);
      if (prev && (prev.busy || prev.done || prev.turn === row.turn)) continue;
      const job = { busy: true, turn: row.turn };
      this.jobs.set(row.key, job);
      this.schedule(cx, row, job, 0);
    }
    return div();
  }

  schedule(cx, row, job, attempt) {
    const current = () =>
      this.jobs.get(row.key) === job &&
      pending().find((r) => r.key === row.key);
    cx.timer.after([900, 3000, 10000, 30000][attempt], (cx) => {
      const live = current();
      if (!live) return;
      cx.spawn(async (cx) => {
        let title = live.name;
        if (live.agy) {
          try {
            title = await conversationTitle(live);
          } catch {
            /* Remote disconnected or missing runtime. */
          }
        }
        const next = current();
        if (!next) return;
        if (!live.agy) title = next.name;
        if (!title) {
          if (attempt < 3) this.schedule(cx, next, job, attempt + 1);
          else {
            job.busy = false;
            cx.notify();
          }
          return;
        }
        job.done = true;
        if (next.pane) run("pane.rename", { pane: next.pane, name: title });
        if (next.id) run("tab.rename", { id: next.id, name: title });
      });
    });
  }
}
