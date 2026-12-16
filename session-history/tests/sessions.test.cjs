const {test,after} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const tmp = fs.mkdtempSync(path.join(require("node:os").tmpdir(),"herdr-test-"));
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
process.env.HOME = tmp;
delete process.env.CODEX_HOME;
delete process.env.CLAUDE_CONFIG_DIR;
delete process.env.HERDR_HISTORY_OWNER;
const {history} = require("../mods/session-history/index.cjs");
const {plan,install} = require("../install-sessions.cjs");
const first = "aaaaaaaa-1234-1234-1234-123456789012";
const second = "bbbbbbbb-1234-1234-1234-123456789012";
function write(file,body) {
  const target = path.join(tmp,file);
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.writeFileSync(target,body);
}

test("install preserves existing hooks, supports repeat installs and restores separate prompts",()=>{
  for (const f of ["layouts/mars-corp.json","mods/tabs-plus/main.js"])
    write(".config/herdr-app/"+f,fs.readFileSync(path.join(__dirname,"..",f)));
  write(".codex/hooks.json",'{"hooks":{"SessionStart":[{"hooks":[{"command":"existing"}]}]}}');
  install(plan());
  assert.equal(plan().length,0);
  const codex = require(tmp+"/.codex/hooks.json").hooks.SessionStart;
  assert.equal(codex[0].hooks[0].command,"existing");
  const claude = require(tmp+"/.claude/settings.json").hooks.SessionStart;
  for (const [key,id,hooks] of [["t1",first,claude],["t2",second,codex],["t3","bad; echo unsafe",claude]]) {
    execFileSync("sh",["-c",hooks.at(-1).hooks[0].command],{
      input:JSON.stringify({session_id:id,cwd:"/same"}), env:{...process.env,HC_TERMINAL_ID:key,HERDR_HISTORY_OWNER:key,OSC7577_TOKEN:""}
    });
  }
  const restore = key => execFileSync("zsh",["-fic",
    'source ~/.zshrc; _herdr_history_clear; read -rz cmd; print -r -- "$cmd"'],
    {env:{...process.env,HC_TERMINAL_ID:key},encoding:"utf8"}).trim();
  assert.equal(restore("t2"),"codex --no-daemon resume "+second);
  assert.equal(restore("t1"),"claude --resume "+first);
  assert.equal(restore("t1"),"");
  assert.equal(restore("t3"),"");
});

test("history reads titles, recency and previews across partial transcripts",()=>{
  const file = ".claude/projects/project/"+first+".jsonl";
  write(file,[JSON.stringify({type:"user",cwd:"/repo",message:{content:"hello"}}),
    "x".repeat(140000),JSON.stringify({customTitle:"Example"}),
    JSON.stringify({type:"assistant",message:{content:[{type:"text",text:"result"}]}}),"{broken"].join("\n"));
  execFileSync("sqlite3",[tmp+"/.codex/state_5.sqlite",
    "create table threads as select '"+second+"' id,'/repo2' cwd,1 updated_at,'thread' name,'' title,'' preview,0 archived,'cli' source"]);
  const {rows,errors} = history();
  assert.deepEqual(errors,[]);
  assert.deepEqual(rows.map(r=>r.title),["Example","thread"]);
  assert.equal(rows[0].preview,"result");
});

test("exact folder boundaries, search, exact argv and remote guard",()=>{
  const source = fs.readFileSync(path.join(__dirname,"../mods/session-history/main.js"),"utf8")
    .replace(/^import .*$/gm,"").replace("export default class History","return class History");
  const space = {active:true,id:"s",folder:"/repo"};
  const calls = [];
  const History = Function("View","spaces","run",source)(class {},()=>[space],(...args)=>calls.push(args));
  const view = new History();
  view.rows = [{id:first,agent:"claude",cwd:"/repo/sub",preview:"test"},{id:second,agent:"codex",cwd:"/repo2"}];
  view.folder = "/repo";
  view.input = {value:()=>""};
  assert.deepEqual(view.filtered(),[]);
  view.folder = "/repo/sub";
  assert.deepEqual(view.filtered(),[view.rows[0]]);
  view.scope = "All";
  view.input.value = ()=>"CODEX";
  assert.deepEqual(view.filtered(),[view.rows[1]]);
  view.rows.forEach(row=>view.open(row));
  view.open({...view.rows[0],id:"--help"});
  space.machine = "remote";
  view.open(view.rows[0]);
  assert.deepEqual(calls,[
    ["tab.new",{space:"s",folder:"/repo/sub",argv:["claude","--resume",first]}],
    ["tab.new",{space:"s",folder:"/repo2",argv:["codex","--no-daemon","resume",second]}]]);
});

