#include <emscripten.h>
#include <stdint.h>

// The per-window registry lives in the same Emscripten instance as the Skia
// renderer. All callbacks cross the window's serialized event pump (kind 60).
// clang-format off
EM_JS(int, mount_html, (const uint8_t *key, int length, const uint8_t *ptr, int size), {
  const w = Module["scoopWindow"], canvas = w.canvas;
  const decode = (p,n) => new TextDecoder().decode(HEAPU8.subarray(p,p+n));
  const nextId = () => w.elementSequence = (w.elementSequence || 0) + 1;
  if (!w.elements) {
    const queue = w.activeRenderer === "webgpu" && w.gpuDevice?.queue;
    const gl = w.activeRenderer === "webgl2" && w.webgl;
    if ((!gl && !queue) || w.htmlUnavailable) return 0;
    const supported = () => "content" in canvas && "onpaint" in canvas &&
      typeof (gl ? gl.texElementSubImage2D : queue.drawElementImageToTexture) === "function" &&
      ["captureElementImage","getElementImageDefaultSize","updateElementGeometry",
       "clearElementGeometry","requestPaint"].every(k => typeof canvas[k] === "function");
    if (!supported()) {
      // The mount ABI is synchronous. Wait on a unique subscription, then mount
      // again with the latest props. Never retain Wasm pointers across import().
      if (canvas.scoopHtmlPolyfill === false) return 0;
      if (!w.htmlWaiting) {
        const waiting = w.htmlWaiting = new Set();
        const load = canvas.scoopHtmlPolyfill || (() =>
          import(new URL("../underglass/index.js",import.meta.url)));
        Promise.resolve().then(load).then(module => {
          if (w.closed || !waiting.size || supported()) return;
          module.install();
          if (!supported()) throw Error("Missing HTML canvas or texture API");
        }).catch(error => {
          w.htmlUnavailable = true;
          if (!w.closed) console.warn("HtmlView fallback",error);
        }).finally(() => {
          w.htmlWaiting = undefined;
          for (const id of waiting) if (!w.closed) w.send(60,[id],["remount",""]);
        });
      }
      const id = nextId();
      w.htmlWaiting.add(id);
      return id;
    }
    const previous = canvas.getAttribute("content");
    const restore = () => {
      canvas.content = previous ?? "fallback";
      if (previous === null) canvas.removeAttribute("content");
    };
    // The reflected setter synchronously creates Underglass's sibling host.
    try {
      canvas.content = "drawable";
      if (canvas.content !== "drawable") throw Error("Missing drawable canvas mode");
    } catch (error) {
      if (previous === null) canvas.removeAttribute("content");
      else canvas.setAttribute("content",previous);
      w.htmlUnavailable = true;
      console.warn("HtmlView fallback",error);
      return 0;
    }
    const sibling = canvas.nextElementSibling;
    const host = globalThis.HTMLInCanvasPolyfill?.polyfilled &&
      sibling?.hasAttribute("data-hic-host") ? sibling : null;
    const nodes = new Map(), roots = new WeakMap(), guards = new Map();
    const abort = new AbortController(), signal = abort.signal;
    const owns = target => {
      while (target && target !== canvas) {
        const node = roots.get(target);
        if (node) return node;
        target = target.parentNode || target.host;
      }
    };
    const send = (n,kind,data="",fields=[],reply) => {
      if (nodes.has(n.id) && !w.closed)
        w.send(60,[n.id,...fields],[kind,data],reply);
    };
    const ask = (n,kind,args) => {
      if (w.busy || !w.deliver) return false;
      const reply = {};
      send(n,kind,"",args,reply);
      return !!reply.accepted;
    };
    const layer = () => {
      const el = document.createElement("div");
      el.setAttribute("drawable","");
      el.style.cssText = "box-sizing:border-box;display:block;overflow:clip;position:relative;" +
        "padding:0;margin:0;border:0;isolation:isolate;cursor:auto;pointer-events:auto";
      return el;
    };
    const clear = (n,retain = false) => {
      if (n.projected) canvas.clearElementGeometry(n.el);
      n.projected = n.active = false;
      if (!retain && !n.el.inert) {
        n.el.inert = true;
        // Canvas fallback descendants may remain in Chrome's accessibility
        // tree even when inert. Withdraw them for the same input domain.
        n.el.setAttribute("aria-hidden","true");
      }
    };
    const fail = (n,error) => {
      if (!n || n.failed) return;
      n.failed = true;
      clear(n);
      n.snapshot?.close();
      n.snapshot = null;
      send(n,"error",String(error?.message || error));
    };
    const dispose = n => {
      if (!n || !nodes.delete(n.id)) return;
      for (const [id,t] of touches) if (t.n === n) endTouch(id);
      n.restoreScroll?.();
      n.observer?.disconnect();
      n.cancel.abort();
      clear(n);
      n.snapshot?.close();
      roots.delete(n.el);
      try { n.controller?.dispose?.(); }
      catch (error) { console.error("HtmlView disposal failed",error); }
      n.el.remove();
    };
    const reset = () => {
      abort.abort();
      for (const n of nodes.values()) dispose(n);
      for (const el of guards.values()) {
        canvas.clearElementGeometry(el);
        el.remove();
      }
      guards.clear();
      restore();
      w.elements = w.elementImage = undefined;
    };
    const invalidate = n => {
      n.dirty = true;
      n.stale = true;
      try { canvas.requestPaint(); }
      catch (error) { fail(n,error); }
    };
    // Re-observe when a new width or data revision selects the same border box.
    // This keeps trial measurements and commit free of forced layout reads.
    const measure = n => {
      n.observer.disconnect();
      if (n.placed && (n.flags & 48)) n.observer.observe(n.body,{box:"border-box"});
    };
    const observe = (n,entry) => {
      if (!n.placed || n.failed || !nodes.has(n.id) || !(n.flags & 48)) return;
      const {inlineSize:cw,blockSize:ch} = entry.borderBoxSize[0];
      const signature = [n.width,cw,ch,n.generation].join("/");
      if (signature === n.measured) return;
      // Bound two-size feedback from percentage heights and scrollbar gutters.
      // A later user edit, data change or external resize starts a new series.
      const now = performance.now();
      if (now - n.lastMeasure > 250) n.history.length = 0;
      n.lastMeasure = now;
      const h = n.history;
      if (h.length === 4 && h[0] === h[2] && h[1] === h[3] && signature === h[0]) {
        console.warn("HtmlView: unstable intrinsic size",n.el.dataset.scoopHtml);
        return;
      }
      h.push(signature);
      if (h.length > 4) h.shift();
      n.measured = signature;
      send(n,"measure","",[n.width,n.height,cw,ch]);
    };
    const add = (name,data) => {
      const id = nextId();
      const el = layer(), body = document.createElement("div");
      el.inert = true;
      el.setAttribute("aria-hidden","true");
      el.tabIndex = -1;
      el.dataset.scoopHtml = name;
      el.style.width = el.style.height = "0px";
      body.style.cssText = "display:flow-root;box-sizing:border-box";
      el.append(body);
      const n = {id,el,body,revision:0,generation:0,dirty:true,history:[],cancel:new AbortController()};
      nodes.set(id,n);
      roots.set(el,n);
      canvas.append(el);
      try {
        const factories = canvas.scoopHtmlViews;
        if (!factories || !Object.hasOwn(factories,name) || typeof factories[name] !== "function")
          throw Error("Unknown HtmlView factory: " + name);
        n.controller = factories[name](body,data,value => send(n,"event",String(value)),
          n.cancel.signal) || {};
        n.observer = new ResizeObserver(entries => observe(n,entries[0]));
      } catch (error) {
        queueMicrotask(() => fail(n,error));
      }
      return id;
    };
    const data = (id,value) => {
      const n = nodes.get(id);
      if (!n || n.failed) return;
      try {
        if (!n.controller.update) throw Error("HtmlView factory needs update(data)");
        n.controller.update(value);
        n.generation++;
        n.history.length = 0;
        measure(n);
        invalidate(n);
      } catch (error) { fail(n,error); }
    };
    w.elementImage = (id,width,height) => {
      const n = nodes.get(id);
      if (!n || n.px !== width || n.py !== height) return null;
      // Ganesh's initial IMPLEMENTATION_COLOR_READ_* probes on a multisample
      // buffer can leave INVALID_OPERATION before the first texture upload.
      // Separate that error from scoop.graphics' post-upload error check.
      if (gl && !w.htmlGlStarted) {
        w.htmlGlStarted = true;
        const error = gl.getError();
        if (error && error !== gl.INVALID_OPERATION) {
          console.warn("WebGL error before HTML upload",error);
          return null;
        }
      }
      return n.snapshot;
    };
    // The browser computes an ElementImage's default size against the current
    // canvas. Moving between displays can change it after paint but before
    // Skia allocates the texture. Never import into an obsolete allocation.
    const canImport = (id,width,height) => {
      const n = nodes.get(id);
      if (!n || n.failed) return false;
      try {
        const size = n.snapshot && canvas.getElementImageDefaultSize(n.snapshot);
        if (size && n.px === width && n.py === height &&
            Math.ceil(size.width) === width && Math.ceil(size.height) === height) return true;
        invalidate(n);
      } catch (error) { fail(n,error); }
      return false;
    };
    canvas.addEventListener("paint", event => {
      const changed = new Set(event.changedElements);
      for (const n of nodes.values()) {
        if (n.failed || !n.width || !n.height || !n.visible) continue;
        if (!n.dirty && !changed.has(n.el)) continue;
        let snapshot;
        try {
          snapshot = canvas.captureElementImage(n.el);
          const {width,height} = canvas.getElementImageDefaultSize(snapshot);
          if (!width || !height || width > 8192 || height > 8192 || width*height > 16777216) {
            throw Error("HtmlView snapshot is empty or exceeds the texture budget");
          }
          n.snapshot?.close();
          n.snapshot = snapshot;
          n.px = Math.ceil(width);
          n.py = Math.ceil(height);
          n.dirty = n.stale = false;
          send(n,"paint","",[++n.revision,0,n.px,n.py]);
        } catch (error) {
          if (snapshot !== n.snapshot) snapshot?.close();
          fail(n,error);
        }
      }
    },{signal});
    canvas.addEventListener("webglcontextlost",() => {
      for (const n of nodes.values()) clear(n);
    },{signal});
    canvas.addEventListener("webglcontextrestored",() => {
      w.htmlGlStarted = false;
      for (const n of nodes.values()) invalidate(n);
    },{signal});

    // Capture before page listeners. Never synthesize a replacement click.
    const denied = new Set(), touches = new Map(), mouseDrags = new Set();
    // A cancelled swipe need not generate a click. Bound the history of IDs
    // waiting for compatibility clicks even on devices that never reuse them.
    const deny = id => {
      denied.add(id);
      if (denied.size > 64) denied.delete(denied.values().next().value);
    };
    const stop = e => { e.preventDefault(); e.stopImmediatePropagation(); };
    const point = e => {
      const r = w.rect();
      return [e.clientX-r.left,e.clientY-r.top];
    };
    // A parent scroll starts as an ordinary Window contact. Surface runs
    // beforePress once. A tap cancels this candidate and keeps the trusted
    // browser click. Only a real claim by an ancestor takes the drag over.
    const modifiers = e => +e.shiftKey | +e.ctrlKey<<1 | +e.altKey<<2 | +e.metaKey<<3;
    const contact = (t,kind,e) => w.send(kind,[...point(e),modifiers(e),e.button,1,0,0,0,
      e.pointerId,t.source,e.pressure,0,e.tiltX,e.tiltY,0,1]);
    const endTouch = (id,e) => {
      const t = touches.get(id);
      if (!t || !touches.delete(id) || !t.source) return;
      if (t.panning && e?.type === "pointerup") contact(t,11,e);
      else w.send(15,[0,0,0,0,0,0,0,0,id,t.source,0,0]);
    };
    const contactReply = (id,pointer,result) => {
      const t = touches.get(pointer);
      if (!t?.source || t.n.id !== id) return;
      if (result === 1) { t.accepted = true; return; }
      deny(pointer);
      if (!result) { touches.delete(pointer); return; }
      t.panning = true;
      try { canvas.setPointerCapture(pointer); } catch (_) { /* Pointer already retired. */ }
    };
    // Keep canvas listeners for captured sequences. In polyfill mode the
    // original trusted events on HTML and shields travel through host instead.
    const listen = (type,fn,options) => {
      canvas.addEventListener(type,fn,options);
      if (host) host.addEventListener(type,fn,options);
    };
    listen("pointerdown", e => {
      const n = owns(e.target);
      denied.delete(e.pointerId);
      mouseDrags.delete(e.pointerId);
      endTouch(e.pointerId);
      if (!n) return;
      n.history.length = 0;
      const source = e.pointerType === "touch" ? 1 :
        e.pointerType === "pen" && e.button === 0 ? 2 : 0;
      const track = source && !e.target.closest?.("input,textarea,[contenteditable]");
      let accepted = false;
      if (n.active && track && !(n.flags & 3)) {
        if (ask(n,"hit",point(e))) {
          const t = {n,source};
          touches.set(e.pointerId,t);
          contact(t,10,e);
          accepted = t.accepted && touches.has(e.pointerId);
          if (!accepted) endTouch(e.pointerId);
        }
      } else if (n.active) {
        accepted = ask(n,"press",[...point(e),0,0,modifiers(e),e.button]);
        if (accepted && track) touches.set(e.pointerId,{n,x:e.clientX,y:e.clientY});
        if (accepted && e.pointerType === "mouse") mouseDrags.add(e.pointerId);
      }
      if (!accepted) {
        deny(e.pointerId);
        stop(e);
      }
    },{capture:true,signal});
    for (const name of ["pointerup","pointercancel"])
      window.addEventListener(name,e => mouseDrags.delete(e.pointerId),{capture:true,signal});
    window.addEventListener("blur",() => {
      for (const id of touches.keys()) endTouch(id);
      denied.clear();
      mouseDrags.clear();
    },{signal});
    canvas.addEventListener("lostpointercapture",e => {
      if (!canvas.hasPointerCapture(e.pointerId)) endTouch(e.pointerId);
    },{signal});
    for (const type of ["click","auxclick","contextmenu","pointerup","pointercancel"])
      listen(type,e => {
        if (type === "pointerup" || type === "pointercancel") endTouch(e.pointerId,e);
        if (denied.has(e.pointerId)) {
          stop(e);
          if (type !== "pointerup") denied.delete(e.pointerId);
        }
      },{capture:true,signal});
    // Keep native chaining distinct from exact per-axis consumption. In managed
    // mode there must be no later animation or snapping that changes the amount
    // read back here. Restore factory styles if the mode or scroller changes.
    const configureScroll = (n,mode) => {
      const el = n.controller.scrollElement || n.body;
      if (n.scroller === el && n.scrollMode === mode) return;
      n.restoreScroll?.();
      n.scroller = el;
      n.scrollMode = mode;
      const prior = mode === 3 ? {scrollSnapType:el.style.scrollSnapType} :
        mode === 2 ? {overscrollBehavior:el.style.overscrollBehavior} : {};
      if (mode === 3) el.style.scrollSnapType = "none";
      if (mode === 2) el.style.overscrollBehavior = "contain";
      n.restoreScroll = () => Object.assign(el.style,prior);
    };
    const outerScroll = (e,dx,dy) => {
      if ((!dx && !dy) || w.busy || !w.deliver) return;
      w.routePointer(16,{type:"wheel",clientX:e.clientX,clientY:e.clientY,
        shiftKey:e.shiftKey,altKey:e.altKey,ctrlKey:e.ctrlKey,metaKey:e.metaKey,
        deltaX:dx,deltaY:dy,deltaMode:0,preventDefault:() => e.preventDefault()});
    };
    const remainder = (requested,used) =>
      Math.sign(requested)*Math.max(0,Math.abs(requested)-Math.max(0,Math.sign(requested)*used));
    const innerScroll = (n,e,dx,dy,touch) => {
      const mode = n.flags & 3;
      if (!mode) return false;
      const el = n.scroller;
      if (mode === 3) {
        if (e.deltaMode === 1) {
          const line = parseFloat(getComputedStyle(el).lineHeight) || 16;
          dx *= line;
          dy *= line;
        } else if (e.deltaMode === 2) {
          dx *= el.clientWidth;
          dy *= el.clientHeight;
        }
        const x = el.scrollLeft, y = el.scrollTop;
        el.scrollBy({left:dx,top:dy,behavior:"instant"});
        const usedX = el.scrollLeft - x, usedY = el.scrollTop - y;
        if (usedX || usedY) e.preventDefault();
        outerScroll(e,remainder(dx,usedX),remainder(dy,usedY));
        return true;
      }
      const can = (offset,extent,delta) => delta < 0 ? offset > 0 :
        delta > 0 && offset < extent - 0.5;
      const rtl = dx && getComputedStyle(el).direction === "rtl";
      if (can(el.scrollTop,el.scrollHeight-el.clientHeight,dy) ||
          can(rtl ? -el.scrollLeft : el.scrollLeft,el.scrollWidth-el.clientWidth,rtl ? -dx : dx)) {
        if (touch) el.scrollBy(dx,dy);
        return true;
      }
      return mode === 2;
    };
    listen("pointermove",e => {
      const t = touches.get(e.pointerId);
      if (!t) return;
      if (t.source) {
        contact(t,12,e);
        if (denied.has(e.pointerId)) stop(e);
        return;
      }
      if (!t.n.active) return;
      const dx = t.x-e.clientX, dy = t.y-e.clientY;
      if (!t.panning && Math.max(Math.abs(dx),Math.abs(dy)) < 8) return;
      t.panning = true;
      deny(e.pointerId);
      t.x = e.clientX;
      t.y = e.clientY;
      if (!innerScroll(t.n,e,dx,dy,true)) outerScroll(e,dx,dy);
      stop(e);
    },{capture:true,signal});
    const route = (kind,e) => {
      if (kind === 12 && e.buttons && mouseDrags.has(e.pointerId)) return true;
      const n = owns(e.target);
      if (!n) return false;
      if (kind === 12 && e.pointerType === "mouse" && !e.buttons) return false;
      if (kind !== 16 || e.defaultPrevented) return true;
      if (!innerScroll(n,e,e.deltaX,e.deltaY,false)) return false;
      if ((n.flags & 3) === 2) {
        const el = n.controller.scrollElement || n.body;
        if (el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth)
          e.preventDefault();
      }
      return true;
    };
    document.addEventListener("keydown", e => {
      if (e.key === "Tab" && w.inside(document.activeElement)) w.reverseElementTab = e.shiftKey;
    }, {capture:true,signal});
    const stops = n => Array.from(n.body.querySelectorAll(
      "a[href],button,input,textarea,select,[contenteditable],[tabindex]"))
      .filter(el => !el.disabled && el.tabIndex >= 0 && !el.closest("[inert]") && el.checkVisibility())
      .sort((a,b) => (a.tabIndex || 32768) - (b.tabIndex || 32768));
    listen("keydown",e => {
      const n = owns(e.target);
      if (!n || !n.active || e.defaultPrevented || e.isComposing || e.key !== "Tab" ||
          e.metaKey || e.altKey || e.ctrlKey) return;
      const list = stops(n);
      const next = list[list.indexOf(e.target)+(e.shiftKey ? -1 : 1)];
      if (next) {
        next.focus({preventScroll:true});
        e.preventDefault();
      } else if (ask(n,"tab",[+e.shiftKey])) {
        e.preventDefault();
        w.reverseElementTab = e.shiftKey;
      }
    },{signal});
    const reveal = n => {
      const target = document.activeElement;
      if (!n.active || !n.el.contains(target)) return;
      const rect = target.getBoundingClientRect(), base = n.el.getBoundingClientRect();
      send(n,"focus","",[rect.left-base.left,rect.top-base.top,rect.width,rect.height]);
    };
    listen("focusin",e => {
      const n = owns(e.target);
      if (n) { w.focusChange(); reveal(n); }
    },{signal});
    listen("focusout",e => {
      const n = owns(e.target);
      if (n && !n.el.contains(e.relatedTarget)) queueMicrotask(() => {
        w.focusChange();
        if (n.active && !n.el.contains(document.activeElement)) send(n,"blur");
      });
    },{signal});
    document.addEventListener("selectionchange",() => {
      const n = owns(document.activeElement);
      if (n) reveal(n);
    },{signal});
    if (host) {
      // Match scoop.window's bubble phase without redispatching DOM events.
      ["pointerdown","pointerup","pointermove","pointerenter","pointerleave"]
        .forEach((type,i) => host.addEventListener(type,e => w.routePointer(10+i,e),{signal}));
      host.addEventListener("wheel",e => {
        if (e.cancelable && !e.ctrlKey && !e.metaKey && !w.busy && w.deliver)
          w.routePointer(16,e);
      },{signal,passive:false});
      for (const type of ["keydown","keyup"]) host.addEventListener(type,w.key,{signal});
    }

    // Input shapes travel in window logical units. Only canvasClip and the
    // CSS path on overlapping HTML roots require an inverse transformation.
    const polygon = (matrix,rect) => {
      const {x,y,width,height} = rect;
      return [[x,y],[x+width,y],[x+width,y+height],[x,y+height]].map(([x,y]) =>
        matrix.transformPoint({x,y}));
    };
    const path = (matrix,rects) => rects.map(rect => "M" +
      polygon(matrix,rect).map(p => p.x.toFixed(3)+" "+p.y.toFixed(3)).join("L")+"Z").join("");
    const clip = (matrix,rect) => {
      const points = polygon(matrix,rect);
      const xs = points.map(p => p.x), ys = points.map(p => p.y);
      const x = Math.min(...xs), y = Math.min(...ys);
      return {x,y,width:Math.max(...xs)-x,height:Math.max(...ys)-y};
    };
    const overlap = (a,b) => a.x < b.x+b.width && b.x < a.x+a.width &&
      a.y < b.y+b.height && b.y < a.y+a.height;
    const guard = (key,r,negative,used) => {
      const {x,y,width,height} = r.bounds;
      let el = guards.get(key);
      if (!el) {
        el = layer();
        el.setAttribute("aria-hidden","true");
        el.dataset.scoopShield = "";
        canvas.append(el);
        guards.set(key,el);
      }
      used.add(key);
      const matrix = new DOMMatrix().translate(x,y);
      el.style.width = width+"px";
      el.style.height = height+"px";
      if (r.bands.length) {
        const inverse = matrix.inverse();
        const d = (negative ? path(inverse,[r.bounds]) : "") + path(inverse,r.bands);
        el.style.clipPath = "path(evenodd, '" + d + "')";
        if (!el.style.clipPath) throw Error("Cannot represent hit region");
      } else el.style.clipPath = "";
      canvas.updateElementGeometry(el,{canvasTransform:matrix});
    };

    // Commit a complete accepted scene in input order in one microtask.
    // No application callback or rejected scene can move an active element.
    let pending = false;
    const commit = () => {
      pending = false;
      if (signal.aborted || w.glLost || w.closed) return;
      const layers = new Map(), used = new Set();
      for (const n of nodes.values()) {
        const frame = n.frame;
        if (n.failed || !frame) continue;
        const {width,height,maximumWidth,flags,revision,regions} = frame;
        n.placed = width > 0 || height > 0;
        const wasVisible = n.visible;
        n.visible = !!(flags & 128);
        if (!n.visible) {
          n.snapshot?.close();
          n.snapshot = null;
        }
        if (!n.placed) {
          clear(n);
          n.observer.disconnect();
          n.width = n.height = 0;
          continue;
        }
        const resized = width !== n.width || height !== n.height ||
          maximumWidth !== n.maximumWidth || ((n.flags ^ flags) & 56);
        n.flags = flags;
        if (resized) {
          n.maximumWidth = maximumWidth;
          n.width = width;
          n.height = height;
          n.el.style.width = width+"px";
          n.el.style.height = height+"px";
          n.el.dir = flags & 8 ? "rtl" : "ltr";
          n.body.style.maxWidth = maximumWidth < 0 ? "none" : maximumWidth+"px";
          n.body.style.width = flags & 16 ? "max-content" : "100%";
          n.body.style.height = flags & 32 ? "auto" : "100%";
          measure(n);
        }
        if (n.visible && (resized || !wasVisible || n.scale !== w.scale)) invalidate(n);
        n.scale = w.scale;
        try { configureScroll(n,flags & 3); }
        catch (error) { fail(n,error); continue; }
        const ready = revision > 0 && revision === n.revision && !n.stale;
        if (ready && n.visible && !n.ready) {
          n.ready = true;
          send(n,"ready");
        }
        const interactive = regions.length && (flags & 64);
        if (!ready || !interactive) {
          // A controlled text update or resize must not end a composition.
          const retain = !ready && n.visible && (flags & 4) && n.el.contains(document.activeElement);
          if (retain && interactive) {
            // A captured native drag still uses this transform between snapshots.
            // An empty clip blocks new hits without moving the control to (0,0).
            try {
              canvas.updateElementGeometry(n.el,{
                canvasTransform:regions[0].matrix,canvasClip:{x:0,y:0,width:0,height:0}
              });
              n.projected = true;
              n.active = false;
            } catch (error) { fail(n,error); }
          } else clear(n,retain);
          continue;
        }
        const r = regions[0];
        layers.set(r.order,{n,r});
        for (const item of regions.slice(1))
          if (!layers.has(item.order)) layers.set(item.order,{r:item});
      }
      const below = [];
      for (const [order,{n,r}] of [...layers].sort((a,b) => a[0]-b[0])) {
        try {
          if (!n) { guard(order,r,false,used); continue; }
          const inverse = r.matrix.inverse();
          if (!Number.isFinite(inverse.a)) { clear(n); continue; }
          const complex = r.bands.length > 0;
          const through = complex && below.some(b => overlap(b,r.bounds));
          const mask = through ? "path('" + path(inverse,r.bands) + "')" : "";
          if ((n.mask || "") !== mask) {
            n.mask = mask;
            n.el.style.clipPath = mask;
            if (mask && !n.el.style.clipPath) throw Error("Unsupported HTML clip");
            invalidate(n);
            clear(n);
            continue;
          }
          // Underglass implements canvasClip with an !important CSS clip-path.
          // The exact band mask already includes the bounds. Preserve its holes
          // and discard any empty clip left by a captured drag.
          if (host && mask) {
            if (n.projected && !n.active) canvas.clearElementGeometry(n.el);
            canvas.updateElementGeometry(n.el,{canvasTransform:r.matrix});
          } else {
            canvas.updateElementGeometry(n.el,{
              canvasTransform:r.matrix,canvasClip:clip(inverse,r.bounds)
            });
          }
          if (n.el.inert) {
            n.el.removeAttribute("aria-hidden");
            n.el.inert = false;
          }
          n.projected = n.active = true;
          if (complex && !through) guard("clip"+order,r,true,used);
          below.push(r.bounds);
          if ((n.flags & 4) && !n.el.contains(document.activeElement) && w.hasFocus()) {
            const list = stops(n);
            (list.at(w.reverseElementTab ? -1 : 0) || n.el).focus({preventScroll:true});
            w.reverseElementTab = false;
          } else if (!(n.flags & 4) && n.el.contains(document.activeElement)) {
            canvas.focus({preventScroll:true});
          }
        } catch (error) {
          if (n) fail(n,error);
          else for (const candidate of nodes.values()) fail(candidate,error);
        }
      }
      for (const [key,el] of guards) if (!used.has(key)) {
        canvas.clearElementGeometry(el);
        el.remove();
        guards.delete(key);
      }
    };
    const stage = (id,width,height,maximumWidth,revision,flags) => {
      const n = nodes.get(id);
      if (!n) return;
      const regions = (flags & 256) && n.frame ? n.frame.regions : [];
      n.frame = {width,height,maximumWidth,revision,flags,regions};
      if (!pending) { pending = true; queueMicrotask(commit); }
    };
    const release = id => {
      dispose(nodes.get(id));
      if (!nodes.size) reset();
    };
    w.elements = {nodes,add,release,stage,data,owns,route,contactReply,canImport,close:reset,fail};
  }
  return w.elements.add(decode(key,length),decode(ptr,size));
});

