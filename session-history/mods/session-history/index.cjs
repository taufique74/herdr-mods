const fs = require("node:fs");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const home = require("node:os").homedir();
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const clean = s => typeof s === "string" ? s.replace(/[\x00-\x20]+/g, " ").trim().slice(0,240) : "";
const state = path.join(home, ".local/state/herdr-history");

function record(agent, data, key) {
  if (!key || !/^[\w.-]+$/.test(key) || !["claude","codex"].includes(agent) ||
      !uuid.test(data.session_id) || data.agent_id || data.agent_type) return;
  fs.mkdirSync(state, {recursive:true, mode:0o700});
  const file = path.join(state, "pane-" + key);
  fs.writeFileSync(file + "." + process.pid, agent + " " + data.session_id, {mode:0o600});
  fs.renameSync(file + "." + process.pid, file);
}

function query(db, sql) {
  const read = file => JSON.parse(execFileSync("sqlite3", ["-readonly","-json",file,sql],
    {encoding:"utf8",maxBuffer:16<<20,stdio:["ignore","pipe","pipe"]}) || "[]");
  try { return read(db); } catch (err) {
    if (err.code === "ENOENT") {
      const {DatabaseSync} = require("node:sqlite");
      const conn = new DatabaseSync(db,{readOnly:true});
      try { return conn.prepare(sql).all(); }
      finally { conn.close(); }
    }
    // A read-only directory can prevent SQLite creating its shared memory files.
    // Only retry from a stable private snapshot without pending transactions.
    const busy = () => ["-wal","-journal"].some(ext => fs.existsSync(db+ext));
    if (!String(err.stderr).includes("unable to open database") || busy()) throw err;
    const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(),"herdr-scan-"));
    try {
      const file = path.join(dir,"snapshot.db");
      const before = fs.statSync(db);
      fs.copyFileSync(db,file);
      const after = fs.statSync(db);
      if (before.ino !== after.ino || before.mtimeMs !== after.mtimeMs || busy()) throw err;
      return read(require("node:url").pathToFileURL(file).href + "?immutable=1");
    } finally { fs.rmSync(dir,{recursive:true,force:true}); }
  }
}

function codex() {
  const db = path.join(process.env.CODEX_HOME || path.join(home,".codex"), "state_5.sqlite");
  if (!fs.existsSync(db)) return [];
  const columns = new Set(query(db,"pragma table_info(threads)").map(c=>c.name));
  const sql = "select id,cwd,updated_at*1000 as time,substr("+(columns.has("name")?"coalesce(nullif(name,''),title)":"title")+",1,240) as title,"+(columns.has("preview")?"substr(preview,1,240)":"null")+" as preview,"+(columns.has("model")?"model":"null")+" as model from threads where archived=0 and source in ('cli','vscode') order by updated_at desc";
  return query(db,sql).map(row=>({...row,agent:"codex"}));
}

// Sample both ends so long conversations don't require reading every tool result.
function transcript(file, id) {
  const fd = fs.openSync(file,"r");
  try {
    const {size,mtimeMs:time} = fs.fstatSync(fd);
    const row = {id,agent:"claude",time};
    const n = 65536;
    const buf = Buffer.alloc(n);
    for (const pos of new Set([0, Math.max(0,size-n)])) {
      const bytes = fs.readSync(fd,buf,0,n,pos);
      for (const line of buf.toString("utf8",0,bytes).split("\n")) {
        let e;
        try { e = JSON.parse(line); } catch { continue; }
        if (e.isSidechain || (e.sessionId && e.sessionId !== id)) continue;
        row.cwd ||= e.cwd;
        if (e.customTitle) row.title = e.customTitle;
        if (e.aiTitle) row.auto = e.aiTitle;
        const c = e.message?.content;
        const msg = clean(Array.isArray(c) ? c.find(p=>p.type==="text")?.text : c);
        if (e.type==="user" && !e.isMeta && msg && !msg.startsWith("<")) row.first ||= msg;
        if (e.type==="assistant" && msg) {
          row.preview = msg;
          row.model = e.message.model || row.model;
        }
      }
    }
    row.title ||= row.auto || row.first;
    return row;
  } finally { fs.closeSync(fd); }
}

