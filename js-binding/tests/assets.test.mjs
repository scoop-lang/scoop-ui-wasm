import test from "node:test"
import assert from "node:assert/strict"
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"
import { entryPath, createClient } from "../dist/scores/index.mjs"
import { copyAssets } from "../dist/scores/assets.mjs"
import { metadata, replaceOutput, compatible } from "#generator"
import { compareGraphs } from "../packages/generator/project.mjs"

function directory(t) {
  const root = mkdtempSync(join(tmpdir(), "scoop-assets-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test("copied Wasm stays relocatable and a different file cannot replace a verified asset", async (t) => {
  const publicDir = directory(t)
  const result = await copyAssets({ publicDir })
  assert.equal(result.service, entryPath)
  const entry = join(publicDir, entryPath)
  const client = await createClient({ entry: pathToFileURL(entry) })
  try {
    assert.equal(await client.percent({ value: 2 }), 40)
  } finally {
    client.close()
    await client.done
  }
  assert.deepEqual(await copyAssets({ publicDir }), result)
  await assert.rejects(copyAssets({ publicDir, entries: ["widgets"] }), /Unknown/)
  await assert.rejects(copyAssets({ publicDir, entries: ["service", "service"] }), /unique/)
  writeFileSync(entry, "changed")
  await assert.rejects(copyAssets({ publicDir }), /integrity/)
  assert.equal(readFileSync(entry, "utf8"), "changed")
})

test("two SDK versions deploy together without replacing an older entry", async (t) => {
  const base = directory(t)
  const publicDir = join(base, "site")
  const pkg = join(base, "next")
  cpSync("dist/scores", pkg, { recursive: true })
  for (const name of ["package.json", "binding.json"]) {
    const path = join(pkg, name)
    const data = JSON.parse(readFileSync(path))
    const identity = name === "package.json" ? data : data.package
    identity.version = "2.0.0"
    writeFileSync(path, JSON.stringify(data))
  }
  const { copyAssets: deployNext } = await import(pathToFileURL(join(pkg, "assets.mjs")))
  const old = await copyAssets({ publicDir })
  const next = await deployNext({ publicDir })
  assert.notEqual(old.service, next.service)
  assert.match(next.service, /\/2\.0\.0\//)
  assert.ok(existsSync(join(publicDir, old.service)) && existsSync(join(publicDir, next.service)))
  assert.deepEqual(await copyAssets({ publicDir }), old)
})

test("rejects source tampering, index traversal and destination symlinks", async (t) => {
  const base = directory(t),
    publicDir = join(base, "public"),
    pkg = join(base, "pkg")
  cpSync("dist/scores", pkg, { recursive: true })
  const { copyAssets: copy } = await import(pathToFileURL(join(pkg, "assets.mjs")))
  mkdirSync(publicDir)
  symlinkSync(base, join(publicDir, "scoop-assets"))
  await assert.rejects(copy({ publicDir }), /safe directory/)
  rmSync(join(publicDir, "scoop-assets"))
  const index = join(pkg, "assets.json"),
    data = JSON.parse(readFileSync(index))
  const backup = readFileSync(index)
  data.entries[0].files[0].path = "../outside"
  writeFileSync(index, JSON.stringify(data))
  await assert.rejects(copy({ publicDir }), /Invalid asset index/)
  writeFileSync(index, backup)
  writeFileSync(join(pkg, "service.web/app.wasm"), "changed")
  await assert.rejects(copy({ publicDir }), /integrity/)
  assert.ok(!existsSync(join(publicDir, "scoop-assets")))
})

test("outputs are transactional and unowned directories are preserved", (t) => {
  const base = directory(t),
    out = join(base, "dist")
  mkdirSync(out)
  const existing = join(out, "readme")
  writeFileSync(existing, "keep")
  assert.throws(() => replaceOutput(out, "group:id:0.1.0", () => {}), /unrecognized/)
  writeFileSync(
    join(out, "binding.json"),
    JSON.stringify({ schema: 1, generator: "scoop-js", provider: "group:id:0.1.0" }),
  )
  assert.throws(() => replaceOutput(out, "group:other:0.1.0", () => {}), /different/)
  assert.throws(
    () =>
      replaceOutput(out, "group:id:0.1.0", () => {
        throw Error("broken")
      }),
    /broken/,
  )
  assert.equal(readFileSync(existing, "utf8"), "keep")
  replaceOutput(out, "group:id:0.1.1", (stage) => writeFileSync(join(stage, "new"), "ok"))
  assert.ok(!existsSync(existing))
})

test("rejects publication without metadata, untrusted fields and path-like names", (t) => {
  const file = join(directory(t), "package.json")
  const valid = { name: "@test/sdk", version: "1.0.0", license: "MIT", description: "Package" }
  for (const overrides of [
    { scripts: {} },
    { dependencies: {} },
    { exports: {} },
    { name: "../sdk" },
    { name: "@generated/demo" },
    { version: "latest" },
    { homepage: "file:///tmp" },
  ]) {
    writeFileSync(file, JSON.stringify({ ...valid, ...overrides }))
    assert.throws(() => metadata(file))
  }
  writeFileSync(file, JSON.stringify(valid))
  assert.throws(() => metadata(file), /README/)
  writeFileSync(join(dirname(file), "README.md"), "SDK")
  assert.throws(() => metadata(file), /LICENSE/)
})

test("match exact types and verify the source as well as the selected patch", () => {
  assert.equal(compatible("scoop:scoop.js:0.1.2", "scoop:scoop.js", "0.1"), true)
  assert.equal(compatible("other:scoop.js:0.1.0", "scoop:scoop.js", "0.1"), false)
  assert.throws(() => compatible("scoop:scoop.js:0.2.0", "scoop:scoop.js", "0.1"), /Unsupported/)
  const graph = (identity) =>
    new Map([["scoop:scoop.js", { coordinate: "scoop:scoop.js:0.1.0", kind: "registry", identity }]])
  assert.throws(() => compareGraphs(graph("a"), graph("b"), "widgets"), /resolves/)
})

test("entry load errors identify the missing module without revealing URL credentials", async () => {
  await assert.rejects(
    createClient({ entry: "https://example.invalid/app.mjs?token=private-value" }),
    (error) => {
      assert.equal(error.code, "LOAD")
      assert.match(error.message, /example\.invalid\/app\.mjs/)
      assert.doesNotMatch(error.message, /private-value/)
      return true
    },
  )
})
