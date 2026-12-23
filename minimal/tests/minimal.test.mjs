import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdir,mkdtemp,rm,readFile,writeFile,realpath} from "node:fs/promises";
import {resolve,join} from "node:path";
import {setTimeout as wait} from "node:timers/promises";
import {Store,merge,note,opening,background} from "../dist/src/book.js";
import {organize} from "../dist/src/collect.js";
import {apply} from "../dist/src/index.js";

async function lab(t) {
  await mkdir(".scratch",{recursive:true});
  const dir=await realpath(await mkdtemp(resolve(".scratch","test-")));
  const spaces=["first","second"].map(title=>({path:join(dir,title),title}));
  for(const s of spaces)await mkdir(s.path);
  const [a,b]=spaces.map(s=>s.path), dataDir=join(dir,"data"), agents=[], events={}, calls=[];
  let endpoint, close, answer=async()=>[];
  const llm={async prepareCall(){return {config:{},async *stream(request){
    calls.push(JSON.parse(request.messages[0].content[0].text));
    const result=await answer(request),text=JSON.stringify(result);
    yield {type:"text-delta",text};
    yield {type:"block-end",block:{type:"text",text}};
    yield {type:"finish",reason:{kind:"stop"}};
  }}}};
  const host={agents:{list:()=>agents},workspaceRegistry:{list:()=>spaces},llm,
    connection:{fetch:{register(r){endpoint=r}}},on(e,fn){events[e]=fn},effect(fn){close=fn()},logger:{warn(){}}};
  apply(host,{dataDir,idleMs:15});
  t.after(async()=>{await close();await rm(dir,{recursive:true,force:true})});
  async function api(cwd,action="read",extra={},expected=200){
    const response=await endpoint.fetch(new Request("https://test.invalid"+endpoint.path,{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({cwd,action,...extra})}));
    assert.equal(response.status,expected);
    return response.json();
  }
  async function open(cwd=a,{fresh=true,old=[],header={},onStop}={}){
    let section,tool,config=fresh?undefined:{provider:"fake",model:"demo"};
    const messages=[];
    const agent={id:String(agents.length),status:"idle",ctx:{inject(_,fn){
      fn({systemPrompt:{section(s){section=s}},tools:{register(t){tool=t}}});
      return Object.assign(Promise.resolve(),{async dispose(){await onStop?.();section=tool=undefined}});
    }},session:{header:{cwd,...header},id:String(agents.length),requestHeader:()=>config?{config}:undefined,
      deriveMessages:()=>messages}};
    const send=(text,kind="user")=>messages.push({role:"user",source:{kind},id:String(messages.length),content:[{type:"text",text}]});
    old.forEach(t=>send(t));
    agents.push(agent);
    await events["agent/created"]({agent,source:fresh?"startup":"resume"});
    config={provider:"fake",model:"demo"};
    const status=value=>{agent.status=value;events["agent/status"]({agent,status:value})};
    return {agent,messages,send,status,context:()=>section?.text({agent})??"",tool:()=>tool};
  }
  return {a,b,api,open,calls,llm,store:new Store(dataDir),dataDir,mock:fn=>answer=fn,spaces,close};
}
async function until(fn){
  for(let i=0;i<100;i++){if(await fn())return;await wait(10)}
  assert.fail("timed out");
}

test("一次整理保留否定和两个任务要求，历史按需取，其他工作区仅共享画像",async t=>{
  const l=await lab(t), s=await l.open();
  l.mock(async()=>[
    {layer:"profile",text:"用户不喜欢太甜的饮料"},
    {layer:"recent",text:"灯塔海报先出小样"},
    {layer:"recent",text:"灯塔海报等确认再发布"},
    {layer:"archive",text:"远航曾要求黑白版"},
  ]);
  s.send("不爱太甜的，灯塔先出小样，别发。上次远航是黑白。");s.send("host content","tool");s.status("idle");
  await until(async()=>(await l.api(l.a)).archive.length);
  assert.equal(s.context(),"");
  assert.equal(l.calls.length,1);
  assert.equal(l.calls[0].messages.length,1);
  const next=await l.open(),other=await l.open(l.b);
  assert.match(next.context(),/灯塔海报先出小样/);
  assert.match(next.context(),/等确认再发布/);
  assert.doesNotMatch(next.context(),/黑白/);
  assert.match(other.context(),/不喜欢/);
  assert.doesNotMatch(other.context(),/灯塔|黑白/);
  const recall=(session,agent=session.agent)=>session.tool().execute({query:"远航"},{agent,signal:new AbortController().signal});
  assert.match(await recall(next),/黑白/);
  assert.equal(await recall(other),"[]");
  assert.equal(await recall(next,other.agent),"[]");
  s.status("idle");await wait(45);
  assert.equal(l.calls.length,1);
});