test("late Mac scans cannot replace dlbox rows or launch on the wrong machine",async()=>{
  const source = fs.readFileSync(path.join(__dirname,"../mods/session-history/main.js"),"utf8")
    .replace(/^import .*$/gm,"").replace("export default class History","return class History");
  const space = {active:true,id:"dlbox/s",machine:"dlbox"};
  const calls = [], scans = [], jobs = [];
  const exec = (command,args,options)=>new Promise(resolve=>scans.push({resolve,options}));
  const History = Function("View","spaces","run","checking","exec","appHome","readTextFile",source)(
    class {},()=>[space],(...args)=>calls.push(args),()=>false,exec,()=>"/tmp",async ()=>"scanner");
  const view = new History();
  const cx = {spawn:fn=>jobs.push(fn(cx)),notify(){}};
  Object.assign(view,{machine:null,generation:1});
  view.refresh(cx);
  Object.assign(view,{machine:"dlbox",generation:2,loading:false});
  view.refresh(cx);
  await Promise.resolve();
  assert.deepEqual(scans[1].options,{on:"dlbox"});
  const result = id=>({stdout:JSON.stringify({rows:[{agent:"agy",id,cwd:"/repo"}],errors:[]})});
  scans[1].resolve(result(second));
  await jobs[1];
  assert.equal(view.ready,false);
  scans[0].resolve(result(first));
  await jobs[0];
  view.open(view.rows[0]);
  space.machine = null;
  view.open(view.rows[0]);
  assert.deepEqual(calls,[["tab.new",{space:"dlbox/s",folder:"/repo",argv:["agy","--conversation",second]}]]);
});

test("restore targets only the selected dlbox shell and rechecks before sending",async()=>{
  const source = fs.readFileSync(path.join(__dirname,"../mods/session-history/main.js"),"utf8")
    .replace(/^import .*$/gm,"").replace("export default class History","return class History");
  const space = {active:true,machine:"dlbox",tabs:[{id:"dlbox/tab",active:true}]};
  const pane = {tab:"dlbox/tab",terminal:"dlbox/t2",program:{shell:true},focused:true};
  const calls = [], jobs = [];
  let saved = "";
  const exec = async (_cmd,args,options)=>{
    assert.equal(options.on,"dlbox");
    assert.equal(args.at(-1),"t2");
    return {code:saved ? 0 : 1,stdout:saved};
  };
  const History = Function("View","spaces","panes","hc","exec",source)(
    class {},()=>[space],()=>[pane,{...pane,terminal:"dlbox/t3",focused:false}],
    async args=>{calls.push(args);return {code:0};},exec);
  const view = new History();
  const cx = {spawn:fn=>jobs.push(fn),notify(){}};
  const target = view.recoveryTarget();
  assert.equal(target,"dlbox/t2");
  view.restore(target,cx);
  pane.status = "working";
  await jobs.shift()(cx);
  assert.deepEqual(calls,[]);
  pane.status = null;
  view.restore(target,cx);
  await jobs.shift()(cx);
  assert.deepEqual(calls,[]);
  assert.match(view.error,/dlbox\/t2/);
  saved = "codex --no-daemon resume "+first+" in /repo";
  view.restore(target,cx);
  const pending = jobs.shift()(cx);
  pane.status = "working";
  await pending;
  assert.deepEqual(calls,[]);
  pane.status = null;
  view.restore(target,cx);
  await jobs.shift()(cx);
  assert.deepEqual(calls,[["send","dlbox/t2","~/.local/bin/herdr-resume"]]);
  space.machine = null;
  assert.equal(view.recoveryTarget(),undefined);
});

