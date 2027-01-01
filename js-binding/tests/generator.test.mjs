import test from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, writeFileSync, rmSync, cpSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { spawnSync } from "node:child_process"
import { generateReact } from "../packages/react/generate.mjs"
import { createElement } from "react"
import { renderToString } from "react-dom/server"
import { Rating } from "../dist/widgets/react/index.mjs"

test("SSR leaves a stable, empty host without instantiating Wasm", () => {
  assert.equal(
    renderToString(createElement(Rating, { className: "score", value: 2, onChange() {} })),
    '<div class="score"></div>',
  )
})

test("React generation needs only a published schema and no Scoop, UI binaries or source", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "scoop-react-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  cpSync("dist/widgets/schema", join(dir, "schema"), { recursive: true })
  cpSync("dist/widgets/package.json", join(dir, "package.json"))
  cpSync("dist/widgets/binding.json", join(dir, "binding.json"))
  const cmd = spawnSync(
    process.execPath,
    ["packages/ui-generator/cli.mjs", "generate", "react", "--from", dir, "--out", dir + "-react"],
    { encoding: "utf8", env: { PATH: "" } },
  )
  assert.equal(cmd.status, 0, cmd.stderr)
  const adapter = dir + "-react"
  t.after(() => rmSync(adapter, { recursive: true, force: true }))
  for (const f of ["index.d.mts", "index.mjs", "runtime.mjs"])
    assert.equal(
      readFileSync(join(adapter, f), "utf8").replaceAll("@generated/widgets/dom", "../dom/index.mjs"),
      readFileSync("dist/widgets/react/" + f, "utf8"),
    )
  const types = join(dir, "schema/types.json")
  const data = readFileSync(types)
  writeFileSync(types, data + "\n")
  assert.throws(() => generateReact(dir, adapter), /mismatched widget binding/)
  writeFileSync(types, data)
  const spec = JSON.parse(readFileSync(join(dir, "schema/widgets.json")))
  spec.widgets[0].inputs.push({ name: "ref", type: "string", required: false })
  writeFileSync(join(dir, "schema/widgets.json"), JSON.stringify(spec))
  assert.throws(() => generateReact(dir), /collision/)
  spec.schema = 2
  writeFileSync(join(dir, "schema/widgets.json"), JSON.stringify(spec))
  assert.throws(() => generateReact(dir), /Unsupported/)
})
