import {
  ArrowDownToLine, ArrowUpFromLine, Heart, Layers3, Maximize2, Move,
  Pencil, Plane, RotateCw, Scan, Play, Ticket, ZoomIn
} from "lucide-react";
import {useRef, useLayoutEffect, useState} from "react";

export function ReactMark() {
  return <svg width="19" height="19" viewBox="-12 -12 24 24" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
    <circle r="1.6" fill="currentColor"/>
    {[0,60,120].map(angle => <ellipse key={angle} rx="11" ry="4.25" transform={"rotate("+angle+")"}/>)}
  </svg>;
}

export function Field({name,label,model,send,max,inline=false}) {
  // Keep the actual input mounted while the Scoop scene and its geometry change.
  const ref = useRef(null);
  const composing = useRef(false);
  const value = model[name];
  useLayoutEffect(() => {
    const input = ref.current;
    if (!composing.current && input.value !== value) input.value = value;
  },[value]);
  const edit = input => send({type:"patch",fields:{[name]:input.value},group:name});
  return <label className={inline?"passenger":"text-field"}>
    {!inline && <span>{label}</span>}
    <input ref={ref} aria-label={label} defaultValue={value} maxLength={max}
      placeholder={name==="passenger" ? "填写姓名" : undefined}
      spellCheck={false} autoComplete="off" onCompositionStart={()=>{composing.current=true}}
      onCompositionEnd={e=>{composing.current=false; edit(e.currentTarget)}}
      onInput={e=>{ if (!composing.current) edit(e.currentTarget); }}
      onBlur={()=>send({type:"finish"})}/>
    {inline && <Pencil size={13}/>}
  </label>;
}

export function Range({icon:Icon,name,label,model,min,max,send,unit="%",view=false}) {
  const n = model[name];
  const finish = () => {if(!view) send({type:"finish"})};
  return <label className="range">
    <span><Icon size={15}/>{label}</span>
    <input type="range" min={min} max={max} aria-label={label} value={n}
      style={{"--position":(n-min)/(max-min)*100+"%"}}
      onChange={e=>send({type:view?"view":"patch",fields:{[name]:Number(e.currentTarget.value)},group:name})}
      onPointerUp={finish} onPointerCancel={finish} onBlur={finish} onKeyUp={finish}/>
    <output>{n}{unit}</output>
  </label>;
}

const routes = [
  ["ATH","JTR","01","GREECE"],
  ["MXP","BZO","02","ITALY"],
  ["RAK","ERH","03","MOROCCO"]
];

const inks = ["#102d50","#103d3d","#4f2736","#312859","#202932"];
const accents = ["#ed502e","#cc571f","#bb4127","#c04543","#46555c"];

function FlightPath({progress,send}) {
  const track = useRef(null);
  const airway = useRef(null);
  const drag = useRef(null);
  const [position,setPosition] = useState(progress);
  useLayoutEffect(() => setPosition(progress),[progress]);
  useLayoutEffect(() => {
    // Use the native range for the keyboard and accessibility. Its built-in
    // touch gesture ignores a horizontal slider rotated close to vertical.
    const input = track.current;
    const prevent = event => event.preventDefault();
    input.addEventListener("touchstart",prevent,{passive:false});
    return () => input.removeEventListener("touchstart",prevent);
  },[]);

  // Chrome maps captured pointer offsets through the inverse canvas transform.
  // Convert the ticket's 2x CSS zoom to the layout units of offsetWidth.
  const localX = e => e.nativeEvent.offsetX / e.currentTarget.currentCSSZoom;
  const commit = next => {
    setPosition(next);
    if (next !== progress) send({type:"patch",fields:{progress:next}});
  };
  const move = e => {
    if (drag.current?.id !== e.pointerId) return;
    const {left,width} = drag.current;
    const next = Math.max(0,Math.min(100,Math.round((localX(e)-left)*100/width)));
    if (e.type === "pointerup") {
      drag.current = null;
      commit(next);
    } else setPosition(next);
  };
  const start = e => {
    if (!e.isPrimary || e.button !== 0 || drag.current) return;
    e.preventDefault();
    const input = e.currentTarget;
    const width = airway.current.offsetWidth;
    const inset = (input.offsetWidth-width)/2;
    // Preserve where the user grabbed the plane. A track click jumps to that point.
    const offset = localX(e)-inset-width*position/100;
    const left = inset + (Math.abs(offset) <= inset ? offset : 0);
    drag.current = {id:e.pointerId,left,width};
    input.setPointerCapture(e.pointerId);
    input.focus({preventScroll:true});
    move(e);
  };
  const cancel = e => {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    setPosition(progress);
  };

  return <div className="flight" style={{"--progress":position+"%"}}>
    <input ref={track} type="range" min="0" max="100" value={position}
      aria-label="飞机位置" aria-valuetext={"航程 "+position+"%"} title="拖动飞机调整航程"
      onPointerDown={start} onPointerMove={move} onPointerUp={move}
      onPointerCancel={cancel} onLostPointerCapture={cancel}
      onChange={e=>commit(e.currentTarget.valueAsNumber)}/>
    <div ref={airway} className="airway" aria-hidden="true">
      <span className="aircraft"><Plane/></span>
    </div>
  </div>;
}

