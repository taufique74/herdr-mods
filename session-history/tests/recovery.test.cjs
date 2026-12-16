const {test,after} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {report,owner,register,install,restore} = require("../recovery.cjs");
const tmp = fs.mkdtempSync(path.join(require("node:os").tmpdir(),"herdr-linux-test-"));
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const token = "dummy-token-replace-me";
const env = {HOME:tmp,HC_TERMINAL_ID:"t1",OSC7577_TOKEN:token};
const first = "aaaaaaaa-1234-1234-1234-123456789012";
const second = "bbbbbbbb-1234-1234-1234-123456789012";

test("published OSC 7577 signature vector",()=>{
  assert.equal(report(74877,["nvim","-S","/home/user/.local/state/nvim/sessions/8f2c1d.vim"],null,token,1795543200),
    "\x1b]7577;pid=74877:time=1795543200:argv=bnZpbQ==,LVM=,L2hvbWUvdXNlci8ubG9jYWwvc3RhdGUvbnZpbS9zZXNzaW9ucy84ZjJjMWQudmlt:mac=9dbb99bfb856749a87563839d7ce9062818d78cf25909db93f309e0cd3b1909b\x1b\\");
});

test("three agents, distinct PTYs and IDs in a shared project",()=>{
  for(const [agent,flag,id,pid] of [["codex","resume",first,21],["claude","--resume",second,22],["agy","--conversation",first,23]]) {
    const dir = tmp+"/"+pid;
    fs.mkdirSync(dir+"/fd",{recursive:true});
    fs.writeFileSync(dir+"/cmdline","/bin/"+agent+"\0");
    fs.symlinkSync("/dev/pts/"+pid,dir+"/fd/1");
    fs.symlinkSync("/project with spaces",dir+"/cwd");
    const writes = [];
    register(agent,agent==="agy"?{conversationId:id}:{session_id:id},env,
      a=>owner(a,pid,tmp),(tty,packet)=>writes.push({tty,packet}));
    assert.equal(writes.length,1);
    assert.equal(writes[0].tty,"/dev/pts/"+pid);
    const packet = writes[0].packet;
    assert.equal(packet.includes(token),false);
    assert.equal(packet.includes("pid="+pid+":"),true);
    assert.deepEqual(packet.match(/argv=([^:]+)/)[1].split(",").map(s=>Buffer.from(s,"base64").toString()),
      agent==="codex" ? ["codex","--no-daemon","resume",id] : [agent,flag,id]);
    assert.equal(Buffer.from(packet.match(/cwd=([^:]+)/)[1],"base64").toString(),"/project with spaces");
  }
});

test("skip invalid IDs, untracked terminals, subagents and non-interactive jobs",()=>{
  const fail = ()=>assert.fail("unexpected report");
  register("claude",{session_id:first},{},fail,fail);
  register("codex",{session_id:first,agent_id:"child"},env,fail,fail);
  register("agy",{conversationId:"--help"},env,fail,fail);
  fs.mkdirSync(tmp+"/55");
  fs.writeFileSync(tmp+"/55/cmdline","codex\0exec\0");
  assert.equal(owner("codex",55,tmp),undefined);
});

test("install twice preserves existing settings and Orca hooks",()=>{
  fs.mkdirSync(tmp+"/.gemini/config",{recursive:true});
  fs.writeFileSync(tmp+"/.gemini/config/hooks.json",'{"orca-status":{}}');
  assert.equal(install("source","scanner",tmp).changed,6);
  assert.equal(install("source","scanner",tmp).changed,0);
  const agy = require(tmp+"/.gemini/config/hooks.json");
  assert.deepEqual(agy["orca-status"],{});
  assert.equal(agy["herdr-history"].PreInvocation.length,1);
  assert.equal(require(tmp+"/.codex/hooks.json").hooks.SessionStart.length,1);
});

