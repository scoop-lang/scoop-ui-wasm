import { readFileSync } from "node:fs"
import { join, relative, resolve, basename } from "node:path"
import { abi, run, target, text, write } from "./core.mjs"
import { compareGraphs, contains, graph, manifest, official, providerDep, record } from "./project.mjs"

export function toolchain() {
  const version = (cmd, ...args) =>
    run(cmd, [...args, "--version"])
      .trim()
      .split(/\s+/)[1]
  const scoop = version("scoop")
  const lsp = version("scoop-lsp")
  const pm = version("scoop", "pm")
  if (scoop !== lsp || pm !== scoop) throw Error("Scoop, LSP and PM versions must match")
  const bundle = version("scoop", "bundle")
  if (!/^0\.3\.\d+$/.test(bundle))
    throw Error(
      "Expected scoop-bundle 0.3.x, got " + bundle + ". Run scoop install scoop:scoop-bundle:0.3.0",
    )
  const emcc = run("emcc", ["--version"])
    .split("\n")[0]
    .match(/\b\d+\.\d+\.\d+\b/)?.[0]
  if (!emcc) throw Error("Cannot determine the Emscripten version")
  return { scoop, lsp, pm, bundle, emcc }
}

function bundle(config, plan, dir, result) {
  const output = join(dir, "bundle")
  const recordFile = join(dir, "build.json")
  const file = config.bundleConfigs?.[plan.id]
  const args = [
    dir,
    "--build-result",
    recordFile,
    "--format",
    "web",
    "--json",
    "--output-dir",
    output,
    ...config.flags,
    ...(file ? ["--config", resolve(file)] : []),
  ]
  write(recordFile, text(result))
  // plan provides ownership information. Only the second call packages the existing build.
  const preview = JSON.parse(run("scoop", ["bundle", "plan", ...args]))
  if (
    preview.kind !== "bundle-plan" ||
    preview.schema !== 1 ||
    preview.plan?.target !== target ||
    preview.plan?.format !== "web" ||
    !Array.isArray(preview.plan.requirements)
  )
    throw Error(plan.id + ": unexpected Scoop Bundle plan")
  const report = JSON.parse(run("scoop", ["bundle", ...args]))
  if (
    report.kind !== "bundle" ||
    report.schema !== 1 ||
    report.profile !== "release" ||
    report.format !== "web" ||
    report.target !== target ||
    report.executable !== result.output ||
    !contains(output, report.output)
  )
    throw Error(plan.id + ": unexpected Scoop Bundle output")
  // Only portable identifiers cross the boundary. Never ship the build or source paths.
  const requirements = preview.plan.requirements.map(({ kind, to, origins }) => ({
    kind,
    to,
    origins: origins
      .map((s) => s.split(" (")[0].split(" -> ").at(-1))
      .filter((s) => /^[\w.-]+:[\w.-]+:[\w.+-]+$/.test(s)),
  }))
  return { root: report.output, primaryWeb: basename(result.output), requirements }
}

export function buildEntry(config, surface, plan) {
  const { work, flags } = config
  const { id, source, resources = [] } = plan
  if (!/^[a-z][a-z0-9_-]*$/.test(id)) throw Error("Invalid entry ID")
  const dir = join(work, id)
  const dependencies = providerDep(config, dir)
  const managed = new Set(["scoop:scoop.js.runtime", ...(plan.managed ?? [])])
  const libraries = {
    "scoop:scoop.js.runtime": "=" + abi.runtime,
    "scoop:scoop.json": "0.2.0",
    ...plan.dependencies,
  }
  for (const [key, version] of Object.entries(libraries)) {
    const name = key.split(":")[1]
    const dev = config.devCones && managed.has(key)
    dependencies[key] = dev
      ? { version, path: relative(dir, resolve(config.devCones, name)) }
      : !version.startsWith("=") && surface.nodes.has(key)
        ? "=" + surface.nodes.get(key).version
        : version
  }
  write(join(dir, "Cone.toml"), manifest(id, dependencies))
  write(join(dir, "src/main.scoop"), source)
  run("scoop", ["check", dir, ...flags, "--release", "--cache-dir", config.cache])
  const coordinate = "bindings:" + id + ":0.1.0"
  const lock = join(dir, "Cone.lock")
  const nodes = graph(lock, coordinate)
  compareGraphs(surface.nodes, nodes, id)
  for (const key of managed) official(config, nodes, key.split(":")[1])
  const before = readFileSync(lock)
  const output = join(dir, "linked", id + ".web")
  const result = record(
    config,
    dir,
    ["-o", output, ...resources.flatMap((f) => ["--web-resource", resolve(f)])],
    "executable",
    coordinate,
  )
  if (
    !before.equals(readFileSync(lock)) ||
    result.output_layout !== "web-application" ||
    result.output !== output ||
    result.entry !== join(output, "app.mjs")
  )
    throw Error(id + ": inconsistent locked Wasm GC result")
  const resolved = [...nodes.values()]
    .filter((n) => n.coordinate !== coordinate)
    .map((n) => ({
      coordinate: n.coordinate,
      source: n.kind,
      ...(n.kind === "registry" ? { sha256: n.source.sha256 } : {}),
    }))
  return { id, ...bundle(config, plan, dir, result), dependencies: resolved }
}
