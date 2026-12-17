// Usage limits across every model, at the bottom of the sidebar (main-projects
// layout, block "usage", between the project list and the footer). One row per
// service with limits: its name, plan, when its fullest limit resets, a dot and
// that limit's used %; a click shows every limit as a bar. A click on a limit makes
// it the row's headline and puts it first (shared "over9k.usageHeadline"), until it's
// clicked again. Claude billed by use has no limits: its row has a cost instead,
// and tabs for the period it covers, with a chart by day and model. Local models have
// no limits, so they aren't here.
// Where the numbers come from (this computer):
//   Claude       ~/.cache/over9k/usage/claude.json, saved by Over9k's optional status
//                line (claude-statusline.sh: Options › Session footers, or "Show its
//                limits" here), the only thing Claude Code gives its limits to; plan
//                from ~/.claude.json's oauthAccount.planDisplayName. Billed by use
//                (Bedrock, Vertex, Foundry, an API key: no plan limits; claude.json says
//                which) the row shows cost: api-cost.py next to this file, from the
//                transcripts. Run on each machine, so one billed by use gets its own row.
//   Gemini       ~/.cache/over9k/usage/antigravity.json, written by
//                Antigravity's (over9k/antigravity/agy-statusline.sh, optional: README):
//                gemini-* and 3p-* (Claude and GPT) buckets, and the plan.
//   Codex        the last rate_limits in its newest session file.
// Each is as fresh as that program's last run; a limit whose reset time has
// passed shows 0%. Limits belong to the account, not the computer: Gemini's come
// from whichever connected computer saved them last (REMOTE), when it's the same
// plan; Claude's are the furthest on of every reading of the same account
// (accountUuid in ~/.claude.json), as a computer's sessions each save their own (further()).
// A subscription only a connected computer has gets a row too, naming that computer:
// a Claude account other than this computer's (or any, when this one is billed by
// use or has no Claude), and Codex when this computer has none.
// Over9k's Options › Usage (shared "sidebar.options": usage,
// usageClaude, usageCodex, usageGemini) hides the section or a service.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { focused, panes, terminals, window, theme, exec, home, appHome, run, shared, setShared, layout, notify, readTextFile, machines, checking, props, openOverlay, closeOverlay } from "herdr";

const BLOCK = "usage";
// Is this copy the Over9k layout's (its "usage" block above the footer)? Else it
// is the mod on its own, docked at the bottom: one line across the window.
function inLayout() {
  const find = (n) => n && (n.id === BLOCK && n.content?.mod === "over9k-usage" ? n : (n.children ?? []).map(find).find(Boolean));
  return Boolean(find(layout()));
}
const ROW = 28, LIMIT = 20, TABS = 26, GRAPH = 72;
// The sidebar folded to its rail (by its width, as over9k's own check): each
// service is a cell CELL high, its name over its headline number.
const CELL = 34;
function narrow() {
  const find = (n) => n && (n.id === "sidebar" ? n : (n.children ?? []).map(find).find(Boolean));
  return (find(layout())?.size?.px ?? Infinity) < 160;
}

const CODEX = `f=$(ls -t "$HOME"/.codex/sessions/*/*/*/*.jsonl 2>/dev/null | head -n 1); [ -n "$f" ] || exit 0
grep '"rate_limits"[[:space:]]*:[[:space:]]*{' "$f" | tail -n 1 | jq -c '
  .timestamp as $at | (.payload.rate_limits // .rate_limits) |
  {at: $at, plan: .plan_type, primary, secondary}' 2>/dev/null`;
const CLAUDE_PLAN = `jq -r '.oauthAccount.planDisplayName // empty' "$HOME/.claude.json" 2>/dev/null`;
const ACCOUNT = `grep -o '"accountUuid": *"[^"]*"' "$HOME/.claude.json" 2>/dev/null | head -n 1 | sed 's/.*"\\([^"]*\\)"$/\\1/'`;
// Another computer's saved limits, Claude account and plan, and Codex's limits, a
// line each (empty when missing).
const REMOTE = `u="$HOME/.cache/over9k/usage"; tr -d '\\n' 2>/dev/null < "$u/claude.json"; echo; tr -d '\\n' 2>/dev/null < "$u/antigravity.json"; echo
printf '%s\\n' "$(${ACCOUNT})"
printf '%s\\n' "$(${CLAUDE_PLAN})"
printf '%s\\n' "$(${CODEX})"`;

// Of two readings of one limit, the one further on: the later window, or in the
// same window (resets within a minute) the one with more used. Sessions each save
// the limits of their own last reply, so the newest file isn't the newest reading.
function further(a, b) {
  if (!a || !b) return a ?? b ?? null;
  const ra = a.resets_at ?? 0, rb = b.resets_at ?? 0;
  if (Math.abs(ra - rb) > 60) return ra > rb ? a : b;
  return (b.used_percentage ?? 0) > (a.used_percentage ?? 0) ? b : a;
}

