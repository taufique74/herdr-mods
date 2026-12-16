// The hook runs as a child of the agent. The agent owns the
// resume report, so Herdr can discard it once that process exits.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const home = require("node:os").homedir();
// A shared Codex daemon can run hooks under a different terminal's identity.
const flags = new Map([["claude",["--resume"]],["codex",["--no-daemon","resume"]],["agy",["--conversation"]]]);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const b64 = text => Buffer.from(text).toString("base64");

function report(pid, argv, cwd, token, time = Math.floor(Date.now()/1000)) {
  if (!/^[A-Za-z0-9_-]{22,64}$/.test(token || "") ||
      !Number.isSafeInteger(pid) || pid <= 1 ||
      argv.some(s => /[\x00-\x1f\x7f]/.test(s)) ||
      (cwd && (!path.isAbsolute(cwd) || /[\x00-\x1f\x7f]/.test(cwd)))) return;
  const body = "pid="+pid+":time="+time+":argv="+argv.map(b64).join(",")+(cwd ? ":cwd="+b64(cwd) : "");
  const mac = crypto.createHash("sha256").update(body+":"+token).digest("hex");
  return "\x1b]7577;"+body+":mac="+mac+"\x1b\\";
}

function macProcess(pid, ps=require("node:child_process").execFileSync) {
  const line = ps("/bin/ps",["-ww","-p",String(pid),"-o","ppid=,tty=,comm=,args="],
    {encoding:"utf8"}).trim();
  const fields = line.match(/^(\d+)\s+(\S+)\s+(\S+)\s+(.+)$/);
  if (!fields) return;
  const [,parent,terminal,command,args] = fields;
  const tty = terminal.replace(/^\/dev\//,"");
  return {parent:Number(parent),tty:/^ttys\d+$/.test(tty) ? "/dev/"+tty : null,
    args:[command,...args.split(/\s+/).slice(1)],cwd:process.cwd()};
}

function linuxProcess(pid,proc) {
  const dir = path.join(proc,String(pid));
  return {
    args: fs.readFileSync(dir+"/cmdline","utf8").split("\0").filter(Boolean),
    get parent() { return Number(fs.readFileSync(dir+"/status","utf8").match(/^PPid:\s+(\d+)/m)?.[1]); },
    get tty() {
      // Codex restricts /proc links and agy redirects stdout to a log.
      try {
        const out = fs.readlinkSync(dir+"/fd/1");
        if (/^\/dev\/pts\/\d+$/.test(out)) return out;
      } catch { /* Try the controlling terminal below. */ }
      const stat = fs.readFileSync(dir+"/stat","utf8");
      const device = Number(stat.slice(stat.lastIndexOf(")")+2).split(" ")[4]);
      const major = (device >>> 8) & 4095;
      if (major !== 136) return;
      const minor = (device & 255) | ((device >>> 12) & 0xfff00);
      return "/dev/pts/"+minor;
    },
    get cwd() {
      try { return fs.readlinkSync(dir+"/cwd"); }
      catch { return process.cwd(); }
    }
  };
}

function owner(agent, pid=process.ppid, proc=process.platform==="darwin" ? null : "/proc") {
  for (let i=0; pid>1 && i<15; i++) {
    const info = proc ? linuxProcess(pid,proc) : macProcess(pid);
    if (!info) return;
    const args = info.args;
    const name = path.basename(args[0] || "");
    const match = name === agent || (agent==="agy" && ["antigravity","antigravity-cli"].includes(name)) ||
      (name==="node" && [agent,agent+".js","cli.js"].includes(path.basename(args[1]||"")) &&
        args[1].includes(agent));
    if (match) {
      if (args.some(s => ["--print","-p","exec","app-server","mcp-server","--remote-agent","--remote-control"].includes(s))) return;
      const tty = info.tty;
      if (!/^\/dev\/(pts\/\d+|ttys\d+)$/.test(tty)) return;
      return {pid,tty,cwd:info.cwd};
    }
    pid = info.parent;
  }
}

function paneFile(env) {
  const key = env.HC_TERMINAL_ID;
  if (!key || !/^[A-Za-z0-9_.-]+$/.test(key)) return;
  return path.join(env.HOME || home,".local/state/herdr-history","terminal-"+key+".json");
}

function restore(env, option, launch) {
  const file = paneFile(env);
  if (!file || !fs.existsSync(file)) throw new Error("No saved conversation for this terminal. Use Sessions to choose one.");
  return resume(JSON.parse(fs.readFileSync(file,"utf8")),option,launch);
}

function resume({agent,id,cwd}, option, launch=require("node:child_process").spawnSync) {
  if (!flags.has(agent) || typeof id !== "string" || !uuid.test(id) ||
      typeof cwd !== "string" || !path.isAbsolute(cwd) || /[\x00-\x1f\x7f]/.test(cwd))
    throw new Error("Invalid recovery record");
  const args = [...flags.get(agent),id];
  if (option === "--show") return console.log(agent,...args,"in",cwd);
  if (option) throw new Error("Usage: herdr-resume [--show]");
  const result = launch(agent,args,{cwd,stdio:"inherit"});
  if (result.error) throw result.error;
  return result.status ?? 1;
}

// Only a person at an unrecorded pane may select a replacement. Never infer
// an ID from the folder, even if only one conversation appears in it.
async function restoreCLI(env,option,input=process.stdin,output=process.stderr,
                          history=()=>require("./index.cjs").history(),launch) {
  const file = paneFile(env);
  if (option || !file || fs.existsSync(file) || !input.isTTY || !output.isTTY)
    return restore(env,option,launch);
  const cwd = process.cwd();
  const choices = history().rows.filter(r=>r.cwd===cwd && flags.has(r.agent) && uuid.test(r.id)).slice(0,20);
  if (!choices.length) return restore(env,option,launch);
  output.write("No saved conversation for this pane. Recent sessions in this folder\n");
  for (const [i,row] of choices.entries()) {
    const title = String(row.title || "").replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g," ").slice(0,80);
    output.write((i+1)+") "+row.agent+"  "+title+"  ["+row.id.slice(-8)+"]\n");
  }
  output.write("Choose a number or press Enter to cancel. ");
  const lines = require("node:readline").createInterface({input,terminal:false});
  let answer;
  try { for await (const line of lines) { answer = line.trim(); break; } }
  finally { lines.close(); }
  const selected = /^[1-9]\d?$/.test(answer) && choices[Number(answer)-1];
  if (!selected) return 1;
  if (fs.existsSync(file)) throw new Error("Pane changed. Check herdr-resume --show.");
  return resume(selected,undefined,launch);
}