function claude() {
  const root = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(home,".claude"), "projects");
  if (!fs.existsSync(root)) return [];
  const rows = [];
  for (const dir of fs.readdirSync(root,{withFileTypes:true})) {
    if (!dir.isDirectory()) continue;
    const folder = path.join(root,dir.name);
    for (const file of fs.readdirSync(folder,{withFileTypes:true})) {
      const id = path.basename(file.name,".jsonl");
      if (!file.isFile() || !file.name.endsWith(".jsonl") || !uuid.test(id)) continue;
      try { rows.push(transcript(path.join(folder,file.name),id)); } catch { /* removed during scan */ }
    }
  }
  return rows;
}

function agy() {
  const db = path.join(home,".gemini/antigravity-cli/conversation_summaries.db");
  if (!fs.existsSync(db)) return [];
  const sql = "select conversation_id id,substr(title,1,240) title,substr(preview,1,240) preview,workspace_uris,step_count,strftime('%s',last_modified_time)*1000 time from conversation_summaries where parent_conversation_id='' order by last_modified_time desc";
  const rows = [];
  for (const r of query(db,sql)) {
    try {
      const uri = JSON.parse(r.workspace_uris)[0];
      rows.push({...r,agent:"agy",cwd:require("node:url").fileURLToPath(uri)});
    } catch { /* No local workspace for this conversation. */ }
  }
  return rows;
}

// Linked worktrees share a Git directory. Keep unrelated folders separate.
function project(folder, cache) {
  if (cache.has(folder)) return cache.get(folder);
  const git = path.join(folder,".git");
  let root;
  try {
    const info = fs.lstatSync(git);
    if (info.isDirectory()) root = fs.realpathSync(git);
    else if (info.isFile() && info.size < 4096) {
      const ref = /^gitdir: (.+)$/.exec(fs.readFileSync(git,"utf8").trim());
      if (ref) {
        const dir = path.resolve(folder,ref[1]);
        const common = path.join(dir,"commondir");
        root = fs.realpathSync(fs.existsSync(common) ?
          path.resolve(dir,fs.readFileSync(common,"utf8").trim()) : dir);
      }
    }
  } catch { /* Folder may no longer exist. */ }
  const parent = path.dirname(folder);
  if (!root && parent !== folder) root = project(parent,cache);
  cache.set(folder,root);
  return root;
}

function history(folder) {
  const cache = new Map();
  const rows = [], errors = [];
  for (const load of [claude,codex,agy]) {
    try {
      for (const r of load()) {
        if (uuid.test(r.id) && typeof r.cwd==="string" && path.isAbsolute(r.cwd))
          rows.push({agent:r.agent,id:r.id,cwd:r.cwd,project:project(r.cwd,cache),model:clean(r.model),steps:r.step_count,time:r.time,title:clean(r.title)||r.id,preview:clean(r.preview)});
      }
    } catch { errors.push(load.name); }
  }
  return {project:folder && path.isAbsolute(folder) ? project(folder,cache) : undefined,rows:rows.sort((a,b)=>b.time-a.time),errors};
}
function scan(folder) {
  let recovery = false;
  try {
    fs.accessSync(path.join(home,".local/bin/herdr-resume"),fs.constants.X_OK);
    recovery = true;
  } catch { /* Browsing does not require recovery hooks. */ }
  console.log(JSON.stringify({...history(folder),recovery}));
}
if (require.main===module) {
  if (process.argv[2]==="record") {
    if (process.env.HC_TERMINAL_ID) record(process.argv[3], JSON.parse(fs.readFileSync(0,"utf8")), process.env.HC_TERMINAL_ID);
  } else scan(process.argv[2]);
}
module.exports = {history,record};
