import assert from "node:assert/strict";
import { siteServer, launchBrowser, openExample, presented, wheelDriver } from "./site.mjs";
import { PNG } from "pngjs";

const server = siteServer("target/site");
const {browser, cdp} = await launchBrowser();
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const url = "http://127.0.0.1:" + server.address().port;

async function run(renderer, ratio, test, unsupported = false) {
  const name = [renderer,ratio,test.name,unsupported && "fallback"].filter(Boolean).join("-");
  const page = await browser.newPage({ viewport: {width: 900, height: 640},
    deviceScaleFactor: ratio, hasTouch: true });
  const errors = [];
  page.setDefaultTimeout(10000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.addInitScript(() => {
    const proto = HTMLCanvasElement.prototype;
    const live = new Set();
    window.liveImages = () => live.size;
    const instrument = () => {
      const capture = proto.captureElementImage;
      if (capture) proto.captureElementImage = function(...args) {
        const image = capture.apply(this,args);
        live.add(image);
        const close = image.close.bind(image);
        image.close = () => { live.delete(image); close(); };
        return image;
      };
      const clear = proto.clearElementGeometry;
      if (clear) proto.clearElementGeometry = function(element) {
        delete element.projection;
        return clear.call(this,element);
      };
      const update = proto.updateElementGeometry;
      if (update) proto.updateElementGeometry = function(element, options) {
        const m = options.canvasTransform;
        element.projection = {x:m.e, y:m.f, a:m.a, b:m.b, clip:options.canvasClip};
        return update.call(this,element,options);
      };
      for (const [object,key] of [[WebGL2RenderingContext.prototype,"texElementSubImage2D"],
          [window.GPUQueue?.prototype,"drawElementImageToTexture"]]) {
        const fn = object?.[key];
        if (fn) object[key] = function(...args) {
          window.uploads++;
          window.uploadScale = devicePixelRatio;
          return fn.apply(this,args);
        };
      }
    };
    window.uploads = 0;
    if (proto.captureElementImage) instrument();
    else addEventListener("paint",instrument,{capture:true,once:true});
    window.editor = () => document.querySelector("[data-scoop-html=editor]");
    window.notes = () => document.querySelector("[data-scoop-html=notes]");
  });
  try {
    const wheel = await wheelDriver(page);
    const checkPolyfill = await openExample(page,url,renderer,
      unsupported && 'throw Error("polyfill unavailable")');
    assert.equal(await page.locator("canvas").count(), 1);
    if (!unsupported && renderer !== "raster")
      await page.waitForFunction(() => editor()?.projection && !editor().inert &&
        notes()?.projection && !notes().inert && editor().offsetHeight === 96);
    else {
      assert.equal(await page.locator("[drawable]").count(), 0);
      assert.equal(await page.evaluate(() => uploads), 0);
    }
    await test(page,wheel);
    const exit = await page.evaluate(async () => { app.close(); return await app.done; });
    assert.equal(exit, 0);
    await checkPolyfill();
    assert.equal(await page.locator("canvas").getAttribute("content"), null);
    assert.equal(await page.evaluate(() => liveImages()), 0, "each ElementImage must be closed");
    if (test === uploadErrorTest) assert.match(errors.join("").trim(),/^Texture import failed$/);
    else assert.deepEqual(errors, []);
    console.log("PASS", name);
  } catch (error) {
    console.error("FAIL", name, errors, await page.locator("p").textContent());
    await page.screenshot({path:"target/failure-" + name + ".png"});
    throw error;
  } finally {
    await page.close();
  }
}

async function sample(page, x, y, session) {
  await presented(page);
  const image = PNG.sync.read(session ?
    Buffer.from((await session.send("Page.captureScreenshot")).data,"base64") :
    await page.screenshot({scale:"css"}));
  const ratio = image.width / page.viewportSize().width;
  const start = (image.width*Math.round(y*ratio)+Math.round(x*ratio))*4;
  return Array.from(image.data.subarray(start,start+3));
}

async function fallbackTest(page) {
  await page.getByRole("button",{name:"Mount / unmount"}).waitFor();
  await presented(page);
  // The editor's Scoop fallback draws a dark label on a white background.
  const image = PNG.sync.read(await page.screenshot({clip:{x:78,y:113,width:225,height:22}}));
  const ink = image.data.filter((value,i) => i % 4 === 0 && value < 128).length;
  assert.ok(ink > 50 && ink < image.width * image.height / 2, "visible fallback text");
}

// Start another complete instance in this document. A failed factory, shutdown
// or reused numeric handle on that canvas must not affect the first instance.
async function isolationTest(page) {
  const rounds = process.env.STRESS ? 50 : 2;
  const baseline = await page.evaluate(() => {
    const first = document.querySelector("canvas");
    window.second = document.createElement("canvas");
    second.style.width = "780px";
    document.body.append(second);
    second.scoopHtmlViews = {...first.scoopHtmlViews};
    window.savedFactory = first.scoopHtmlViews.editor;
    window.savedEditor = editor();
    return liveImages();
  });
  for (let i=0;i<rounds;i++) {
    const broken = i === 0;
    await page.evaluate(async broken => {
      const {default:start} = await import("./demo.web/app.mjs");
      second.scoopHtmlViews.editor = broken ? () => { throw Error("test factory failure"); } : savedFactory;
      window.messages = "";
      window.secondary = await start({canvas:second,renderer:"webgl2",
        write(fd,bytes) { window.messages += new TextDecoder().decode(bytes); }});
    }, broken);
    await page.waitForFunction(() => second.querySelector("[data-scoop-html=notes]")?.projection);
    if (broken) {
      assert.equal(await page.evaluate(() => second.querySelector("[data-scoop-html=editor]")), null);
      assert.ok(await page.evaluate(() => messages.includes("test factory failure")));
    } else {
      await page.waitForFunction(() => second.querySelector("[data-scoop-html=editor]")?.projection);
    }
    const state = await page.evaluate(async () => {
      secondary.close();
      return [await secondary.done,second.childElementCount,liveImages(),editor() === savedEditor];
    });
    assert.deepEqual(state,[0,0,baseline,true]);
  }
  await page.evaluate(() => second.remove());
  console.log("Independent canvas lifetimes:", rounds);
}

// A failed WebGL upload must still reach HtmlStatus.Failed and drop just
// the failed editor. Generate INVALID_OPERATION with a mismatched texture target.
async function uploadErrorTest(page) {
  await page.evaluate(() => {
    const gl = document.querySelector("canvas").getContext("webgl2");
    const upload = gl.texElementSubImage2D;
    gl.texElementSubImage2D = function(...args) {
      this.texElementSubImage2D = upload;
      upload.apply(this,args);
      this.bindTexture(this.TEXTURE_CUBE_MAP,this.getParameter(this.TEXTURE_BINDING_2D));
    };
    editor().querySelector("button").textContent = "Repaint";
  });
  await page.waitForFunction(() => !editor() && notes()?.projection && !notes().inert);
}

async function closeWhileLoading() {
  const page = await browser.newPage();
  try {
    await page.addInitScript(() => {
      const proto = HTMLCanvasElement.prototype;
      proto.captureElementImage = undefined;
      window.loads = window.installs = 0;
      proto.scoopHtmlPolyfill = () => {
        loads++;
        return new Promise(resolve => {
          window.finish = () => resolve({install() { installs++; }});
        });
      };
    });
    await page.goto(url + "/?renderer=webgl2");
    await page.waitForFunction(() => window.app && window.finish);
    assert.deepEqual(await page.evaluate(async () => {
      app.close();
      const code = await app.done;
      finish();
      await new Promise(resolve => setTimeout(resolve,0));
      return [code,loads,installs,document.querySelectorAll("[drawable]").length];
    }),[0,1,0,0]);
    console.log("PASS close while loading");
  } finally {
    await page.close();
  }
}

async function soakTest(page) {
  await page.mouse.move(150,140);
  await page.waitForTimeout(400);
  const baseline = await page.evaluate(() => [uploads,liveImages()]);
  await page.waitForTimeout(10000);
  assert.deepEqual(await page.evaluate(() => [uploads,liveImages()]), baseline);
  for (let i=0;i<300;i++) {
    const before = await page.evaluate(() => editor().projection.y);
    await page.mouse.wheel(0, i%2 ? -4 : 4);
    await page.waitForFunction(y => editor().projection.y !== y,before);
  }
  assert.deepEqual(await page.evaluate(() => [uploads,liveImages()]), baseline);
  console.log("Idle 10 s, 300 scroll frames, extra uploads: 0");
}

async function editorTest(page) {
  const session = cdp && await page.context().newCDPSession(page);
  const exposed = async () => !session ? page.getByRole("textbox",{name:"Native name"}).count() :
    (await session.send("Accessibility.getFullAXTree")).nodes
    .filter(node => !node.ignored && node.name?.value === "Native name" &&
      node.role?.value === "textbox").length;
  assert.equal(await exposed(),1);
  const {mouse,keyboard} = page;
  assert.deepEqual(await sample(page,86,130), [22,112,118]);
  const [r,g,b] = await sample(page,340,184);
  assert.ok(b > r && r > g, "The Scoop button must cover the HTML texture");
  await page.evaluate(() => { window.original = editor(); });
  // This point also lies inside the HTML button. Only the foreground Scoop
  // control may receive the trusted pointer sequence.
  await mouse.click(324,173);
  await page.waitForFunction(() => editor()?.textContent.includes("Uncovered") && editor().projection && !editor().inert);
  assert.equal(await page.evaluate(() => editor().querySelector("button").textContent), "Expand");
  const prior = await page.evaluate(() => notes().projection.y);
  await mouse.click(285,170);
  await page.waitForFunction(y => editor().offsetHeight > 96 &&
    notes().projection?.y - y === editor().offsetHeight - 96 && !editor().inert &&
    editor().projection?.clip.height === editor().offsetHeight, prior);
  await mouse.click(133,168);
  await page.waitForFunction(() => document.activeElement === editor().querySelector("input"));
  await keyboard.type("Hello");
  await page.waitForFunction(() => document.activeElement === editor().querySelector("input") &&
    document.activeElement.value === "Hello");
  await keyboard.press("Tab");
  await page.waitForFunction(() => document.activeElement === editor().querySelector("button"));
  await keyboard.press("Tab");
  await page.waitForFunction(() => document.activeElement.tagName === "TEXTAREA");
  await keyboard.press("Shift+Tab");
  await page.waitForFunction(() => document.activeElement === editor().querySelector("button"));
  await keyboard.press("Shift+Tab");
  await page.waitForFunction(() => document.activeElement === editor().querySelector("input"));
  assert.equal(await page.evaluate(() => document.activeElement.value), "Hello");
  assert.equal(await page.evaluate(() => editor() === original), true);
  await mouse.click(636,184);
  await page.waitForFunction(() => [...document.querySelectorAll("[data-scoop-shield]")]
    .some(e => e.style.clipPath.startsWith("path")));
  assert.deepEqual(await sample(page,80,114), [255,255,255]);
  await mouse.move(80,114);
  assert.equal(await page.evaluate(() => editor().matches(":hover")), false);
  await mouse.click(632,235);
  await page.waitForFunction(() => editor().projection.b > 0.05);
  await mouse.click(145,174);
  await page.waitForFunction(() => document.activeElement === editor().querySelector("input"));
  await mouse.click(631,341);
  await page.waitForFunction(() => editor().inert && notes().inert);
  assert.equal(await exposed(),0,"modal must remove background HTML from the accessibility tree");
  await keyboard.press("Escape");
  await page.waitForFunction(() => !editor().inert && !notes().inert);
  assert.equal(await exposed(),1);
  await mouse.click(630,287);
  await page.waitForFunction(() => !editor());
  await mouse.click(630,287);
  await page.waitForFunction(() => editor()?.projection && !editor().inert);
  assert.equal(await page.evaluate(() => editor() !== original && !original.isConnected), true);
}

// Hold back the new texture while a focused editor changes height. A captured
// drag needs the projected coordinates, but another press must miss the old UI.
async function pendingGeometryTest(page) {
  const input = page.getByLabel("Native name");
  await input.click();
  const before = await input.boundingBox();
  await page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    const hold = event => event.stopImmediatePropagation();
    canvas.addEventListener("paint", hold, true);
    window.resumePaint = () => {
      canvas.removeEventListener("paint", hold, true);
      canvas.requestPaint();
    };
    editor().querySelector("button").click();
  });
  await page.waitForFunction(() => editor().offsetHeight > 96);
  const hit = () => input.evaluate((node, box) =>
    document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === node, before);
  assert.deepEqual(await input.boundingBox(), before);
  assert.equal(await hit(), false);
  await page.evaluate(() => resumePaint());
  await page.waitForFunction(() => editor().projection?.clip.height === editor().offsetHeight);
  assert.equal(await hit(), true);
  assert.ok(await input.evaluate(node => document.activeElement === node));
}