function register(agent, event, env=process.env, find=owner, write=fs.writeFileSync) {
  const file = paneFile(env);
  if (!flags.has(agent) || !file ||
      event.agent_id || event.agent_type || event.parentConversationId) return;
  const id = agent==="agy" ? event.conversationId : event.session_id;
  if (typeof id!=="string" || !uuid.test(id)) return;
  // Preserve the desktop zsh prompt fallback on older cores.
  if (!env.OSC7577_TOKEN && env.HERDR_HISTORY_OWNER === env.HC_TERMINAL_ID)
    require("./index.cjs").record(agent,event,env.HC_TERMINAL_ID);
  const p = find(agent);
  if (!p) return;
  // An explicit restore remains available even after Core consumed the OSC report.
  try {
    fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
    const tmp = file+"."+crypto.randomUUID();
    fs.writeFileSync(tmp,JSON.stringify({agent,id,cwd:p.cwd}),{flag:"wx",mode:0o600});
    fs.renameSync(tmp,file);
  } catch { /* Still send the native report if local storage is unavailable. */ }
  const packet = report(p.pid,[agent,...flags.get(agent),id],p.cwd,env.OSC7577_TOKEN);
  if (packet) write(p.tty,packet,{flag:"r+"});
}

function hooks(agent, data, node) {
  const command = 'if [ -n "$HC_TERMINAL_ID" ]; then '+
    "'"+node.replaceAll("'","'\\''")+"' "+'"$HOME/.local/share/herdr-history/recovery.cjs" hook '+agent+'; fi';
  const hook = {type:"command",command};
  if (agent==="agy") {
    data["herdr-history"] = {SessionStart:[hook],PreInvocation:[hook]};
  } else {
    const events = data.hooks ??= {};
    for (const event of ["SessionStart","UserPromptSubmit"]) {
      const entries = events[event] ??= [];
      for (const entry of entries) for (const h of entry.hooks) {
        const previous = command.replace("recovery.cjs","dlbox-resume.cjs");
        const legacy = 'if [ -n "$HC_TERMINAL_ID" ]; then node "$HOME/.config/herdr-app/mods/session-history/index.cjs" record ' + agent + ' ; fi';
        if ([legacy,previous,previous.replace(' ]; then',' ] && [ -n "$OSC7577_TOKEN" ]; then')].includes(h.command))
          h.command = command;
      }
      if (!entries.some(e=>e.hooks.some(h=>h.command===command))) entries.push({hooks:[hook]});
    }
  }
  return data;
}

