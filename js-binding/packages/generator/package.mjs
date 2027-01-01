import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs"
import { join, basename } from "node:path"
import { abi, tool, target, text, write, sha256, runtime } from "./core.mjs"
import { metadata, templates, replaceOutput } from "./output.mjs"
import { digest, parts, prefix, verifyEntry } from "../runtime/assets.mjs"

const fixed = new Set(["app.mjs", "app.wasm", "native.mjs", "native.wasm", "resources.json"])
const exported = (path) => ({ types: "./" + path + ".d.mts", import: "./" + path + ".mjs" })

export function packageInfo(config) {
  const [, name, version] = config.provider.split(":")
  const info = metadata(config.npmManifest, { name: "@generated/" + name.toLowerCase(), version })
  if (config.devCones && !info.pkg.private)
    throw Error("Development Cone sources require a private package")
  return info
}

function filesIn(dir, base = "") {
  const files = []
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const path = base + item.name
    if (
      item.name.startsWith(".") ||
      ["node_modules", "package.json", "Cone.toml", "Cone.lock"].includes(item.name)
    )
      throw Error("Unexpected Bundle file: " + path)
    if (item.isDirectory()) files.push(...filesIn(join(dir, item.name), path + "/"))
    else if (item.isFile()) files.push(path)
    else throw Error("Unexpected link in package: " + path)
  }
  return files.sort()
}

function installDelivery(stage, offset, plan, delivery, info, provider) {
  const { id, root, requirements, primaryWeb } = delivery
  if (!lstatSync(root).isDirectory() || id !== plan.id || primaryWeb !== id + ".web")
    throw Error("Invalid Web delivery")
  const files = []
  const origins = new Map()
  const add = (path, data, role, origin) => {
    const dest = join(stage, ...parts(path))
    if (existsSync(dest)) throw Error("Package file collision: " + path)
    write(dest, data)
    files.push({ path, role, origin, notices: [], bytes: data.length, sha256: sha256(data) })
  }
  const webDirs = new Set([primaryWeb, ...requirements.filter((r) => r.kind === "web").map((r) => r.to)])
  for (const path of filesIn(root)) {
    const [top] = parts(path)
    const role = top === "licenses" ? "license" : top === "documents" ? "document" : "web"
    if (role === "web" && ![...webDirs].some((dir) => path.startsWith(dir + "/")))
      throw Error("Unknown Bundle output: " + path)
    const req = requirements.find((r) => {
      const dest = r.kind === "resource" ? primaryWeb + "/" + r.to : r.to
      return path === dest || path.startsWith(dest + "/")
    })
    const origin =
      req?.origins.join(",") ||
      (plan.resources.some((file) => basename(file) === basename(path))
        ? "bindings:" + id + ":0.1.0"
        : provider)
    add(offset + path, readFileSync(join(root, path)), role, origin)
    if (role === "license") {
      if (!origins.has(origin)) origins.set(origin, [])
      origins.get(origin).push(offset + path)
    }
  }
  for (const file of [...files]) {
    if (file.role !== "web") continue
    const notice = info.notices.get(file.path)
    if (notice) {
      const path = offset + "licenses/resources/" + basename(file.path) + "/" + notice.name
      add(path, notice.data, "license", file.origin)
      info.notices.delete(file.path)
      file.notices.push(path)
    }
    file.notices.push(...(origins.get(file.origin) ?? []))
    if (!info.pkg.private && !fixed.has(basename(file.path)) && !file.notices.length)
      throw Error(
        "Missing license notice for " + file.path + ". Declare a Bundle license or scoopNotices.",
      )
  }
  const entry = { id, target, entry: offset + primaryWeb + "/app.mjs", digest: digest(files), files }
  verifyEntry(stage, entry)
  return entry
}

export function assemblePackage(config, items, versions, info = packageInfo(config)) {
  const { provider, out } = config
  const { pkg } = info
  const ids = items.map(({ plan }) => plan.id)
  if (!ids.length || new Set(ids).size !== ids.length) throw Error("Expected unique entries")
  return replaceOutput(out, provider, (stage) => {
    const entries = [],
      bindings = []
    const exports = {}
    for (const { plan, delivery } of items) {
      const { id, files, module, schema, description } = plan
      const offset = items.length > 1 && id === "service" ? "api/" : ""
      const asset = installDelivery(stage, offset, plan, delivery, info, provider)
      const url = prefix(pkg, asset) + "/" + asset.entry
      entries.push(asset)
      for (const [file, data] of files) {
        const dest = join(stage, ...parts(offset + file))
        if (existsSync(dest)) throw Error("Duplicate generated file: " + file)
        write(
          dest,
          file === module + ".mjs"
            ? data + "\nexport const entryPath = " + JSON.stringify(url) + "\n"
            : data,
        )
      }
      exports[plan.subpath ?? (offset ? "./api" : ".")] = exported(offset + module)
      if (plan.schemaExports) Object.assign(exports, plan.schemaExports)
      bindings.push({
        id,
        contract: schema.contract,
        schema: schema.schema,
        description: offset + description,
        descriptionSha256: sha256(files.get(description)),
        ...(plan.types ? { typesSha256: sha256(files.get(plan.types)) } : {}),
        digest: asset.digest,
        entry: asset.entry,
        dependencies: delivery.dependencies,
      })
    }
    if (info.notices.size) throw Error("Unknown notice target: " + [...info.notices.keys()].join(", "))
    for (const [name, data] of info.files) write(join(stage, name), data)
    templates(stage)
    const identity = { name: pkg.name, version: pkg.version }
    const binding = {
      schema: 1,
      generator: "scoop-js",
      provider,
      package: identity,
      target,
      protocol: abi.protocol,
      tools: { ...versions, "@scoop-lang/js-bridge": tool.version, ...config.tools },
      entries: bindings,
    }
    write(join(stage, "binding.json"), text(binding))
    write(join(stage, "assets.json"), text({ schema: 1, entries }))
    write(join(stage, "assets.mjs"), runtime("assets.mjs"))
    const names = ids.map((id) => JSON.stringify(id)).join(" | ")
    write(
      join(stage, "assets.d.mts"),
      `type Entry = ${names}
export declare function copyAssets<K extends Entry = Entry>(options:{publicDir:string, entries?: readonly K[]}):Promise<Record<K,string>>
`,
    )
    exports["./assets"] = { types: "./assets.d.mts", node: "./assets.mjs" }
    write(join(stage, "package.json"), text({ ...pkg, exports, files: readdirSync(stage).sort() }))
    return binding
  })
}