async function layerTest(page) {
  const {mouse} = page;
  await mouse.click(620,392);
  await page.waitForFunction(() => {
    const badge = document.querySelector("[data-scoop-html=badge]");
    return badge?.projection && !badge.inert && badge.style.clipPath.startsWith("path");
  });
  await mouse.click(170,176);
  await page.waitForFunction(() => document.querySelector("[data-scoop-html=badge]").textContent === "Pressed");
  // Inside the upper bounding box, outside its rounded clip.
  await mouse.click(114,156);
  await page.waitForFunction(() => document.activeElement === editor().querySelector("input"));
  if (!cdp) await page.keyboard.insertText("输入");
  else {
    const session = await page.context().newCDPSession(page);
    await session.send("Input.imeSetComposition",{text:"shuru",selectionStart:5,selectionEnd:5});
    assert.equal(await page.evaluate(() => document.activeElement.value),"shuru");
    await session.send("Input.insertText",{text:"输入"});
  }
  assert.equal(await page.evaluate(() => editor().querySelector("input").value),"输入");
  // Exercise shutdown while native focus is still inside the drawable.
}

async function virtualTest(page,wheel) {
  await page.mouse.click(622,443);
  await page.waitForFunction(() => !editor() && document.querySelector("[data-scoop-html=row]:not([inert])"));
  await page.mouse.move(150,138);
  for (const [dy, index] of [[6000,100],[60000,999],[-60000,0],[120,8],[-120,0]]) {
    await wheel(dy);
    await page.waitForFunction(i => [...document.querySelectorAll("[data-scoop-html=row]")]
      .some(el => !el.inert && el.textContent === "HTML row " + i), index);
    const counts = await page.evaluate(() => {
      const rows = [...document.querySelectorAll("[data-scoop-html=row]")];
      return [rows.length, rows.filter(el => !el.inert).length];
    });
    assert.ok(counts[0] <= 13 && counts[1] <= 8, "viewport plus overscan and three retained rows");
  }
}

