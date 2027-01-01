// Exercise the packed tools as an external author, with no checkout-relative imports.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

process.chdir(fileURLToPath(new URL("../", import.meta.url)))
const root = realpathSync(mkdtempSync(join(tmpdir(), "scoop author ")))
const tools = resolve("target/npm-tools")
const products = resolve("target/npm-products")
mkdirSync(products, { recursive: true })
const file = (p) => join(root, p)
function write(p, value) {
  mkdirSync(dirname(file(p)), { recursive: true })
  writeFileSync(file(p), typeof value === "string" ? value : JSON.stringify(value))
}
const read = (p) => JSON.parse(readFileSync(p))
function run(cmd, ...args) {
  return execFileSync(cmd, args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
    stdio: ["ignore", "pipe", "inherit"],
  })
}
const npm = (...args) => run("npm", ...args, "--no-audit", "--no-fund", "--ignore-scripts", "--offline")
const hash = (path) => createHash("sha256").update(readFileSync(path)).digest("hex")
const toolDir = file("node_modules/@scoop-lang")
function permissions(writable) {
  if (!existsSync(toolDir)) return
  for (const f of readdirSync(toolDir, { recursive: true, withFileTypes: true }))
    if (f.isDirectory()) chmodSync(join(f.parentPath, f.name), writable ? 0o755 : 0o555)
    else if (!writable) chmodSync(join(f.parentPath, f.name), f.name === "cli.mjs" ? 0o555 : 0o444)
}
function publishInfo(name, version, extra = {}) {
  const dir = "publishing/" + name
  write(dir + "/package.json", {
    name: "@test/" + name,
    version,
    description: "Wasm GC fixture",
    license: "MIT",
    ...extra,
  })
  write(dir + "/README.md", "# " + name)
  copyFileSync("../LICENSE-MIT", file(dir + "/LICENSE"))
  return dir + "/package.json"
}
function pack(name) {
  const dir = file("out/" + name)
  const [result] = JSON.parse(npm("pack", dir, "--pack-destination", products, "--json"))
  const paths = new Set(result.files.map((f) => f.path))
  for (const p of paths) {
    assert.doesNotMatch(
      p,
      /^(?:target|node_modules)\/|\.scoop-output-|\.scoop$|Cone\.(toml|lock)$|^api\/package.json$/,
    )
    if (/\.(json|mjs|mts)$/.test(p)) assert.ok(!readFileSync(join(dir, p), "utf8").includes(root))
  }
  const dest = join(products, result.filename)
  const unpacked = file("check/" + name)
  mkdirSync(unpacked, { recursive: true })
  run("tar", "-xzf", dest, "-C", unpacked)
  for (const { path } of result.files)
    assert.equal(hash(join(dir, path)), hash(join(unpacked, "package", path)))
  for (const path of [
    "LICENSE",
    "README.md",
    "binding.json",
    "licenses/scoop-lang/js-bridge/LICENSE-MIT",
  ])
    assert.ok(paths.has(path), path)
  if (name !== "react") {
    for (const entry of read(join(dir, "assets.json")).entries)
      for (const asset of entry.files)
        assert.equal(hash(join(unpacked, "package", asset.path)), asset.sha256)
  } else assert.ok(![...paths].some((path) => path.includes(".web/")))
  console.log("Verified", result.filename, result.size, "bytes")
  return dest
}