EM_JS(void, update_html, (int id, const uint8_t *ptr, int size), {
  Module["scoopWindow"].elements?.data(id,new TextDecoder().decode(HEAPU8.subarray(ptr,ptr+size)));
});
EM_JS(void, stage_html, (int id, double width, double height, double maximum, int revision, int flags), {
  Module["scoopWindow"].elements?.stage(id,width,height,maximum,revision,flags);
});
EM_JS(void, region_html, (int id, int order, double a, double b, double c, double d,
                         double tx, double ty, double x, double y, double width, double height), {
  const n = Module["scoopWindow"].elements?.nodes.get(id);
  n?.frame.regions.push({order,matrix:new DOMMatrix([a,b,c,d,tx,ty]),bounds:{x,y,width,height},bands:[]});
});
EM_JS(void, band_html, (int id, double x, double y, double width, double height), {
  const n = Module["scoopWindow"].elements?.nodes.get(id);
  n?.frame.regions.at(-1).bands.push({x,y,width,height});
});
EM_JS(void, release_html, (int id), {
  const w = Module["scoopWindow"];
  if (!w.htmlWaiting?.delete(id)) w.elements?.release(id);
});
EM_JS(int, can_import_html, (int id, int width, int height), {
  return Module["scoopWindow"].elements?.canImport(id,width,height) ? 1 : 0;
});
EM_JS(void, contact_html, (int id, int pointer, int result), {
  Module["scoopWindow"].elements?.contactReply(id,pointer,result);
});
EM_JS(void, fail_html, (int id, int clip), {
  const w = Module["scoopWindow"];
  if (!w.glLost && !w.gpuError)
    w.elements?.fail(w.elements.nodes.get(id),clip ? "Hit region exceeds budget" : "Texture import failed");
});
// clang-format on

int scoop_html_mount(const uint8_t *key, int length, const uint8_t *data, int size) {
  return mount_html(key, length, data, size);
}
void scoop_html_data(int id, const uint8_t *data, int size) {
  update_html(id, data, size);
}
void scoop_html_stage(int id, double width, double height, double maximum, int revision, int flags) {
  stage_html(id, width, height, maximum, revision, flags);
}
void scoop_html_region(int id, int order, double a, double b, double c, double d,
                       double tx, double ty, double x, double y, double width, double height) {
  region_html(id, order, a, b, c, d, tx, ty, x, y, width, height);
}
void scoop_html_band(int id, double x, double y, double width, double height) {
  band_html(id, x, y, width, height);
}
void scoop_html_release(int id) { release_html(id); }
int scoop_html_can_import(int id, int width, int height) { return can_import_html(id,width,height); }
void scoop_html_contact(int id, int pointer, int result) { contact_html(id, pointer, result); }
void scoop_html_fail(int id) { fail_html(id, 0); }
void scoop_html_reject(int id) { fail_html(id, 1); }