async function densityTest(page) {
  const session = await page.context().newCDPSession(page);
  await page.mouse.click(145,166);
  await page.keyboard.type("abcDEF");
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Shift+ArrowLeft");
  await page.evaluate(() => {
    window.box = editor().querySelector("input");
    // Pin one measurement to the previous display, then return the true
    // extent on import. This reproduces the race independently of CDP timing.
    const canvas = document.querySelector("canvas");
    const getSize = canvas.getElementImageDefaultSize.bind(canvas);
    canvas.getElementImageDefaultSize = image => {
      const size = getSize(image);
      if (devicePixelRatio !== 1 && !window.simulatedResize) {
        window.simulatedResize = true;
        return {width:size.width/2,height:size.height/2};
      }
      return size;
    };
  });
  // Capture on the same CDP session to avoid resetting the emulated scale.
  for (const ratio of [1.25,1.5,2,1]) {
    await session.send("Emulation.setDeviceMetricsOverride",{
      width:900,height:640,deviceScaleFactor:ratio,mobile:false
    });
    // CDP changing only the scale may not fire resize or media-query events.
    // Check the window's first real input on the new display as well.
    await page.mouse.move(424,191+ratio*20);
    await page.waitForFunction(scale => devicePixelRatio === scale && uploadScale === scale &&
      document.querySelector("canvas").width === 780*scale && editor()?.projection &&
      !editor().inert,ratio);
    const state = await page.evaluate(() => [document.activeElement === box,box.value,
      box.selectionStart,box.selectionEnd,document.elementFromPoint(144,166) === box]);
    assert.deepEqual(state,[true,"abcDEF",4,6,true]);
    assert.deepEqual(await sample(page,86,130,session),[22,112,118]);
  }
  assert.equal(await page.evaluate(() => window.simulatedResize),true);
}

