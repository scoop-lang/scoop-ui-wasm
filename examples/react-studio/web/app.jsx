import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowLeftRight, ArrowRight, Check, Dice5, Download, Layers3, MoveHorizontal,
  MoveVertical, Palette, RotateCcw, SlidersHorizontal, Sun, Type, Undo2, Redo2
} from "lucide-react";
import { BoardingPass, Field, PassSettings, Range, ReactMark, printTicket } from "./boarding.jsx";
import "./app.css";
import "./boarding.css";

const palettes = [
  ["落日蓝", "#f9d59f","#f45435","#338cb3","#102d52"],
  ["松柏绿", "#f6dfaa","#ed9e3d","#579884","#133e40"],
  ["赤陶橙", "#ffdfa0","#eb6a37","#c14b30","#51293a"],
  ["暮光紫", "#ebc8da","#ff885b","#8e79bf","#342960"],
  ["黑白胶片", "#efede5","#adb1ae","#707b80","#222b32"],
];

function Mark() {
  return <svg className="mark" viewBox="0 0 36 36" aria-hidden="true">
    <rect width="36" height="36" rx="10" fill="#3655ed"/>
    <circle cx="24" cy="10.5" r="4.1" fill="white"/>
    <path d="M4 27 14 9l10 18H4Zm18-7 3-5 7 12h-6Z" fill="white"/>
  </svg>;
}

function Toolbar({model,send}) {
  const [done,setDone] = useState(false);
  useEffect(() => {
    if (!model.exported) return;
    setDone(true);
    const timer = setTimeout(() => setDone(false),1600);
    return () => clearTimeout(timer);
  },[model.exported]);
  const randomize = () => send({type:"patch",fields:{
    palette:Math.floor(Math.random()*palettes.length),
    x:20+Math.floor(Math.random()*61), y:19+Math.floor(Math.random()*20),
    radius:12+Math.floor(Math.random()*12), birds:Math.random() > .25
  }});
  return <header>
    <div className="brand"><Mark/>Poster Lab</div>
    <div className="tools"><Layers3 size={17}/>Scoop UI <span>×</span><ReactMark/>React</div>
    <div className="actions">
      <button className="square" title="撤销" aria-label="撤销" disabled={!model.undo} onClick={() => send({type:"undo"})}><Undo2/></button>
      <button className="square" title="重做" aria-label="重做" disabled={!model.redo} onClick={() => send({type:"redo"})}><Redo2/></button>
      <i/>
      <button className="outline" title="随机灵感" aria-label="随机灵感" onClick={randomize}><Dice5/><span>随机灵感</span></button>
      <button className="primary" title="导出 PNG" aria-label="导出 PNG" onClick={()=>send({type:"export"})}>
        {done ? <Check/> : <Download/>}<span>{done ? "已导出" : "导出 PNG"}</span>
      </button>
    </div>
  </header>;
}

function Inspector({model,send}) {
  const [tab,setTab] = useState("pass");
  const trace = tab==="trace";
  const settings = {model,send};
  const patch = fields => send({type:"patch",fields});
  const panel = useRef(null);
  const switchView = state => {
    panel.current.parentElement.scrollTop = 0;
    setTab(state);
  };
  return <div className="inspector" ref={panel}>
    <nav>
      <button aria-pressed={tab==="pass"} onClick={()=>switchView("pass")}><ReactMark/>票根</button>
      <button aria-pressed={tab==="design"} onClick={()=>switchView("design")}><SlidersHorizontal/>设计参数</button>
      <button aria-pressed={trace} onClick={()=>switchView("trace")}><ArrowLeftRight/>联动记录</button>
      <button className="reset" title={trace?"清空记录":"还原当前模板"} aria-label={trace?"清空":"重置"}
        onClick={()=>send({type:trace?"clear":"reset"})}><RotateCcw size={15}/></button>
    </nav>
    {trace ? <Trace/> : tab==="pass" ? <PassSettings {...settings}/> : <>
      <section>
        <h2><Type/>海报文字</h2>
        <Field {...settings} name="title" label="主标题" max={16}/>
        <Field {...settings} name="subtitle" label="副标题" max={36}/>
      </section>
      <section>
        <h2><Palette/>配色方案<small>{palettes[model.palette][0]}</small></h2>
        <div className="colors">
          {palettes.map(([label,...colors],index)=>
            <button key={label} aria-label={label} title={label} aria-pressed={model.palette===index}
              onClick={()=>patch({palette:index})}>
              <div>{colors.map(color=><b key={color} style={{background:color}}/>)}</div>
            </button>)}
        </div>
      </section>
      <section>
        <h2><Sun/>太阳</h2>
        <Range {...settings} name="radius" label="大小" icon={Sun} min={6} max={28}/>
        <Range {...settings} name="x" label="水平" icon={MoveHorizontal} min={12} max={88}/>
        <Range {...settings} name="y" label="垂直" icon={MoveVertical} min={12} max={47}/>
      </section>
      <section>
        <h2><Layers3/>画面图层</h2>
        {[["foreground",["帆船","木屋","棕榈树"][model.scene]],["birds","飞鸟"],["grain","纸张颗粒"]].map(([name,label])=>
          <button key={name} role="switch" aria-checked={model[name]} onClick={()=>patch({[name]:!model[name]})}>
            {label}<i/>
          </button>)}
      </section>
    </>}
  </div>;
}