try {
  const artifacts = read(join(tools, "artifacts.json"))
  const tarballs = Object.values(artifacts).map((record) => {
    const path = join(tools, record.filename)
    assert.equal(hash(path), record.sha256)
    return path
  })
  write("package.json", { private: true, type: "module" })
  // The initial install may need the registry metadata for smol-toml on a fresh runner.
  run("npm", "install", "--ignore-scripts", "--no-audit", "--no-fund", "--prefer-offline", tarballs[0])
  assert.ok(!existsSync(join(toolDir, "ui-bridge")))
  assert.ok(!existsSync(file("node_modules/react")))
  const js = file("node_modules/.bin/scoop-js")
  const ui = file("node_modules/.bin/scoop-ui-js")
  assert.match(run(js, "--version"), /scoop-js /)
  write(
    "author.mts",
    `import { openProvider, inspect, selectExports, planService, buildEntry, assemblePackage, toolchain } from "@scoop-lang/js-bridge/generator"
export function build(project: string) {
  const config = openProvider({ project })
  const surface = inspect(config)
  const plan = planService(surface, selectExports(surface))
  const delivery = buildEntry(config, surface, plan)
  return assemblePackage(config, [{ plan, delivery }], toolchain())
}
`,
  )
  run(
    resolve("node_modules/.bin/tsc"),
    "--strict",
    "--noEmit",
    "--module",
    "NodeNext",
    "--target",
    "ES2022",
    "author.mts",
  )
  npm("install", ...tarballs)
  permissions(false)

  // Forward to the real driver and count links separately from .slib queries and Bundle plans.
  const driver = run("sh", "-c", "command -v scoop").trim()
  write(
    "bin/scoop",
    `#!/bin/sh
printf '%s\\n' "$*" >> "$TRACE"
exec "$DRIVER" "$@"
`,
  )
  chmodSync(file("bin/scoop"), 0o755)
  process.env.DRIVER = driver
  process.env.TRACE = file("driver.log")
  process.env.PATH = file("bin") + ":" + process.env.PATH

  cpSync("examples/scores/src", file("scores/src"), { recursive: true })
  copyFileSync("examples/scores/Cone.toml", file("scores/Cone.toml"))
  const scores = publishInfo("scores", "1.0.0")
  const options = ["--project", "scores"]
  const names = (flags) => JSON.parse(run(js, "inspect", ...options, ...flags)).map((m) => m.name)
  const serviceNames = names([])
  assert.ok(serviceNames.includes("percent"))
  assert.deepEqual(names(["--source", "--offline"]), serviceNames)
  run(js, "build", ...options, "--out", "out/scores", "--npm-manifest", scores)
  assert.ok(!existsSync(file("scores/Cone.lock")))
  pack("scores")

  cpSync("tests/fixtures/mixed", file("mixed"), { recursive: true })
  run("scoop", "pm", "resolve", "mixed/provider", "--target", "wasm32-unknown-wasmgc")
  const originals = ["mixed/Cone.lock", "mixed/Cone.toml", "mixed/provider/Cone.toml"]
  const before = originals.map((p) => hash(file(p)))
  const reviews = publishInfo("reviews", "1.2.3", {
    scoopNotices: { "widgets.web/palette.txt": "NOTICE.txt" },
  })
  copyFileSync(file("mixed/provider/NOTICE.txt"), file("publishing/reviews/NOTICE.txt"))
  write("palette.txt", "Coral")
  run(
    ui,
    "build",
    "--project",
    "mixed/provider",
    "--out",
    "out/reviews",
    "--work-dir",
    "work",
    "--bundle-config",
    "widgets=mixed/widgets.toml",
    "--resource",
    "palette.txt",
    "--npm-manifest",
    reviews,
  )
  assert.deepEqual(
    originals.map((p) => hash(file(p))),
    before,
  )
  const base = file("out/reviews")
  const binding = read(join(base, "binding.json"))
  assert.equal(binding.provider, "sample:reviews:0.4.2")
  assert.deepEqual(
    binding.entries.map((e) => e.id),
    ["widgets", "service"],
  )
  const widget = read(join(base, "widgets.web/resources.json"))
  assert.deepEqual(widget.sort(), ["labels.txt", "palette.txt", "widget-only.txt"])
  assert.deepEqual(read(join(base, "api/service.web/resources.json")), ["labels.txt"])
  assert.ok(!existsSync(join(base, "api/package.json")))
  const commands = readFileSync(process.env.TRACE, "utf8").trim().split("\n")
  assert.equal(
    commands.filter((line) => line.startsWith("build ") && !line.includes("--emit-slib")).length,
    3,
  )
  assert.equal(
    commands.filter(
      (line) =>
        line.startsWith("bundle ") &&
        !line.startsWith("bundle plan ") &&
        line.includes("--build-result"),
    ).length,
    3,
  )
  // An offline rebuild must remove old generated files without touching the authoring library.
  const beforeOffline = hash(file("out/scores/assets.json"))
  write("out/scores/stale.mjs", "obsolete")
  run(js, "build", ...options, "--offline", "--out", "out/scores", "--npm-manifest", scores)
  assert.equal(hash(file("out/scores/assets.json")), beforeOffline)
  assert.ok(!existsSync(file("out/scores/stale.mjs")))
  const assets = hash(join(base, "assets.json"))
  run(ui, "generate", "react", "--from", base)
  assert.equal(hash(join(base, "assets.json")), assets)
  const artifact = pack("reviews")
  npm("install", artifact)
  run(
    ui,
    "generate",
    "react",
    "--from",
    "node_modules/@test/reviews",
    "--out",
    "out/react",
    "--npm-manifest",
    publishInfo("react", "2.0.0"),
  )
  pack("react")
  console.log("Verified read-only tools, one link and bundle per entry and an offline rebuild")
} finally {
  permissions(true)
  rmSync(root, { force: true, recursive: true })
}
