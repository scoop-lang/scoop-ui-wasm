import assert from "node:assert/strict";
import { chromium, firefox } from "playwright-core";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";

const types = { ".html": "text/html; charset=utf-8", ".wasm": "application/wasm",
  ".mjs": "text/javascript", ".js": "text/javascript", ".css": "text/css",
  ".otf": "font/otf", ".json": "application/json", ".ttf": "font/ttf" };
export function siteServer(directory) {
  const site = resolve(directory);
  return createServer(async (request, response) => {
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
}

// Exercise the real GPU adapter in a headed session when requested.
export async function launchBrowser() {
  const browser = process.env.TEST_FIREFOX ? await firefox.launch({headless:!process.env.TEST_WEBGPU}) :
    await chromium.launch({
      executablePath: process.env.CHROME_PATH || undefined,
      args: process.env.CI ? ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] : []
    });
  const session = await browser.newBrowserCDPSession().catch(() => null);
  await session?.detach();
  return {browser, cdp:!!session};
}

// Playwright wheel units can depend on the host display or emulated DPR.
// Measure once on the blank page to send a known number of CSS pixels.
export async function wheelDriver(page) {
  await page.mouse.move(10,10);
  await page.evaluate(() => addEventListener("wheel", e => { window.dy = e.deltaY; }, {once:true}));
  await page.mouse.wheel(0,100);
  await page.waitForFunction(() => window.dy);
  const scale = await page.evaluate(() => 100 / window.dy);
  return dy => page.mouse.wheel(0,dy * scale);
}

// Geometry commits before the compositor presents the corresponding frame.
export async function presented(page) {
  await page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

// Observe the real module graph from navigation through shutdown.
export async function openExample(page, url, renderer, failingModule) {
  const requests = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/underglass/")) requests.push(path);
  });
  if (failingModule) {
    await page.route("**/underglass/index.js", route => route.fulfill({
      contentType:"text/javascript", body:failingModule
    }));
  }
  await page.addInitScript(({renderer,disable}) => {
    if (disable) HTMLCanvasElement.prototype.captureElementImage = undefined;
    const native = typeof HTMLCanvasElement.prototype.captureElementImage === "function" &&
      (renderer === "webgl2" ? typeof WebGL2RenderingContext.prototype.texElementSubImage2D :
        typeof window.GPUQueue?.prototype.drawElementImageToTexture) === "function";
    window.needsPolyfill = renderer !== "raster" && !native;
  },{renderer,disable:!!failingModule});
  const failure = failingModule && page.waitForEvent("console",
    msg => msg.type() === "warning" && msg.text().includes("HtmlView fallback"));
  await page.goto(url + "/?renderer=" + renderer);
  if (failure) await failure;
  await page.waitForFunction(() => !!window.app);
  assert.equal(await page.evaluate(() => app.renderer), renderer);
  return async () => {
    if (await page.evaluate(() => needsPolyfill))
      assert.equal(requests.filter(path => path === "/underglass/index.js").length, 1);
    else assert.deepEqual(requests, [], "no polyfill downloads for native or Raster");
    assert.equal(await page.locator("[data-hic-host], [drawable]").count(), 0);
  };
}