// Keep the log separate from application state. All three roots can report events
// while the inspector is showing the form instead of the trace.
let entries = [], nextId = 0;
const listeners = new Set();
function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function publish(rows) {
  entries = rows;
  for (const listener of listeners) listener();
}

function record(out, source, fields) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const key = keys.every(k=>k==="x" || k==="y") ? "sun" :
    keys.every(k=>k==="left" || k==="top") ? "ticket" : keys.join();
  const now = Date.now();
  // A drag can produce successive positions or alternating input/echo pairs.
  const repeat = entries.slice(0,2).find(row =>
    row.source===source && row.out===out && row.key===key && now-row.now<500);
  const row = {id:++nextId, key, now, out, source,
    fields:{...repeat?.fields,...fields}, time:new Date(now).toTimeString().slice(0,8)};
  publish([row,...entries.filter(entry => entry!==repeat).slice(0,29)]);
}

function Trace() {
  const rows = useSyncExternalStore(subscribe, () => entries);
  return <section className="trace">
    <h2>实时联动</h2>
    <p>拖动票面上的飞机，松手后查看 React 发给 Scoop UI 的航程。也可以编辑姓名或点击爱心。</p>
    <p>这里保留最近 30 条消息，连续拖动时会合并同类记录。</p>
    {rows.length===0 && <p>等待下一次操作…</p>}
    <ol>{rows.map(entry=><li key={entry.id}>
      <div className={entry.out?"out":""}>{entry.out?"React":"Scoop UI"}<ArrowRight size={14}/>{entry.out?"Scoop UI":"React"}
      <small>{entry.source}</small><time>{entry.time}</time></div>
      <code>{JSON.stringify(entry.fields,null,2)}</code>
    </li>)}</ol>
  </section>;
}

// Each mount owns one root. The two trees exchange state only via Scoop.
function mount(Component) {
  return (host,initial,emit,signal) => {
    const root = createRoot(host);
    const inspect = Component === Inspector;
    const bar = Component === Toolbar;
    host.classList.add(inspect ? "panel-root" : bar ? "bar-root" : "boarding-root");
    let model = JSON.parse(initial);
    const source = inspect ? "属性面板" : bar ? "工具栏" : "票根";
    const render = () => root.render(<Component model={model} send={send}/>);
    let printing = false;
    const send = async message => {
      if (message.type === "export" && model.visible) {
        if (printing) return;
        printing = true;
        try {
          await printTicket(canvas,signal);
        } catch (error) {
          if (!signal.aborted) {
            console.error(error);
            alert("票根导出失败，请重试。");
          }
          return;
        } finally { printing=false; }
      }
      if (message.type === "clear") { publish([]); return; }
      if (message.type !== "finish") record(true,source,message.fields || message);
      emit(JSON.stringify(message));
    };
    if (inspect) record(false,source,model);
    else if (bar) document.addEventListener("keydown",e=>{
      if (e.isComposing || !(e.ctrlKey || e.metaKey) || e.altKey || e.target.closest?.("input:not([type=range]),textarea,[contenteditable]")) return;
      const key=e.key.toLowerCase();
      if (key!=="z" && key!=="y" && key!=="s") return;
      e.preventDefault();
      send({type:key==="s"?"export":key==="y"||e.shiftKey?"redo":"undo"});
    },{signal,capture:true});
    render();
    return {
      scrollElement:host,
      update(data) {
        const next = JSON.parse(data);
        const changes = Object.fromEntries(Object.entries(next).filter(([k,v])=>model[k]!==v));
        if (!bar || "exported" in changes) record(false,source,changes);
        model = next;
        render();
      },
      dispose() { root.unmount(); }
    };
  };
}

const canvas = document.querySelector("canvas");
const boot = document.querySelector("#boot");
canvas.scoopHtmlViews = { toolbar:mount(Toolbar), inspector:mount(Inspector), ticket:mount(BoardingPass) };
try {
  if (!canvas.captureElementImage || !canvas.updateElementGeometry) throw Error("请在支持 HTML in Canvas 的新版 Chrome 中打开。");
  const {default:run} = await import("./studio.web/app.mjs");
  const renderer = new URLSearchParams(location.search).get("renderer") || "auto";
  const app = await run({canvas,renderer,write(fd,bytes) { (fd===1?console.log:console.error)(new TextDecoder().decode(bytes)); }});
  if (!app?.close || app.renderer==="raster") {
    app?.close?.();
    throw Error("请开启 Chrome 图形加速，并使用 WebGL 2 或 WebGPU。");
  }
  window.app = app;
  window.addEventListener("pagehide",e=>{if (!e.persisted) app.close();});
  boot.hidden = true;
  const code = await app.done;
  if (code) throw Error("程序已退出，错误码 " + code);
} catch (error) {
  boot.hidden = false;
  boot.querySelector("span").textContent = error.message;
  console.error(error);
}