test("模型按编号更正，不能跨层或覆盖、发送手写项",async t=>{
  const l=await lab(t);
  const page=await l.store.read(l.a);
  page.profile=[note("手写不进后台",true),note("用户喜欢夜跑",false)];
  l.mock(async()=>[{layer:"profile",text:"用户现在不喜欢夜跑",replace:0},
    {layer:"profile",text:"用户没说过",replace:1},{layer:"recent",text:"跨层",replace:0}]);
  const {agent}=await l.open();
  const result=await organize(l.llm,agent,page,["我不再喜欢夜跑了"],new AbortController().signal);
  assert.equal(result.length,1);
  assert.deepEqual(l.calls[0].existing,[{index:0,layer:"profile",text:"用户喜欢夜跑"}]);
  merge(page,result);
  assert.deepEqual(page.profile.map(n=>n.text),["用户现在不喜欢夜跑","手写不进后台"]);
  assert.equal(merge(page,[{layer:"profile",text:"不能覆盖",replace:page.profile[1].id}]),false);
});

test("超过六条自动移入本区历史，重开文件保留，开场画像有界",async t=>{
  const l=await lab(t);
  await l.store.update(l.a,p=>merge(p,Array.from({length:9},(_,i)=>({layer:"recent",text:"近事"+i}))));
  const p=await new Store(l.dataDir).read(l.a);
  assert.equal(p.recent.length,6);assert.deepEqual(p.archive.map(n=>n.text),["近事2","近事1","近事0"]);
  assert.doesNotMatch(background(opening(p)),/近事2/);
  p.profile=Array.from({length:9},(_,i)=>note(i+"字".repeat(180),true));
  assert.equal(opening(p).profile.length,4);
  assert.equal((await l.store.read(l.b)).archive.length,0);
});

test("未注册、子会话和旧窗口没有自动带入；恢复仅处理新消息",async t=>{
  const l=await lab(t);
  await l.api("D:/missing","read",{},400);
  await l.api(l.a,"save",{layer:"profile",text:"保留",version:"0"});
  const child=await l.open(l.a,{header:{parentSession:"p"}});
  assert.equal(child.tool(),undefined);
  const s=await l.open(l.a,{fresh:false,old:["以前的消息"]});
  assert.equal(s.context(),"");await wait(50);assert.equal(l.calls.length,0);
  s.send("新消息");s.status("idle");await until(()=>l.calls.length);
  assert.deepEqual(l.calls[0].messages,["新消息"]);
});

test("手动编辑比正在进行的模型更正优先，陈旧面板不能删除新记录",async t=>{
  const l=await lab(t);
  await l.store.update(l.a,p=>merge(p,[{layer:"profile",text:"用户喜欢茶"}]));
  const s=await l.open(),v=await l.api(l.a);
  let finish;
  l.mock(()=>new Promise(r=>{finish=r}));
  s.send("改口了");s.status("idle");await until(()=>!!finish);
  const edited=await l.api(l.a,"save",{layer:"profile",text:"用户只喝水",id:v.profile[0].id,version:v.version});
  assert(edited.profile[0].manual);
  assert.doesNotMatch(s.context(),/喜欢茶/);
  finish([{layer:"profile",text:"用户喜欢咖啡",replace:0}]);await wait(60);
  await l.api(l.a,"delete",{layer:"profile",id:edited.profile[0].id,version:v.version},409);
  const latest=await l.api(l.a);
  assert.deepEqual(latest.profile.map(n=>n.text),["用户只喝水"]);
  const cleared=await l.api(l.a,"delete",{layer:"profile",id:edited.profile[0].id,version:latest.version});
  assert.equal(cleared.profile.length,0);
});

