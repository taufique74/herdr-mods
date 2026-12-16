import { View, div } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { theme, spaces, panes, hc, run, appHome, checking, exec, readTextFile } from "herdr";

function age(time) {
  const minutes = Math.max(0, Math.floor((Date.now() - time) / 60000));
  if (!minutes) return "Just now";
  if (minutes < 60) return minutes + "m ago";
  if (minutes < 1440) return Math.floor(minutes / 60) + "h ago";
  return Math.floor(minutes / 1440) + "d ago";
}

// OpenCode lists one project per invocation. Include live terminal folders since
// a space can start at home and its terminals can change directories.
const remoteScan = String.raw`
if ! command -v node >/dev/null 2>&1; then
  for runtime in "$HOME"/.nvm/versions/node/v*/bin/node; do
    [ -x "$runtime" ] || continue
    "$runtime" -e 'process.exit(parseInt(process.versions.node)<18?1:0)' || continue
    PATH="$(dirname "$runtime"):$PATH"
  done
fi
if command -v node >/dev/null 2>&1; then
  node -e "$1" -- "$2" || exit 1
else
  printf '%s' '{"rows":[],"errors":[],"missingNode":true}'
fi
shift
oc=$(command -v opencode) || oc="$HOME/.opencode/bin/opencode"
[ -x "$oc" ] || exit 0
printf '\036%s' "$oc"
for dir in "$@"; do
  [ -d "$dir" ] || continue
  printf '\036'
  (cd "$dir" && "$oc" session list --format json --max-count 10000)
done
exit 0`;

function decodeScan(stdout) {
  const [base, binary, ...batches] = stdout.split("\x1e");
  const data = JSON.parse(base);
  if (!binary) {
    if (data.missingNode) data.errors.push("history (no Node or OpenCode in the login shell)");
    return data;
  }
  const seen = new Set();
  let failed = false;
  for (const batch of batches) {
    try {
      for (const r of JSON.parse(batch)) {
        if (typeof r.id !== "string" || !/^ses_[a-zA-Z0-9_-]+$/.test(r.id) || seen.has(r.id) ||
            typeof r.directory !== "string" || !r.directory.startsWith("/") || /[\x00-\x1f]/.test(r.directory)) continue;
        seen.add(r.id);
        data.rows.push({agent:"opencode",binary,id:r.id,cwd:r.directory,
          time:Number(r.updated || r.created) || 0,title:String(r.title || r.id).slice(0,240)});
      }
    } catch { failed = true; }
  }
  if (failed) data.errors.push("some OpenCode projects");
  data.rows.sort((a,b)=>b.time-a.time);
  return data;
}

const labels = {opencode:"OpenCode",claude:"Claude",codex:"Codex",agy:"Antigravity"};
function resumeArgs(row) {
  if (row?.agent === "opencode" && /^ses_[a-zA-Z0-9_-]+$/.test(row.id)) {
    const exe = /^\/[a-zA-Z0-9_.\/-]+\/opencode$/.test(row.binary) ? row.binary : "opencode";
    return [exe,"--session",row.id];
  }
  if (!row || !["claude","codex","agy"].includes(row.agent) ||
      !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(row.id)) return;
  if (row.agent === "codex") return ["codex","--no-daemon","resume",row.id];
  return [row.agent, row.agent === "claude" ? "--resume" : "--conversation", row.id];
}

function activePane(space) {
  const tab = space?.tabs?.find(t => t.active);
  if (!tab) return;
  const candidates = panes().filter(p => p.tab === tab.id);
  return candidates.length === 1 ? candidates[0] : candidates.find(p => p.focused);
}

function cleanFolder(folder) {
  return folder ? folder.replace(/\/+$/, "") || "/" : "";
}

function candidatePanes(machine) {
  const prefix = machine ? machine + "/" : "";
  const tabs = new Map();
  for (const space of spaces()) {
    if ((space.machine ?? null) !== machine) continue;
    for (const tab of space.tabs ?? []) tabs.set(tab.id, tab.name || space.name || tab.id);
  }
  return panes().filter(p => tabs.has(p.tab) && p.program?.shell &&
    (!p.status || p.status === "idle" || p.status === "done") &&
    p.terminal?.startsWith(prefix) && /^t[\da-z]+$/i.test(p.terminal.slice(prefix.length)))
    .map(p => ({pane:p.pane, tab:p.tab, address:p.terminal, label:p.name || tabs.get(p.tab)}));
}