// Seconds as "3h 54m", "6d 23h", "12m".
function left(s) {
  s = Math.max(0, Math.round(s));
  return s < 3600 ? `${Math.max(1, Math.floor(s / 60))}m` : s < 86400 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
}
// A window's length in words: 300 minutes is "5 hours", 10080 "7 days".
function windowName(min) {
  if (!min) return "Limit";
  return min % 1440 === 0 ? `${min / 1440}d` : min % 60 === 0 ? `${min / 60}h` : `${min}m`;
}
// "Google AI Ultra" is "Ultra"; "Claude Max" is "Max".
const money = (n) => `$${(n ?? 0).toFixed(2)}`;
const SPEND_TIP = "Estimated from tokens at list prices, not your bill";
// The tabs of a row billed by use: what its chart and headline cover.
const PERIODS = [{ label: "30 days", days: 30, tab: "30d" }, { label: "2 weeks", days: 14, tab: "2w" },
  { label: "1 week", days: 7, tab: "1w" }, { label: "1 day", days: 1, tab: "1d" }];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayName = (day) => { const [, m, d] = day.split("-"); return `${MONTHS[m - 1]} ${Number(d)}`; };
const planName = (p) => (p ?? "").replace(/^(google ai|claude|chatgpt)\s+/i, "").replace(/^\w/, (c) => c.toUpperCase()) || null;

// A computer's Claude billed by use (m: a machine, or null for this one), or null if it isn't.
async function apiRow(m) {
  const script = await readTextFile(`${appHome().replace(/\\/g, "/")}/mods/over9k-usage/api-cost.py`).catch(() => null);
  if (!script) return null;
  const options = m ? { on: m } : {};
  const r = await exec("python3", ["-c", script], options).catch(() => null) ?? await exec("python", ["-c", script], options).catch(() => null);
  try {
    const { plan, days } = JSON.parse(r.stdout);
    return { key: m ? `claude:${m}` : "claude", service: "claude", name: "Claude", plan, where: m, days };
  } catch { return null; }
}

// The cost of the last n days, in all and by model (most first).
function spendIn(days, n) {
  const by = {};
  for (const d of days.slice(-n)) for (const [name, cost] of Object.entries(d.models)) by[name] = (by[name] ?? 0) + cost;
  const models = Object.entries(by).map(([name, cost]) => ({ name, cost })).sort((a, b) => b.cost - a.cost);
  return { total: models.reduce((a, x) => a + x.cost, 0), models };
}

async function readJson(path) {
  const r = await exec("cat", [path]).catch(() => null);
  try { return r?.code === 0 ? JSON.parse(r.stdout) : null; } catch { return null; }
}

export default class Usage extends View {
  init(_props, cx) {
    if (props()?.usageDetails || props()?.usageOverview) return;
    this.history = new Map();
    this.services = [];
    this.local = [];
    this.machineRows = {};
    this.remote = {}; // machine -> { claude, agy, account }: its saved limits
    this.fetching = new Set();
    this.open = new Set(shared("over9k.usageOpen") ?? []);
    this.picked = shared("over9k.usageHeadline") ?? {};
    this.height = 0;
    if (checking()) return;
    cx.timer.every(1000, cx => {
      if (!window()?.visible || !this.chat) return;
      this.syncChat(cx);
      const sample = this.chat?.sample;
      if (sample && this.cacheText(sample,Date.now()) !== this.cacheText(sample,Date.now()-1000)) cx.notify();
    });
    cx.spawn(async (cx) => {
      for (;;) {
        await this.load(cx);
        cx.notify();
        await cx.sleep(30000);
      }
    });
  }

  chatTarget() {
    const focus = focused();
    if (!focus?.terminal) return;
    const pane = panes().find(p => p.pane === focus.pane && p.terminal === focus.terminal);
    if (!pane || pane.program?.shell) return;
    const app = pane.app || pane.program?.key;
    const agent = app === "codex" ? "codex" : ["claude","claude-code"].includes(app) ? "claude"
      : ["agy","antigravity","antigravity-cli"].includes(app) ? "agy" : null;
    if (!agent) return;
    const term = terminals().find(t => t.address === focus.terminal);
    const [terminal,machine] = focus.terminal.split("/").reverse();
    if (!term || !/^t[a-z0-9]+$/i.test(terminal) ||
        (machine && !machines().some(m => m.name === machine && m.layout === "ready"))) return;
    const pid = String(term.foreground?.pid || "-");
    const title = (pane.title || "").replace(/^[⠁-⣿✦✳✋⏳●•✻✽✢✶✺✓✔\ufe0f\s]+/u,"");
    const key = JSON.stringify([focus.pane,focus.terminal,term.created_ms,agent,pid,title]);
    return {key,agent,terminal,machine,pid,turn:term.turn,busy:pane.status==="working"};
  }

  syncChat(cx, visible=true) {
    const target = this.chatTarget();
    if (!target) { this.chat = null; return; }
    if (this.chat?.key !== target.key) this.chat = {key:target.key,agent:target.agent};
    else if (!visible) return;
    const chat = this.chat;
    if (chat.pending || (Date.now() < chat.next && chat.turn === target.turn && chat.busy === target.busy)) return;
    chat.pending = true;
    chat.turn = target.turn;
    chat.busy = target.busy;
    const current = () => this.chat === chat && this.chatTarget()?.key === chat.key;
    cx.spawn(async cx => {
      let sample = null;
      try {
        const file = appHome()+"/mods/over9k-usage/chat-cache.cjs";
        const args = [target.terminal,target.agent,target.pid];
        const source = target.machine && await readTextFile(file);
        if (!current()) return;
        const result = target.machine
          ? await exec("sh",["-lc",`
              if ! command -v node >/dev/null; then
                for n in "$HOME"/.nvm/versions/node/v*/bin/node; do
                  [ -x "$n" ] && PATH="$(dirname "$n"):$PATH"
                done
              fi
              exec node -e "$1" -- "$2" "$3" "$4"`, "cache",source,...args],
              {on:target.machine,timeout:6000})
          : await exec("node",[file,...args],{timeout:5000});
        const data = result.code === 0 && JSON.parse(result.stdout);
        if (data && Number.isSafeInteger(data.read) && Number.isSafeInteger(data.total) &&
            data.read >= 0 && data.total > 0 && data.read <= data.total &&
            Number.isFinite(data.at) && Number.isFinite(data.observed) &&
            [null,300,1800,3600].includes(data.seconds))
          sample = {...data,received:Date.now()};
      } catch { /* No reading for this chat or host. */ }
      finally {
        chat.pending = false;
        if (current()) {
          chat.sample = sample;
          chat.next = Date.now() + (target.busy ? 5000 : 15000);
          cx.notify();
        }
      }
    });
  }