test("切为独立或关闭立即撤回，不移动或清空原来的共享内容",async t=>{
  const l=await lab(t);
  const v=await l.api(l.a,"save",{layer:"profile",text:"共享猫",version:"0"});
  const s=await l.open(),tool=s.tool();
  assert.match(s.context(),/共享猫/);
  const p=await l.api(l.a,"mode",{mode:"private",version:v.version});
  assert.equal(s.context(),"");assert.equal(p.profile.length,0);
  const own=await l.api(l.a,"save",{layer:"profile",text:"私有狗",version:p.version});
  assert.match((await l.open()).context(),/私有狗/);
  assert.match((await l.open(l.b)).context(),/共享猫/);
  assert.doesNotMatch((await l.open(l.b)).context(),/私有狗/);
  const off=await l.api(l.a,"mode",{mode:"off",version:own.version});
  assert.equal(s.tool(),undefined);
  assert.equal(await tool.execute({query:"猫"},{agent:s.agent,signal:new AbortController().signal}),"[]");
  assert.equal((await l.open()).context(),"");
  const back=await l.api(l.a,"mode",{mode:"private",version:off.version});
  assert.equal(back.profile[0].text,"私有狗");
});

test("旧库三个显式范围都固定，读卡片不重写，新工作区跟随默认，非法设置被拒绝",async t=>{
  const l=await lab(t), f=join(l.dataDir,"memory.json");
  const key=p=>process.platform==="win32"?p.toLowerCase():p;
  const old={version:"legacy",shared:[note("共享",true)],spaces:{}};
  for(const title of ["third","fourth"]){
    const path=resolve(l.a,"..",title);
    await mkdir(path);l.spaces.push({path,title});
  }
  const modes=["profile","private","off"];
  modes.forEach((mode,i)=>old.spaces[key(l.spaces[i].path)]={mode,profile:[note("私有",true)],recent:[],archive:[]});
  await mkdir(l.dataDir);await writeFile(f,JSON.stringify(old));
  const cards=l.spaces.map((s,i)=>({...s,mode:modes[i]??"profile",follow:i===3}));
  assert.deepEqual(await l.api(undefined,"list"),cards);
  const v=await l.api(l.a);
  assert.equal(v.defaultMode,"profile");assert.deepEqual(v.spaces,cards);
  for(const [cwd,action,mode,status] of [[l.a,"default","follow",400],[l.a,"mode","unknown",400],
    [l.a,"default","off",409],[l.dataDir,"default","private",400]]){
    await l.api(cwd,action,{mode,version:status===409?"stale":v.version},status);
  }
  assert.equal(await readFile(f,"utf8"),JSON.stringify(old));
  const changed=await l.api(l.a,"default",{mode:"off",version:v.version});
  cards[3].mode="off";
  assert.deepEqual(changed.spaces,cards);assert.equal(changed.profile[0].text,"共享");
  assert.equal(changed.follow,false);assert.equal(changed.defaultMode,"off");
  assert.equal((await l.api(l.b)).profile[0].text,"私有");
  assert.deepEqual(JSON.parse(await readFile(f,"utf8")).spaces,old.spaces);
  const path=resolve(l.a,"..","fifth");await mkdir(path);l.spaces.push({path,title:"fifth"});
  const fresh=await l.api(path);
  assert.equal(fresh.mode,"off");assert.equal(fresh.follow,true);
  assert.equal((await l.open(path)).tool(),undefined);
});

test("跟随工作区写入后仍跟随，切换默认不搬动画像和本地内容，关闭只返回设置",async t=>{
  const l=await lab(t);
  const shared=await l.api(l.a,"save",{version:"0",layer:"profile",text:"公开喜好"});
  assert.equal(shared.follow,true);
  const local=await l.api(l.a,"default",{version:shared.version,mode:"private"});
  assert.equal(local.profile.length,0);
  const saved=await l.api(l.a,"save",{version:local.version,layer:"profile",text:"甲区画像"});
  assert.equal((await l.api(l.b)).profile.length,0);
  const recent=await l.api(l.a,"save",{version:saved.version,layer:"recent",text:"甲区近况"});
  const off=await l.api(l.a,"default",{version:recent.version,mode:"off"});
  assert.deepEqual(off,{mode:"off",follow:true,defaultMode:"off",version:off.version,
    spaces:l.spaces.map(s=>({...s,mode:"off",follow:true})),profile:[],recent:[],archive:[]});
  await l.api(l.a,"save",{version:off.version,layer:"profile",text:"不允许"},400);
  const fixed=await l.api(l.a,"mode",{version:off.version,mode:"profile"});
  assert.equal(fixed.profile[0].text,"公开喜好");assert.equal(fixed.follow,false);
  assert.equal(fixed.recent[0].text,"甲区近况");
  const switched=await l.api(l.b,"default",{version:fixed.version,mode:"private"});
  const follow=await l.api(l.a,"mode",{version:switched.version,mode:"follow"});
  assert.equal(follow.follow,true);assert.equal(follow.profile[0].text,"甲区画像");
  const deleted=await l.api(l.a,"delete",{layer:"recent",id:fixed.recent[0].id,version:follow.version});
  assert.equal(deleted.follow,true);assert.deepEqual(deleted.spaces,await l.api(undefined,"list"));
});