test("arbitrary machine names, local terminals and lookalike remote names",()=>{
  const source = fs.readFileSync(path.join(__dirname,"../mods/session-history/main.js"),"utf8")
    .replace(/^import .*$/gm,"").replace("export default class History","return class History");
  const space = {active:true,tabs:[{active:true,id:"tab"}]};
  const pane = {tab:"tab",program:{shell:true}};
  const History = Function("View","spaces","panes",source)(class {},()=>[space],()=>[pane]);
  const view = new History();
  for (const machine of [null,"devbox","romania-vps","lab.3","remote-new"]) {
    space.machine = machine;
    pane.terminal = machine ? machine+"/t7" : "t7";
    assert.equal(view.recoveryTarget(),pane.terminal);
    pane.terminal = (machine||"")+"x/t7";
    assert.equal(view.recoveryTarget(),undefined);
  }
});

test("Antigravity reports the original folder and steps",()=>{
  const other = path.join(tmp,"worktree");
  const db = path.join(tmp,".gemini/antigravity-cli/conversation_summaries.db");
  fs.mkdirSync(path.dirname(db),{recursive:true});
  execFileSync("sqlite3",[db,`create table conversation_summaries as select
    '${first}' conversation_id, 'Notes' title, 'Agent preview' preview,
    '["file://${other}"]' workspace_uris, 8 step_count, '2026-12-01' last_modified_time,
    '' parent_conversation_id`]);
  const {rows,errors} = history();
  assert.deepEqual(errors,[]);
  const row = rows.find(r=>r.agent==="agy");
  assert.equal(row.steps,8);
  assert.equal(row.cwd,other);
});

test("sidebar controls filter, group, copy, resume, and switch machines",()=>{
  const source = fs.readFileSync(path.join(__dirname,"../mods/session-history/main.js"),"utf8")
    .replace(/^import .*$/gm,"").replace("export default class History","return class History");
  const space = {id:"s",active:true,folder:"/starting",machine:null,tabs:[{id:"tab",active:true}]};
  const remote = {id:"lab/s",machine:"lab"};
  const split = [{tab:"tab",focused:true,cwd:"/repo/"},{tab:"tab",focused:false,cwd:"/branch"}];
  const calls = [], clicks = new Map();
  const elements = new WeakMap();
  let searchParent, query = "";
  const cx = {notify(){},write_to_clipboard:text=>calls.push(text)};
  const element = ()=>{
    let id;
    const proxy = new Proxy({}, {get:(_,name)=>(...args)=>{
      if (name==="id") {
        id = args[0];
        elements.set(proxy,id);
      }
      if (name==="child" && elements.get(args[0])==="session-search") searchParent = id;
      if (name==="when" && args[0]) args[1](proxy);
      if (name==="on_click") clicks.set(id,args[0]);
      return proxy;
    }});
    return proxy;
  };
  const History = Function("View","spaces","panes","run","checking","theme","InputState","Input","div","h_flex","v_flex",source)(
    class {},()=>[space,remote],()=>split,(...args)=>calls.push(args),()=>true,()=>({}),
    {new:()=>({on(){},value:()=>query})},{new:element},element,element,element);
  const view = new History();
  view.init({},cx);
  view.render(cx);
  assert.equal(view.folder,"/repo");
  assert.ok(!clicks.has("Project") && !clicks.has("Workspace"));
  split.reverse();
  split[0].focused = true;
  split[1].focused = false;
  view.render(cx);
  assert.equal(view.folder,"/branch");
  split[0].cwd = "/repo";
  view.render(cx);
  view.rows = [
    {id:first,agent:"codex",cwd:"/repo",title:"Main",preview:"result",time:30},
    {id:second,agent:"agy",cwd:"/branch",title:"Linked",time:20},
    {id:second,agent:"claude",cwd:"/other",title:"Other",time:10}
  ];
  function click(id) {
    clicks.clear();
    view.render(cx);
    assert.ok(clicks.has(id),id);
    clicks.get(id)({},cx);
  }
  assert.equal(view.visible().length,1);
  view.render(cx);
  assert.equal(searchParent,"folder-body-/repo");
  query = "no match";
  searchParent = undefined;
  view.render(cx);
  assert.equal(view.visible().length,0);
  assert.equal(searchParent,"folder-body-/repo");

  click("All");
  searchParent = undefined;
  view.render(cx);
  assert.equal(searchParent,"history-list");
  query = "Linked";
  assert.equal(view.visible()[0].agent,"agy");
  query = "";
  assert.equal(view.visible().length,3);
  click("folder-/repo");
  assert.equal(view.visible()[0].agent,"agy");
  click("Current folder");
  click("All");
  click("Last updated ↓");
  assert.equal(view.visible()[0].agent,"claude");
  click("filter");
  click("agent-agy");
  assert.equal(view.visible().length,1);
  click("agy"+second+"-details");
  click("agy"+second+"-copy");
  click("agy"+second+"-resume");
  click("host");
  click("host-lab/s");
  assert.deepEqual(calls,[
    "agy --conversation "+second,
    ["tab.new",{space:"s",folder:"/branch",argv:["agy","--conversation",second]}],
    ["space.select",{id:"lab/s"}]
  ]);
});