test("manual recovery survives a long outage without OSC or project guessing",()=>{
  const a = {HOME:tmp,HC_TERMINAL_ID:"ta"};
  const b = {...a,HC_TERMINAL_ID:"tb"};
  const find = ()=>({pid:42,cwd:"/same folder",tty:"/dev/pts/3"});
  const fail = ()=>assert.fail("missing token must not send OSC");
  register("codex",{session_id:first},a,find,fail);
  register("agy",{conversationId:second},b,find,fail);
  const file = tmp+"/.local/state/herdr-history/terminal-ta.json";
  fs.utimesSync(file,new Date(0),new Date(0));
  assert.equal(fs.statSync(file).mode & 0o777,0o600);
  const calls = [];
  const launch = (...args)=>{calls.push(args); return {status:0};};
  restore(a,null,launch);
  restore(b,null,launch);
  assert.deepEqual(calls,[
    ["codex",["--no-daemon","resume",first],{cwd:"/same folder",stdio:"inherit"}],
    ["agy",["--conversation",second],{cwd:"/same folder",stdio:"inherit"}]]);
  assert.throws(()=>restore({...a,HC_TERMINAL_ID:"unknown"},null,fail),/No saved/);
  fs.writeFileSync(file,JSON.stringify({agent:"sh",id:first,cwd:"/"}));
  assert.throws(()=>restore(a,null,fail),/Invalid/);
});

test("installed helper previews saved session without launching it",()=>{
  const root = tmp+"/wrapper";
  const env = {HOME:root,HC_TERMINAL_ID:"t7"};
  install(fs.readFileSync(path.join(__dirname,"../recovery.cjs"),"utf8"),"scanner",root);
  register("claude",{session_id:first},env,()=>({pid:12,cwd:"/repo"}));
  const text = require("node:child_process").execFileSync(root+"/.local/bin/herdr-resume",["--show"],{env,encoding:"utf8"});
  assert.equal(text.trim(),"claude --resume "+first+" in /repo");
  register("codex",{session_id:second},env,()=>({pid:13,cwd:"/repo"}));
  const preview = require("node:child_process").execFileSync(root+"/.local/bin/herdr-resume",["--show"],{env,encoding:"utf8"});
  assert.equal(preview.trim(),"codex --no-daemon resume "+second+" in /repo");
});

test("installer uses Herdr names verbatim and sends a standalone installer",()=>{
  const {installMachine} = require("../install-machine.cjs");
  const {execFileSync} = require("node:child_process");
  const root = tmp+"/other";
  fs.mkdirSync(root);
  installMachine("research.host-7",(cmd,args,opts)=>{
    assert.equal(cmd,"hc");
    assert.deepEqual(args.slice(0,6),["exec","--on","research.host-7","-i","--","sh"]);
    const run = ()=>execFileSync(process.execPath,["-"],{input:opts.input,env:{...process.env,HOME:root},encoding:"utf8"});
    assert.match(run(),/changed: 6/);
    assert.match(run(),/changed: 0/);
    assert.equal(fs.statSync(root+"/.local/bin/herdr-resume").mode & 0o777,0o700);
    const hookCommand = JSON.parse(fs.readFileSync(root+"/.codex/hooks.json")).hooks.SessionStart[0].hooks[0].command;
    assert.match(hookCommand,/herdr-history\/recovery.cjs/);
  });
  for (const name of [undefined,"","--help","host/t1"]) assert.throws(()=>installMachine(name,assert.fail),/machine name/);
});

test("same terminal address in two host homes has independent recovery",()=>{
  const results = [];
  for (const [host,id] of [["one",first],["two",second]]) {
    register("codex",{session_id:id},{HOME:tmp+"/"+host,HC_TERMINAL_ID:"t1"},
      ()=>({pid:33,cwd:"/repo",tty:"/dev/pts/3"}));
  }
  for (const host of ["one","two"]) restore({HOME:tmp+"/"+host,HC_TERMINAL_ID:"t1"},null,
    (_,args)=>{ results.push(args.at(-1)); return {status:0}; });
  assert.deepEqual(results,[first,second]);
});

test("macOS process discovery accepts terminal names and rejects detached processes",()=>{
  const {macProcess} = require("../recovery.cjs");
  const p = macProcess(77,()=>"  42 ttys007 /usr/local/bin/claude claude --resume abc");
  assert.equal(p.tty,"/dev/ttys007");
  assert.equal(p.parent,42);
  assert.deepEqual(p.args,["/usr/local/bin/claude","--resume","abc"]);
  assert.equal(macProcess(77,()=>"  1 ?? codex codex exec abc").tty,null);
});

