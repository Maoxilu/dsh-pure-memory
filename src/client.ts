// DSH loads this as a classic script. React and the keyed slot belong to the host.
interface PanelReact {
  createElement(type: string, props: Record<string, unknown> | null, ...children: unknown[]): unknown;
  useRef<T>(initial: T): { current: T };
  useEffect(run: () => void | (() => void), deps: unknown[]): void;
}
interface Window {
  __ModuleLoader__: { load(plugin: { id: string; factory(load: (id: string) => PanelReact): unknown }): void };
}
interface PanelContext {
  slots: {
    inject(name: string, fn: () => unknown): unknown;
    register(options: { name: string; key: string }, view: () => unknown): unknown;
  };
  locale: { getSnapshot(): { active: string } };
}
type PanelLayer = "profile" | "recent" | "archive";
type PanelBinding = { vault: string; mode: "rw" | "ro" } | null;
type PanelRoute = Record<PanelLayer, PanelBinding>;

type PresetChoice = "profile" | "private" | "shared" | "off";
type RowChoice = PresetChoice | "custom" | "follow";
interface SpaceRow {
  path:string; title:string; enabled:boolean; configured:boolean; route:PanelRoute;
  policy:RowChoice; health?:string;
}
interface Dashboard {
  spaces:SpaceRow[]; version:string; banks:{id:string;name:string}[]; preset:PresetChoice
}
interface PanelItem {key:string; text:string; date?:string; old?:boolean; auto:boolean}
interface PanelPage {page:number; pages:number; total:number; count:number; hasHistory:boolean; rows:PanelItem[]}
window.__ModuleLoader__.load({
  id: "dsh-pure-memory",
  factory(load) {
    const React = load("react");
    const h = React.createElement;
    const slot = "plugins.bundle.config";
    const fields: PanelLayer[] = ["profile", "recent", "archive"];
    const panelMarkup = `<div id="puremem-desk-stage" lang="zh-CN">
<style>
#puremem-desk-stage{container-type:inline-size;padding:14px 0}
#puremem{
 color-scheme:light dark;--paper:light-dark(#fff,#191b1f);--text:light-dark(#20262b,#eef1f5);--secondary:light-dark(#59666e,#a2adb8);--edge:light-dark(#e2e7e9,#33383f);--field:light-dark(#f1f4f5,#25292f);--pop:light-dark(#fff,#23272d);--teal:light-dark(#007365,#65deca);--highlight:light-dark(#e6f5f1,#1d3635);--action:light-dark(#00786c,#62d8c2);--onaction:light-dark(#fff,#102a27);--red:light-dark(#b63738,#ff9696);--space:21px;--row:42px;--curve:9px;
 font:14px/1.55 "Segoe UI","Microsoft YaHei","PingFang SC",sans-serif;max-width:700px;margin:auto;color:var(--text);background:var(--paper);border-radius:17px;border:1px solid var(--edge);box-shadow:0 7px 25px #00000009;position:relative
}
#puremem *{box-sizing:border-box;min-width:0}
#puremem [hidden]{display:none!important}
#puremem :is(button,select,input,textarea){font:inherit;color:inherit;border:0;background:none;margin:0;padding:0}
#puremem button,#puremem .line{display:flex;align-items:center;gap:7px}
#puremem button{justify-content:center;padding:5px 9px;min-height:32px;border-radius:var(--curve);font-size:13px;white-space:nowrap;transition:background .12s}
#puremem button:hover:not(:disabled){background:var(--field);color:var(--teal)}
#puremem button:disabled{opacity:.45}
#puremem .between{justify-content:space-between;flex-wrap:wrap}
#puremem svg{height:16px;width:16px;stroke-width:1.8;flex-shrink:0}
#puremem .quiet,#puremem small{color:var(--secondary);font-size:12px}
#puremem .accent{color:var(--teal)}
#puremem .top{padding:18px var(--space) 16px}
#puremem .title{font-size:18px;letter-spacing:.04em;font-weight:600;gap:10px}
#puremem .logo{width:34px;height:34px;display:grid;place-items:center;background:var(--highlight);color:var(--teal);border-radius:11px}
#puremem .logo svg{width:21px;height:21px}
#puremem .views{display:flex;background:var(--field);padding:3px;border-radius:11px;gap:2px}
#puremem .views button{min-height:29px;padding:4px 12px;color:var(--secondary)}
#puremem .views button[aria-pressed=true]{background:var(--paper);color:var(--teal);box-shadow:0 1px 4px #0001;font-weight:600}
#puremem .group{padding:0 var(--space) 14px}
#puremem .selectbox{display:inline-flex;position:relative;align-items:center}
#puremem .selectbox select{appearance:none;padding:6px 30px 6px 10px;border-radius:var(--curve);width:100%;text-overflow:ellipsis;font-size:13px;min-height:33px}
#puremem .selectbox svg{position:absolute;right:8px;pointer-events:none;width:14px}
#puremem select option{background:var(--paper);color:var(--text)}
#puremem .help{padding:0;min-height:20px;width:20px;color:var(--secondary)}
#puremem .help svg{height:14px;width:14px}
#puremem .caption{margin:16px 0 6px;padding:0 8px;color:var(--secondary);font-size:12px}
#puremem .ws{display:grid;gap:7px;grid-template-columns:minmax(0,1fr) auto;align-items:center;min-height:var(--row);padding:3px 6px;border-radius:var(--curve)}
#puremem .ws.focus{background:color-mix(in srgb,var(--highlight) 63%,var(--paper))}
#puremem .wsname{justify-content:start;font-size:14px;text-align:left;padding:4px 3px;gap:9px;white-space:normal;overflow-wrap:anywhere}
#puremem .wsname svg{color:var(--secondary)}
#puremem .focus .wsname,#puremem .focus .wsname svg{color:var(--teal)}
#puremem .ws .selectbox{width:137px}
#puremem .ws .selectbox select{text-align:right}
#puremem .ws .selectbox:hover{background:var(--field);border-radius:var(--curve)}
#puremem .ws .selectbox svg{color:var(--secondary)}
#puremem .matrix{grid-template-columns:minmax(105px,1.2fr) repeat(3,minmax(0,1fr))}
#puremem .caption.matrix{display:grid;gap:7px;text-align:center}
#puremem .caption.matrix span:first-child{text-align:left}
#puremem button.cell{background:var(--field);padding:4px 7px;gap:4px;width:100%}
#puremem .cell svg{width:13px;height:13px}
#puremem .cell span{overflow:hidden;text-overflow:ellipsis}
#puremem .cell.mark{background:var(--highlight);color:var(--teal);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--teal) 50%,transparent)}
#puremem .matrix .cell[aria-expanded=true]{box-shadow:inset 0 0 0 1.5px var(--teal)}
#puremem .cell em{display:none}
#puremem .footnote{padding:4px 8px;color:var(--secondary);font-size:12px;display:flex;gap:6px;align-items:center;flex-wrap:wrap}
#puremem .footnote:empty{display:none}
#puremem .footnote button{margin-left:auto;color:var(--teal);padding:2px;min-height:24px}
#puremem .decision{padding:12px;border-radius:var(--curve);background:var(--field);margin:5px 0}
#puremem .decision .quiet{margin-top:3px}
#puremem .lower{border-top:1px solid var(--edge);padding:17px var(--space) 14px}
#puremem .heading{font-size:16px;font-weight:600;overflow-wrap:anywhere}
#puremem .primary{background:var(--action);color:var(--onaction);padding:6px 13px;font-weight:500}
#puremem .primary:hover:not(:disabled){background:color-mix(in srgb,var(--action) 89%,var(--text));color:var(--onaction)}
#puremem .tools{margin:10px 0;gap:10px}
#puremem .tabs{display:flex;align-items:center;gap:16px}
#puremem .tabs button{padding:4px 0 6px;border-radius:0;border-bottom:2px solid transparent;color:var(--secondary)}
#puremem .tabs button[aria-pressed=true]{color:var(--teal);border-color:var(--teal);font-weight:600}
#puremem .search{background:var(--field);border-radius:var(--curve);padding:6px 10px;color:var(--secondary);flex:1 1 130px;max-width:215px}
#puremem .search input{width:100%;color:var(--text);font-size:13px}
#puremem .scope{background:var(--highlight);padding:8px 10px;border-radius:8px;font-size:12px;overflow-wrap:anywhere}
#puremem .scope svg{color:var(--teal);height:14px;width:14px}
#puremem .note{padding:11px 0;border-bottom:1px solid var(--edge);display:flex;align-items:center;gap:10px}
#puremem .note:last-child{border:0}
#puremem .copy{flex:1;overflow-wrap:anywhere;white-space:pre-wrap}
#puremem .copy small{display:block;margin-top:3px}
#puremem .note button{font-size:12px;color:var(--secondary);padding:3px 6px}
#puremem .danger,#puremem .note .danger{color:var(--red)}
#puremem .empty{padding:23px 0;color:var(--secondary);text-align:center}
#puremem .library{margin-top:12px}
#puremem .library .selectbox,#puremem .popup .selectbox{background:var(--field);border-radius:var(--curve)}
#puremem .popup{position:absolute;z-index:4;border:1px solid var(--edge);border-radius:13px;padding:15px;background:var(--pop);box-shadow:0 10px 26px #0002;width:min(314px,calc(100% - 20px))}
#puremem .popup .selectbox{width:65%}
#puremem .popup .formrow{margin-top:11px}
#puremem .popup .close{padding:3px;min-height:25px}
#puremem .field{resize:vertical;display:block;width:100%;border:1px solid var(--edge);background:var(--field);border-radius:var(--curve);padding:9px;margin:10px 0}
#puremem .end{justify-content:flex-end;margin-top:8px}
#puremem .edit{padding:11px 0}
#puremem .status{color:var(--teal);font-size:12px;overflow-wrap:anywhere}
@container(max-width:520px){
 #puremem{--space:12px}
 #puremem .views button{padding:4px 9px}
 #puremem .views svg{display:none}
 #puremem .matrix{grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;padding-bottom:8px}
 #puremem .matrix .wsname{grid-column:1/-1}
 #puremem .caption.matrix{display:block}
 #puremem .caption.matrix span:not(:first-child){display:none}
 #puremem .cell em{display:block;font-size:11px;font-style:normal;color:var(--secondary)}
 #puremem .matrix .cell{display:grid;grid-template-columns:1fr auto;gap:1px 2px;padding:5px}
 #puremem .matrix .cell em{grid-column:1/-1}
 #puremem .cell svg:first-of-type:not(:last-child){display:none}
 #puremem .titleline .heading{flex:1 1 145px}
 #puremem .tools{gap:9px}
 #puremem .tools .primary{margin-left:auto}
 #puremem .search{flex:1 1 120px;max-width:none}
 #puremem .tabs{gap:12px}
 #puremem .note{align-items:flex-start;flex-wrap:wrap;gap:3px}
 #puremem .note .copy{flex-basis:100%}
 #puremem .note .line{margin-left:auto}
 #puremem .ws .selectbox{width:120px}
}
@container(max-width:355px){
 #puremem .wsname{gap:5px}
 #puremem .ws .selectbox{width:109px}
 #puremem .ws .selectbox select{padding-left:0}
 #puremem .tabs{gap:9px}
 #puremem .tools .primary{padding:4px 8px}
 #puremem .tools .primary svg{display:none}
}
@media(pointer:coarse){#puremem button,#puremem .selectbox select{min-height:44px}#puremem .popup .close{min-width:44px;min-height:44px}}

#puremem .desk{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px}
#puremem .desk button{text-align:left;justify-content:flex-start;border:1px solid var(--edge);min-height:calc(var(--row) + 14px);padding:9px 11px;gap:10px;white-space:normal}
#puremem .desk button svg{width:18px;height:18px;color:var(--secondary)}
#puremem .desk button span{overflow-wrap:anywhere}
#puremem .desk button small{display:block;font-size:11px;margin-top:2px}
#puremem .desk button.focus{color:var(--teal);background:var(--highlight);border-color:color-mix(in srgb,var(--teal) 60%,var(--edge))}
#puremem .desk button.focus svg{color:var(--teal)}
#puremem .desk button.focus small{color:color-mix(in srgb,var(--teal) 55%,var(--secondary))}
#puremem .desk button em{display:block;font-size:14px;font-weight:500;font-style:normal}
#puremem .desk button.focus em{font-weight:600}
#puremem .desk button.off:not(.focus){color:var(--secondary);border-style:dashed}
#puremem .group{padding-bottom:0}
#puremem .lower{border:0;padding-top:21px;padding-bottom:12px}
#puremem .heading{font-size:16px;letter-spacing:.01em}
#puremem .tools{margin:9px 0 0;padding-bottom:8px}
#puremem .tools button.primary{gap:5px}
#puremem .tabs{gap:20px}
#puremem .tabs button{gap:6px;font-size:14px}
#puremem .tabs .quantity{font-size:12px;font-weight:400;font-variant-numeric:tabular-nums;color:var(--secondary)}
#puremem .tabs button[aria-pressed=true] .quantity{color:var(--teal)}
#puremem .scope{margin-bottom:3px;font-size:12px;align-items:flex-start}
#puremem .scope svg{margin-top:2px}
#puremem .note{padding:13px 0}
#puremem .note button{font-size:13px;padding-inline:7px}
#puremem .note button:hover:not(:disabled){background:var(--field)}
#puremem .note .danger{color:var(--red)}
#puremem .foot{background:color-mix(in srgb,var(--paper) 64%,var(--field));padding:14px var(--space) 16px;border-top:1px solid var(--edge);border-radius:0 0 17px 17px}
#puremem .sharetitle{font-size:13px;font-weight:600;display:flex;align-items:center;gap:7px}
#puremem .sharetitle svg{color:var(--secondary);width:15px}
#puremem .settingsrow{display:grid;grid-template-columns:1fr 1fr;gap:12px 24px;margin-top:10px}
#puremem .settingsrow>div{display:grid;gap:5px}
#puremem .settingsrow .selectbox{background:var(--paper);border:1px solid var(--edge);border-radius:var(--curve)}
#puremem .settingsrow .selectbox select{font-weight:500}
#puremem .settingsrow .selectbox svg{color:var(--secondary)}
#puremem .settingsrow .line{gap:3px}
#puremem .footnote:not(:empty){margin-top:10px;padding:2px 0}
#puremem .group .footnote button{margin-left:0}
#puremem .pages{display:flex;align-items:center;justify-content:flex-end;gap:12px;font-size:12px;color:var(--secondary);margin-top:4px}
#puremem .pages button{font-size:12px}
#puremem .foot .decision{margin:11px 0 0}
#puremem .scope[aria-live]{min-height:34px}
#puremem .decision button:not(.primary){background:var(--paper)}
#puremem .matrix.caption{margin-top:2px}
#puremem .note button:disabled{color:var(--secondary)}
@container(max-width:565px){
 #puremem .desk{grid-template-columns:repeat(2,minmax(0,1fr))}
 #puremem .desk button{min-height:47px;padding:7px 10px}
 #puremem .desk button span{flex:1;display:flex;align-items:center;justify-content:space-between;gap:3px;flex-wrap:wrap}
 #puremem .desk button small{margin-top:0}
 #puremem .settingsrow{gap:10px}
 #puremem .tabs{gap:12px}
 #puremem .tabs button{font-size:13px}
 #puremem .tools .primary{padding-inline:9px}
 #puremem .note{padding:9px 0}
 #puremem .lower{padding-top:16px}
}
@container(max-width:450px){
 #puremem .tabs .quantity{display:none}
 #puremem .desk button{padding:6px 9px;gap:8px}
 #puremem .desk button span{display:block}
 #puremem .desk button small{margin-top:1px}
 #puremem .desk button em{font-size:13px}
 #puremem .settingsrow{grid-template-columns:1fr}
 #puremem .settingsrow>div{grid-template-columns:1fr 1.25fr;align-items:center}
 #puremem .settingsrow .line{flex-wrap:wrap}
 #puremem .settingsrow .selectbox select{padding-left:7px}
 #puremem .tabs{gap:10px}
 #puremem .top{padding-top:12px}
}
@container(max-width:360px){
 #puremem .tabs{gap:8px}
 #puremem .tools .primary{padding-inline:7px}
 #puremem .tools .primary .full{display:none}
}
#puremem button,#puremem select{cursor:pointer}
#puremem button:disabled{cursor:default}
#puremem .navrow{padding:0 var(--space) 10px;gap:6px}
#puremem .navrow button,#puremem .pages button{padding:3px;min-width:30px;background:var(--field)}
#puremem .navrow .search{max-width:225px}
#puremem .desk button span{display:block;flex:1;max-width:100%}
#puremem .desk button em,#puremem .wsname span{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
#puremem .desk button{text-align:left}
#puremem .desk button small{display:block;white-space:nowrap}
#puremem .wsname{overflow:hidden}
#puremem .heading{max-width:100%}
#puremem .tabcount{color:var(--secondary);font-size:12px}
#puremem .search input{min-width:0}
#puremem .pages input{width:45px;border-radius:5px;background:var(--field);padding:4px;text-align:center}
#puremem .foot .quiet{overflow-wrap:anywhere}
#puremem .scope{flex-wrap:wrap}
#puremem .scope button,#puremem .extras button{min-height:24px;padding:1px 4px;font-size:12px;color:var(--teal)}
#puremem .extras{margin:6px 0 0}
#puremem .records{overflow-wrap:anywhere}
#puremem .info{margin:0 var(--space) 12px;color:var(--secondary);font-size:12px}
#puremem .info.warn{color:var(--red)}
#puremem .library .selectbox{max-width:165px}
#puremem .note .copy{font-size:14px}
#puremem .help{position:relative}
#puremem #puremem-tip{position:absolute;z-index:12;width:min(250px,85%);background:var(--text);color:var(--paper);padding:10px 13px;border-radius:9px;font-size:12px;pointer-events:none}
#puremem .tabcount{font-variant-numeric:tabular-nums}
#puremem .navrow .line{gap:5px}
#puremem .pagejump{display:flex;align-items:center;gap:6px}
#puremem .scope .who{flex:1 1 184px}
#puremem .scope .who span{white-space:normal}
#puremem .foot .formrow{flex-wrap:wrap}
#puremem .empty{overflow-wrap:anywhere}
#puremem .desk button:disabled,#puremem select:disabled{opacity:.55}
#puremem[aria-busy=true]{cursor:progress}
#puremem .summary{flex:1;overflow-wrap:anywhere}
#puremem .summary button{white-space:normal;padding:0;text-align:left;color:var(--text);min-height:22px;font-size:14px}
#puremem .summary button span{overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
#puremem .summary button[aria-expanded=true] span{display:block}
#puremem .summary small{margin-top:2px;display:block}
@container(max-width:520px){#puremem .summary{flex-basis:100%}#puremem .library .selectbox{max-width:140px}}
@container(max-width:390px){#puremem .navrow .search{flex:1 1 98px}#puremem .desk button{padding:6px 7px}#puremem .navrow button{min-width:24px}#puremem .navrow input{font-size:12px}}
</style>
<section id="puremem" aria-label="纯粹记忆">
 <div class="top line between"><div class="line title"><span class="logo"><i data-lucide="layers" aria-hidden="true"></i></span>纯粹记忆</div>
 <div class="views" role="group" aria-label="切换视图"><button data-view="0"><i data-lucide="list" aria-hidden="true"></i>简洁</button><button data-view="1"><i data-lucide="grid-2x2" aria-hidden="true"></i>高级</button></div></div>
 <div id="puremem-info" role="status"></div>
 <div class="navrow line between" id="puremem-nav">
   <label class="search line"><i data-lucide="search"></i><input id="puremem-find" type="search" placeholder="查找工作区" aria-label="查找工作区"></label>
   <div id="puremem-turn" class="line"></div>
 </div>
 <section class="group" aria-label="工作区共享设置" id="puremem-grid"></section>
 <section class="lower" aria-label="管理记忆" id="puremem-detail"></section>
 <section class="foot" id="puremem-settings" aria-label="共享方式"></section>
 <div class="popup" id="puremem-menu" role="group" aria-label="分层设置" hidden></div>
 <div id="puremem-tip" hidden role="tooltip"></div>
</section>
</div>`;
    async function request<T>(body: object): Promise<T> {
      const response = await fetch("api/pure-memory.settings", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "failed");
      return data as T;
    }
    function mount(root:HTMLElement) {
      root.innerHTML=panelMarkup;
      const app=root.querySelector<HTMLElement>("#puremem")!;
      const el=(id:string)=>app.querySelector<HTMLInputElement>("#puremem-"+id)!;
      const grid=el("grid"),detail=el("detail"),foot=el("settings"),menu=el("menu");
      const paths:Record<string,string>={
        folder:"M2 6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z",
        "folder-plus":"M2 6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2ZM12 10v7m-3.5-3.5h7",
        "grid-2x2":"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
        "sliders-horizontal":"M2 6h4m4 0h12M2 18h12m4 0h4M6 4h4v4H6zM14 16h4v4h-4z",
        "chevron-left":"M15 5l-7 7 7 7","chevron-right":"M9 5l7 7-7 7",x:"M5 5l14 14M5 19L19 5",
        "circle-help":"M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0M9 9a3 3 0 1 1 5 2l-2 2v1M12 17v1",
        list:"M3 6h1m4 0h13M3 12h1m4 0h13M3 18h1m4 0h13",
        film:"M3 4h18v16H3zM7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4",
        chat:"M4 4h16v13H9l-5 4zM8 9h8M8 13h5",
        lab:"M9 3h6m-5 0v7L4 20q0 1 1 1h14q1 0 1-1l-6-10V3M8 14h8",
        layers:"M2 7l10-5 10 5-10 5z M2 12l10 5 10-5M2 17l10 5 10-5",
        "lock-keyhole":"M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3M12 15v2",
        "chevron-down":"M6 9l6 6 6-6", "chevron-up":"M6 15l6-6 6 6",
        "arrow-left-right":"M3 7h18l-4-4M21 17H3l4 4", plus:"M12 4v16M4 12h16",
        search:"M17 17l5 5M18 10a8 8 0 1 0-16 0 8 8 0 0 0 16 0",
        "book-open":"M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6v14",
        "share-2":"M7 11l10-6M7 13l10 6M7 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M22 4a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M22 20a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0"
      };
      const icon=(n:string)=>'<svg viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="'+paths[n]+'"/></svg>';
      function icons(){
        app.querySelectorAll<HTMLElement>("[data-lucide]").forEach(i=>i.outerHTML=icon(i.dataset.lucide!));
        app.querySelectorAll<HTMLElement>("[data-tooltip]:not(.help)").forEach(i=>i.title=i.dataset.tooltip!);
      }

      const modes:Record<RowChoice,string>={profile:"仅共享画像",private:"完全独立",shared:"全部共享",off:"关闭记忆",follow:"跟随默认",custom:"自定义"};
      const layers:Record<PanelLayer,string>={profile:"长期画像",recent:"近期摘要",archive:"历史档案"};
      const policies:PresetChoice[]=["profile","private","shared","off"];
      const esc=(x:unknown)=>String(x).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
      const help=(t:string)=>'<button type="button" class="help" aria-label="'+esc(t)+'" data-tip="'+esc(t)+'">'+icon("circle-help")+'</button>';
      const select=(id:string,label:string,options:[string,string][],value:string)=>
        '<span class="selectbox"><select aria-label="'+esc(label)+'" data-select="'+id+'">'+options.map(([id,name])=>
          '<option value="'+esc(id)+'" '+(id===value?'selected ':'')+(id===":custom"?'hidden disabled':'')+'>'+esc(name)+'</option>'
        ).join("")+'</select>'+icon("chevron-down")+'</span>';
      const choiceList=(local=false):[string,string][]=>{
        const options:RowChoice[]=local?["follow",...policies,"custom"]:policies;
        return options.map(k=>[k==="custom"?":custom":k,modes[k]]);
      };
      const arrow=(dir:number,group:string,disabled:boolean)=>
        '<button data-'+group+'="'+dir+'" aria-label="'+(dir===1?'下一页':'上一页')+'" '+(disabled?'disabled':'')+'>'+icon(dir===1?"chevron-right":"chevron-left")+'</button>';
      const size=4;
      let data:Dashboard, index=0, layer:PanelLayer="profile", direct="", advanced=false;
      let page=0, spacePage=0, history=false, query="", showAll=false, feedback="";
      let popup=false, pending:RowChoice|null=null, undo:SpaceRow|PresetChoice|null=null;
      let edit:PanelItem|"new"|"bank"|null=null, removing:PanelItem|null=null;
      let disposed=false, busy=false, serial=0, debounce=0, records:PanelPage|null=null;
      const current=()=>data.spaces[index];
      const vault=()=>direct||(current()?.enabled?current()?.route[layer]?.vault:"")||"";
      const bankTitle=(id:string)=>data.banks.find(b=>b.id===id)?.name??"未连接";
      const banks=():[string,string][]=>data.banks.map(b=>[b.id,b.name]);
      const linked=()=>data.spaces.filter(r=>r.enabled&&r.route[layer]?.vault===vault());
      const locked=()=>!!(edit||removing||pending);
      const findSpaces=()=>data.spaces.map((r,i)=>({r,i})).filter(({r})=>
        (r.title+" "+r.path).toLowerCase().includes(el("find").value.trim().toLowerCase()));
      const pictogram=(s:string)=>/视频|剪辑|动画/.test(s)?"film":/QQ|聊天|群聊/i.test(s)?"chat":/研究|实验/.test(s)?"lab":/文档|笔记|随笔/.test(s)?"book-open":"folder";

      function header(){
        app.querySelectorAll<HTMLButtonElement>("[data-view]").forEach(n=>n.setAttribute("aria-pressed",String(advanced===(n.dataset.view==="1"))));
        const matches=findSpaces(), perPage=advanced?6:size, pages=Math.ceil(matches.length/perPage);
        spacePage=Math.max(0, Math.min(spacePage,pages-1));
        el("nav").hidden=data.spaces.length<=size;
        el("turn").innerHTML='<span class="quiet">'+matches.length+' 个工作区</span>'+
          (pages>1?arrow(-1,"workpage",spacePage===0)+'<span class="tabcount">'+(spacePage+1)+' / '+pages+'</span>'+arrow(1,"workpage",spacePage===pages-1):"");
        const visible=matches.slice(spacePage*perPage,(spacePage+1)*perPage);
        if(!visible.length){
          grid.innerHTML='<div class="empty">'+(data.spaces.length?"没有匹配的工作区":"还没有注册工作区，可在高级视图管理记忆库。")+'</div>';
          return;
        }
        const rows=visible.map(({r,i})=>{
          const active=i===index&&!direct;
          const access=r.policy==="follow"?data.preset:r.policy;
          const title=esc(r.title),name=esc(r.title+" · "+r.path);
          const iconName=pictogram(r.title);
          const issue=r.health&&!["ready","ok"].includes(r.health)?" · 请检查":"";
          const label=(!r.configured?"目录不可用":r.enabled?modes[access]:"已关闭")+issue;
          if(!advanced)return '<button data-work="'+i+'" title="'+name+'" aria-pressed="'+active+'" class="'+(active?"focus ":"")+(!r.enabled?"off":"")+'">'+icon(iconName)+'<span><em>'+title+'</em><small>'+label+'</small></span></button>';
          const cells=fields.map(f=>{
            const b=r.enabled?r.route[f]:null,mark=b&&f===layer&&b.vault===vault();
            const caption=b?bankTitle(b.vault):"已关闭";
            const tip=esc(r.title+" · "+layers[f]+" · "+caption+(b?(b.mode==="ro"?" · 只读":" · 自动记录"):""));
            return '<button class="cell '+(mark?"mark":"")+'" data-cell="'+i+'-'+f+'" title="'+tip+'" aria-label="'+tip+'" aria-expanded="'+(popup&&active&&layer===f)+'" '+(!r.configured?"disabled":"")+'><em>'+layers[f]+'</em>'+(b?.mode==="ro"?icon("lock-keyhole"):"")+'<span>'+esc(caption)+'</span>'+icon("chevron-down")+'</button>';
          }).join("");
          return '<div class="ws matrix '+(active?"focus":"")+'"><button class="wsname" title="'+name+'" data-work="'+i+'">'+icon(iconName)+'<span>'+title+'</span></button>'+cells+'</div>';
        }).join("");
        grid.innerHTML=advanced?'<div class="caption matrix"><span>工作区</span><span>长期画像</span><span>近期摘要</span><span>历史档案</span></div>'+rows+
          '<div class="footnote">'+icon("lock-keyhole")+'只读 · 仍可手动编辑'+help("同色单元格连到同一层记忆。未上锁的已启用层会自动记录。")+'</div>':'<div class="desk">'+rows+'</div>';
      }

      function settings(){
        const r=current(),followers=data.spaces.filter(row=>row.policy==="follow");
        const shared='<div><div class="quiet line">全局默认'+help("影响新工作区和所有跟随默认的工作区。仅共享画像时，各自保留近期摘要和历史档案。改设置不会移动旧记忆。")+'</div>'+
          select("default","全局默认共享方式",choiceList(),data.preset)+'</div>';
        const local=r&&!direct&&r.configured?'<div><div class="quiet line">'+esc(r.title)+help("单独设置只影响本工作区。选择跟随默认即可恢复联动。")+'</div>'+
          select("local","当前工作区共享方式",choiceList(true),r.policy==="custom"?":custom":r.policy)+'</div>':"";
        const confirm=pending&&r?'<div class="decision">替换「'+esc(r.title)+'」的自定义设置？<div class="quiet">三层配置都会改为「'+modes[pending]+'」，原有记忆保留。'+
          ((pending==="follow"?data.preset:pending)==="off"?"将停止读取和整理。":"将自动记录，使用会话模型额度。")+'</div><div class="line end"><button data-do="keep">保留自定义</button><button class="primary" data-do="replace">确认更改</button></div></div>':"";
        foot.innerHTML='<div class="line between"><div class="sharetitle">'+icon("sliders-horizontal")+'共享方式</div><span class="quiet" title="'+esc(followers.map(f=>f.title).join("、"))+'">'+followers.length+' 个工作区跟随默认</span></div>'+
          '<div class="settingsrow">'+shared+local+'</div>'+confirm+
          '<div class="footnote" aria-live="polite">'+(feedback?'<span>'+esc(feedback)+'</span>':'<span>自动记录会调用当前会话模型，产生额外用量。</span>')+
          (undo?'<button data-do="undo">撤销设置</button>':"")+'</div>';
      }

      function showMenu(){
        const row=current();
        menu.hidden=!popup||!row;
        if(menu.hidden||!row)return;
        const cell=grid.querySelector<HTMLElement>('[data-cell="'+index+'-'+layer+'"]');
        if(!cell){closeMenu();return}
        const b=row.enabled?row.route[layer]:null;
        const options=banks();
        if(!b)options.unshift(["","选择记忆库"]);
        menu.innerHTML='<div class="line between"><span class="heading">'+esc(row.title)+' · '+layers[layer]+'</span><button class="close" aria-label="收起" data-do="close">'+icon("x")+'</button></div>'+
          '<div class="line between formrow">记忆库'+select("bank","此层使用的库",options,b?.vault??"")+'</div>'+
          (b?'<div class="line between formrow"><span class="line">权限'+help("只读时不自动写入。关闭此层后不读不写。")+'</span>'+
          select("mode","此层权限",[["ro","只读"],["rw","自动记录"],["off","关闭此层"]],b.mode)+'</div>':'<div class="footnote">选库后先只读，可再开启自动记录。</div>');
        const pos=cell.getBoundingClientRect(),base=app.getBoundingClientRect();
        menu.style.top=(pos.bottom-base.top+4)+"px";
        menu.style.left=Math.min(base.width-menu.offsetWidth-11,Math.max(9,pos.left-base.left+(pos.width-menu.offsetWidth)/2))+"px";
      }
      function closeMenu(){
        popup=false;menu.hidden=true;
        grid.querySelectorAll("[aria-expanded=true]").forEach(n=>n.setAttribute("aria-expanded","false"));
      }

      function scope(){
        if(!vault())return "";
        const all=linked(),many=all.length>1;
        const names=all.filter(r=>direct||r!==current()).map(r=>r.title);
        const joined=(showAll?names:names.slice(0,2)).join("、");
        const text=many?(direct?"":"与")+joined+(!showAll&&names.length>2?"等 "+names.length+" 个工作区":"")+(direct?"共用":"共享")+"，修改会同步":
          all.length?"仅"+all[0]!.title+"使用":"暂无工作区使用，可手动管理";
        const access=!direct&&current()?.route[layer]?.mode==="ro"?" · 此处不自动记录":"";
        return '<div class="scope line" aria-live="polite">'+icon(many?"share-2":"folder")+'<span class="who">'+esc((advanced&&!direct?bankTitle(vault())+" · ":"")+text+access)+'</span>'+
          (names.length>2?'<button data-do="reach">'+(showAll?"收起":"查看全部")+'</button>':"")+'</div>';
      }
      function body(){
        const row=current();
        const heading=direct?"记忆库 · "+bankTitle(direct):row?row.title+"的记忆":"我的记忆";
        const search=vault()?'<label class="search line">'+icon("search")+'<input type="search" id="puremem-q" aria-label="搜索当前记忆层" placeholder="搜索'+layers[layer]+'" value="'+esc(query)+'"></label>':"";
        const library=advanced?'<div class="line between library"><div class="line">'+select("browse","查看记忆库",[["","按工作区查看"],...banks()],direct)+
          help("直接管理任意库，不改变工作区的共享方式。")+'</div><button class="accent" data-do="create">'+icon("folder-plus")+'新建库</button></div>':"";
        const tabs=fields.map(f=>'<button data-layer="'+f+'" aria-pressed="'+(f===layer)+'">'+layers[f]+
          (f===layer?'<span id="puremem-qty" class="quantity"></span>':"")+'</button>').join("");
        detail.innerHTML='<div class="line between titleline"><div class="heading">'+esc(heading)+'</div>'+search+'</div>'+library+
          '<div class="line between tools"><div class="tabs">'+tabs+'</div>'+
          (vault()?'<button class="primary" data-do="add" aria-label="添加记忆">'+icon("plus")+'<span>添加<span class="full">记忆</span></span></button>':"")+
          '</div><div id="puremem-scope">'+scope()+'</div><div id="puremem-list" class="records" aria-live="polite"></div>';
        list();
      }
      function list(){
        const node=el("list"),qty=el("qty"),isBank=edit==="bank",many=linked().length>1;
        qty.textContent=records?String(records.count):"";
        if(edit){
          const prompt=isBank?'新记忆库名称':esc(bankTitle(vault()))+' · '+layers[layer]+(layer==="archive"&&edit!=="new"?" · 保存为新版，旧版不再召回":"");
          node.innerHTML='<div class="edit"><label><small>'+prompt+'</small>'+
            (isBank?'<input id="puremem-draft" class="field" maxlength="24" placeholder="例如 旅行摄影">':
            '<textarea class="field" id="puremem-draft" rows="2" maxlength="300" placeholder="每条记忆写一行">'+esc(typeof edit==="string"?"":edit.text)+'</textarea>')+
            '</label><div class="line end"><button data-do="cancel">取消</button><button data-do="save" class="primary">'+(isBank?"创建":many?"保存到共享记忆":"保存")+'</button></div></div>';
        }else if(!vault()){
          node.innerHTML='<div class="empty">'+(!current()?"暂无工作区":!current()?.configured?"工作区目录不可用":current()?.enabled?"这一层已关闭，原记忆仍保留。":"此工作区已关闭记忆，原记忆仍保留。")+'</div>';
        }else if(!records){
          node.innerHTML='<div class="empty">暂时无法显示记忆</div>';
        }else{
          const result=records;
          const rows=result.rows.map((r,i)=>{
            const ask=removing?.key===r.key;
            const actions=ask?'<button data-do="cancel">取消</button><button class="danger" data-do="yes">确认删除</button>':
              (r.old?"":'<button data-edit="'+i+'">编辑</button>')+'<button class="danger" data-remove="'+i+'">删除</button>';
            const meta=[r.old?"历史版本":"",r.auto?"自动记录":r.date?"手动添加":"",r.date].filter(Boolean).join(" · ");
            const text=r.text.length>80?'<button data-expand aria-expanded="false" aria-label="展开或收起全文"><span>'+esc(r.text)+'</span>'+icon("chevron-down")+'</button>':esc(r.text);
            return '<div class="note"><div class="summary">'+text+(meta?'<small>'+esc(meta)+'</small>':"")+(ask?'<small class="danger">确定删除？'+(many?'所有共用工作区都会受影响。':'')+'</small>':"")+'</div><div class="line">'+actions+'</div></div>';
          }).join("");
          const pages=result.pages>1?'<div class="pagejump">'+arrow(-1,"page",!page)+
            '<input type="number" data-jump aria-label="跳到指定页" min="1" max="'+result.pages+'" value="'+(page+1)+'"> / '+result.pages+arrow(1,"page",page+1>=result.pages)+'</div>':"";
          node.innerHTML=(result.hasHistory?'<div class="extras"><button data-do="history">'+(history?"只看当前版本":"含历史版本")+'</button></div>':"")+
            (rows||'<div class="empty">'+(query?"没有匹配的记忆":"这里还没有记忆")+'</div>')+
            (pages||query?'<div class="pages"><span>'+result.total+' 条'+(query?"匹配":"记忆")+'</span>'+pages+'</div>':"");
        }
        app.querySelectorAll<HTMLInputElement>("button,input,select,textarea").forEach(n=>{
          if(n.dataset.paused!==undefined){n.disabled=false;delete n.dataset.paused}
          const safe=pending?n.closest(".decision"):node.contains(n)&&(edit||["cancel","yes"].includes(n.dataset.do??""));
          if(locked()&&!safe&&!n.disabled){n.disabled=true;n.dataset.paused=""}
        });
        icons();
      }
      function render(){
        header();settings();body();showMenu();
        if(pending)app.querySelector<HTMLButtonElement>('[data-do="keep"]')?.focus();
      }

      function reset(){
        clearTimeout(debounce);serial++;query="";history=false;page=0;showAll=false;
        edit=removing=null;pending=null;records=null;
      }
      function focus(i:number,f:PanelLayer){
        reset();index=i;layer=f;direct="";
      }
      function goToCurrent(){
        el("find").value="";
        spacePage=Math.floor(index/(advanced?6:size));
      }
      function message(text="",warn=false){
        const info=el("info");
        info.className=text?"info"+(warn?" warn":""):"";
        info.textContent=text;
        if(warn)info.insertAdjacentHTML("beforeend",' <button data-do="reload">刷新面板</button>');
      }
      async function sync(){
        const last=currentPath();
        data=await request<Dashboard>({action:"dashboard"});
        const active=data.spaces.findIndex(r=>r.path===last);
        index=active>=0?active:Math.max(0,data.spaces.findIndex(r=>r.enabled));
        if(direct&&!data.banks.some(b=>b.id===direct))direct="";
      }
      function currentPath(){return data?.spaces[index]?.path}
      const context=()=>({version:data.version,layer,vault:vault()});
      async function readPage(onlyList=false){
        clearTimeout(debounce);
        const id=++serial;
        const result=vault()?await request<PanelPage>({action:"page",...context(),page,query,history}).catch(err=>{if(id===serial)throw err;return null}):null;
        if(id!==serial||disposed)return;
        records=result;page=result?.page??0;
        if(onlyList)list();else render();
      }
      const errors:Record<string,string>={
        full:"空间不足。画像最多 800 字，近期最多 3 条、共 500 字，含格式。",
        name:"库名已存在或格式不正确。",filtered:"请写单行文字，不超过 300 字，避免模板标记。",
        duplicate:"这一层已有相同内容。",changed:"记忆或设置已变动，请刷新后查看。",
        failed:"操作未完成，请检查工作区目录和记忆文件。"
      };
      function failed(error:unknown){
        const code=error instanceof Error?error.message:"failed";
        message(errors[code]??errors.failed!,true);
        if(!locked()&&data){records=null;render()}
        el("info").scrollIntoView({block:"nearest"});
      }
      async function run(task:()=>Promise<void>){
        if(busy||disposed)return;
        busy=true;message();app.setAttribute("aria-busy","true");
        try{await task()}catch(e){if(!disposed)failed(e)}
        finally{busy=false;app.removeAttribute("aria-busy")}
      }
      async function changePolicy(policy:RowChoice,route?:PanelRoute,restore?:SpaceRow){
        const row=restore??current()!;
        const old=current()!,keepMenu=popup;
        await request({action:"configure",version:data.version,cwd:row.path,policy,enabled:restore?restore.enabled:policy!=="off",route});
        undo=restore?null:old;
        reset();
        await sync();
        const i=data.spaces.findIndex(r=>r.path===row.path);
        if(i>=0){index=i;direct=""}
        if(restore)goToCurrent();
        popup=keepMenu&&!!current()?.configured;
        const same=old.route[layer]?.vault===current()?.route[layer]?.vault&&old.enabled===current()?.enabled;
        const switched=policy==="custom"&&old.route[layer]?.vault!==current()?.route[layer]?.vault&&current()?.route[layer]?.mode==="ro";
        feedback=restore?"已撤销设置。":row.title+"已更新，"+(switched?"新连接先只读，可选择自动记录。":
          same&&policy!=="custom"?layers[layer]+"仍使用原记忆。":"原有内容未移动。");
        await readPage();
      }
      async function changeDefault(p:PresetChoice,back=false){
        await request({action:"setup",version:data.version,preset:p});
        undo=back?null:data.preset;reset();await sync();
        const count=data.spaces.filter(r=>r.policy==="follow").length;
        feedback=back?"已撤销设置。":"已更新默认方式和 "+count+" 个跟随工作区，原有记忆保留。";
        await readPage();
      }

      async function choose(input:HTMLSelectElement){
        const kind=input.dataset.select,v=input.value;
        if(kind==="default")return changeDefault(v as PresetChoice);
        if(kind==="local"){
          if(current()!.policy==="custom"){pending=v as RowChoice;render();return}
          return changePolicy(v as RowChoice);
        }
        if(kind==="browse"){
          reset();direct=v;return readPage();
        }
        if(!popup)return;
        const row=current()!,route:PanelRoute=row.enabled?structuredClone(row.route):{profile:null,recent:null,archive:null};
        const old=route[layer];
        if(kind==="bank"&&v)route[layer]={vault:v,mode:"ro"};
        else if(kind==="mode"&&old)route[layer]=v==="off"?null:{vault:old.vault,mode:v as "rw"|"ro"};
        else return;
        await changePolicy("custom",route);
      }
      async function click(btn:HTMLButtonElement){
        const d=btn.dataset,cmd=d.do;
        if(cmd==="reload"){
          const text=edit?el("draft").value:"",previous=edit?{vault:vault(),path:currentPath(),edit}:null;
          undo=null;feedback="";closeMenu();reset();await sync();goToCurrent();foot.hidden=false;detail.hidden=false;await readPage();
          if(previous&&text){
            if(previous.edit==="bank"||(previous.path===currentPath()&&previous.vault===vault())){
              edit=previous.edit==="bank"?"bank":"new";list();el("draft").value=text;
              if(edit==="new")message("原记录可能已变动，保留为新增草稿。");
            }else{
              message("已切换记忆来源，原草稿仅供复制。");
              const draft=document.createElement("textarea");
              draft.readOnly=true;draft.value=text;draft.className="field";el("info").appendChild(draft);
            }
          }
          return;
        }
        if(cmd==="keep"){pending=null;render();return}
        if(cmd==="replace"&&pending)return changePolicy(pending);
        if(cmd==="close"){closeMenu();return}
        if(d.view!==undefined){
          if(advanced===(d.view==="1"))return;
          advanced=!advanced;closeMenu();goToCurrent();
          if(!advanced&&direct){
            const open=(r:SpaceRow)=>r.enabled&&r.route[layer]?.vault===direct;
            const owner=data.spaces.findIndex(open);
            if(owner>=0&&(!current()||!open(current()!)))index=owner;
            direct="";reset();goToCurrent();return readPage();
          }
          render();return;
        }
        if(d.workpage){spacePage+=Number(d.workpage);header();icons();return}
        if(d.work!==undefined){focus(+d.work,layer);if(!undo)feedback="";return readPage()}
        if(d.cell){
          const [id,f]=d.cell.split("-");
          const again=popup&&index===Number(id)&&layer===f;
          focus(Number(id),f as PanelLayer);popup=!again;return readPage();
        }
        if(d.layer){reset();layer=d.layer as PanelLayer;return readPage()}
        if(cmd==="undo"&&undo)return typeof undo==="string"?changeDefault(undo,true):changePolicy(undo.policy,undo.route,undo);
        if(cmd==="reach"){showAll=!showAll;el("scope").innerHTML=scope();return}
        if(cmd==="history"){history=!history;page=0;return readPage(true)}
        if(d.page){page+=Number(d.page);return readPage(true)}
        if(d.expand!==undefined){btn.setAttribute("aria-expanded",String(btn.getAttribute("aria-expanded")!=="true"));return}
        if(cmd==="create"||cmd==="add"||d.edit!==undefined){
          clearTimeout(debounce);serial++;
          edit=cmd==="create"?"bank":cmd==="add"?"new":records!.rows[Number(d.edit)]!;
          list();el("draft").focus();return;
        }
        if(d.remove!==undefined){
          clearTimeout(debounce);serial++;removing=records!.rows[Number(d.remove)]!;list();return;
        }
        if(cmd==="cancel"){edit=removing=null;return readPage(true)}
        if(cmd==="yes"&&removing){
          await request({...context(),action:"remove",key:removing.key});
          removing=null;undo=null;feedback="已删除所选版本。";return readPage();
        }
        if(cmd==="save"&&edit){
          const text=el("draft").value.trim();
          if(!text){el("draft").focus();return}
          if(edit==="bank"){
            const result=await request<{id:string}>({action:"create",name:text,version:data.version});
            direct=result.id;reset();await sync();feedback="新库已创建，尚未接入工作区。";
          }else{
            await request({...context(),action:"write",key:edit==="new"?undefined:edit.key,text});
            reset();feedback=layer==="archive"?"已保存，可按需查档。":"已保存，新会话将使用更新后的背景。";
          }
          undo=null;await readPage();return;
        }
      }
      function tooltip(target:Element|null){
        const tip=el("tip"),btn=target?.closest<HTMLElement>("[data-tip]");
        tip.hidden=!btn;
        if(!btn)return;
        tip.textContent=btn.dataset.tip!;
        const r=btn.getBoundingClientRect(),frame=app.getBoundingClientRect();
        tip.style.left=Math.max(8,Math.min(r.left-frame.left-32,frame.width-tip.offsetWidth-8))+"px";
        tip.style.top=(r.bottom-frame.top+tip.offsetHeight+8>frame.height?r.top-frame.top-tip.offsetHeight-5:r.bottom-frame.top+4)+"px";
      }
      app.onmouseover=e=>tooltip(e.target as Element);
      app.onmouseleave=()=>tooltip(null);
      app.addEventListener("focusin",e=>tooltip(e.target as Element));
      app.addEventListener("focusout",()=>tooltip(null));
      const outside=(e:Event)=>{
        const target=e.target as Element;
        if(popup&&!menu.contains(target)&&!target.closest("[data-cell]"))closeMenu();
      };
      document.addEventListener("pointerdown",outside);
      app.onclick=e=>{
        const button=(e.target as Element).closest("button");
        if(!button||button.disabled)return;
        e.preventDefault();
        if(button.dataset.tip){tooltip(button);return}
        if(popup&&!button.dataset.cell&&!menu.contains(button))closeMenu();
        tooltip(null);void run(()=>click(button));
      };
      app.onchange=e=>{
        const input=e.target as HTMLSelectElement;
        if(input.hasAttribute("data-jump")){
          page=Math.max(0,Math.min(records!.pages-1,Math.floor(Number(input.value))-1));void run(()=>readPage(true));
        }else if(input.dataset.select){
          if(!menu.contains(input))closeMenu();
          void run(()=>choose(input));
        }
      };
      app.onkeydown=e=>{
        if(e.key==="Escape"){
          tooltip(null);closeMenu();
          if(locked()&&!busy){pending=null;edit=removing=null;render()}
        }
        if(e.key==="Enter"){
          const n=e.target as HTMLInputElement;
          if(n.hasAttribute("data-jump")){e.preventDefault();n.blur()}
          if(n.id==="puremem-draft"&&edit==="bank"){e.preventDefault();app.querySelector<HTMLButtonElement>('[data-do="save"]')?.click()}
        }
      };
      app.oninput=e=>{
        const input=e.target as HTMLInputElement;
        if(input.id==="puremem-find"&&data){closeMenu();spacePage=0;header();icons()}
        if(input.id==="puremem-q"){
          query=input.value;page=0;serial++;clearTimeout(debounce);
          debounce=window.setTimeout(()=>{if(!locked())void readPage(true).catch(failed)},120);
        }
      };
      el("nav").hidden=true;foot.hidden=true;detail.hidden=true;
      icons();
      void run(async()=>{
        await sync();goToCurrent();foot.hidden=false;detail.hidden=false;
        await readPage();
      });
      return ()=>{
        disposed=true;clearTimeout(debounce);document.removeEventListener("pointerdown",outside);root.replaceChildren();
      };
    }
    return {
      inject:["slots","locale"],
      apply(ctx:PanelContext){
        function SettingsPanel(){
          const ref=React.useRef<HTMLElement|null>(null);
          React.useEffect(()=>{if(ref.current)return mount(ref.current)},[]);
          return h("div",{ref});
        }
        ctx.slots.inject(slot,()=>ctx.slots.register({name:slot,key:"dsh-pure-memory"},SettingsPanel));
      },
    };
  },
});