function machinePlan(source, scanner, root=home) {
  const files = new Map();
  const base = path.join(root,".local/share/herdr-history");
  const cli = path.join(root,".local/bin/herdr-resume");
  const wrapper = '#!/bin/sh\n# Herdr history helper\nexec \x27'+process.execPath.replaceAll("'","'\\''")+
    '\x27 "$HOME/.local/share/herdr-history/recovery.cjs" restore "$@"\n';
  if (fs.existsSync(cli) && !fs.readFileSync(cli,"utf8").startsWith("#!/bin/sh\n# Herdr history helper\n"))
    throw new Error("Existing unrelated command at "+cli);
  files.set(cli,wrapper);
  files.set(base+"/recovery.cjs",source);
  files.set(base+"/index.cjs",scanner);
  for (const [agent,f] of [["codex",".codex/hooks.json"],["claude",".claude/settings.json"],["agy",".gemini/config/hooks.json"]]) {
    const dest = path.join(root,f);
    const data = fs.existsSync(dest) ? JSON.parse(fs.readFileSync(dest,"utf8")) : {};
    files.set(dest,JSON.stringify(hooks(agent,data,process.execPath),null,2)+"\n");
  }
  return files;
}

function install(source,scanner,root=home) {
  const files = machinePlan(source,scanner,root);
  const backup = path.join(root,".local/share/herdr-history","backup-"+Date.now());
  for (const [f,body] of files) {
    if (!fs.existsSync(f)) continue;
    if (!fs.lstatSync(f).isFile()) throw new Error("Expected regular file at "+f);
    if (fs.readFileSync(f,"utf8")===body) { files.delete(f); continue; }
    const copy = path.join(backup,path.relative(root,f));
    fs.mkdirSync(path.dirname(copy),{recursive:true,mode:0o700});
    fs.copyFileSync(f,copy);
  }
  for (const [f,body] of files) {
    fs.mkdirSync(path.dirname(f),{recursive:true,mode:0o700});
    const temp = f+".new-"+process.pid;
    fs.writeFileSync(temp,body,{flag:"wx",mode:f===path.join(root,".local/bin/herdr-resume")?0o700:0o600});
    fs.renameSync(temp,f);
  }
  return {changed:files.size,backup};
}

if (require.main===module && process.argv[2]==="restore") {
  restoreCLI(process.env,process.argv[3]).then(status=>{process.exitCode=status ?? 0;})
    .catch(error=>{console.error(error.message);process.exitCode=1;});
} else if (require.main===module && process.argv[2]==="hook") {
  try { register(process.argv[3],JSON.parse(fs.readFileSync(0,"utf8"))); }
  catch { /* A missed report must never block the agent. */ }
}
module.exports = {report,owner,register,hooks,install,restore,restoreCLI,macProcess,machinePlan};