test("upgrade replaces old helper commands without duplicating entries",()=>{
  const {hooks} = require("../recovery.cjs");
  const config = hooks("claude",{},"/bin/node");
  const current = JSON.stringify(config);
  const previous = JSON.parse(current.replaceAll("recovery.cjs","dlbox-resume.cjs"));
  assert.equal(JSON.stringify(hooks("claude",previous,"/bin/node")),current);
});

test("Linux controlling PTY survives protected Codex links and redirected agy output",()=>{
  for (const [pid,agent] of [[301,"codex"],[302,"agy"]]) {
    const dir=tmp+"/"+pid;
    fs.mkdirSync(dir+"/fd",{recursive:true});
    fs.writeFileSync(dir+"/cmdline",agent+"\0");
    if(agent==="agy") fs.symlinkSync("/tmp/agent.log",dir+"/fd/1");
    fs.writeFileSync(dir+"/stat",pid+" (agent) S 10 20 30 34818 20");
    assert.deepEqual(owner(agent,pid,tmp),{pid,tty:"/dev/pts/2",cwd:process.cwd()});
    fs.writeFileSync(dir+"/stat",pid+" (agent) S 10 20 30 0 20");
    assert.equal(owner(agent,pid,tmp),undefined);
  }
});

test("remote installer and scanner find NVM without an interactive profile",()=>{
  const {installMachine}=require("../install-machine.cjs");
  const {execFileSync}=require("node:child_process");
  const root=tmp+"/nvm", bin=root+"/.nvm/versions/node/v22.13.0/bin";
  fs.mkdirSync(bin,{recursive:true});
  fs.mkdirSync(root+"/tools");
  fs.symlinkSync(process.execPath,bin+"/node");
  fs.symlinkSync("/usr/bin/dirname",root+"/tools/dirname");
  const options={env:{HOME:root,PATH:root+"/tools"},encoding:"utf8"};
  installMachine("lab",(_,args,opts)=>{
    assert.match(execFileSync("/bin/sh",["-c",args.at(-1)],{...options,input:opts.input}),/changed: 6/);
  });
  const view=fs.readFileSync(path.join(__dirname,"../mods/session-history/main.js"),"utf8");
  const script=view.split('const remoteScan = String.raw`')[1].split('`')[0];
  assert.equal(execFileSync("/bin/sh",["-c",script,"history","console.log(process.argv[1])","/repo"],options),"/repo\n");
});

test("an empty interactive pane requires a choice from its exact directory",async()=>{
  const {restoreCLI} = require("../recovery.cjs");
  const {PassThrough} = require("node:stream");
  const shell = {HOME:tmp,HC_TERMINAL_ID:"tempty"};
  const rows = [
    {agent:"codex",id:first,cwd:process.cwd()+"/other",title:"wrong project"},
    {agent:"codex",id:first,cwd:process.cwd(),title:"first\x1b[2J"},
    {agent:"codex",id:second,cwd:process.cwd(),title:"second"},
  ];
  const calls = [];
  const launch = (...args)=>{calls.push(args);return {status:0};};
  const choose = async (answer,option,tty=true)=>{
    const input=new PassThrough(), output=new PassThrough();
    input.isTTY=output.isTTY=tty;
    const result=restoreCLI(shell,option,input,output,()=>({rows}),launch);
    input.end(answer+"\n");
    await result;
    return output.read()?.toString();
  };
  await assert.rejects(choose("2","--show"),/No saved/);
  await assert.rejects(choose("2",undefined,false),/No saved/);
  for (const answer of ["","0","3","-1","1x"]) await choose(answer);
  assert.deepEqual(calls,[]);
  const menu=await choose("2");
  assert.doesNotMatch(menu,/wrong project|\x1b/);
  assert.match(menu,/second/);
  assert.deepEqual(calls,[["codex",["--no-daemon","resume",second],{cwd:process.cwd(),stdio:"inherit"}]]);
  assert.throws(()=>restore(shell,"--show"),/No saved/);
});