// Every field lives inside the canvas. Scoop owns the transform and clip.
export function BoardingPass({model,send}) {
  const [from,to,no,country] = routes[model.scene];
  return <article className="boarding" aria-label="React Air 登机牌"
    style={{"--navy":inks[model.palette],"--accent":accents[model.palette]}}>
    <div className="pass-main">
      <div className="carrier"><ReactMark/>React Air<span>BOARDING PASS</span></div>
      <button className="like" aria-label="收藏机票" title="收藏机票" aria-pressed={model.favorite}
        onClick={()=>send({type:"patch",fields:{favorite:!model.favorite}})}>
        <Heart size={19} strokeWidth={2.3} fill={model.favorite?"currentColor":"none"}/>
      </button>
      <div className="route">
        <b>{from}</b><FlightPath progress={model.progress} send={send}/><b>{to}</b>
      </div>
      <div className="pass-line">
        <div><small>PASSENGER</small>
          <Field name="passenger" label="票面姓名" max={14} model={model} send={send} inline/>
        </div>
        <div><small>SEAT</small><strong>0{model.scene+1}A</strong></div>
      </div>
    </div>
    <aside>
      <span>RA 1{no}</span><div className="barcode"/>
      <span>{country}</span>
    </aside>
  </article>;
}

export function PassSettings({model,send}) {
  const patch = fields=>send({type:"patch",fields});
  const view = fields=>send({type:"view",fields});
  const settings = {model,send};

  return <div className="pass-settings">
    <section>
      <h2><Ticket/>React 登机牌
        {model.visible && <small className="distance">航程 {model.progress}%</small>}
        <button title="显示登机牌" aria-label="显示登机牌" role="switch" aria-checked={model.visible}
          onClick={()=>patch({visible:!model.visible})}><i/></button>
      </h2>
      {model.visible ? <>
        <div className="person">
          <Field {...settings} name="passenger" label="乘客姓名" max={14}/>
          <button className="heart-box" aria-label="收藏行程" aria-pressed={model.favorite}
            title="收藏行程" onClick={()=>patch({favorite:!model.favorite})}>
            <Heart size={17} fill={model.favorite?"currentColor":"none"}/>
          </button>
        </div>
        <p role="status" className={model.aligned?"try-now":""}>{model.aligned ?
          (model.front?"再点同一位置，操作 React 爱心。":"点击海报上的圆形邮戳，露出爱心。"):
          "拖动飞机调整航程，拖动票头移动票根。"}</p>
      </> : <p>开启后，海报中会出现可编辑的 React 组件。</p>}
    </section>
    {model.visible && <>
      <section>
        <h2><Layers3/>图层顺序</h2>
        <div className="segments">
          <button aria-pressed={!model.front} onClick={()=>patch({front:false})}><ArrowDownToLine/>景物在前</button>
          <button aria-pressed={model.front} onClick={()=>patch({front:true})}><ArrowUpFromLine/>票根在前</button>
        </div>
        <div className="seal-row">
          <span>Scoop 邮戳</span>
          <button className="try-button" title="把爱心放在邮戳下面，点击邮戳，再点露出的爱心"
            onClick={()=>send({type:"cover"})}><Play size={12}/>遮挡演示</button>
          <button role="switch" aria-label="Scoop 邮戳" aria-checked={model.seal}
            onClick={()=>patch({seal:!model.seal})}><i/></button>
        </div>
      </section>
      <section>
        <h2><Move/>票根变换</h2>
        <Range {...settings} name="size" label="尺寸" icon={Maximize2} min={65} max={145}/>
        <Range {...settings} name="angle" label="旋转" icon={RotateCw} min={-60} max={60} unit="°"/>
        <div className="presets">
          <button onClick={()=>patch({left:93,top:28,angle:-18,size:114})}><Scan/>移到边缘</button>
          <button onClick={()=>send({type:"home"})}><ArrowDownToLine/>票根归位</button>
        </div>
      </section>
    </>}
    <section>
      <h2><ZoomIn/>海报视图<small>仅预览</small></h2>
      <div className="segments">
        {[100,150,200].map(zoom=><button key={zoom} aria-pressed={model.zoom===zoom}
          onClick={()=>view({zoom,...(zoom===100?{tilt:0}:{})})}>{zoom===100?"适应窗口":zoom+"%"}</button>)}
      </div>
      <Range {...settings} name="tilt" label="倾斜" icon={RotateCw} min={-20} max={20} unit="°" view/>
      <p>放大后，在海报上滚动查看局部。</p>
    </section>
  </div>;
}

// HTML in Canvas only accepts images from the same canvas. Ask Chrome for
// a fresh 2D print of the ticket without viewport clipping or a text caret.
export async function printTicket(canvas,signal) {
  const original = canvas.querySelector("[data-scoop-html=ticket]");
  const print = document.createElement("canvas");
  print.width = 640;
  print.height = 292;
  print.setAttribute("content","drawable");
  print.setAttribute("aria-hidden","true");
  print.style.cssText = "position:fixed;inset:0;width:640px;height:292px;z-index:-1;pointer-events:none";
  const copy = document.createElement("div");
  copy.setAttribute("drawable","");
  copy.dataset.scoopHtml = "ticket";
  copy.style.cssText = "width:640px;height:292px";
  copy.append(original.firstElementChild.cloneNode(true));
  copy.inert = true;
  print.append(copy);
  document.body.append(print);
  try {
    const ctx = print.getContext("2d");
    await new Promise((resolve,reject)=>{
      const timeout = AbortSignal.any([signal,AbortSignal.timeout(4000)]);
      timeout.addEventListener("abort",()=>reject(timeout.reason),{once:true});
      print.addEventListener("paint",resolve,{once:true});
      print.requestPaint();
    });
    ctx.drawElementImage(copy,0,0,640,292);
    canvas.posterLabPixels = ctx.getImageData(0,0,640,292).data;
  } finally {
    print.remove();
  }
}
