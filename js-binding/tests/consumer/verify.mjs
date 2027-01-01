// Run in a separate job with only Node, the three product tarballs and this Vite fixture.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs"
import { join, resolve } from "node:path"
import { chromium } from "playwright-core"
import { build, preview } from "vite"

const dir = resolve(process.argv[2])
const archives = readdirSync(dir)
  .filter((f) => f.endsWith(".tgz"))
  .map((f) => join(dir, f))
assert.equal(archives.length, 3)
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: "inherit" })
run(
  "npm",
  "install",
  "--ignore-scripts",
  "--no-save",
  "--no-audit",
  "--no-fund",
  "--offline",
  ...archives,
)
assert.ok(!existsSync("node_modules/@scoop-lang/js-bridge"))
const { copyAssets } = await import("@test/reviews/assets")
const { entryPath: widget } = await import("@test/reviews/dom")
const { entryPath: service } = await import("@test/reviews/api")
rmSync("public/scoop-assets", { force: true, recursive: true })
run(
  "node_modules/.bin/tsc",
  "--strict",
  "--module",
  "ESNext",
  "--moduleResolution",
  "Bundler",
  "--target",
  "ES2022",
  "--skipLibCheck",
  "--jsx",
  "react-jsx",
  "--noEmit",
  "--types",
  "vite/client",
  "app.tsx",
  "usage.mts",
)
run(process.execPath, "usage.mts")
assert.ok(existsSync(join("public", widget)) && !existsSync(join("public", service)))
assert.deepEqual(await copyAssets({ publicDir: "public" }), { widgets: widget, service })
assert.deepEqual(await copyAssets({ publicDir: "public", entries: ["service"] }), { service })
assert.ok(!readFileSync(join("public", service, "../resources.json"), "utf8").includes("widget-only"))
const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
const browser = await chromium.launch({
  headless: true,
  executablePath: existsSync(chrome) ? chrome : undefined,
  args: ["--enable-unsafe-swiftshader"],
})
try {
  for (const base of ["/", "/shop/"]) {
    await build({ base, build: { target: "esnext" }, logLevel: "warn" })
    const server = await preview({ base, preview: { host: "127.0.0.1", port: 0 }, logLevel: "warn" })
    const page = await browser.newPage()
    const errors = [],
      wasm = []
    page.on("pageerror", (error) => errors.push(error.message))
    page.on("response", (r) => {
      const path = new URL(r.url()).pathname
      if (path.endsWith(".wasm")) {
        wasm.push(path)
        if (!r.ok() || !r.headers()["content-type"]?.includes("application/wasm"))
          errors.push("Failed response " + path)
      }
    })
    try {
      await page.goto(server.resolvedUrls.local[0])
      await page.waitForFunction(
        () => document.querySelector("canvas")?.style.visibility === "visible",
        null,
        { timeout: 20000 },
      )
      assert.equal(await page.locator("output").innerText(), "60%")
      await page.locator("canvas").click({ position: { x: 24, y: 20 } })
      await page.waitForFunction(() => document.querySelector("output").textContent !== "60%", null, {
        timeout: 4000,
      })
      assert.equal(new Set(wasm).size, 4)
      assert.ok(wasm.every((path) => path.startsWith(base + "scoop-assets/test/reviews/1.2.3/")))
      assert.deepEqual(errors, [])
      console.log("Vite and React 18 interaction passed at", base)
      if (base === "/shop/") {
        for (const [status, contentType] of [
          [404, "text/plain"],
          [200, "text/html"],
          [200, "application/octet-stream"],
        ]) {
          const broken = await browser.newPage()
          try {
            await broken.route("**/service.web/app.mjs", (request) =>
              request.fulfill({ status, contentType, body: "unexpected response" }),
            )
            const failure = broken.waitForEvent("pageerror", { timeout: 7000 })
            await broken.goto(server.resolvedUrls.local[0])
            assert.match((await failure).message, /Cannot load Scoop module: .*service\.web\/app\.mjs/)
          } finally {
            await broken.close()
          }
        }
        console.log("Missing, HTML fallback and incorrect MIME errors name the affected entry")
      }
    } catch (error) {
      console.error({ errors, wasm })
      throw error
    } finally {
      await page.close()
      await server.close()
    }
  }
} finally {
  await browser.close()
}