  cacheText(sample, now) {
    const age = Math.max(0,Math.floor((sample.observed-sample.at + now-sample.received)/1000));
    const remain = sample.seconds-age;
    if (sample.seconds && remain > 0)
      return "~"+Math.floor(remain/60)+":"+String(remain%60).padStart(2,"0");
    if (sample.seconds) return "timer ended";
    return age < 60 ? "just now" : left(age)+" ago";
  }

  cachePercent({read,total}) {
    const pct = Math.round(read*100/total);
    if (read > 0 && pct === 0) return "<1%";
    if (read < total && pct === 100) return ">99%";
    return pct+"%";
  }

  chatFooter(t) {
    const {agent,sample} = this.chat;
    const name = {codex:"Codex",claude:"Claude",agy:"Agy"}[agent];
    const row = h_flex().id("chat-cache").min_w(0).flex_1().justify_end().items_center()
      .gap(7).overflow_hidden().text_size(12).text_color(t.muted);
    if (!sample) return row.tooltip("No reliable cache reading for this conversation yet.")
      .child(div().truncate().child(name+" cache "+(this.chat.pending ? "…" : "—")));
    const clock = this.cacheText(sample,Date.now());
    const estimate = clock.startsWith("~");
    const urgent = estimate && Number(clock.slice(1).split(":")[0]) < 2;
    const hit = this.cachePercent(sample);
    const detail = sample.seconds
      ? "Estimated "+(sample.seconds/60)+" min cache window. Actual cache lifetime can vary."
      : "Time since the last reading. No cache lifetime was reported.";
    return row.tooltip(name+" · Last request reused "+sample.read+" of "+sample.total+" input tokens.\n"+detail)
      .child(div().truncate().child(name+" cache"))
      .child(div().flex_none().text_color(urgent ? t.ansi3 : estimate ? t.ansi2 : t.muted).child(clock))
      .child(div().flex_none().text_color(t.foreground).child("Hit "+hit))
      .child(div().truncate().child(Number.isInteger(sample.context) ? "Ctx "+sample.context+"%"
        : (sample.total < 1000 ? sample.total : Math.round(sample.total/1000)+"k")+" in"));
  }

  async load(cx) {
    const dir = `${home()}/.cache/over9k/usage`;
    const claude = await readJson(`${dir}/claude.json`);
    const api = claude?.api || claude?.bedrock ? await apiRow(null) : null;
    const plan = api ? null : (await exec("sh", ["-c", CLAUDE_PLAN]).catch(() => null))?.stdout.trim();
    const account = (await exec("sh", ["-c", ACCOUNT]).catch(() => null))?.stdout.trim() || null;
    const codex = await exec("sh", ["-c", CODEX]).then((r) => JSON.parse(r.stdout || "null")).catch(() => null);
    const agy = await readJson(`${dir}/antigravity.json`);
    this.mine = { claude, api, plan, account, codex, agy };
    this.build();
    this.loadMachines(cx);
  }

  // The newest of this computer's saved limits and the connected computers' that
  // count as the same (same(file)): limits are the account's, saved where it last ran.
  newest(file, key, same) {
    return Object.values(this.remote).map((r) => r[key]).filter((x) => x && same(x))
      .reduce((a, b) => ((b.at ?? 0) > (a?.at ?? 0) ? b : a), file);
  }

