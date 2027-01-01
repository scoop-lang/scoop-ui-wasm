// This file is also shipped verbatim as the Node-only ./assets entry.
import { createHash } from "node:crypto"
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
} from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const hash = (data) => createHash("sha256").update(data).digest("hex")
const read = (file) => JSON.parse(readFileSync(file, "utf8"))
const stat = (file) => lstatSync(file, { throwIfNoEntry: false })

export function parts(path) {
  if (
    typeof path !== "string" ||
    /[\\:\x00-\x1f]/.test(path) ||
    path.split("/").some((p) => !p || p === "." || p === "..")
  )
    throw Error("Unsafe asset path: " + path)
  return path.split("/")
}

export function digest(files) {
  const rows = files.map(({ path, bytes, sha256 }) => [path, bytes, sha256])
  rows.sort((a, b) => Buffer.compare(Buffer.from(a[0]), Buffer.from(b[0])))
  return hash(JSON.stringify(rows))
}

export function prefix(pkg, entry) {
  if (
    typeof pkg.name !== "string" ||
    typeof pkg.version !== "string" ||
    pkg.name.length > 214 ||
    !/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(pkg.name) ||
    !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|[\dA-Za-z-]*[A-Za-z-][\dA-Za-z-]*)(?:\.(?:0|[1-9]\d*|[\dA-Za-z-]*[A-Za-z-][\dA-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(
      pkg.version,
    ) ||
    !/^[0-9a-f]{64}$/.test(entry.digest)
  )
    throw Error("Invalid package identity or content digest")
  return ["scoop-assets", pkg.name.replace(/^@/, ""), pkg.version, entry.digest].join("/")
}

function directory(root, relative) {
  let current = root
  for (const segment of parts(relative)) {
    current = join(current, segment)
    const found = stat(current)
    if (!found) mkdirSync(current)
    else if (!found.isDirectory()) throw Error("Not a safe directory: " + current)
  }
  return current
}

function check(root, file) {
  let path = root
  for (const segment of parts(file.path)) {
    path = join(path, segment)
    if (lstatSync(path).isSymbolicLink()) throw Error("Unexpected symbolic link: " + path)
  }
  const info = lstatSync(path)
  if (!info.isFile() || info.size !== file.bytes || hash(readFileSync(path)) !== file.sha256)
    throw Error("Asset integrity mismatch: " + file.path)
  return path
}

export function verifyEntry(root, entry) {
  const paths = new Set(entry.files.map((f) => f.path))
  if (
    paths.size !== entry.files.length ||
    !paths.has(entry.entry) ||
    !entry.entry.endsWith(".web/app.mjs") ||
    digest(entry.files) !== entry.digest
  )
    throw Error("Invalid asset index for " + entry.id)
  for (const file of entry.files) {
    check(root, file)
    if (file.notices.some((path) => !paths.has(path))) throw Error("Missing notice for " + file.path)
  }
}

function verifyCopy(dir, entry) {
  if (!lstatSync(dir).isDirectory()) throw Error("Unsafe deployment directory: " + dir)
  verifyEntry(dir, entry)
  const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter(
    (f) => !f.isDirectory(),
  )
  if (files.length !== entry.files.length) throw Error("Unexpected deployment file: " + dir)
}

export async function copyAssets({ publicDir, entries }) {
  const root = dirname(fileURLToPath(import.meta.url))
  const pkg = read(join(root, "package.json"))
  const manifest = read(join(root, "assets.json"))
  const binding = read(join(root, "binding.json"))
  if (
    manifest.schema !== 1 ||
    binding.schema !== 1 ||
    pkg.name !== binding.package.name ||
    pkg.version !== binding.package.version
  )
    throw Error("Unsupported or mismatched asset index")
  const selected = entries ?? manifest.entries.map((e) => e.id)
  if (!Array.isArray(selected) || !selected.length || new Set(selected).size !== selected.length)
    throw Error("Select one or more unique asset entries")
  const chosen = selected.map((id) => {
    const entry = manifest.entries.find((e) => e.id === id)
    if (!entry || !["service", "widgets"].includes(id)) throw Error("Unknown asset entry: " + id)
    const path = prefix(pkg, entry)
    if (
      !binding.entries.some((b) => b.id === id && b.digest === entry.digest && b.entry === entry.entry)
    )
      throw Error("Mismatched binding for " + id)
    verifyEntry(root, entry)
    return { id, entry, path }
  })
  const base = resolve(publicDir)
  if (stat(base)?.isSymbolicLink()) throw Error("Refusing linked publicDir: " + base)
  mkdirSync(base, { recursive: true })
  const urls = {}
  for (const { id, entry, path } of chosen) {
    const parent = directory(realpathSync(base), path.slice(0, path.lastIndexOf("/")))
    const dest = join(parent, entry.digest)
    if (!stat(dest)) {
      const stage = mkdtempSync(join(parent, ".assets-"))
      try {
        for (const file of entry.files) {
          const segments = parts(file.path)
          const dir = segments.length > 1 ? directory(stage, segments.slice(0, -1).join("/")) : stage
          copyFileSync(join(root, file.path), join(dir, basename(file.path)))
        }
        verifyCopy(stage, entry)
        try {
          renameSync(stage, dest)
        } catch (error) {
          if (!stat(dest)) throw error
        }
      } finally {
        rmSync(stage, { force: true, recursive: true })
      }
    }
    verifyCopy(dest, entry)
    urls[id] = path + "/" + entry.entry
  }
  return urls
}
