import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  lstatSync,
  readdirSync,
  unlinkSync,
  symlinkSync,
} from "node:fs"
import { resolve, join, dirname, relative, sep, isAbsolute } from "node:path"
import { parse, stringify } from "smol-toml"
import { abi, compatible, run, target, write } from "./core.mjs"

export { target }
const registry = "https://registry.scoop-lang.org/"

function pathFromPM(value) {
  if (typeof value === "string") return value
  const buffer = Buffer.from(value.bytes, "base64")
  if (value.encoding === "UnixBytes") return buffer.toString()
  if (value.encoding === "WindowsWide") return buffer.toString("utf16le")
  throw Error("Unsupported PM path encoding " + value.encoding)
}

export function contains(parent, child) {
  const path = relative(parent, child)
  return path === "" || (path !== ".." && !path.startsWith(".." + sep) && !isAbsolute(path))
}

function physical(dir) {
  if (existsSync(dir)) return realpathSync(dir)
  const parent = dirname(dir)
  return join(physical(parent), relative(parent, dir))
}

export function openProvider(options = {}) {
  const selected = resolve(options.project ?? ".")
  const info = JSON.parse(run("scoop", ["pm", "members", selected, "--json"]))
  const members = info.members.filter((m) => m.selected)
  if (members.length !== 1 || members[0].kind !== "library")
    throw Error("Select a single library Cone with --project <member directory>")
  const root = realpathSync(pathFromPM(info.root))
  const project = realpathSync(resolve(root, members[0].path))
  const provider = members[0].coordinate
  const work = physical(resolve(options.workDir ?? join(project, "target/js-binding")))
  const out = resolve(options.out ?? join(project, "dist"))
  const dest = physical(out)
  if (
    contains(work, dest) ||
    contains(dest, work) ||
    contains(dest, project) ||
    contains(work, project) ||
    work.split(sep).includes("node_modules")
  )
    throw Error("Keep the provider, working directory and output separate")
  const lock = join(root, "Cone.lock")
  const locked = existsSync(lock)
  const config = {
    ...options,
    project,
    provider,
    work,
    out,
    cache: join(work, "cache"),
    lock: locked ? lock : join(work, "provider.lock"),
    locked,
    flags: ["--target", target, ...(options.offline ? ["--offline"] : [])],
  }
  mkdirSync(work, { recursive: true })
  const marker = join(work, ".scoop-js-provider")
  if (
    existsSync(marker)
      ? readFileSync(marker, "utf8") !== provider.split(":").slice(0, 2).join(":")
      : options.workDir && readdirSync(work).length
  )
    throw Error("Choose an empty --work-dir or reuse this provider's work directory")
  if (!existsSync(marker)) write(marker, provider.split(":").slice(0, 2).join(":"))
  return config
}

export function projectOptions(project, out) {
  return openProvider({ project, out })
}

export function manifest(name, dependencies) {
  return stringify({
    schema: 1,
    cone: {
      group: "bindings",
      name,
      kind: "executable",
      version: "0.1.0",
      "supported-targets": [target],
    },
    dependencies,
  })
}

export function providerDep(config, dir) {
  const [group, name, version] = config.provider.split(":")
  return { [group + ":" + name]: { version: "=" + version, path: relative(dir, config.project) } }
}

// Lock paths are relative to the file, including when an alternate provider lock is used.
export function graph(file, root) {
  const data = parse(readFileSync(file, "utf8"))
  const selected = data.resolutions.find(
    (r) => r.target === target && r.purpose === "production" && r["root-coordinate"] === root,
  )
  if (!selected) throw Error("Missing production lock for " + root + " on " + target)
  const nodes = new Map()
  for (const { coordinate, source } of selected.nodes) {
    const [group, name, version] = coordinate.split(":")
    const key = group + ":" + name
    const kind = source.kind
    const identity =
      kind === "path" || kind === "artifact"
        ? realpathSync(resolve(dirname(file), source.path))
        : JSON.stringify(source, Object.keys(source).sort())
    if (nodes.has(key)) throw Error("Multiple resolutions for " + key)
    nodes.set(key, { coordinate, version, identity, kind, source })
  }
  return nodes
}

export function compareGraphs(provider, linked, entry) {
  for (const [key, node] of provider) {
    const actual = linked.get(key)
    if (
      !actual ||
      node.coordinate !== actual.coordinate ||
      node.kind !== actual.kind ||
      node.identity !== actual.identity
    )
      throw Error(
        `${entry}: ${node.coordinate} (${node.kind}) resolves as ${actual?.coordinate ?? "missing"} (${actual?.kind ?? "unknown"}). Match the provider and entry versions and sources.`,
      )
  }
}