  // This computer's rows, from what load() and loadMachines() read.
  build() {
    if (!this.mine) return;
    const now = Date.now() / 1000;
    const out = [];
    // A limit: label, used % (0 once it has reset), seconds to its reset.
    const limit = (label, used, resetsAt) => resetsAt && resetsAt <= now
      ? { label, used: 0, left: null, resetsAt }
      : { label, used: Math.max(0, Math.min(100, used ?? 0)), left: resetsAt ? resetsAt - now : null, resetsAt };

    const { api, plan, account, codex } = this.mine;
    const sub = (x) => !x.api && !x.bedrock && (x.five_hour || x.seven_day);
    // A Claude subscription's row, from every reading of its limits.
    const claudeRow = (seen, more) => {
      const five = seen.map((x) => x.five_hour).reduce(further, null), seven = seen.map((x) => x.seven_day).reduce(further, null);
      const at = Math.max(0, ...seen.map((x) => Number(x.at) || 0));
      if (five || seven) out.push({ key: "claude", name: "Claude", ...more, at, limits: [
        five && limit("5h", five.used_percentage, five.resets_at),
        seven && limit("7d", seven.used_percentage, seven.resets_at),
      ].filter(Boolean) });
    };
    // The connected computers' readings, each with its computer and plan.
    const theirs = Object.entries(this.remote).filter(([, r]) => r.claude && sub(r.claude)).map(([m, r]) => ({ ...r.claude, m, plan: r.plan }));
    // This computer's account (none when it's billed by use): its own readings and theirs of it.
    const own = api ? null : account;
    if (api) out.push(api);
    else claudeRow([this.mine.claude && sub(this.mine.claude) ? this.mine.claude : null, ...theirs.filter((x) => own && x.account === own)].filter(Boolean), { plan: planName(plan) });
    // Accounts only other computers are signed in to: a row each, naming where.
    const others = new Map();
    for (const x of theirs.filter((x) => !own || x.account !== own)) {
      const id = x.account ?? `on ${x.m}`;
      others.set(id, [...(others.get(id) ?? []), x]);
    }
    for (const [id, seen] of others)
      claudeRow(seen, { key: `claude@${id}`, service: "claude", plan: planName(seen.find((x) => x.plan)?.plan), where: [...new Set(seen.map((x) => x.m))].sort().join(", ") });
    const codexRow = (c, more) => out.push({ key: "codex", name: "Codex", ...more, plan: planName(c.plan), at: Date.parse(c.at) / 1000, limits: [c.primary, c.secondary].filter(Boolean)
      .map((w) => limit(windowName(w.window_minutes), w.used_percent, w.resets_at)) });
    if (codex) codexRow(codex);
    else {
      // None here: a connected computer's (the one whose window runs latest), naming it.
      const latest = (c) => Math.max(c.primary?.resets_at ?? 0, c.secondary?.resets_at ?? 0);
      const [m, r] = Object.entries(this.remote).filter(([, r]) => r.codex?.primary || r.codex?.secondary).sort((a, b) => latest(b[1].codex) - latest(a[1].codex))[0] ?? [];
      if (r) codexRow(r.codex, { key: `codex@${m}`, service: "codex", where: m });
    }
    const agy = this.newest(this.mine.agy?.quota ? this.mine.agy : null, "agy", (x) => x.quota && (!this.mine.agy?.plan || x.plan === this.mine.agy.plan));
    if (agy?.quota) {
      const q = agy.quota, at = agy.at ?? now;
      const b = (key, label) => q[key] && limit(label, (1 - (q[key].remaining_fraction ?? 1)) * 100, q[key].reset_in_seconds != null ? at + q[key].reset_in_seconds : null);
      out.push({ key: "gemini", name: "Gemini", plan: planName(agy.plan), at: agy.at, limits: [
        b("gemini-5h", "5h"), b("gemini-weekly", "7d"), b("3p-5h", "5h 3rd party"), b("3p-weekly", "7d 3rd party"),
      ].filter(Boolean) });
    }
    this.trackReadings(out);
    this.local = out;
    this.compose();
  }

  trackReadings(services) {
    const active = new Set(services.map((service) => service.key));
    for (const key of this.history.keys()) {
      if (!active.has(key)) this.history.delete(key);
    }
    for (const { key, at, limits } of services) {
      if (!Number.isFinite(at) || at <= 0 || !limits?.length) continue;
      const readings = this.history.get(key) ?? [];
      if (readings[0]?.at >= at) continue;
      const values = limits.filter((limit) => limit.resetsAt == null || limit.left != null)
        .map(({ label, used }) => ({ label, used }));
      if (values.length) this.history.set(key, [{ at, values }, ...readings].slice(0, 7));
    }
  }

  // Other machines answer on their own time: one that hangs holds up only its row.
  loadMachines(cx) {
    const ready = (machines() ?? []).filter((m) => m.name && m.layout === "ready").map((m) => m.name);
    for (const m of Object.keys(this.machineRows)) if (!ready.includes(m)) delete this.machineRows[m];
    for (const m of Object.keys(this.remote)) if (!ready.includes(m)) delete this.remote[m];
    for (const m of ready) {
      if (this.fetching.has(m)) continue;
      this.fetching.add(m);
      cx.spawn(async (cx) => {
        const r = await exec("sh", ["-c", REMOTE], { on: m }).catch(() => null);
        const [c, g, account, plan, codex] = (r?.stdout ?? "").split("\n");
        const json = (t) => { try { return t ? JSON.parse(t) : null; } catch { return null; } };
        const claude = json(c);
        const row = claude?.api || claude?.bedrock ? await apiRow(m) : null;
        this.fetching.delete(m);
        if ((machines() ?? []).some((x) => x.name === m && x.layout === "ready")) {
          this.machineRows[m] = row;
          this.remote[m] = { claude: claude && { ...claude, account: account?.trim() || null }, agy: json(g), plan: plan?.trim() || null, codex: json(codex) };
        }
        this.build();
        cx.notify();
      });
    }
    this.compose();
  }

  // This computer's rows, with other machines' after its Claude.
  compose() {
    const at = this.local.findIndex((s) => s.key === "claude") + 1;
    this.all = [...this.local.slice(0, at), ...Object.values(this.machineRows).filter(Boolean), ...this.local.slice(at)];
    this.pick();
  }

