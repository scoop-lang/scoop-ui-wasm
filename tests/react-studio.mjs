import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PNG } from "pngjs";
import { siteServer, launchBrowser, openExample, presented, wheelDriver } from "./site.mjs";

const server = siteServer("target/react-studio");
const {browser, cdp} = await launchBrowser();
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const url = "http://127.0.0.1:" + server.address().port;
const modifier = process.platform === "darwin" ? "Meta" : "Control";

async function test(renderer, scale) {
  const page = await browser.newPage({viewport:{width:1372, height:852}, deviceScaleFactor:scale, hasTouch:true});
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error") errors.push(message.text());
  });
  const waitValue = (label, value) => page.waitForFunction(([label, value]) =>
    document.querySelector('[aria-label="' + label + '"]')?.value === value, [label, String(value)]);
  const control = label => page.locator('[aria-label="' + label + '"]');
  const center = async locator => {
    const {x, y, width, height} = await locator.boundingBox();
    return {x:x + width / 2, y:y + height / 2};
  };
  const setMaximum = async (label, max) => {
    const slider = control(label);
    const position = await slider.evaluate(node => ({x:node.offsetWidth-4, y:node.offsetHeight/2}));
    await slider.click({position});
    await waitValue(label,max);
  };
  const drag = async (x, y, u, v) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(u, v, {steps:10});
    await page.mouse.up();
  };
  const sweep = async (label, reverse = false) => {
    const slider = control(label);
    await slider.hover();
    const {x, y, width, height} = await slider.boundingBox();
    // A correct final value alone can hide jumps to an endpoint during capture.
    await slider.evaluate(input => {
      input.samples = [];
      const sample = () => input.samples.push(input.valueAsNumber);
      input.addEventListener("input", sample);
      input.addEventListener("pointerup", () => input.removeEventListener("input", sample), {once:true});
    });
    const left = x + 6, right = x + width - 6;
    await drag(reverse ? right : left, y + height / 2, reverse ? left : right, y + height / 2);
    const values = await slider.evaluate(input => input.samples);
    assert.ok(values.length > 2 && values.every((v, i) =>
      !i || (reverse ? v <= values[i-1] : v >= values[i-1])), label + " jumped: " + values);
  };
  try {
    const wheel = await wheelDriver(page);
    const checkPolyfill = await openExample(page,url,renderer);
    await page.waitForFunction(() => document.querySelectorAll("[data-scoop-html]:not([inert])").length === 3);
    assert.equal(await page.locator("canvas").count(), 1);
    await page.getByText("设计参数", {exact:true}).click();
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
    await page.waitForFunction(() => document.querySelector('.inspector [role=switch]').ariaChecked === "false");
    await sweep("大小");
    await waitValue("大小", 28);
    await page.keyboard.press(modifier + "+z");
    await waitValue("大小", 17);

    // Edit a third React root nested in the poster. The inspector sees Scoop's echo.
    await page.getByRole("button", {name:"票根",exact:true}).click();
    await sweep("旋转", true);
    await waitValue("旋转", -60);
    await page.keyboard.press(modifier + "+z");
    await waitValue("旋转", -7);
    const pass = control("票面姓名");
    const originalInput = await pass.elementHandle();
    await pass.click();
    await page.keyboard.press(modifier + "+a");
    await page.keyboard.insertText("张小满");
    await waitValue("乘客姓名", "张小满");
    await control("乘客姓名").click();
    await page.keyboard.insertText("!");
    await waitValue("票面姓名", "张小满!");
    await page.getByText("联动记录", {exact:true}).click();
    await page.waitForFunction(() => document.querySelector(".trace")?.textContent.includes("张小满"));
    await page.getByRole("button", {name:"票根",exact:true}).click();

    // Scoop hit testing must follow the new pose without remounting the field.
    const origin = await pass.boundingBox();
    const airport = await center(page.locator(".route b").first());
    await drag(airport.x, airport.y, airport.x-8, airport.y-150);
    await page.waitForFunction(y => document.querySelector(".passenger input")
      .getBoundingClientRect().y < y-140, origin.y);
    await control("撤销").click();
    await page.waitForFunction(y => Math.abs(document.querySelector(".passenger input")
      .getBoundingClientRect().y-y)<1, origin.y);

    // Move, scale and rotate the pass, then transform and scroll its parent.
    await control("重做").click();
    await setMaximum("尺寸",145);
    await setMaximum("旋转",60);
    await page.getByText("150%", {exact:true}).click();
    await setMaximum("倾斜",20);
    await page.waitForFunction(() => {
      const [a,b] = [...document.querySelectorAll(".route b")].map(el => el.getBoundingClientRect());
      return Math.abs(Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI - 80) < 0.1;
    });
    const aircraft = page.locator(".aircraft");
    const beforeScroll = await center(aircraft);
    await page.mouse.move(615,359);
    await wheel(88);
    await page.waitForFunction(y => {
      const r = document.querySelector(".aircraft").getBoundingClientRect();
      return r.y + r.height / 2 < y - 80;
    }, beforeScroll.y);

    // Move 38 CSS pixels along the combined 80° axis and 30 across it.
    // Only the along-track component should move React's plane.
    const start = await center(control("飞机位置"));
    const angle = 80 * Math.PI / 180;
    const x = start.x + 38 * Math.cos(angle), y = start.y + 38 * Math.sin(angle);

    // A nearly vertical gesture must still move this horizontal range. Cancelling
    // the touch discards the React preview without editing Scoop's history.
    if (cdp) {
      const session = await page.context().newCDPSession(page);
      const touch = (type, point) => session.send("Input.dispatchTouchEvent",
        {type, touchPoints:point ? [{...point, id:1}] : []});
      await touch("touchStart", start);
      await touch("touchMove", {x,y});
      await page.waitForFunction(({x,y}) => {
        const r = document.querySelector(".aircraft").getBoundingClientRect();
        return Math.hypot(r.x + r.width/2 - x, r.y + r.height/2 - y) < 2;
      }, {x,y});
      await touch("touchCancel");
      await waitValue("飞机位置",50);
      await session.detach();
    }

    await page.mouse.move(start.x,start.y);
    await page.mouse.down();
    await page.mouse.move(x - 30 * Math.sin(angle), y + 30 * Math.cos(angle), {steps:10});
    const flight = await center(aircraft);
    assert.ok(Math.hypot(flight.x-x, flight.y-y) < 2, "aircraft follows the projected route");
    assert.equal(await page.locator(".distance").textContent(), "航程 50%");
    await page.mouse.up();
    const position = await control("飞机位置").inputValue();
    await page.getByText("航程 " + position + "%", {exact:true}).waitFor();
    assert.deepEqual(await center(control("飞机位置")), start, "plane drag leaves the pass in place");
    await page.keyboard.press(modifier + "+z");
    await waitValue("飞机位置",50);
    await page.keyboard.press(modifier + "+Shift+z");
    await waitValue("飞机位置",position);
    await page.keyboard.press("End");
    await page.getByText("航程 100%", {exact:true}).waitFor();

    // Hit the very same point twice. First a circular Scoop stamp, then a React heart.
    await page.getByText("遮挡演示", {exact:true}).click();
    const hit = async (active) => page.waitForFunction(active => {
      const button=document.querySelector(".like");
      const r=button.getBoundingClientRect();
      const x=r.x+r.width/2, y=r.y+r.height/2;
      const target=document.elementFromPoint(x,y);
      return Math.abs(x-741.7)<2 && Math.abs(y-589.2)<2 &&
        (active ? button.contains(target) : target?.hasAttribute("data-scoop-shield"));
    }, active);
    await hit(false);
    await page.mouse.click(742,589);
    await hit(true);
    assert.equal(await control("收藏机票").getAttribute("aria-pressed"),"false");
    await page.mouse.click(742,589);
    await page.waitForFunction(() => document.querySelector(".heart-box").ariaPressed==="true");

    // The part clipped by the print frame cannot intercept pointer events.
    await page.getByText("移到边缘",{exact:true}).click();
    await page.waitForFunction(() => {
      const b=document.querySelector(".like");
      const r=b.getBoundingClientRect();
      return r.x>835;
    });
    const clipped=await control("收藏机票").boundingBox();
    // A projected DOM box may cross the clip. The real pointer must be rejected.
    await page.mouse.click(clipped.x+clipped.width/2,clipped.y+clipped.height/2);
    await pass.click();
    assert.equal(await control("收藏机票").getAttribute("aria-pressed"),"true");
    assert.ok(await originalInput.evaluate(n=>n===document.activeElement));
    await page.getByText("票根归位",{exact:true}).click();
    await waitValue("旋转",-7);
    await page.getByText("200%", {exact:true}).click();
    await page.waitForFunction(w => document.querySelector(".passenger input")
      .getBoundingClientRect().width > w*1.9,origin.width);
    await page.mouse.move(570,717);
    await wheel(-810);
    await page.waitForFunction(() => document.querySelector("[data-scoop-html=ticket]").inert);
    await page.mouse.move(550,431);
    await wheel(810);
    await page.waitForFunction(() => !document.querySelector("[data-scoop-html=ticket]").inert);
    await control("倾斜").click({position:{x:120,y:13}});
    await page.waitForFunction(() => Number(document.querySelector('[aria-label=倾斜]').value)>0);
    await pass.click();
    assert.ok(await originalInput.evaluate(n=>n.isConnected && n===document.activeElement));

    // Export includes the actual React content, independent of the preview transform.
    const pending = page.waitForEvent("download");
    await control("导出 PNG").click();
    const download = await pending;
    assert.equal(download.suggestedFilename(), "santorini-poster.png");
    const png = PNG.sync.read(await readFile(await download.path()));
    assert.deepEqual([png.width, png.height], [1200,1600]);
    const i = 4 * (png.width * 256 + 588);
    const [r, g, b, a] = png.data.slice(i, i+4);
    assert.ok(r > 215 && g < 165 && b < 125 && a === 255, "edited sun in PNG");

    const heart = (480 * png.width + 373) * 8;
    const [red, green, blue] = png.data.slice(heart,heart+3);
    assert.ok(red>140 && green<120 && blue<120, "red React favorite in exported ticket");
    await waitValue("飞机位置",100);
    const plane = (528 * png.width + 313) * 8;
    assert.ok(png.data[plane] < 110 && png.data[plane+1] < 110, "plane at destination in PNG");
    assert.equal(await page.locator("canvas").count(),1);
    await page.getByText("适应窗口",{exact:true}).click();
    await page.getByText("联动记录", {exact:true}).click();
    await control("飞机位置").press("ArrowLeft");
    await page.waitForFunction(() => [...document.querySelectorAll(".trace li")].some(row =>
      row.querySelector(".out") && JSON.parse(row.querySelector("code").textContent).progress === 99));
    await control("清空").click();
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
    await control("重置").click();
    await waitValue("水平", 60);

    // Resizing keeps all React mounts alive and the short inspector scrolls.
    const title = await control("主标题").elementHandle();
    await page.setViewportSize({width:390, height:844});
    await page.waitForFunction(() => document.querySelector(".panel-root").offsetWidth === 390);
    await page.mouse.click(64,90);
    await waitValue("主标题","SANTORINI");
    assert.ok(await title.evaluate(node => node.isConnected));
    assert.ok(await originalInput.evaluate(node => node.isConnected));
    await page.waitForFunction(() =>
      document.querySelector(".panel-root").contains(document.elementFromPoint(240,728)));
    await page.mouse.move(240,728);
    await wheel(620);
    await page.waitForFunction(() => document.querySelector(".panel-root").scrollTop > 300);
    assert.equal(await page.evaluate(async () => { app.close(); return await app.done; }), 0);
    await checkPolyfill();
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

async function previewTest(renderer) {
  const page = await browser.newPage({viewport:{width:1372,height:852}});
  try {
    const checkPolyfill = await openExample(page,url,renderer,
      renderer !== "raster" && 'export function install() { throw Error("installation failed"); }');
    await page.getByRole("button",{name:"选择阿尔卑斯模板"}).waitFor();
    assert.equal(await page.locator("[drawable]").count(),0);
    // The preview remains usable when the React factories could not mount.
    const preview = () => page.screenshot({clip:{x:400,y:200,width:350,height:400}});
    const before = await preview();
    await page.mouse.click(85,431);
    await presented(page);
    assert.ok(!before.equals(await preview()), "switching templates updates the Scoop preview");
    assert.equal(await page.evaluate(async () => { app.close(); return await app.done; }), 0);
    await checkPolyfill();
    console.log("PASS Poster Lab preview",renderer);
  } finally {
    await page.close();
  }
}
try {
  await test("webgl2", 1);
  if (process.env.TEST_WEBGPU) await test("webgpu", 2);
  await previewTest("webgl2");
  await previewTest("raster");
} finally {
  await browser.close();
  server.close();
}