test("remote browsing without hooks or sqlite3 uses Node SQLite",{
  skip: !require("node:module").isBuiltin("node:sqlite")
},()=>{
  const home = fs.mkdtempSync(path.join(tmp,"remote-"));
  fs.mkdirSync(path.join(home,".codex"));
  const folder = "/work/it's a project";
  execFileSync("sqlite3",[path.join(home,".codex/state_5.sqlite"),
    "create table threads as select '"+first+"' id,'/work/it''s a project' cwd,1 updated_at,'thread' title,0 archived,'cli' source"]);
  const source = fs.readFileSync(path.join(__dirname,"../mods/session-history/index.cjs"),"utf8");
  const result = JSON.parse(execFileSync(process.execPath,["-e",source+"\nscan(process.argv[1]);","--",folder],
    {env:{HOME:home,PATH:"/nonexistent"},encoding:"utf8"}));
  assert.deepEqual(result.errors,[]);
  assert.equal(result.recovery,false);
  assert.equal(result.rows[0].cwd,folder);
  assert.equal(result.rows[0].id,first);
});

test("OpenCode on a remote without Node lists unique projects and resumes by exact ID",async()=>{
  const source = fs.readFileSync(path.join(__dirname,"../mods/session-history/main.js"),"utf8")
    .replace(/^import .*$/gm,"").replace("export default class History","return class History");
  const space = {machine:"lab",id:"lab/s",active:true,folder:"/repo with spaces",tabs:[{id:"lab/tab"}]};
  const calls = [];
  const row = {id:"ses_a1B23",directory:space.folder,title:"Test",updated:123};
  const exec = async (cmd,args,opts)=>{
    calls.push([cmd,args.slice(4),opts]);
    return {code:0,stdout:[JSON.stringify({rows:[],errors:[],missingNode:true}),"/home/user/.opencode/bin/opencode",
      JSON.stringify([row,{...row,id:"--help"}]),JSON.stringify([row])].join("\x1e")};
  };
  const History = Function("View","spaces","panes","checking","exec","appHome","readTextFile","run",source)(
    class {},()=>[space],()=>[{tab:"lab/tab",cwd:"/other"},{tab:"elsewhere",cwd:"/private"}],
    ()=>false,exec,()=>"/tmp",async()=>"scanner",(...args)=>calls.push(args));
  const view = new History();
  Object.assign(view,{machine:"lab",folder:space.folder});
  let job;
  const cx={spawn:fn=>{job=fn(cx)},notify(){}};
  view.refresh(cx);
  await job;
  assert.equal(view.error,"");
  assert.equal(view.rows.length,1);
  assert.equal(view.ready,false);
  view.open(view.rows[0]);
  assert.deepEqual(calls,[["sh",[space.folder,".","/other"],{on:"lab"}],
    ["tab.new",{space:space.id,folder:space.folder,argv:["/home/user/.opencode/bin/opencode","--session",row.id]}]]);
});

