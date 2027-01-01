import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { PNG } from "pngjs";
import { siteServer } from "./site.mjs";

const server = siteServer("target/react-studio");
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: process.env.CI ? ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] : []
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const url = "http://127.0.0.1:" + server.address().port;
const modifier = process.platform === "darwin" ? "Meta" : "Control";

async function test(renderer, scale) {
  const page = await browser.newPage({viewport:{width:1372, height:852}, deviceScaleFactor:scale});
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error") errors.push(message.text());
  });
  const waitValue = (label, value) => page.waitForFunction(([label, value]) =>
    document.querySelector('[aria-label="' + label + '"]')?.value === value, [label, String(value)]);
  const control = label => page.locator('[aria-label="' + label + '"]');
  const drag = async (x, y, u, v) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(u, v, {steps:10});
    await page.mouse.up();
  };
  try {
    await page.goto(url + "/?renderer=" + renderer);
    await page.waitForFunction(() => window.app && document.querySelectorAll("canvas [drawable]:not([inert])").length === 2);
    assert.equal(await page.evaluate(() => app.renderer), renderer);
    assert.equal(await page.locator("canvas").count(), 1);
    await waitValue("主标题", "SANTORINI");
    assert.ok(await control("撤销").isDisabled());
    await control("落日蓝").click();

    // Scoop drag -> React. One drag is exactly one undo step.
    await drag(696, 297, 594, 229);
    await waitValue("水平", 49);
    await waitValue("垂直", 16);
    await control("撤销").click();
    await waitValue("水平", 69);
    assert.ok(await control("撤销").isDisabled());
    await control("重做").click();
    await waitValue("垂直", 16);

    // React controls -> Scoop -> React, including genuine keyboard input.
    await control("主标题").click();
    await page.keyboard.press(modifier + "+a");
    await page.keyboard.insertText("爱琴海");
    await control("暮光紫").click();
    await page.waitForFunction(() => document.querySelector('[aria-label=暮光紫]').ariaPressed === "true");
    await page.getByRole("switch", {name:"帆船"}).click();
    await page.waitForFunction(() => document.querySelector('[role=switch]').ariaChecked === "false");
    await control("大小").hover();
    const track = await control("大小").boundingBox();
    await drag(track.x + track.width / 2, track.y + 13, track.x + track.width - 6, track.y + 13);
    await waitValue("大小", 28);
    await page.keyboard.press(modifier + "+z");
    await waitValue("大小", 17);

    // Export is a fresh, unscaled render, including the newly moved sun.
    const pending = page.waitForEvent("download");
    await control("导出 PNG").click();
    const download = await pending;
    assert.equal(download.suggestedFilename(), "santorini-poster.png");
    const png = PNG.sync.read(await readFile(await download.path()));
    assert.deepEqual([png.width, png.height], [1200,1600]);
    const i = 4 * (png.width * 256 + 588);
    const [r, g, b, a] = png.data.slice(i, i+4);
    assert.ok(r > 215 && g < 165 && b < 125 && a === 255, "edited sun in PNG");

    await page.getByText("联动记录", {exact:true}).click();
    await page.waitForFunction(() => document.querySelector(".trace")?.textContent.includes("爱琴海"));
    assert.ok(await page.locator(".trace .out").count() > 0);
    await page.getByText("清空", {exact:true}).click();
    await page.waitForFunction(() => !document.querySelector(".trace li"));
    await page.mouse.click(85,431);
    await page.waitForFunction(() => document.querySelector(".trace")?.textContent.includes("ALPS"));
    await page.getByText("设计参数", {exact:true}).click();
    await waitValue("主标题", "ALPS");
    assert.equal(await page.getByRole("switch", {name:"木屋"}).count(), 1);
    await page.mouse.click(85,642);
    await waitValue("主标题", "SAHARA");
    await control("水平").click({position:{x:4,y:13}});
    await waitValue("水平", 12);
    await control("随机灵感").click();
    await page.waitForFunction(() => Number(document.querySelector('[aria-label=水平]').value) >= 20);
    await page.getByText("重置", {exact:true}).click();
    await waitValue("水平", 60);

    // Resizing keeps both React mounts alive and the short inspector scrolls.
    const title = await control("主标题").elementHandle();
    await page.setViewportSize({width:390, height:844});
    await page.waitForFunction(() => document.querySelector(".panel-root").offsetWidth === 390);
    await page.mouse.click(64,90);
    await waitValue("主标题","SANTORINI");
    assert.ok(await title.evaluate(node => node.isConnected));
    await page.mouse.move(240,728);
    await page.mouse.wheel(0,620);
    await page.waitForFunction(() => document.querySelector(".panel-root").scrollTop > 300);
    assert.equal(await page.evaluate(async () => { app.close(); return await app.done; }), 0);
    assert.equal(await page.locator("[drawable]").count(), 0);
    assert.deepEqual(errors, []);
    console.log("PASS Poster Lab", renderer, scale + "x");
  } catch (error) {
    await page.screenshot({path:"target/failure-poster-" + renderer + ".png"}).catch(() => {});
    console.error(errors, await page.locator("body").innerText().catch(() => ""));
    throw error;
  } finally {
    await page.close();
  }
}
try {
  await test("webgl2", 1);
  if (process.env.TEST_WEBGPU) await test("webgpu", 2);
} finally {
  await browser.close();
  server.close();
}
