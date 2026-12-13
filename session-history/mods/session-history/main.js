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
  return [row.agent, row.agent === "claude" ? "--resume" : row.agent === "agy" ? "--conversation" : "resume", row.id];
}

export default class History extends View {
  init(_props, cx) {
    this.rows = [];
    this.collapsed = new Set();
    this.scope = "Workspace";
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
            source + "\nscan(process.argv[1]);",...Array.from(dirs).filter(d=>typeof d==="string")], {on:machine});
        } else {
          result = await exec("node", [scanner,folder]);
        }
        if (generation !== this.generation) return;
        if (result.code) throw new Error("Scan failed");
        const {rows, errors, project, recovery} = decodeScan(result.stdout);
        this.ready = !!recovery;
        this.project = project;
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
    const space = spaces().find(s => s.active);
    const folder = space?.folder?.replace(/\/+$/, "");
    const q = this.input.value().trim().toLowerCase();
    const matches = this.rows.filter(r => {
      const workspace = !folder || r.cwd === folder || r.cwd.startsWith(folder + "/");
      const inScope = this.scope === "All" || (this.scope === "Project" && this.project
        ? r.project === this.project : workspace);
      return inScope && (!this.agent || this.agent === r.agent) &&
        [r.title,r.preview,r.cwd,r.id,r.agent,labels[r.agent],r.model].join(" ").toLowerCase().includes(q);
    });
    if (this.oldest) matches.reverse();
    return matches;
  }

  visible(rows = this.filtered()) {
    return rows.filter(r => !this.collapsed.has(r.cwd)).slice(0,this.limit);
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
    const tab = space.tabs.find(t => t.active);
    if (!tab) return;
    const candidates = panes().filter(p => p.tab === tab.id);
    const pane = candidates.length === 1 ? candidates[0] : candidates.find(p => p.focused);
    const prefix = space.machine ? space.machine + "/" : "";
    if (!pane?.program?.shell || pane.status || !pane.terminal?.startsWith(prefix)) return;
    if (/^t[\da-z]+$/i.test(pane.terminal.slice(prefix.length))) return pane.terminal;
  }

  restore(target, cx) {
    if (!target || this.sending || this.recoveryTarget() !== target) return;
    this.sending = true;
    cx.spawn(async cx => {
      try {
        if (target !== this.recoveryTarget()) return;
        const result = await hc(["send",target,"~/.local/bin/herdr-resume"]);
        if (result.code !== 0) this.error = "Couldn’t send restore command. Check the shell.";
      } catch { this.error = "Couldn’t reach the selected terminal."; }
      finally { this.sending = false; cx.notify(); }
    });
    cx.notify();
  }

  render(cx) {
    const t = theme();
    const space = spaces().find(s => s.active);
    const root = v_flex().size_full().min_w(0).bg(t.chrome).text_color(t.foreground).text_size(13);
    const machine = space?.machine ?? null;
    if (machine !== this.machine || space?.id !== this.spaceId || space?.folder !== this.folder) {
      this.spaceId = space?.id;
      this.folder = space?.folder;
      this.project = this.updated = this.expanded = this.menu = null;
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
      return v_flex().id(key).flex_none().px(12).py(9).gap(4).border_b(1).border_color(t.border)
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
    const counts = new Map();
    for (const r of rows) counts.set(r.cwd,(counts.get(r.cwd)||0)+1);
    const visible = this.visible(rows);
    const groups = new Map();
    for (const r of visible) {
      if (!groups.has(r.cwd)) groups.set(r.cwd,[]);
      groups.get(r.cwd).push(r);
    }
    const list = [];
    let remaining = 0;
    for (const [folder,count] of counts) {
      const closed = this.collapsed.has(folder);
      if (!closed) remaining += count;
      if (!closed && !groups.has(folder)) continue;
      list.push(h_flex().id("folder-"+folder).bg(t.raised).px(12).py(7).gap(6).flex_none().items_center()
        .cursor_pointer().on_click((_e,cx) => {
          if (closed) this.collapsed.delete(folder);
          else this.collapsed.add(folder);
          cx.notify();
        })
        .child(div().flex_1().min_w(0).truncate().text_size(12).font_weight(550)
          .child(folder === space.folder ? space.name || folder : folder))
        .child(div().text_size(11).text_color(t.muted).child(count + (closed ? "  ›" : "  ⌄"))));
      if (!closed) list.push(...groups.get(folder).map(item));
    }
    return root.child(v_flex().p(10).gap(7).flex_none()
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
      .when(!!target, el => el.child(button(this.sending ? "Restoring…" : "Restore pane · "+target,
        (_e,cx) => this.restore(target,cx),true)))
      .child(h_flex().gap(2).children(["Workspace","Project","All"].map(scope =>
        button(scope,change(()=>{ this.scope = scope; }),this.scope===scope).flex_1())))
      .child(h_flex().h(34).rounded(6).px(9).items_center().bg(t.raised)
        .child(Input.new(this.input).flex_1().h_full().text_size(13).text_color(t.foreground)))
      .child(div().text_size(12).text_color(t.muted).child(this.loading ? "Scanning…" :
        this.error || (this.updated ? "History refreshed · "+age(this.updated) : "")))
      .child(h_flex().items_center()
        .child(div().flex_1().font_weight(550).child(rows.length+" session"+(rows.length===1?"":"s")))
        .child(button(this.oldest ? "Oldest first ↑" : "Last updated ↓",change(()=>{ this.oldest = !this.oldest; })))))
      .child(v_flex().id("history-list").flex_1().min_h(0).overflow_y_scrollbar()
        .children(list)
        .when(!rows.length && !this.loading && !this.error, el=>el.child(div().p(12).text_color(t.muted)
          .child("No matching sessions. Try All or change the search.")))
        .when(remaining > this.limit, el => el.child(button("Show more", (_e,cx) => {
          this.limit += 50; cx.notify();
        }))));
  }
}