test("batch recovery previews one machine and revalidates every pane before sending",async()=>{
  const source = fs.readFileSync(path.join(__dirname,"../mods/session-history/main.js"),"utf8")
    .replace(/^import .*$/gm,"").replace("export default class History","return class History");
  const dlbox = {id:"space",machine:"dlbox",active:true,tabs:[{id:"tab",name:"Project"}]};
  const local = {id:"local",active:false,tabs:[{id:"local-tab"}]};
  const pane = id => ({pane:id,tab:"tab",terminal:"dlbox/"+id,program:{shell:true},status:"idle"});
  const remotePanes = ["t1","t2","t3","t4","t5","t6"].map(pane);
  const commands = new Map(remotePanes.map(p=>[p.pane,"codex resume "+first+" in /a/bob's project"]));
  commands.set("t1","codex --no-daemon resume "+first+" in /a/bob's project");
  commands.delete("t6");
  remotePanes[1].status = "working";
  const screens = new Map(remotePanes.map(p=>[p.terminal,"user@host:~/project$"]));
  screens.set("dlbox/t3","user@host:~/project$ echo $");
  const processes = new Map(remotePanes.map((p,i)=>[p.terminal,i+10]));
  const previewCalls = [], sends = [], jobs = [];
  const exec = async (_command,args,options)=>{
    previewCalls.push([args.at(-1),options.on]);
    const saved = commands.get(args.at(-1));
    return {code:saved ? 0 : 1,stdout:saved ?? ""};
  };
  const hc = async args=>{
    const [verb,address] = args;
    if (verb === "send") {
      sends.push(args);
      return {code:0};
    }
    const pid = processes.get(address);
    const row = verb === "get" ? {address,state:"live",pid,foreground:{pid,name:"bash"},
      status:{state:"idle"},created_ms:42} : {how:"screen",complete:true,text:screens.get(address)};
    return {code:0,stdout:JSON.stringify(row)};
  };
  const History = Function("View","spaces","panes","hc","exec","checking",source)(
    class {},()=>[dlbox,local],()=>[...remotePanes,{...pane("t8"),tab:"local-tab",terminal:"t8"}],hc,exec,()=>false);
  const view = new History();
  const cx = {spawn:fn=>jobs.push(fn(cx)),notify(){}};
  view.previewSaved(cx);
  await jobs.shift();
  assert.deepEqual(view.batch.rows.map(r=>r.address),["dlbox/t1","dlbox/t4","dlbox/t5"]);
  assert.ok(previewCalls.every(([,machine])=>machine==="dlbox"));
  assert.deepEqual(sends,[]);

  processes.set("dlbox/t4",99);
  commands.set("t5","codex resume "+second+" in /a/reused");
  view.restoreSaved(view.batch,cx);
  await jobs.shift();
  assert.equal(sends.length,1);
  assert.deepEqual(sends[0].slice(0,2),["send","dlbox/t1"]);
  assert.deepEqual(sends[0].slice(-2),["--if","idle"]);
  assert.ok(sends[0][2].includes("bob'\\''s"));
  assert.deepEqual(view.batch.result,{pending:0,text:"1 sent · 2 changed or no longer ready"});

  view.previewSaved(cx);
  await jobs.shift();
  const pending = view.batch;
  view.restoreSaved(pending,cx);
  dlbox.active = false;
  local.active = true;
  await jobs.shift();
  assert.equal(sends.length,1);
});


test("batch shows a live resumed agent while Core is still acknowledging the send",()=>{
  const source = fs.readFileSync(path.join(__dirname,"../mods/session-history/main.js"),"utf8")
    .replace(/^import .*$/gm,"").replace("export default class History","return class History");
  const pane = {pane:"p1",tab:"tab",terminal:"dlbox/t1",program:{shell:true}};
  const History = Function("View","panes",source)(class {},()=>[pane]);
  const view = new History();
  const batch = {
    pending:true,
    rows:[{pane:"p1",tab:"tab",address:"dlbox/t1",agent:"codex"}],
    progress:new Map([["dlbox/t1","sending"]]),
  };
  assert.deepEqual(view.restoreProgress(batch),{pending:1,text:""});
  pane.program = {shell:false,key:"codex"};
  assert.deepEqual(view.restoreProgress(batch),{pending:0,text:"1 resumed"});
  pane.terminal = "dlbox/t2";
  assert.deepEqual(view.restoreProgress(batch),{pending:1,text:""});
});