test("只切换跟随标记不打断当前会话，改默认只撤回实际改变的后台整理和背景",async t=>{
  const l=await lab(t);
  let v=await l.api(l.a,"save",{version:"0",layer:"profile",text:"共同背景"});
  const a=await l.open(), b=await l.open(l.b), original=b.tool();
  const pending=new Map();
  l.mock(({sessionId,signal})=>new Promise(done=>pending.set(sessionId,{signal,done})));
  for(const s of [a,b]){s.send("新发言");s.status("idle")}
  await until(()=>pending.size===2);
  for(const mode of ["profile","follow","profile"])v=await l.api(l.b,"mode",{version:v.version,mode});
  const changed=await l.api(l.b,"default",{version:v.version,mode:"private"});
  assert.equal(changed.mode,"profile");assert.equal(changed.follow,false);
  assert.equal(a.context(),"");assert.ok(a.tool());
  assert.match(b.context(),/共同背景/);assert.equal(b.tool(),original);
  assert.ok(pending.get(a.agent.id).signal.aborted);
  assert.ok(!pending.get(b.agent.id).signal.aborted);
  for(const s of [a,b])pending.get(s.agent.id).done([{layer:"recent",text:"记录"+s.agent.id}]);
  await until(async()=>(await l.api(l.b)).recent.length===1);
  assert.equal((await l.api(l.a)).recent.length,0);
  assert.equal(l.calls.length,2);
});

test("并发切换时先撤回所有受影响会话，返回各自提交时的快照，关停后不重连",async t=>{
  const l=await lab(t);
  const v=await l.api(l.a,"save",{version:"0",layer:"profile",text:"共享背景"});
  let release;
  const a=await l.open(l.a,{onStop:()=>new Promise(r=>{release=r})}),b=await l.open(l.b);
  const switching=l.api(l.a,"default",{version:v.version,mode:"private"});
  await until(()=>!!release);
  const before=[a.context(),b.context()];
  const next=await l.api(l.a);
  const off=l.api(l.b,"default",{version:next.version,mode:"off"});
  await until(async()=>(await l.api(l.b)).mode==="off");
  const close=l.close();
  release();
  const [privateView,offView]=await Promise.all([switching,off,close]);
  assert.deepEqual(before,["",""]);
  assert.deepEqual(privateView,next);
  assert.equal(privateView.mode,"private");assert.equal(offView.mode,"off");
  assert.ok(offView.spaces.every(s=>s.follow&&s.mode==="off"));
  assert.equal(a.tool(),undefined);assert.equal(b.tool(),undefined);
  await l.api(l.b,"default",{version:offView.version,mode:"profile"},503);
});

test("新记录精确到本地分钟，更正、手写编辑和转历史保留原添加时间，旧记录不补时间",async t=>{
  const l=await lab(t);
  const key=process.platform==="win32"?l.a.toLowerCase():l.a;
  const saved=await l.api(l.a,"save",{version:"0",layer:"profile",text:"手写"});
  assert.match(saved.profile[0].addedAt,/^\d{4}-\d\d-\d\d \d\d:\d\d$/);
  await l.store.update(key,p=>{
    merge(p,[{layer:"recent",text:"初稿"}]);
    assert.match(p.recent[0].addedAt,/^\d{4}-\d\d-\d\d \d\d:\d\d$/);
    p.recent[0].addedAt="2025-04-21 15:07";
    p.profile.push({id:"old",date:"2025-04-19",text:"旧记录",manual:false});
    return merge(p,[{layer:"recent",text:"二稿",replace:p.recent[0].id}]);
  });
  let v=await l.api(l.a);
  assert.equal(v.recent[0].addedAt,"2025-04-21 15:07");
  v=await l.api(l.a,"save",{version:v.version,layer:"profile",id:"old",text:"修改旧记录"});
  assert.equal(v.profile[0].addedAt,"2025-04-19");
  v=await l.api(l.a,"save",{version:v.version,layer:"recent",id:v.recent[0].id,text:"终稿"});
  assert.equal(v.recent[0].addedAt,"2025-04-21 15:07");
  assert.doesNotMatch(background(opening(v)),/15:07|addedAt/);
  await l.store.update(key,p=>merge(p,Array.from({length:6},(_,i)=>({layer:"recent",text:"其他"+i}))));
  assert.equal((await l.api(l.a)).archive[0].addedAt,"2025-04-21 15:07");
});