function emptyPrompt(screen) {
  if (!screen?.complete || screen.how !== "screen" || typeof screen.text !== "string") return;
  const last = screen.text.trimEnd().split("\n").at(-1);
  // Only accept recognizable empty shell prompts. Core's live foreground check
  // also has to identify the shell itself, rather than a job inside it.
  if (/^(?:[$%]|[\w.-]+@[\w.-]+:[^\r\n$#]*[$#]|[\w.-]+@[\w.-]+ [^\r\n%]+ %)$/.test(last))
    return last;
}

async function savedConversation(address, machine) {
  const id = address.split("/").at(-1);
  const result = await exec("sh", ["-c",
    'HC_TERMINAL_ID="$1" "$HOME/.local/bin/herdr-resume" --show', "history", id],
    {on:machine, timeout:5000});
  const saved = result.stdout.trim();
  const match = /^(claude --resume|codex(?: --no-daemon)? resume|agy --conversation) ([a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}) in (\/[^\x00-\x1f\x7f]*)$/i.exec(saved);
  if (result.code !== 0 || !match) return;
  return {saved,agent:match[1].split(" ")[0],folder:match[3]};
}

async function inspectPane(candidate, machine) {
  const address = candidate.address;
  const conversation = await savedConversation(address,machine);
  if (!conversation) return;
  const info = await hc(["get",address,"--json"]);
  const terminal = info.code === 0 ? JSON.parse(info.stdout) : null;
  if (terminal?.address !== address || terminal.state !== "live" ||
      !Number.isSafeInteger(terminal.pid) || terminal.pid !== terminal.foreground?.pid ||
      !/^(?:bash|zsh|sh|dash|ksh)$/.test(terminal.foreground?.name ?? "") ||
      ["working","blocked"].includes(terminal.status?.state)) return;
  const read = await hc(["read",address,"--json"]);
  const prompt = read.code === 0 && emptyPrompt(JSON.parse(read.stdout));
  if (!prompt) return;
  return {...candidate, ...conversation, prompt, pid:terminal.pid, created:terminal.created_ms,
    idle:terminal.status?.state === "idle"};
}

function shellQuote(text) {
  return "'" + text.replaceAll("'", "'\\''") + "'";
}

export default class History extends View {
  init(_props, cx) {
    this.rows = [];
    this.collapsed = new Set();
    this.scope = "Current folder";
    this.limit = 50;
    this.input = InputState.new({ placeholder: "Search sessions, folders or IDs…" });
    this.input.on("change", (_e, cx) => { this.limit = 50; this.collapsed.clear(); cx.notify(); });
    this.input.on("submit", () => this.open(this.visible()[0]));
    this.machine = undefined;
  }

  refresh(cx) {
    const machine = this.machine;
    if (this.loading || checking()) return;
    const generation = this.generation;
    const folder = this.folder || "";
    this.loading = true;
    cx.spawn(async cx => {
      try {
        const scanner = appHome() + "/mods/session-history/index.cjs";
        let result;
        if (machine) {
          const source = await readTextFile(scanner);
          if (generation !== this.generation) return;
          if (!source) throw new Error("Missing scanner");
          // Pass source and folder as separate arguments, never as shell input.
          const hosts = spaces().filter(s=>s.machine === machine);
          const tabs = new Set(hosts.flatMap(s=>(s.tabs || []).map(t=>t.id)));
          const dirs = new Set([folder,".",...hosts.map(s=>s.folder)]);
          if (tabs.size) for (const p of panes()) if (tabs.has(p.tab) && p.cwd) dirs.add(p.cwd);
          result = await exec("sh", ["-lc", remoteScan, "history",
            source + "\nscan();",...Array.from(dirs).filter(d=>typeof d==="string")], {on:machine});
        } else {
          result = await exec("node", [scanner]);
        }
        if (generation !== this.generation) return;
        if (result.code) throw new Error("Scan failed");
        const {rows, errors, recovery} = decodeScan(result.stdout);
        this.ready = !!recovery;
        this.updated = Date.now();
        this.rows = rows.map(r => ({...r,machine}));
        this.error = errors.length ? "Couldn’t read " + errors.join(", ") : "";
      } catch {
        if (generation !== this.generation) return;
        this.ready = false;
        this.error = machine ? "Check "+machine+" connection and scanner." : "Scan failed. Check Node and sqlite3.";
      }
      this.loading = false;
      cx.notify();
    });
  }

  filtered() {
    const q = this.input.value().trim().toLowerCase();
    const matches = this.rows.filter(r => {
      const inScope = this.scope === "All" || (!!this.folder && cleanFolder(r.cwd) === this.folder);
      return inScope && (!this.agent || this.agent === r.agent) &&
        [r.title,r.preview,r.cwd,r.id,r.agent,labels[r.agent],r.model].join(" ").toLowerCase().includes(q);
    });
    if (this.oldest) matches.reverse();
    return matches;
  }

  visible(rows = this.filtered()) {
    return rows.filter(r => !this.collapsed.has(this.scope === "All" ? r.cwd : this.folder))
      .slice(0,this.limit);
  }

  open(row) {
    const space = spaces().find(s => s.active);
    const argv = resumeArgs(row);
    if (!argv || !space || (space.machine ?? null) !== (row.machine ?? null)) return;
    run("tab.new", {space:space.id,folder:row.cwd,argv});
  }

  recoveryTarget() {
    const space = spaces().find(s => s.active);
    if (!space) return;
    const pane = activePane(space);
    const prefix = space.machine ? space.machine + "/" : "";
    if (!pane?.program?.shell || pane.status || !pane.terminal?.startsWith(prefix)) return;
    if (/^t[\da-z]+$/i.test(pane.terminal.slice(prefix.length))) return pane.terminal;
  }

  restore(target, cx) {
    if (!target || this.sending?.has(target) || this.recoveryTarget() !== target) return;
    this.sending ??= new Set();
    this.sending.add(target);
    cx.spawn(async cx => {
      try {
        if (target !== this.recoveryTarget()) return;
        const machine = spaces().find(s => s.active)?.machine ?? null;
        const conversation = await savedConversation(target,machine);
        if (target !== this.recoveryTarget()) return;
        if (!conversation) {
          this.error = "No saved ID for "+target+". Choose a session below.";
          return;
        }
        this.error = "";
        const result = await hc(["send",target,"~/.local/bin/herdr-resume"]);
        if (result.code !== 0) this.error = "Couldn’t send restore command. Check the shell.";
      } catch { this.error = "Couldn’t reach the selected terminal."; }
      finally { this.sending.delete(target); cx.notify(); }
    });
    cx.notify();
  }

  previewSaved(cx) {
    if (this.batch?.pending || checking()) return;
    const machine = spaces().find(s => s.active)?.machine ?? null;
    const batch = this.batch = {machine, pending:true};
    const candidates = candidatePanes(machine);
    cx.spawn(async cx => {
      const rows = [];
      for (const candidate of candidates) {
        if (!this.currentBatch(batch)) return;
        const row = await inspectPane(candidate,machine).catch(() => null);
        if (row) rows.push(row);
      }
      if (!this.currentBatch(batch)) return;
      batch.rows = rows;
      batch.pending = false;
      cx.notify();
    });
    cx.notify();
  }

  currentBatch(batch) {
    const active = spaces().find(s => s.active);
    return this.batch === batch && !!active && (active.machine ?? null) === batch.machine;
  }

  restoreSaved(batch,cx) {
    if (!this.currentBatch(batch) || batch.pending || !batch.rows?.length) return;
    batch.pending = true;
    batch.progress = new Map(batch.rows.map(row => [row.address,"checking"]));
    cx.spawn(async cx => {
      for (const row of batch.rows) {
        if (!this.currentBatch(batch)) return;
        const result = await this.sendSavedPane(row,batch,cx);
        if (!this.currentBatch(batch)) return;
        batch.progress.set(row.address,result);
        cx.notify();
      }
      batch.result = this.restoreProgress(batch);
      batch.pending = false;
      cx.notify();
    });
    cx.notify();
  }

  async sendSavedPane(row,batch,cx) {
    const present = () => candidatePanes(batch.machine).some(p =>
      p.pane === row.pane && p.tab === row.tab && p.address === row.address);
    if (!present()) return "skipped";
    try {
      const fresh = await inspectPane(row,batch.machine);
      if (!this.currentBatch(batch) || !fresh || !present() || fresh.pid !== row.pid ||
          fresh.created !== row.created || fresh.saved !== row.saved || fresh.prompt !== row.prompt)
        return "skipped";
      // Recheck the saved record in the shell in case the command was queued.
      const command = 'if [ "$("$HOME/.local/bin/herdr-resume" --show)" = ' +
        shellQuote(row.saved) + ' ]; then "$HOME/.local/bin/herdr-resume"; fi';
      batch.progress.set(row.address,"sending");
      cx.notify();
      const result = await hc(["send",row.address,command,...(fresh.idle ? ["--if","idle"] : [])]);
      return result.code === 0 ? "sent" : "failed";
    } catch { return "failed"; }
  }

  restoreProgress(batch) {
    const live = new Map(panes().map(p => [p.pane,p]));
    const names = {claude:["claude","claude-code"], codex:["codex"], agy:["agy","antigravity","antigravity-cli"]};
    const counts = {checking:0,sending:0,sent:0,skipped:0,failed:0,resumed:0};
    for (const row of batch.rows) {
      const progress = batch.progress.get(row.address);
      const pane = live.get(row.pane);
      const agent = names[row.agent];
      const resumed = (progress === "sending" || progress === "sent") &&
        pane?.terminal === row.address && pane.tab === row.tab && pane.program?.shell === false &&
        (agent.includes(pane.program.key) || (pane.program.agent && agent.includes(pane.app)));
      counts[resumed ? "resumed" : progress]++;
    }
    return {
      pending:counts.checking + counts.sending,
      text:[counts.resumed ? counts.resumed+" resumed" : "", counts.sent ? counts.sent+" sent" : "",
        counts.skipped ? counts.skipped+" changed or no longer ready" : "",
        counts.failed ? counts.failed+" failed" : ""].filter(Boolean).join(" · "),
    };
  }

  render(cx) {
    const t = theme();
    const space = spaces().find(s => s.active);
    const root = v_flex().size_full().min_w(0).bg(t.chrome).text_color(t.foreground).text_size(13);
    const machine = space?.machine ?? null;
    const folder = cleanFolder(activePane(space)?.cwd || space?.folder);
    if (this.batch && (!space || this.batch.machine !== machine)) this.batch = null;
    if (machine !== this.machine || space?.id !== this.spaceId || folder !== this.folder) {
      this.spaceId = space?.id;
      this.folder = folder;
      this.updated = this.expanded = this.menu = null;
      this.collapsed.clear();
      this.ready = false;
      this.machine = machine;
      this.generation = (this.generation || 0) + 1;
      this.rows = [];
      this.error = "";
      this.loading = false;
      this.limit = 50;
      if (space) this.refresh(cx);
    }
    if (!space)
      return root.child(div().p(14).child("Select a space to browse sessions."));
    const rows = this.filtered();
    const target = this.ready ? this.recoveryTarget() : undefined;
    const button = (label, action, active, id = label) => h_flex().id(id).rounded(5).px(7).py(5)
      .justify_center().items_center().cursor_pointer().text_size(12)
      .bg(active ? t.selected : t.chrome).text_color(active ? t.foreground : t.muted)
      .hover(s => s.bg(t.hover)).on_click(action).child(div().truncate().child(label));
    const batch = this.batch;
    const progress = batch?.pending && batch.progress ? this.restoreProgress(batch) : batch?.result;
    const batchPanel = () => v_flex().gap(5).rounded(6).border(1).border_color(t.border).bg(t.surface).p(8)
      .child(div().text_size(12).font_weight(550).child("Restore on "+(machine || "This computer")))
      .when(batch.pending && !progress, el => el.child(div().text_size(12).text_color(t.muted)
        .child("Checking saved panes…")))
      .when(!!progress, el => el.child(div().text_size(12).text_color(t.muted)
        .child([progress?.text, progress?.pending ? progress.pending+" pending" : ""]
          .filter(Boolean).join(" · "))))
      .when(!batch.pending && !batch.result && !batch.rows?.length, el => el.child(div().text_size(12)
        .text_color(t.muted).child("No saved conversations at a verified empty prompt.")))
      .when(!progress && !!batch.rows?.length, el => el.child(v_flex().id("saved-pane-list").max_h(144).overflow_y_scrollbar()
        .children(batch.rows.map(row => h_flex().id("saved-"+row.address).gap(6).py(3).items_center()
          .tooltip(row.address+" · "+row.folder)
          .child(div().min_w(0).flex_1().truncate().text_size(12).child(row.label))
          .child(div().text_size(11).text_color(t.muted).child(labels[row.agent]))))))
      .when(!batch.pending || (!!progress && !progress.pending), el => el.child(h_flex().gap(5)
        .when(!progress && !!batch.rows?.length, b => b.child(button("Restore "+batch.rows.length, (_e,cx) =>
          this.restoreSaved(batch,cx),true,"confirm-restore-saved")))
        .child(button(progress ? "Close" : "Cancel", (_e,cx) => {
          this.batch = null;
          cx.notify();
        },false,"close-restore-saved"))));
    const change = action => (_e,cx) => {
      action();
      this.limit = 50;
      this.menu = null;
      this.collapsed.clear();
      cx.notify();
    };
    const menu = key => (_e,cx) => {
      this.menu = this.menu === key ? null : key;
      cx.notify();
    };
    const hosts = new Map();
    for (const s of spaces()) {
      if (s.active || !hosts.has(s.machine)) hosts.set(s.machine,s);
    }
    const item = r => {
      const key = r.agent + r.id;
      const expanded = this.expanded === key;
      const args = resumeArgs(r);
      const meta = [labels[r.agent],r.steps ? r.steps+" steps" : "",age(r.time),r.model].filter(Boolean);
      return v_flex().id(key).flex_none().px(9).py(8).gap(4).rounded(6).bg(t.chrome)
        .hover(s => s.bg(t.hover))
        .child(h_flex().items_center().gap(4)
          .child(div().id(key+"-title").flex_1().min_w(0).truncate().font_weight(550).cursor_pointer()
            .on_click(() => this.open(r)).child(r.title))
          .child(button(expanded ? "⌃" : "⌄", (_e,cx) => {
            this.expanded = expanded ? null : key;
            cx.notify();
          }, expanded,key+"-details")))
        .when(!!r.preview, el => el.child(div().id(key+"-preview").text_size(12).text_color(t.muted)
          .when(!expanded, text => text.max_h(36).overflow_hidden())
          .cursor_pointer().on_click(() => this.open(r)).child(r.preview)))
        .child(div().truncate().text_size(11).text_color(t.dim).child(meta.join("  ·  ")))
        .when(expanded && !!args, el => el
          .child(div().text_size(11).text_color(t.muted).child(r.cwd))
          .child(div().text_size(11).text_color(t.muted).child(r.id))
          .child(h_flex().gap(4)
            .child(button("Resume",()=>this.open(r),true,key+"-resume"))
            .child(button("Copy command",(_e,cx)=>cx.write_to_clipboard(args.join(" ")),false,key+"-copy"))));
    };
    const search = () => h_flex().id("session-search").h(34).rounded(6).px(9).items_center().bg(t.raised)
      .child(Input.new(this.input).flex_1().h_full().text_size(13).text_color(t.foreground));
    const empty = () => div().p(8).text_color(t.muted)
      .child("No matching sessions. Try All or change the search.");
    const currentFolder = this.scope === "Current folder" ? this.folder : null;
    const folderFor = row => currentFolder || row.cwd;
    const counts = currentFolder ? new Map([[currentFolder,0]]) : new Map();
    for (const r of rows) {
      const key = folderFor(r);
      counts.set(key,(counts.get(key)||0)+1);
    }
    const groups = new Map();
    for (const r of this.visible(rows)) {
      const key = folderFor(r);
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(r);
    }
    const list = [];
    let remaining = 0;
    for (const [folder,count] of counts) {
      const closed = this.collapsed.has(folder);
      if (!closed) remaining += count;
      if (!closed && !currentFolder && !groups.has(folder)) continue;
      list.push(v_flex().flex_none().border(1).border_color(t.border).rounded(8).bg(t.surface)
        .child(h_flex().id("folder-"+folder).bg(t.selected).rounded(7)
          .px(9).py(7).gap(7).items_center().cursor_pointer().hover(s => s.bg(t.hover))
          .on_click((_e,cx) => {
            if (closed) this.collapsed.delete(folder);
            else this.collapsed.add(folder);
            cx.notify();
          })
          .child(div().w(12).child(closed ? "▸" : "▾"))
          .child(div().flex_1().min_w(0).truncate().text_size(12).font_weight(600)
            .child(folder))
          .child(div().px(6).rounded(4).bg(t.chrome).text_size(11).child(String(count))))
        .when(!closed, el => el.child(v_flex().id("folder-body-"+folder).p(5).gap(5)
          .when(!!currentFolder, body => body.child(search()))
          .children((groups.get(folder) ?? []).map(item))
          .when(!count && !this.loading && !this.error, body => body.child(empty())))));
    }
    return root.child(v_flex().p(10).gap(7).flex_none().border_b(1).border_color(t.border)
      .child(h_flex().items_center()
        .child(div().flex_1().truncate().font_weight(600).child("Agent Session History"))
        .child(button("Refresh", (_e,cx) => { this.refresh(cx); cx.notify(); })))
      .child(h_flex().gap(4)
        .child(button((machine || "This computer")+"  ⌄",menu("host"),this.menu==="host","host").flex_1())
        .child(button((labels[this.agent] || "All agents")+"  ⌄",menu("agent"),!!this.agent,"filter")))
      .when(this.menu==="host", el=>el.child(v_flex().max_h(130).id("hosts").overflow_y_scrollbar()
        .children([...hosts.values()].map(s=>button(s.machine || "This computer",change(()=>{
          if (!s.active) run("space.select",{id:s.id});
        }),s.active,"host-"+s.id)))))
      .when(this.menu==="agent", el=>el.child(h_flex().flex_wrap().children(["",...Object.keys(labels)]
        .map(a=>button(labels[a] || "Any",change(()=>{ this.agent = a; }),a===(this.agent||""),"agent-"+a)))))
      .when(!!target, el => el.child(button(this.sending?.has(target) ? "Sending restore command…" : "Restore pane · "+target,
        (_e,cx) => this.restore(target,cx),true)))
      .when(!batch, el => el.child(button("Restore saved panes", (_e,cx) =>
        this.previewSaved(cx),false,"restore-saved")))
      .when(!!batch, el => el.child(batchPanel()))
      .child(h_flex().gap(2).children(["Current folder","All"].map(scope =>
        button(scope,change(()=>{ this.scope = scope; }),this.scope===scope).flex_1())))
      .child(div().text_size(12).text_color(t.muted).child(this.loading ? "Scanning…" :
        this.error || (this.updated ? "History refreshed · "+age(this.updated) : "")))
      .child(h_flex().items_center()
        .child(div().flex_1().font_weight(550).child(rows.length+" session"+(rows.length===1?"":"s")))
        .child(button(this.oldest ? "Oldest first ↑" : "Last updated ↓",change(()=>{ this.oldest = !this.oldest; })))))
      .child(v_flex().id("history-list").flex_1().min_h(0).overflow_y_scrollbar()
        .p(10).gap(9)
        .when(!currentFolder, el => el.child(search()))
        .children(list)
        .when(!currentFolder && !rows.length && !this.loading && !this.error, el => el.child(empty()))
        .when(remaining > this.limit, el => el.child(button("Show more", (_e,cx) => {
          this.limit += 50; cx.notify();
        }))));
  }
}
