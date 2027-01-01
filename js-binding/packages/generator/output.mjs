import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
} from "node:fs"
import { basename, dirname, join, resolve, sep } from "node:path"
import { randomUUID } from "node:crypto"
import { read, write } from "./core.mjs"
import { parts, prefix } from "../runtime/assets.mjs"

const stat = (file) => lstatSync(file, { throwIfNoEntry: false })
const allowed = new Set([
  "name",
  "version",
  "description",
  "license",
  "repository",
  "homepage",
  "keywords",
  "private",
  "publishConfig",
  "scoopNotices",
])

export function metadata(file, defaults) {
  const input = file ? read(file) : { ...defaults, private: true }
  for (const key of Object.keys(input))
    if (!allowed.has(key)) throw Error("Unsupported npm field: " + key)
  const { scoopNotices = {}, ...pkg } = input
  prefix(pkg, { digest: "0".repeat(64) })
  if (typeof pkg.private !== "boolean" && pkg.private !== undefined) throw Error("Invalid private flag")
  if (
    !pkg.private &&
    (pkg.name.startsWith("@generated/") || !pkg.description?.trim() || !pkg.license?.trim())
  )
    throw Error("Public packages need a name, description and license")
  if (typeof pkg.private !== "boolean") pkg.private = false
  if (pkg.keywords && (!Array.isArray(pkg.keywords) || pkg.keywords.some((k) => typeof k !== "string")))
    throw Error("Invalid keywords")
  if (
    pkg.publishConfig &&
    (Object.keys(pkg.publishConfig).some((k) => !["registry", "access"].includes(k)) ||
      !["public", "restricted", undefined].includes(pkg.publishConfig.access))
  )
    throw Error("Invalid publishConfig")
  for (const link of [
    pkg.homepage,
    pkg.publishConfig?.registry,
    pkg.repository?.url ?? pkg.repository,
  ]) {
    if (link === undefined) continue
    const url = new URL(link)
    if (
      !["https:", "git+https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw Error("Use a credential-free HTTPS URL in npm metadata")
  }
  if (
    typeof pkg.repository === "object" &&
    Object.keys(pkg.repository).some((k) => !["type", "url"].includes(k))
  )
    throw Error("Unsupported repository field")
  const files = new Map()
  if (file) {
    for (const name of ["README.md", "LICENSE"]) {
      const src = join(dirname(file), name)
      if (pkg.private && !existsSync(src)) continue
      if (!stat(src)?.isFile() || !readFileSync(src, "utf8").trim())
        throw Error("Missing " + name + " beside " + file)
      files.set(name, readFileSync(src))
    }
  }
  if (!files.has("README.md"))
    files.set("README.md", "# " + pkg.name + "\n\nGenerated from Scoop for Wasm GC.\n")
  const notices = new Map()
  for (const [path, local] of Object.entries(scoopNotices)) {
    parts(path)
    const src = join(dirname(file), ...parts(local))
    if (
      !stat(src)?.isFile() ||
      !stat(src)?.size ||
      !realpathSync(src).startsWith(realpathSync(dirname(file)) + sep)
    )
      throw Error("Invalid notice " + local)
    notices.set(path, { name: basename(src), data: readFileSync(src) })
  }
  return { pkg: { ...pkg, type: "module" }, files, notices }
}

export function templates(out) {
  const dev = read(new URL("../../package.json", import.meta.url)).private
  for (const file of ["LICENSE-APACHE", "LICENSE-MIT"]) {
    const source = new URL((dev ? "../../../" : "../../") + file, import.meta.url)
    write(join(out, "licenses/scoop-lang/js-bridge", file), readFileSync(source))
  }
}

export function lock(path, fn) {
  mkdirSync(dirname(path), { recursive: true })
  const fd = openSync(path, "wx")
  try {
    return fn()
  } finally {
    closeSync(fd)
    rmSync(path, { force: true })
  }
}

// Stage on the same filesystem. A failed build never replaces a previous good package.
export function replaceOutput(out, provider, generate) {
  out = resolve(out)
  mkdirSync(dirname(out), { recursive: true })
  const base = realpathSync(dirname(out))
  if ([out, base].some((p) => p.split(sep).includes("node_modules")) || stat(out)?.isSymbolicLink())
    throw Error("Refusing to modify an installed package or linked output. Choose a separate --out")
  return lock(out + ".scoop.lock", () => {
    const exists = !!stat(out)
    if (exists) {
      const marker = join(out, "binding.json")
      if (!stat(marker)?.isFile()) throw Error("Refusing to replace an unrecognized output: " + out)
      const old = read(marker)
      if (
        old.schema !== 1 ||
        old.generator !== "scoop-js" ||
        old.provider.split(":").slice(0, 2).join(":") !== provider.split(":").slice(0, 2).join(":")
      )
        throw Error("Output belongs to a different provider")
    }
    const stage = mkdtempSync(join(base, "." + basename(out) + "-"))
    const backup = stage + ".previous-" + randomUUID()
    try {
      const value = generate(stage)
      if (exists) renameSync(out, backup)
      try {
        renameSync(stage, out)
      } catch (error) {
        if (exists) renameSync(backup, out)
        throw error
      }
      if (exists) rmSync(backup, { recursive: true })
      return value
    } finally {
      rmSync(stage, { force: true, recursive: true })
    }
  })
}