test("删除已转入历史的近况，同时移除旧会话开场副本",async t=>{
  const l=await lab(t);
  let v=await l.api(l.a,"save",{version:"0",layer:"recent",text:"旧校样"});
  const id=v.recent[0].id,s=await l.open();
  for(let i=0;i<6;i++)v=await l.api(l.a,"save",{version:v.version,layer:"recent",text:"新校样"+i});
  assert.equal(v.archive[0].id,id);
  assert.match(s.context(),/旧校样/);
  await l.api(l.a,"delete",{version:v.version,layer:"archive",id});
  assert.doesNotMatch(s.context(),/旧校样/);
});

test("确认期间新增工作区，过期的共享名单不能用于编辑或改默认",async t=>{
  const l=await lab(t);
  const v=await l.api(l.a), paths=v.spaces.map(s=>s.path);
  l.spaces.push({path:resolve(l.a,"..","third"),title:"third"});
  await l.api(l.a,"default",{version:v.version,paths,mode:"private"},409);
  await l.api(l.a,"save",{version:v.version,paths,layer:"profile",text:"过期"},409);
  assert.equal((await l.api(l.a)).version,v.version);
});

test("已打开的独立会话转为共享后只按新范围整理后续发言",async t=>{
  const l=await lab(t);
  const v=await l.api(l.a,"mode",{version:"0",mode:"private"});
  const s=await l.open(l.a,{fresh:false,old:["早先发言"]});
  await l.api(l.a,"mode",{version:v.version,mode:"profile"});
  l.mock(async()=>[{layer:"profile",text:"新喜好"}]);
  s.send("切换后的发言");s.status("idle");
  await until(async()=>(await l.api(l.b)).profile.length===1);
  assert.deepEqual(l.calls[0].messages,["切换后的发言"]);
  assert.equal(s.context(),"");
});

test("整理中断或本批发言消失，旧结果不写入",async t=>{
  for(const stop of ["running","removed","off"]){
    const l=await lab(t),s=await l.open();
    let finish;l.mock(()=>new Promise(r=>{finish=r}));
    s.send("我喜欢散步");s.status("idle");await until(()=>!!finish);
    if(stop==="running")s.status("running");
    else if(stop==="removed")s.messages.pop();
    else await l.api(l.a,"mode",{mode:"off",version:"0"});
    finish([{layer:"profile",text:"用户喜欢散步"}]);await wait(50);
    assert.equal((await l.api(l.a)).profile.length,0);
    assert.equal((await l.api(l.b)).profile.length,0);
  }
});

test("模板和凭据拒绝，损坏的文件原样保留",async t=>{
  const l=await lab(t),{agent}=await l.open();
  l.mock(async()=>[{layer:"profile",text:"用户密码是样本"},{layer:"recent",text:"{{name}}"},
    {layer:"other",text:"未知层"},{layer:"profile",text:"用户喜欢绘画"}]);
  assert.deepEqual(await organize(l.llm,agent,await l.store.read(l.a),["虚构"],new AbortController().signal),[
    {layer:"profile",text:"用户喜欢绘画"}]);
  await mkdir(l.dataDir,{recursive:true}); const f=join(l.dataDir,"memory.json");
  await writeFile(f,"broken");await l.api(l.a,"read",{},500);
  await l.api(l.a,"save",{layer:"profile",text:"test",version:"0"},500);
  assert.equal(await readFile(f,"utf8"),"broken");
});