async function touchPanTest(page) {
  const session = await page.context().newCDPSession(page);
  const touch = (type, y) => session.send("Input.dispatchTouchEvent", {type,
    touchPoints:y ? [{x:285,y,id:1}] : []});
  const start = await page.evaluate(() => editor().projection.y);
  await touch("touchStart",172);
  for (const y of [164,156,145,130]) {
    await page.waitForTimeout(20);
    await touch("touchMove",y);
  }
  await page.waitForFunction(y => editor().projection?.y < y-20,start);
  const atRelease = await page.evaluate(() => editor().projection.y);
  await touch("touchEnd");
  await page.waitForFunction(y => editor().inert || editor().projection?.y < y-1,atRelease);
  assert.equal(await page.evaluate(() => editor().querySelector("button").textContent),"Expand");
}

async function managedScrollTest(page,wheel) {
  const {mouse} = page;
  const initial = await page.evaluate(() => {
    window.initialNotes = notes();
    const el = notes().firstChild;
    el.style.scrollSnapType = "y mandatory";
    el.style.scrollBehavior = "smooth";
    el.scrollTo({top:el.scrollHeight-el.clientHeight-12,behavior:"instant"});
    const rect = document.querySelector("canvas").getBoundingClientRect();
    return {x:rect.x+100,y:rect.y+notes().projection.y+25,top:el.scrollTop,outer:notes().projection.y};
  });
  await mouse.click(628,495);
  await page.waitForFunction(() => notes().firstChild.style.scrollSnapType === "none");
  await mouse.move(initial.x,initial.y);
  // One 40 px wheel crossing a boundary with 12 px left inside.
  await wheel(40);
  await page.waitForFunction(y => notes().projection?.y < y,initial.outer);
  const end = await page.evaluate(() => [notes() === initialNotes,notes().firstChild.scrollTop,
    notes().projection.y]);
  assert.deepEqual(end,[true,initial.top+12,initial.outer-28]);
  await mouse.click(628,495);
  await page.waitForFunction(() => notes().firstChild.style.scrollSnapType === "y mandatory");
}