  // What Options says to show.
  pick() {
    const o = shared("sidebar.options") ?? {};
    const want = { claude: o.usageClaude !== false, codex: o.usageCodex !== false, gemini: o.usageGemini !== false };
    this.services = o.usage === false ? [] : (this.all ?? []).filter((s) => want[s.service ?? s.key] !== false);
    this.fit();
  }

  // The block's height: every row, plus the open ones' limits.
  fit() {
    if (!inLayout()) return;
    const h = !this.services.length ? 0 : narrow() ? 8 + this.services.length * CELL : 6 + this.services.reduce((n, s) => n + ROW + (this.open.has(s.key) ? (s.days ? TABS + GRAPH + Math.max(1, spendIn(s.days, this.period(s).days).models.length) * LIMIT : Math.max(1, s.limits?.length ?? 0) * LIMIT) + 4 : 0), 0);
    if (h !== this.height) { this.height = h; run("layout.resize", { id: BLOCK, px: h }); }
  }

  toggle(key, cx) {
    if (this.open.has(key)) this.open.delete(key); else this.open.add(key);
    setShared("over9k.usageOpen", [...this.open]);
    this.fit();
    cx.notify();
  }

  // The limit a service's row shows: the one picked for it, or else its fullest.
  headline(s) {
    if (!s.limits?.length) return null;
    return s.limits.find((l) => l.label === this.picked[s.key]) ?? s.limits.reduce((a, b) => (b.used > a.used ? b : a));
  }

  // The tab a row billed by use is on: the one picked for it, or else the day.
  period(s) {
    return PERIODS.find((p) => p.label === this.picked[s.key]) ?? PERIODS[PERIODS.length - 1];
  }

  pickPeriod(key, label, cx) {
    this.picked[key] = label;
    setShared("over9k.usageHeadline", this.picked);
    this.fit();
    cx.notify();
  }

  pickHeadline(key, label, cx) {
    if (this.picked[key] === label) delete this.picked[key]; else this.picked[key] = label;
    setShared("over9k.usageHeadline", this.picked);
    this.fit();
    cx.notify();
  }

  color(t, used) {
    return used >= 80 ? t.ansi1 : used >= 50 ? t.ansi3 : t.ansi2;
  }

  // Claude's limits only reach a status line: on its own, this mod offers to turn
  // on Over9k's (claude-statusline.sh, setup.sh next to this file). Optional.
  setUpClaude(cx) {
    const mods = `${appHome().replace(/\\/g, "/")}/mods`;
    cx.spawn(async (cx) => {
      const r = await exec("sh", [`${mods}/over9k-usage/setup.sh`, "status", "on", `${mods}/over9k-usage/claude-statusline.sh`]).catch(() => null);
      notify(r?.code === 0
        ? { title: "Claude's limits are on their way", body: "They show after Claude Code's next reply, with a status line under its prompt. Agents started from now on get it.", level: "info" }
        : { title: "Couldn't turn on the status line", body: (r?.stderr ?? "").trim() || "Needs sh and jq.", level: "warning" });
      this.checkClaude(cx);
    });
  }