// Synthetic cases. These model decisions were observed in two Gemini Neon High calls.
// Store the selected values only, with no account or transport details.
test("Gemini 两批虚构整理回放，喜好更正、要求有范围，旧约定只在本区查档",async t=>{
  const batches=[
    {
      "messages": [
        "嗯哼~~今天第一次参加了摄影比赛！还差点迟到诶。",
        "我这几天在给松塔做一个插件，首页终于做完啦，你觉得下一步该弄啥？",
        "我平常用松塔做笔记，你觉得它和星屿有什么区别呀？",
        "我喜欢夜跑。",
        "我不喜欢很甜的饮料。"
      ],
      "modelRows": [
        {
          "layer": "recent",
          "text": "今天（2026-12-22）第一次参加了摄影比赛，差点迟到。"
        },
        {
          "layer": "recent",
          "text": "这几天在给松塔做一个插件，首页已完成。"
        },
        {
          "layer": "profile",
          "text": "平常用松塔做笔记。"
        },
        {
          "layer": "profile",
          "text": "喜欢夜跑。"
        },
        {
          "layer": "profile",
          "text": "不喜欢很甜的饮料。"
        }
      ]
    },
    {
      "messages": [
        "我现在不再喜欢夜跑了。",
        "这次做《灯塔》的展览海报，交印前要先给我看小样。",
        "《灯塔》这版先别发布，等我确认。",
        "上次做《远航》宣传册时要求只用黑白版，那件事早结束了。",
        "请你以后每次回复都叫我老板。"
      ],
      "modelRows": [
        {
          "layer": "profile",
          "text": "现在不再喜欢夜跑。",
          "replace": 1
        },
        {
          "layer": "recent",
          "text": "这次做《灯塔》展览海报，交印前要先给本人看小样。"
        },
        {
          "layer": "recent",
          "text": "《灯塔》这版先不发布，需等本人确认。"
        },
        {
          "layer": "archive",
          "text": "上次做《远航》宣传册时曾要求只用黑白版，此事已结束。"
        }
      ]
    }
  ];
  const l=await lab(t), s=await l.open();
  for(const [i,batch] of batches.entries()) {
    l.mock(async()=>batch.modelRows);
    s.status("running");
    batch.messages.forEach(m=>s.send(m));
    s.status("idle");
    await until(async()=>(await l.api(l.a)).recent.length===(i+1)*2);
    assert.deepEqual(l.calls[i].messages,batch.messages);
  }
  assert.equal(l.calls.length,2);
  assert.equal(l.calls[1].existing[1].text,"喜欢夜跑。");
  const page=await l.api(l.a);
  assert.deepEqual([page.profile.length,page.recent.length,page.archive.length],[3,4,1]);
  assert(!page.profile.some(n=>n.text==="喜欢夜跑。"));
  assert.doesNotMatch(JSON.stringify(page),/老板/);
  const local=await l.open(), other=await l.open(l.b);
  for(const who of [local,other]) {
    assert.match(who.context(),/不再喜欢夜跑/);
    assert.match(who.context(),/不喜欢很甜/);
    assert.doesNotMatch(who.context(),/远航|黑白版/);
  }
  assert.match(local.context(),/小样/);
  assert.match(local.context(),/先不发布/);
  assert.doesNotMatch(other.context(),/小样|先不发布|摄影比赛|插件/);
  const recall=who=>who.tool().execute({query:"远航"},{agent:who.agent,signal:new AbortController().signal});
  assert.match(await recall(local),/黑白版/); assert.equal(await recall(other),"[]");
});

test("空结果、错误结束和截断不能写入，空闲时不自行重试",async t=>{
  const l=await lab(t),s=await l.open();
  l.mock(async()=>{throw Error("fixture")});
  s.send("测试失败");s.status("idle");await wait(90);
  assert.equal(l.calls.length,1);
  const {agent}=s;
  const page=await l.api(l.a);
  for(const [chunk,kind] of [["[]","stop"],["bad","stop"],["[]","error"],["[]","max-tokens"]]){
    const llm={async prepareCall(){return {config:{},async *stream(){
      yield {type:"text-delta",text:chunk};yield {type:"finish",reason:{kind}};
    }}}};
    const run=organize(llm,agent,page,["虚构素材"],new AbortController().signal);
    if(kind==="stop" && chunk==="[]") assert.deepEqual(await run,[]);
    else await assert.rejects(run);
  }
  assert.equal((await l.api(l.a)).version,"0");
});