async function scrollTest(page,wheel) {
  await page.mouse.move(144,142);
  await page.waitForTimeout(300);
  const before = await page.evaluate(() => [uploads,editor().projection.y]);
  await page.evaluate(() => addEventListener("wheel", e => { window.delta = e.deltaY; }, {capture:true,once:true}));
  await wheel(65);
  await page.waitForFunction(() => editor().projection.clip.y > 0);
  const after = await page.evaluate(() => [uploads,editor().projection,delta]);
  assert.equal(after[0],before[0],"pure scrolling must not upload a texture");
  assert.ok(Math.abs(before[1]-after[1].y-after[2]) < 1);
  assert.ok(Math.abs(after[1].clip.y+after[1].y-24) < 1);
  await page.mouse.move(137,284);
  const position = await page.evaluate(() => notes().projection.y);
  await wheel(50);
  await page.waitForFunction(() => notes().firstChild.scrollTop > 0);
  assert.equal(await page.evaluate(() => notes().projection.y),position);
  await page.evaluate(() => { notes().firstChild.scrollTop = 1000; });
  await wheel(100);
  await page.waitForFunction(() => editor().inert && notes().projection.y < 190);
  await page.mouse.move(120,102);
  await wheel(-360);
  await page.waitForFunction(() => !editor().inert && editor().projection.clip.y === 0);
  await page.evaluate(() => {
    window.loss = document.querySelector("canvas").getContext("webgl2").getExtension("WEBGL_lose_context");
    loss.loseContext();
  });
  await page.waitForFunction(() => editor().inert);
  await page.waitForTimeout(150);
  await page.evaluate(() => loss.restoreContext());
  await page.waitForFunction(() => !editor().inert);
  await page.mouse.click(136,168);
  await page.keyboard.type("again");
  assert.equal(await page.evaluate(() => editor().querySelector("input").value),"again");
}

try {
  console.log(browser.browserType().name(), browser.version());
  await run("webgl2", 1, editorTest);
  await run("webgl2", 1, pendingGeometryTest);
  await run("webgl2", 1, layerTest);
  await run("webgl2", 1, virtualTest);
  await run("webgl2", 1, isolationTest);
  if (process.env.STRESS) await run("webgl2", 1, soakTest);
  await run("webgl2", 1, managedScrollTest);
  if (cdp) await run("webgl2", 1, densityTest);
  await run("webgl2", 1.25, scrollTest);
  if (cdp) await run("webgl2", 1.5, touchPanTest);
  await run("webgl2", 2, async function touch(page) {
    await page.touchscreen.tap(288,172);
    await page.waitForFunction(() => editor().offsetHeight > 96);
  });
  await run("raster", 1, fallbackTest);
  await run("webgl2", 1, fallbackTest, true);
  await run("webgl2", 1, uploadErrorTest);
  await closeWhileLoading();
  if (process.env.TEST_WEBGPU) {
    await run("webgpu", 1, editorTest);
    if (cdp) await run("webgpu", 1, densityTest);
  }
} finally {
  await browser.close();
  server.close();
}