export function official(config, nodes, name) {
  const key = "scoop:" + name
  const node = nodes.get(key)
  const dev = config.devCones && realpathSync(join(config.devCones, name))
  if (
    node &&
    ((node.kind === "registry" && node.source.registry === registry) ||
      (dev && node.kind === "path" && node.identity === dev))
  )
    return node.coordinate
  throw Error("Expected " + key + " from the official registry or explicit --dev-cones")
}

export function record(config, dir, flags, kind, root) {
  const result = JSON.parse(
    run("scoop", [
      "build",
      dir,
      ...config.flags,
      "--release",
      "--locked",
      "--cache-dir",
      config.cache,
      "--target-dir",
      join(config.work, "target"),
      "--result-json",
      ...flags,
    ]),
  )
  const c = result.root?.coordinate
  if (
    result.schema !== 2 ||
    result.kind !== kind ||
    result.profile !== "release" ||
    result.target !== target ||
    [c?.group, c?.name, c?.version].join(":") !== root
  )
    throw Error("Unexpected Scoop build record for " + root)
  return result
}

export function inspect(config, { source = config.source, packageName = config.packageName } = {}) {
  const { project, work, provider, lock, flags } = config
  run("scoop", [
    "pm",
    "resolve",
    project,
    ...flags,
    "--lockfile",
    lock,
    ...(config.locked ? ["--locked"] : []),
  ])
  const nodes = graph(lock, provider)
  compatible(official(config, nodes, "scoop.js"), "scoop:scoop.js", abi.marker)
  const dir = join(work, source ? "source" : "artifact")
  const file = join(dir, "src/main.scoop")
  write(file, "package bindings.inspect\n")
  const args = ["--target", target]
  let deps = providerDep(config, dir)
  if (!source) {
    const artifact = record(config, project, ["--emit-slib", "--lockfile", lock], "artifact", provider)
    const search = join(dir, "dependencies")
    mkdirSync(search, { recursive: true })
    for (const {
      coordinate: { group, name, version },
      path,
    } of artifact.dependencies) {
      if (group === "scoop" && name === "scoop.core") continue
      const link = join(search, group, name, version, "cone.slib")
      mkdirSync(dirname(link), { recursive: true })
      const old = lstatSync(link, { throwIfNoEntry: false })
      if (old?.isSymbolicLink()) unlinkSync(link)
      symlinkSync(resolve(path), link)
    }
    const { group, name, version } = artifact.root.coordinate
    deps = { [group + ":" + name]: { version: "=" + version, artifact: artifact.output } }
    args.push("--cone-path", search)
  }
  write(join(dir, "Cone.toml"), manifest("inspect", deps))
  run("scoop", ["pm", "resolve", dir, ...args, ...(!source || config.offline ? ["--offline"] : [])])
  if (source) compareGraphs(nodes, graph(join(dir, "Cone.lock"), "bindings:inspect:0.1.0"), "source")
  function members(extra) {
    const { schema, status, result, diagnostics } = JSON.parse(
      run("scoop-lsp", [
        "query",
        "members",
        file,
        "--project",
        dir,
        ...args,
        "--provider",
        provider,
        "--purpose",
        "production",
        "--format",
        "json",
        ...extra,
      ]),
    )
    if (
      schema !== 2 ||
      status !== "ok" ||
      result?.schema !== 1 ||
      result.provider !== provider ||
      result.target !== target
    )
      throw Error(
        "Cannot inspect " +
          provider +
          " (" +
          status +
          ") " +
          JSON.stringify(diagnostics)?.slice(0, 1300),
      )
    return result.items
  }
  const items = members(packageName ? ["--package", packageName] : [])
  const types = new Map()
  for (const { candidates } of items)
    for (const c of candidates) if (c.type?.declaration) types.set(c.type.declaration.id, c)
  return {
    provider,
    nodes,
    items,
    type(t) {
      if (!types.has(t.declaration.id)) {
        const [item] = members(["--type", JSON.stringify(t)])
        if (item.candidates.length !== 1) throw Error("Cannot resolve " + t.path.join("."))
        types.set(t.declaration.id, item.candidates[0])
      }
      return types.get(t.declaration.id)
    },
  }
}
