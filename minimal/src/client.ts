// DSH loads the settings panel as a classic script with its own React runtime.
interface MiniReact {
  createElement(tag:string, props:object|null, ...children:unknown[]):unknown;
  useState<T>(initial:T):[T,(value:T)=>void];
  useRef<T>(initial:T):{current:T};
  useEffect(run:()=>void,deps:unknown[]):void;
}
interface Window {
  __ModuleLoader__:{load(module:{id:string;factory:(load:(name:string)=>MiniReact)=>unknown}):void};
}
interface MiniSlots {
  slots:{inject(name:string,init:()=>unknown):unknown;register(info:{name:string;key:string},render:()=>unknown):unknown};
}
type Tab = "profile"|"recent"|"archive";
type Entry = {id:string;text:string;date:string;addedAt?:string;manual:boolean};
type Mode = "profile"|"private"|"off";
type Space = {title:string;path:string;mode:Mode;follow:boolean};
type View = Record<Tab,Entry[]> & {version:string;mode:Mode;follow:boolean;defaultMode:Mode;spaces:Space[]};
type Draft = {id?:string;text:string;deleting?:boolean};

window.__ModuleLoader__.load({
  id:"dsh-pure-memory",
  factory(load) {
    const React = load("react"), h = React.createElement;
    const names = {profile:"长期画像",recent:"近期摘要",archive:"历史档案"};
    const fields = Object.keys(names) as Tab[];
    const modes:Record<string,string> = {profile:"仅共享画像",private:"完全独立",off:"关闭记忆"};
    // DSH centers the panel. Inline-size containment needs an explicit width in flex/grid slots.
    // Explicit width is essential inside the centered flex slot in DSH.
    const css = `
    .pm-mini{
      color-scheme:light dark;--paper:light-dark(#fff,#191b1f);--ink:light-dark(#20262b,#eef1f5);
      --muted:light-dark(#586371,#a2adb8);--edge:light-dark(#e2e7e9,#33383f);--field:light-dark(#f1f4f5,#25292f);
      --brand:light-dark(#007365,#65deca);--tint:light-dark(#e6f5f1,#1d3635);--fill:light-dark(#00786c,#62d8c2);
      --on:light-dark(#fff,#102a27);--red:light-dark(#b63738,#ff9696);
      box-sizing:border-box;width:100%;max-width:700px;min-width:0;container-type:inline-size;margin:14px auto;padding:20px;
      font:14px/1.55 "Segoe UI","Microsoft YaHei",sans-serif;color:var(--ink);background:var(--paper);
      border:1px solid var(--edge);border-radius:17px;overflow-wrap:anywhere
    }
    .pm-mini *{box-sizing:border-box;min-width:0}
    .pm-mini :is(button,input,select,textarea){font:inherit;color:inherit;line-height:1.45;border:0;border-radius:8px;background:transparent;margin:0;padding:0}
    .pm-mini svg{width:16px;height:16px;flex:none}
    .pm-mini button{cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:5px;white-space:nowrap;padding:5px 8px;min-height:30px}
    .pm-mini button:hover:not(:disabled){background:var(--field);color:var(--brand)}
    .pm-mini :disabled{opacity:.48;cursor:default}
    .pm-mini :focus-visible{outline:2px solid var(--brand);outline-offset:2px}
    .pm-mini :is(small,footer,.pm-pages){font-size:12px;color:var(--muted)}
    .pm-mini :where(.pm-line,.pm-pages,.pm-search,nav,.pm-actions){display:flex;align-items:center;gap:8px}
    .pm-mini .pm-line,.pm-mini nav{flex-wrap:wrap}
    .pm-mini .pm-fill{flex:1}
    .pm-mini .pm-logo{display:grid;place-items:center;width:34px;height:34px;background:var(--tint);border-radius:11px;color:var(--brand)}
    .pm-mini .pm-logo svg{width:21px;height:21px}
    .pm-mini .pm-title{font-weight:650;font-size:18px}
    .pm-mini .pm-soft{color:var(--muted);font-size:13px}
    .pm-mini .pm-search{background:var(--field);padding:6px 10px;border-radius:9px;color:var(--muted);flex:1 1 135px;max-width:220px}
    .pm-mini .pm-search input{color:var(--ink);width:100%;font-size:13px;outline:none}
    .pm-mini .pm-search:focus-within{outline:2px solid var(--brand)}
    .pm-mini input::placeholder,.pm-mini textarea::placeholder{color:var(--muted)}
    .pm-mini .pm-pages{gap:6px;font-variant-numeric:tabular-nums;justify-content:flex-end;flex-wrap:wrap;margin-left:auto}
    .pm-mini .pm-pages button{padding:4px;min-width:30px;background:var(--field)}
    .pm-mini .pm-pages input{width:44px;background:var(--field);padding:5px;text-align:center;border-radius:6px;appearance:textfield;border:1px solid color-mix(in srgb,var(--muted) 50%,transparent);color:var(--ink)}
    .pm-mini input[type=number]::-webkit-inner-spin-button{appearance:none}
    .pm-mini .pm-cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:10px 0 20px}
    .pm-mini .pm-card{gap:9px;justify-content:start;text-align:left;border:1px solid var(--edge);border-radius:10px;padding:10px;min-height:61px}
    .pm-mini .pm-card svg{color:var(--muted);width:17px;height:17px}
    .pm-mini .pm-card b,.pm-mini .pm-card small{display:block;overflow:hidden;text-overflow:ellipsis}
    .pm-mini .pm-card small{margin-top:3px}
    .pm-mini .pm-card[aria-pressed=true]{color:var(--brand);background:var(--tint);border-color:color-mix(in srgb,var(--brand) 65%,transparent)}
    .pm-mini .pm-card[aria-pressed=true] svg{color:inherit}
    .pm-mini .pm-card[aria-pressed=true] small{color:var(--ink)}
    .pm-mini .pm-heading{font-size:16px;flex:1 1 180px;scroll-margin-top:14px}
    .pm-mini nav{gap:16px;margin:9px 0 10px;border-bottom:1px solid var(--edge)}
    .pm-mini .pm-tab{padding:5px 0 8px;border-radius:0;color:var(--muted);border-bottom:2px solid transparent;margin-bottom:-1px}
    .pm-mini .pm-tab[aria-pressed=true]{color:var(--brand);border-color:currentColor;font-weight:600}
    .pm-mini .pm-tab span{font-weight:400;font-size:12px}
    .pm-mini .pm-primary{background:var(--fill);color:var(--on);padding:6px 12px;font-size:13px;font-weight:600}
    .pm-mini .pm-primary:hover:not(:disabled){background:var(--fill);color:var(--on);filter:brightness(1.08)}
    .pm-mini .pm-add{margin-left:auto;margin-bottom:4px}
    .pm-mini .pm-scope{background:var(--tint);padding:8px 10px;border-radius:8px;font-size:12px;margin:8px 0}
    .pm-mini .pm-scope :is(button,svg){color:var(--brand)}
    .pm-mini .pm-scope button{padding:0 2px;min-height:20px}
    .pm-mini .pm-strip{margin:14px 0}
    .pm-mini article{display:flex;gap:12px;align-items:center;padding:13px 0;border-bottom:1px solid var(--edge)}
    .pm-mini article small{display:block;margin-top:4px}
    .pm-mini .pm-actions{gap:4px;font-size:13px}
    .pm-mini .pm-danger{color:var(--red)}
    .pm-mini .pm-notice{padding:10px;border:1px solid var(--edge);border-radius:9px;margin:10px 0;scroll-margin:18px}
    .pm-mini textarea{display:block;width:100%;background:var(--field);padding:10px;resize:vertical;margin-bottom:10px}
    .pm-mini .pm-empty{padding:28px 0;color:var(--muted);text-align:center}
    .pm-mini .pm-settings{border-top:1px solid var(--edge);margin-top:18px;padding-top:14px;font-size:13px}
    .pm-mini .pm-options{display:grid;grid-template-columns:1fr 1fr;align-items:end;gap:15px;margin-top:10px}
    .pm-mini .pm-options label{color:var(--ink)}
    .pm-mini .pm-options .pm-workspace-name{color:var(--muted)}
    .pm-mini select{display:block;width:100%;border:1px solid var(--edge);padding:6px 9px;color:var(--ink);cursor:pointer;margin-top:5px;text-overflow:ellipsis}
    .pm-mini option{color:CanvasText;background:Canvas}
    .pm-mini footer{margin-top:12px}
    @container(max-width:550px){
      .pm-mini .pm-cards{grid-template-columns:repeat(2,minmax(0,1fr))}
      .pm-mini .pm-search{max-width:none}
      .pm-mini nav{gap:9px;font-size:13px}
      .pm-mini article{display:block}.pm-mini .pm-actions{margin-top:4px;justify-content:end;gap:14px}
    }
    @container(max-width:390px){
      .pm-mini .pm-options{grid-template-columns:1fr;gap:8px}
      .pm-mini .pm-card{padding:8px;gap:5px;font-size:13px}
      .pm-mini .pm-pages{gap:4px}
      .pm-mini .pm-pages button{min-width:26px}
      .pm-mini .pm-search{flex-basis:100%}
      .pm-mini nav{column-gap:12px;row-gap:5px}
      .pm-mini .pm-tab{gap:3px}
      .pm-mini .pm-add{padding:5px 8px}
    }
    `;
    const paths:Record<string,string>={
        folder:"M2 6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z",
        "sliders-horizontal":"M2 6h4m4 0h12M2 18h12m4 0h4M6 4h4v4H6zM14 16h4v4h-4z",
        "chevron-left":"M15 5l-7 7 7 7","chevron-right":"M9 5l7 7-7 7",x:"M5 5l14 14M5 19L19 5",
        layers:"M2 7l10-5 10 5-10 5z M2 12l10 5 10-5M2 17l10 5 10-5",
        "arrow-left-right":"M3 7h18l-4-4M21 17H3l4 4", plus:"M12 4v16M4 12h16",
        search:"M17 17l5 5M18 10a8 8 0 1 0-16 0 8 8 0 0 0 16 0",
        "book-open":"M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6v14",
        "share-2":"M7 11l10-6M7 13l10 6M7 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M22 4a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M22 20a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0"
      };
    paths.refresh="M20 10a8 8 0 1 0-1.5 7M20 4v6h-6";
    const icon=(name:string)=>h("svg",{viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:1.8,
      strokeLinecap:"round",strokeLinejoin:"round","aria-hidden":true},h("path",{d:paths[name]}));
    const title=(s:Space)=>s.title||s.path;
    const match=(s:string,q:string)=>s.toLowerCase().includes(q.trim().toLowerCase());
    const perPage=10, groupSize=4;
    async function api<T>(body:object): Promise<T> {
      const r = await fetch("api/pure-memory.settings",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
      if (!r.ok) throw Error(r.status===409 ? "内容已变更，请刷新后重试。" : "操作失败，请稍后重试。");
      return r.json() as Promise<T>;
    }
    function Panel(){
      const [spaces,setSpaces]=React.useState<Space[]>([]);
      const [cwd,setCwd]=React.useState("");
      const [view,setView]=React.useState<View|null>(null);
      const [tab,setTab]=React.useState<Tab>("profile");
      const [draft,setDraft]=React.useState<Draft|null>(null);
      const [pending,setPending]=React.useState("");
      const [filter,setFilter]=React.useState("");
      const [group,setGroup]=React.useState(1);
      const [query,setQuery]=React.useState("");
      const [page,setPage]=React.useState(1);
      const [expanded,setExpanded]=React.useState(false);
      const [busy,setBusy]=React.useState(true);
      const [error,setError]=React.useState("");
      const heading=React.useRef<HTMLElement|null>(null);
      const warning=React.useRef<HTMLElement|null>(null);
      const locked=busy||!!draft||!!pending;
      const active=spaces.find(s=>s.path===cwd);
      const display=(s:Space)=>spaces.some(other=>other.path!==s.path&&title(other)===title(s))
        ? title(s)+" · "+s.path : title(s);
      const enabled=view&&view.mode!=="off";
      const peers=spaces.filter(s=>s.path!==cwd&&s.mode==="profile");
      const followers=spaces.filter(s=>s.follow);
      const matches=spaces.filter(s=>match(title(s),filter)||match(s.path,filter));
      const groups=Math.max(1,Math.ceil(matches.length/groupSize)), currentGroup=Math.min(groups,group);
      const visible=matches.slice((currentGroup-1)*groupSize,currentGroup*groupSize);
      const rows=view?.[tab].filter(n=>match(n.text,query))??[];
      const pages=Math.max(1,Math.ceil(rows.length/perPage)), current=Math.min(page,pages);
      const shared=tab==="profile"&&view?.mode==="profile";
      const search=(q:string)=>{setQuery(q);setPage(1)};
      const reset=()=>{search("");setExpanded(false);setDraft(null);setPending("")};
      const top=()=>heading.current?.scrollIntoView({block:"start"});
      const jump=(n:number)=>{setPage(Math.max(1,Math.min(pages,n)));top()};
      async function run(task:()=>Promise<void>){
        setBusy(true);setError("");
        try{await task()}catch(e){setError(e instanceof Error?e.message:"操作失败")}finally{setBusy(false)}
      }
      const read=async(path:string)=>{
        const data=await api<View>({action:"read",cwd:path});
        setView(data);setSpaces(data.spaces);setCwd(path);reset();
      };
      const refresh=()=>run(async()=>{
        const list=await api<Space[]>({action:"list"});
        setSpaces(list);setView(null);setCwd("");reset();setFilter("");
        if(!list.length)return;
        const i=Math.max(0,list.findIndex(s=>s.path===cwd));
        setGroup(Math.floor(i/groupSize)+1);
        await read(list[i]!.path);
      });
      React.useEffect(()=>{void refresh()},[]);
      React.useEffect(()=>{if(error)warning.current?.scrollIntoView({block:"nearest"})},[error]);
      const change=(action:string,params:object)=>run(async()=>{
        const next=await api<View>({action,cwd,version:view?.version,paths:spaces.map(s=>s.path),layer:tab,...params});
        setView(next);setSpaces(next.spaces);setDraft(null);setPending("");
        if(action==="delete"){
          const left=next[tab].filter(n=>match(n.text,query)).length;
          setPage(Math.max(1,Math.min(current,Math.ceil(left/perPage))));
        }else reset();
      });
      const button=(label:unknown,click:()=>unknown,extra:object={})=>
        h("button",{type:"button",disabled:locked,onClick:click,...extra},label);
      const arrow=(dir:"left"|"right",label:string,disabled:boolean,click:()=>void)=>
        button(icon("chevron-"+dir),click,{"aria-label":label,title:label,disabled:locked||disabled});
      const input=(f:(s:string)=>void)=>(e:Event)=>f((e.target as HTMLInputElement).value);
      const field=(label:string,value:string,update:(s:string)=>void)=>h("label",{className:"pm-search"},
        icon("search"),h("input",{type:"search",placeholder:label,"aria-label":label,value,
          disabled:locked,onChange:input(update)}));
      const select=(label:string,value:string,options:Record<string,string>,update:(s:string)=>void)=>
        h("select",{value,"aria-label":label,disabled:locked,onChange:input(update)},
          ...Object.entries(options).map(([id,name])=>h("option",{key:id,value:id},name)));
      const numbers=(place:string)=>pages>1&&h("div",{className:"pm-pages",key:place+current+":"+pages},
        h("span",null,"共 "+rows.length+" 条"),
        arrow("left","上一页",current===1,()=>jump(current-1)),
        h("input",{type:"number","aria-label":"跳到指定页",title:"输入页码后按回车",min:1,max:pages,
          disabled:locked,defaultValue:current,onFocus:(e:FocusEvent)=>(e.target as HTMLInputElement).select(),
          onBlur:(e:FocusEvent)=>{(e.target as HTMLInputElement).value=String(current)},
          onKeyDown:(e:KeyboardEvent)=>{
            if(e.key!=="Enter")return;
            e.preventDefault();
            const el=e.target as HTMLInputElement,n=el.valueAsNumber;
            el.value=String(current);
            if(Number.isInteger(n))jump(n);
          }}),
        h("span",null,"/ "+pages+" 页"),
        arrow("right","下一页",current===pages,()=>jump(current+1)));
      const card=(s:Space)=>button(h("span",{className:"pm-line",style:{width:"100%",flexWrap:"nowrap"}},
        icon("folder"),h("span",null,h("b",null,display(s)),h("small",null,modes[s.mode]))),
        ()=>run(()=>read(s.path)),{key:s.path,className:"pm-card","aria-pressed":s.path===cwd,
          title:title(s)+" · "+s.path+(s.follow?" · 跟随默认":"")});
      const scope=shared?peers.length?
        "与另外 "+peers.length+" 个工作区共享，添加、修改和删除都会同步。"+
          (expanded||peers.length<=2?"（"+peers.map(display).join("、")+"）":""):
        "共享画像，目前只有本区使用。":tab==="archive"?"历史仅在本区查阅，新对话不会自动读取。":
        tab==="recent"?"本区保留最近 6 条，更早的移入历史。":"画像仅在本区使用。";
      return h("section",{className:"pm-mini","aria-label":"纯粹记忆",lang:"zh-CN"},
        h("style",null,css),
        h("div",{className:"pm-line"},h("span",{className:"pm-logo"},icon("layers")),
          h("strong",{className:"pm-fill pm-title"},"纯粹记忆"),
          button([h("span",{key:"i",style:{display:"flex"}},icon("refresh")),"刷新"],refresh,{className:"pm-soft"})),
        error&&h("div",{role:"alert",ref:warning,className:"pm-danger pm-notice"},error),
        h("div",{className:"pm-line pm-strip"},
          field("查找工作区",filter,q=>{
            setFilter(q);
            const index=q.trim()?0:Math.max(0,spaces.findIndex(s=>s.path===cwd));
            setGroup(Math.floor(index/groupSize)+1);
          }),
          h("div",{className:"pm-pages"},
            h("span",null,matches.length+" 个工作区"),
            groups>1&&arrow("left","上一组工作区",currentGroup===1,()=>setGroup(currentGroup-1)),
            groups>1&&h("span",null,currentGroup+" / "+groups),
            groups>1&&arrow("right","下一组工作区",currentGroup===groups,()=>setGroup(currentGroup+1)))),
        matches.length?h("div",{className:"pm-cards"},...visible.map(card)):
          h("div",{className:"pm-empty"},busy?"正在读取…":filter?"没有匹配的工作区":error?"":"还没有可用的工作区。"),
        visible.length>0&&active&&!visible.includes(active)&&h("div",{className:"pm-empty"},"选择上方工作区查看记忆。"),
        view&&active&&visible.includes(active)&&h("div",null,
          h("div",{className:"pm-line"},
            h("strong",{className:"pm-heading",ref:heading,title:cwd},display(active)+"的记忆"),
            enabled&&field("搜索"+names[tab],query,search)),
          enabled&&h("nav",{"aria-label":"记忆分类"},
            ...fields.map(k=>button([names[k],h("span",{key:"count"},view[k].length)],
              ()=>{setTab(k);reset()},{key:k,className:"pm-tab","aria-pressed":k===tab})),
            tab!=="archive"&&button("＋ 添加记忆",()=>setDraft({text:""}),{className:"pm-primary pm-add"})),
          !enabled?h("div",{className:"pm-empty"},"本工作区已关闭记忆，原有记录仍保留。"):
          h("div",null,
            h("div",{className:"pm-line pm-scope"},icon(shared?"share-2":"book-open"),
              h("span",{className:"pm-fill"},scope),
              shared&&peers.length>2&&button(expanded?"收起":"查看全部",()=>setExpanded(!expanded),{"aria-expanded":expanded,disabled:busy})),
            pages>1&&h("div",{className:"pm-line"},h("small",null,"输入页码，回车跳转"),numbers("top")),
            draft&&h("div",{className:"pm-notice"},
              draft.deleting?h("p",{className:"pm-danger"},"确认删除「"+draft.text+"」？"):
                h("textarea",{rows:3,value:draft.text,autoFocus:true,disabled:busy,"aria-label":"记忆内容",
                  placeholder:"写一条简短的记忆",onChange:input(text=>setDraft({...draft,text:text.replace(/[\r\n]+/g," ")}))}),
              h("div",{className:"pm-line"},
                h("small",{className:"pm-fill"},draft.deleting?"删除后无法恢复":"保存为手写 · "+[...draft.text].length+"/240"),
                button("取消",()=>{setDraft(null);setError("")},{disabled:busy,autoFocus:!!draft.deleting}),
                button(draft.deleting?"确认删除":"保存",()=>change(draft.deleting?"delete":"save",{id:draft.id,text:draft.text}),
                  {className:draft.deleting?"pm-danger":"pm-primary",
                    disabled:busy||!draft.text.trim()||(!draft.deleting&&[...draft.text].length>240)}))),
            ...rows.slice((current-1)*perPage,current*perPage).map(n=>h("article",{key:n.id},
              h("div",{className:"pm-fill"},h("div",null,n.text),h("small",null,(n.manual?"手动添加":"自动")+" · "+(n.addedAt??n.date))),
              h("div",{className:"pm-actions"},
                tab!=="archive"&&button("编辑",()=>{top();setDraft({id:n.id,text:n.text})}),
                button("删除",()=>{top();setDraft({id:n.id,text:n.text,deleting:true})},{className:"pm-danger"})))),
            !rows.length&&!draft&&h("div",{className:"pm-empty"},query?"没有匹配的记录":"这里还没有记忆。"),
            pages>1&&h("div",{className:"pm-strip"},numbers("bottom"))),
          h("div",{className:"pm-settings"},
            h("div",{className:"pm-line"},icon("sliders-horizontal"),h("strong",{className:"pm-fill"},"记忆范围"),
              h("small",null,followers.length+" 个工作区跟随默认")),
            h("div",{className:"pm-options"},
              h("label",null,"全局默认",select("全局默认",pending||view.defaultMode,modes,
                mode=>followers.length?setPending(mode):change("default",{mode}))),
              h("label",null,"当前工作区",h("span",{className:"pm-workspace-name"}," · "+display(active)),
                select("当前工作区",view.follow?"follow":view.mode,
                {follow:"跟随默认（"+modes[view.defaultMode]+"）",...modes},mode=>change("mode",{mode})))),
            pending&&h("div",{className:"pm-notice"},
              h("div",null,"新工作区及以下工作区将改为「"+modes[pending]+"」，已有记忆保留在原处。"),
              h("p",null,followers.map(display).join("、")),
              h("div",{className:"pm-line"},button("取消",()=>{setPending("");setError("")},{disabled:busy}),
                button("确认更改",()=>change("default",{mode:pending}),{disabled:busy,className:"pm-primary"}))),
            h("footer",null,"全局默认适用于新工作区和选择「跟随默认」的工作区。切换后原有记忆保留在原处。",
              h("div",null,"查档和后续记录立即按新设置执行，新开会话带入新背景。"),
              enabled&&h("div",null,"自动记录使用当前会话模型整理新增发言，可能产生额外用量。")))));
    }
    return {inject:["slots","locale"],apply(ctx:MiniSlots){
      const name="plugins.bundle.config";
      ctx.slots.inject(name,()=>ctx.slots.register({name,key:"dsh-pure-memory"},Panel));
    }};
  },
});