  checkClaude(cx) {
    readTextFile(`${home()}/.claude/settings.json`).then((text) => {
      const ours = /over9k[^/"]*\/claude-statusline\.sh/.test(text ?? "");
      const has = text != null;
      if (ours !== this.claudeOurs || has !== this.claudeHere) { this.claudeOurs = ours; this.claudeHere = has; cx.notify(); }
    }).catch(() => null);
  }

  snapshot(service) {
    const period = service.days ? this.period(service) : null;
    const cost = period ? spendIn(service.days, period.days) : null;
    const { key, name, plan, where, limits = [], at } = service;
    return {
      key, name, plan, where, limits,
      at: Number.isFinite(at) && at > 0 ? at : null,
      cost, period: period?.label ?? null,
      recent: (this.history.get(key) ?? []).filter((reading) => reading.at < at).slice(0, 6),
    };
  }

  showDetails(service) {
    openOverlay({
      mod: "over9k-usage", kind: "popup", width: 340, height: 340,
      props: { usageDetails: this.snapshot(service) },
    });
  }

  showOverview() {
    openOverlay({
      mod: "over9k-usage", kind: "popup", width: 375, height: 340,
      props: { usageOverview: this.services.map((service) => this.snapshot(service)) },
    });
  }

  popupButton(t, id, label, onClick) {
    return div().id(id).px(6).py(3).rounded(4).text_color(t.muted)
      .cursor_pointer().hover((el) => el.bg(t.hover))
      .on_click(onClick).child(label);
  }

  overview(t, providers, overlay) {
    if (this.overviewSelection) {
      return this.details(t, this.overviewSelection, overlay, (_e, cx) => {
        this.overviewSelection = null;
        cx.notify();
      });
    }
    return v_flex().size_full().p(12).gap(9).bg(t.popover).text_color(t.foreground).text_size(13)
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().font_weight(650).child("Agent usage"))
        .child(this.popupButton(t, "usage-details-close", "×", () => closeOverlay(overlay))))
      .child(v_flex().id("usage-overview-list").flex_1().min_h(0).overflow_y_scrollbar().gap(6)
        .when(!providers.length, (el) => el.child(div().text_color(t.muted).child("No cached readings")))
        .children(providers.map((provider) =>
          v_flex().id("usage-provider-" + provider.key).flex_none().p(8).gap(5).rounded(6).bg(t.raised)
            .cursor_pointer().hover((el) => el.bg(t.hover))
            .on_click((_e, cx) => { this.overviewSelection = provider; cx.notify(); })
            .child(h_flex().items_center().gap(6)
              .child(div().font_weight(600).child(provider.name))
              .child(div().flex_1().truncate().text_color(t.muted)
                .child([provider.plan, provider.where].filter(Boolean).join(" · ")))
              .child(div().text_color(t.muted).child("›")))
            .when(Boolean(provider.cost), (el) => el.child(div().child(money(provider.cost.total) + " · Last " + provider.period)))
            .child(h_flex().flex_wrap().gap(10).children(provider.limits.map((limit) =>
              div().text_size(11).text_color(this.color(t, limit.used))
                .child(limit.label + " " + Math.round(limit.used) + "%")))))));
  }

  details(t, data, overlay, back) {
    const now = Date.now() / 1000;
    const dim = (text) => div().text_size(11).text_color(t.muted).child(text);
    const readingAge = data.at ? now - data.at : null;
    const caption = [
      data.plan, data.where,
      readingAge === null ? null : "Last reading " + (readingAge < 60 ? "just now" : left(readingAge) + " ago"),
    ].filter(Boolean).join(" · ");
    const close = this.popupButton(t, "usage-details-close", "×", () => closeOverlay(overlay)).tooltip("Close");
    return v_flex().size_full().p(12).gap(9).bg(t.popover).text_color(t.foreground).text_size(13)
      .child(h_flex().items_center().gap(8)
        .when(Boolean(back), (el) => el.child(this.popupButton(t, "usage-details-back", "‹ All", back)))
        .child(div().flex_1().font_weight(650).child(data.name + " usage"))
        .child(close))
      .when(Boolean(caption), (el) => el.child(dim(caption)))
      .child(v_flex().id("usage-details-list").flex_1().min_h(0).overflow_y_scrollbar().gap(6)
        .when(Boolean(data.cost), (el) => el
          .child(div().font_weight(600).child(money(data.cost.total) + " · Last " + data.period))
          .child(dim(SPEND_TIP))
          .children(data.cost.models.map((model) => h_flex().justify_between().gap(6)
            .child(div().truncate().child(model.name))
            .child(div().flex_none().child(money(model.cost))))))
        .when(!data.cost && !data.limits.length, (el) => el.child(dim("No cached limits")))
        .children(data.limits.map((limit) => {
          const remaining = limit.resetsAt != null ? limit.resetsAt - now : null;
          const elapsed = remaining !== null && remaining <= 0;
          const color = this.color(t, limit.used);
          return v_flex().flex_none().gap(4).px(8).py(5).rounded(5).bg(t.raised)
            .child(h_flex().items_center().gap(6)
              .child(div().flex_1().truncate().child(limit.label))
              .child(div().text_color(color).child(Math.round(limit.used) + "% used")))
            .child(div().h(4).rounded(2).bg(t.border)
              .child(div().h(4).rounded(2).bg(color).w(limit.used + "%")))
            .when(remaining !== null, (el) =>
              el.child(dim(elapsed ? "Reset window passed" : "Resets in " + left(remaining))));
        }))
        .when(Boolean(data.recent?.length), (el) => el
          .child(div().pt(3).font_weight(600).child("Earlier readings"))
          .children(data.recent.map((reading) => h_flex().flex_none().items_center().gap(6)
            .child(div().w(54).flex_none().text_size(11).text_color(t.muted).child(left(now - reading.at) + " ago"))
            .child(div().flex_1().truncate().text_size(11).child(
              reading.values.map(({ label, used }) => label + " " + Math.round(used) + "%").join(" · "),
            )))))
        .when(data.name === "Claude" && !data.cost, (el) => el.child(
          this.popupButton(t, "claude-usage-settings", "Open Claude Usage settings", (_e, cx) =>
            cx.open_url("https://claude.ai/settings/usage")),
        )));
  }

  // On its own: one line across the bottom. Each service's name, plan, its headline
  // limit and when it resets; hover shows every limit.
  strip(t, cx) {
    if (!checking()) this.syncChat(cx, !!window()?.visible);
    if (!checking() && this.claudeChecked !== true) { this.claudeChecked = true; this.checkClaude(cx); }
    const missingClaude = this.claudeHere && !this.claudeOurs && !this.services.some((s) => s.key === "claude");
    return h_flex().size_full().px(12).gap(18).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(12)
      .when(Boolean(this.services.length), (el) => el.child(
        div().id("usage-overview").flex_none().rounded(4).text_color(t.muted).cursor_pointer()
          .hover((row) => row.bg(t.hover)).on_click(() => this.showOverview()).child("Usage"),
      ))
      .children(this.services.map((s) => {
        const top = this.headline(s);
        const p = s.days && this.period(s), sum = s.days && spendIn(s.days, p.days);
        const all = s.days ? [SPEND_TIP, ...sum.models.map((x) => `${x.name}: ${money(x.cost)}`)].join("\n")
          : (s.limits ?? []).map((l) => `${l.label}: ${Math.round(l.used)}%${l.left != null ? `, resets in ${left(l.left)}` : ""}`).join("\n");
        return h_flex().id(`strip-${s.key}`).flex_none().gap(6).items_center().cursor_pointer().rounded(4)
          .hover((el) => el.bg(t.hover)).on_click(() => this.showDetails(s))
          .when(Boolean(all), (el) => el.tooltip(all))
          .child(div().text_color(t.muted).child(s.name))
          .when(Boolean(s.plan), (el) => el.child(div().px(5).py(1).rounded(4).bg(t.raised).text_size(10.5).text_color(t.accent).child(s.plan)))
          .when(Boolean(s.where), (el) => el.child(div().text_size(11).text_color(t.dim).child(s.where)))
          .when(Boolean(s.days), (el) => el.child(div().text_size(11).text_color(t.dim).child(p.tab)).child(div().text_color(t.foreground).child(money(sum.total))))
          .when(Boolean(top), (el) => el.child(div().text_color(this.color(t, top.used)).child(`${Math.round(top.used)}%`))
            .when(top.left != null, (el) => el.child(div().text_size(11).text_color(t.dim).child(left(top.left)))));
      }))
      .when(missingClaude, (el) => el.child(h_flex().id("strip-setup").flex_none().gap(6).items_center().px(7).py(2).rounded(5).cursor_pointer()
        .text_color(t.accent).hover((x) => x.bg(t.hover)).on_click((_e, cx) => this.setUpClaude(cx))
        .tooltip("Turns on Over9k's Claude Code status line, which shows a line under the prompt and saves the limits. Your own comes back when it's off.")
        .child(div().text_color(t.muted).child("Claude")).child("Show its limits")))
      .when(!this.services.length && !missingClaude, (el) => el.child(div().text_color(t.dim).child("No usage yet: start Claude Code, Codex or Antigravity")))
      .when(!!this.chat, el=>el.child(this.chatFooter(t)));
  }

  // On the rail: a cell per service, its name small over its headline (the limit's
  // %, in its colour, or a cost). Hovering says the rest; a click unfolds the
  // sidebar with that row open.
  cells(t) {
    const cost = (n) => (n >= 100 ? `$${Math.round(n)}` : n >= 10 ? `$${n.toFixed(1)}` : money(n));
    return v_flex().w_full().pt(4).border_t(1).border_color(t.border).bg(t.chrome)
      .children(this.services.map((s) => {
        const top = this.headline(s), p = s.days && this.period(s), sum = s.days && spendIn(s.days, p.days);
        const who = [s.name, s.plan, s.where].filter(Boolean).join(" \u00b7 ");
        const what = s.days ? `${money(sum.total)} in the last ${p.label}`
          : (s.limits ?? []).map((l) => `${l.label} ${Math.round(l.used)}%${l.left != null ? ` (resets in ${left(l.left)})` : ""}`).join(", ");
        return v_flex().id(`usage-cell-${s.key}`).h(CELL).flex_none().items_center().justify_center().rounded(8).cursor_pointer().tooltip(`${who}: ${what}`)
          .hover((x) => x.bg(t.hover))
          .on_click((_e, cx) => {
            this.open.add(s.key);
            setShared("over9k.usageOpen", [...this.open]);
            setShared("sidebar.collapsed", false);
            run("layout.resize", { id: "sidebar", px: shared("sidebar.width") ?? 268 });
            cx.notify();
          })
          .child(div().max_w_full().truncate().text_size(9.5).text_color(t.dim).child(s.name))
          .child(s.days ? div().text_size(11).text_color(t.foreground).child(cost(sum.total))
            : div().text_size(11.5).text_color(top ? this.color(t, top.used) : t.dim).child(top ? `${Math.round(top.used)}%` : "\u2013"));
      }));
  }

  render(cx) {
    const t = theme();
    const config = props();
    if (config?.usageOverview) return this.overview(t, config.usageOverview, config.overlay);
    if (config?.usageDetails) return this.details(t, config.usageDetails, config.overlay);
    const o = JSON.stringify(shared("sidebar.options") ?? {});
    if (o !== this.seenOptions) { this.seenOptions = o; this.pick(); }
    if (!inLayout()) return this.strip(t, cx);
    // Folded or unfolded since the last frame: the block's height follows.
    const rail = narrow();
    if (rail !== this.rail) { this.rail = rail; this.fit(); }
    if (rail) return this.cells(t);
    const dim = (s) => div().text_size(11).text_color(t.dim).child(s);
    return v_flex().w_full().pt(3).px(10).border_t(1).border_color(t.border).bg(t.chrome).text_size(12.5)
      .children(this.services.map((s, i) => {
        const open = this.open.has(s.key);
        const top = this.headline(s);
        const p = s.days && this.period(s), sum = s.days && spendIn(s.days, p.days);
        // A model keeps its colour across the tabs: by its rank over all of them.
        const palette = [t.accent, t.ansi3, t.ansi5, t.ansi6, t.ansi2, t.ansi1];
        const color = (name) => palette[Math.max(0, spendIn(s.days, 30).models.findIndex((x) => x.name === name)) % palette.length];
        const shown = s.days?.slice(-p.days) ?? [];
        const most = Math.max(...shown.map((d) => spendIn([d], 1).total), 0);
        return v_flex().w_full()
          .when(i > 0, (el) => el.border_t(1).border_color(t.border))
          .child(h_flex().id(`usage-${s.key}`).h(ROW).px(4).gap(6).items_center().rounded(8).cursor_pointer()
            .hover((x) => x.bg(t.hover))
            .on_click((_e, cx) => this.toggle(s.key, cx))
            // Name and plan shrink too (the name is cut) once the reset time is gone,
            // so the right side never moves.
            .child(h_flex().min_w(0).flex_shrink(1).gap(6).items_center().overflow_hidden()
              .child(div().min_w(0).truncate().text_color(t.muted).child(s.name))
              .when(Boolean(s.plan), (el) => el.child(div().flex_shrink_0().px(5).py(1).rounded(4).bg(t.raised).text_size(10.5).text_color(t.accent).child(s.plan)))
              .when(Boolean(s.where), (el) => el.child(dim(s.where).min_w(0).truncate())))
            // The reset time gives way first when the sidebar is narrow (cut, then
            // gone); the dot, the % (fixed width, right-aligned) and the arrow stay put.
            .child(h_flex().flex_1().min_w(0).justify_end().overflow_hidden()
              .when(Boolean(s.days), (el) => el.child(dim(p.tab)))
              .when(Boolean(top) && !open && top.left != null, (el) => el.child(h_flex().id(`reset-${s.key}`).min_w(0).gap(3).items_center().tooltip(`Resets in ${left(top.left)}`)
                .child(dim(left(top.left)).min_w(0).truncate()))))
            .when(Boolean(top) && !open, (el) => el
              .child(div().w(32).flex_none().flex().justify_end().text_color(this.color(t, top.used)).child(`${Math.round(top.used)}%`)))
            .when(Boolean(s.days), (el) => el.child(div().id(`spend-${s.key}`).flex_none().pl(6).text_color(t.foreground).tooltip(`Last ${p.label}. ${SPEND_TIP}`).child(money(sum.total))))
            .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(8).flex_none().flex_shrink_0().text_color(t.dim)))
          .when(open && Boolean(s.days), (el) => el.child(v_flex().px(4).pb(4)
            .child(h_flex().h(TABS).pb(4).gap(2).children(PERIODS.map((x) => h_flex().id(`tab-${s.key}-${x.label}`).flex_1().h_full().items_center().justify_center()
              .rounded(4).cursor_pointer().text_size(11).tooltip(`Show the last ${x.label}`)
              .when(x === p, (b) => b.bg(t.raised)).text_color(x === p ? t.foreground : t.muted)
              .hover((b) => b.bg(t.hover))
              .on_click((_e, cx) => this.pickPeriod(s.key, x.label, cx))
              .child(x.tab))))
            // A bar a day, stacked by model. Always 30 slots, filled from the left, so a bar is
            // as wide on every tab. The whole of a slot is its hover, however short its bar;
            // the slots after the last bar show the period's total.
            .child(h_flex().h(GRAPH).pb(4).children([...shown.map((d) => {
              const day = spendIn([d], 1);
              return v_flex().id(`day-${s.key}-${d.day}`).flex_1().h(GRAPH - 4).pr(1).justify_end().hover((b) => b.bg(t.hover))
                .tooltip([`${dayName(d.day)}: ${money(day.total)}`, ...day.models.map((x) => `${x.name}: ${money(x.cost)}`)].join("\n"))
                .when(!day.models.length, (b) => b.child(div().w_full().h(1).flex_none().bg(t.raised)))
                .children(day.models.map((x) => div().w_full().flex_none().bg(color(x.name)).h(Math.max(1, (x.cost / most) * (GRAPH - 4)))));
            }), ...Array.from({ length: 30 - shown.length }, (_, i) => div().id(`rest-${s.key}-${i}`).flex_1().h(GRAPH - 4)
              .tooltip([`Last ${p.label}: ${money(sum.total)}`, ...sum.models.map((x) => `${x.name}: ${money(x.cost)}`)].join("\n")))]))
            .when(!sum.models.length, (el) => el.child(div().h(LIMIT).flex().items_center().text_size(11.5).text_color(t.dim).child("No cost in this period")))
            .children(sum.models.map((x) => h_flex().h(LIMIT).items_center().gap(7).text_size(11.5)
              .child(div().w(7).h(7).flex_none().rounded(4).bg(color(x.name)))
              .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(x.name))
              .child(div().flex_none().text_color(t.foreground).child(money(x.cost)))))))
          .when(open && Boolean(s.limits), (el) => el.child(v_flex().px(4).pb(4).children([...s.limits].sort((a, b) => (b.label === this.picked[s.key]) - (a.label === this.picked[s.key])).map((l) =>
            h_flex().id(`limit-${s.key}-${l.label}`).h(LIMIT).items_center().gap(7).text_size(11.5).rounded(4).cursor_pointer()
              .hover((x) => x.bg(t.hover))
              .on_click((_e, cx) => this.pickHeadline(s.key, l.label, cx))
              .tooltip(l.label === this.picked[s.key] ? "Unpin as headline number" : "Pin as headline number")
              .child(div().w(82).flex_none().truncate().text_color(l.label === this.picked[s.key] ? t.accent : t.muted).child(l.label))
              .child(div().flex_1().h(3).rounded(2).bg(t.raised)
                .child(div().h(3).rounded(2).bg(this.color(t, l.used)).w(`${Math.max(l.used > 0 ? 3 : 0, l.used)}%`)))
              .child(div().w(30).flex_none().flex().justify_end().text_color(this.color(t, l.used)).child(`${Math.round(l.used)}%`))
              .child(div().w(44).flex_none().flex().justify_end().text_size(10.5).text_color(t.dim).child(l.left != null ? left(l.left) : ""))))));
      }));
  }
}
