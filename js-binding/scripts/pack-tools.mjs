import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

process.chdir(fileURLToPath(new URL("../", import.meta.url)))
const out = resolve("target/npm-tools")
mkdirSync(out, { recursive: true })
const sources = {
  "js-bridge": {
    generator: [
      "cli.mjs",
      "index.mjs",
      "index.d.mts",
      "core.mjs",
      "project.mjs",
      "commands.mjs",
      "surface.mjs",
      "bundle.mjs",
      "output.mjs",
      "service.mjs",
      "package.mjs",
    ],
    runtime: ["session.mjs", "value.mjs", "client.mjs", "assets.mjs"],
  },
  "ui-bridge": {
    "ui-generator": ["cli.mjs", "widgets.mjs"],
    dom: ["host.mjs", "host.d.mts"],
    react: ["generate.mjs", "runtime.mjs"],
  },
}
const artifacts = {}
for (const [name, dirs] of Object.entries(sources)) {
  const stage = mkdtempSync(join(out, ".stage-"))
  try {
    const files = new Set()
    function add(file, source = file) {
      files.add(file)
      mkdirSync(dirname(join(stage, file)), { recursive: true })
      copyFileSync(source, join(stage, file))
    }
    for (const file of ["package.json", "README.md"]) add(file, "npm/" + name + "/" + file)
    for (const file of ["LICENSE-MIT", "LICENSE-APACHE"]) add(file, "../" + file)
    for (const [dir, entries] of Object.entries(dirs))
      for (const file of entries) add("packages/" + dir + "/" + file)

    const pkg = JSON.parse(readFileSync(join(stage, "package.json")))
    if (
      pkg.name !== "@scoop-lang/" + name ||
      (name === "ui-bridge" &&
        pkg.dependencies["@scoop-lang/js-bridge"] !== artifacts["js-bridge"].version)
    )
      throw Error("Inconsistent release metadata: " + name)
    for (const cmd of Object.values(pkg.bin)) chmodSync(join(stage, cmd), 0o755)
    const [result] = JSON.parse(
      execFileSync("npm", [
        "pack",
        stage,
        "--pack-destination",
        out,
        "--offline",
        "--ignore-scripts",
        "--json",
      ]),
    )
    if (result.files.length !== files.size || result.files.some((f) => !files.has(f.path)))
      throw Error("Unexpected npm tarball contents: " + name)
    const sha256 = createHash("sha256")
      .update(readFileSync(join(out, result.filename)))
      .digest("hex")
    artifacts[name] = {
      name: pkg.name,
      version: pkg.version,
      filename: result.filename,
      sha256,
      integrity: result.integrity,
    }
    console.log(result.filename, result.size, "bytes", sha256)
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}
writeFileSync(join(out, "artifacts.json"), JSON.stringify(artifacts, null, 2) + "\n")
