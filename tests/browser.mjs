import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { chromium } from "playwright-core";
import { PNG } from "pngjs";

const site = resolve("target/site");
const types = { ".html": "text/html; charset=utf-8", ".wasm": "application/wasm",
  ".mjs": "text/javascript", ".json": "application/json", ".ttf": "font/ttf" };
const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  const file = resolve(site, url.pathname === "/" ? "index.html" : url.pathname.slice(1));
  try {
    if (!file.startsWith(site + sep)) throw Error("Outside site");
    const bytes = await readFile(file);
    response.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream" });
    response.end(bytes);
  } catch {
    response.writeHead(404).end();
  }
});
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: process.env.CI ? ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] : []
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const url = "http://127.0.0.1:" + server.address().port;

async function run(renderer, ratio, test, unsupported = false) {
  const name = renderer + "-" + ratio + "-" + test.name + (unsupported ? "-fallback" : "");
  const page = await browser.newPage({ viewport: {width: 900, height: 640},
    deviceScaleFactor: ratio, hasTouch: true });
  const errors = [];
  page.setDefaultTimeout(10000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.addInitScript(disable => {
    const proto = HTMLCanvasElement.prototype;
    if (disable) proto.captureElementImage = undefined;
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
    window.uploads = 0;
    for (const [object,key] of [[WebGL2RenderingContext.prototype,"texElementSubImage2D"],
        [window.GPUQueue?.prototype,"drawElementImageToTexture"]]) {
      const fn = object?.[key];
      if (fn) object[key] = function(...args) { window.uploads++; return fn.apply(this,args); };
    }
    window.editor = () => document.querySelector("[data-scoop-html=editor]");
    window.notes = () => document.querySelector("[data-scoop-html=notes]");
  }, unsupported);
  try {
    await page.goto(url + "/?renderer=" + renderer);
    await page.waitForFunction(() => !!window.app);
    assert.equal(await page.evaluate(() => app.renderer), renderer);
    assert.equal(await page.locator("canvas").count(), 1);
    if (!unsupported && renderer !== "raster")
      await page.waitForFunction(() => editor()?.projection && !editor().inert &&
        notes()?.projection && !notes().inert && editor().offsetHeight === 96);
    else {
      assert.equal(await page.locator("[drawable]").count(), 0);
      assert.equal(await page.evaluate(() => uploads), 0);
    }
    await test(page);
    const exit = await page.evaluate(async () => { app.close(); return await app.done; });
    assert.equal(exit, 0);
    assert.equal(await page.locator("[drawable]").count(), 0);
    assert.equal(await page.locator("canvas").getAttribute("content"), null);
    assert.deepEqual(errors, []);
    console.log("PASS", name);
  } catch (error) {
    console.error("FAIL", name, errors, await page.locator("p").textContent());
    await page.screenshot({path:"target/failure-" + name + ".png"});
    throw error;
  } finally {
    await page.close();
  }
}

async function sample(page, x, y) {
  const image = PNG.sync.read(await page.screenshot({scale:"css"}));
  const start = (image.width*y+x)*4;
  return Array.from(image.data.subarray(start,start+3));
}
async function editorTest(page) {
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
  await keyboard.press("Escape");
  await page.waitForFunction(() => !editor().inert && !notes().inert);
  await mouse.click(630,287);
  await page.waitForFunction(() => !editor());
  await mouse.click(630,287);
  await page.waitForFunction(() => editor()?.projection && !editor().inert);
  assert.equal(await page.evaluate(() => editor() !== original && !original.isConnected), true);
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
  await page.keyboard.insertText("输入");
  assert.equal(await page.evaluate(() => editor().querySelector("input").value),"输入");
  // Exercise shutdown while native focus is still inside the drawable.
}

async function virtualTest(page) {
  await page.mouse.click(622,443);
  await page.waitForFunction(() => !editor() && document.querySelector("[data-scoop-html=row]:not([inert])"));
  await page.mouse.move(150,138);
  for (const [dy, index] of [[6000,100],[60000,999],[-60000,0],[120,8],[-120,0]]) {
    await page.mouse.wheel(0,dy);
    await page.waitForFunction(i => [...document.querySelectorAll("[data-scoop-html=row]")]
      .some(el => !el.inert && el.textContent === "HTML row " + i), index);
    const counts = await page.evaluate(() => {
      const rows = [...document.querySelectorAll("[data-scoop-html=row]")];
      return [rows.length, rows.filter(el => !el.inert).length];
    });
    assert.ok(counts[0] <= 13 && counts[1] <= 8, "viewport plus overscan and three retained rows");
  }
}

async function scrollTest(page) {
  await page.mouse.move(144,142);
  await page.waitForTimeout(300);
  const before = await page.evaluate(() => [uploads,editor().projection.y]);
  await page.evaluate(() => addEventListener("wheel", e => { window.delta = e.deltaY; }, {capture:true,once:true}));
  await page.mouse.wheel(0,65);
  await page.waitForFunction(() => editor().projection.clip.y > 0);
  const after = await page.evaluate(() => [uploads,editor().projection,delta]);
  assert.equal(after[0],before[0],"pure scrolling must not upload a texture");
  assert.ok(Math.abs(before[1]-after[1].y-after[2]) < 1);
  assert.ok(Math.abs(after[1].clip.y+after[1].y-24) < 1);
  await page.mouse.move(137,284);
  const position = await page.evaluate(() => notes().projection.y);
  await page.mouse.wheel(0,50);
  await page.waitForFunction(() => notes().firstChild.scrollTop > 0);
  assert.equal(await page.evaluate(() => notes().projection.y),position);
  await page.evaluate(() => { notes().firstChild.scrollTop = 1000; });
  await page.mouse.wheel(0,100);
  await page.waitForFunction(() => editor().inert && notes().projection.y < 190);
  await page.mouse.move(120,102);
  await page.mouse.wheel(0,-360);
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
  console.log("Chromium", browser.version());
  await run("webgl2", 1, editorTest);
  await run("webgl2", 1, layerTest);
  await run("webgl2", 1, virtualTest);
  await run("webgl2", 1.25, scrollTest);
  await run("webgl2", 2, async page => {
    await page.touchscreen.tap(288,172);
    await page.waitForFunction(() => editor().offsetHeight > 96);
  });
  await run("raster", 1, async () => {});
  await run("webgl2", 1, async () => {}, true);
  if (process.env.TEST_WEBGPU) await run("webgpu", 1, editorTest);
} finally {
  await browser.close();
  server.close();
}
