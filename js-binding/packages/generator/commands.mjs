import { parseArgs } from "node:util"
import { join, resolve } from "node:path"
import { openProvider, inspect } from "./project.mjs"
import { selectExports } from "./surface.mjs"
import { buildEntry, toolchain } from "./bundle.mjs"
import { assemblePackage, packageInfo } from "./package.mjs"
import { lock } from "./output.mjs"
import { tool, target } from "./core.mjs"

const string = { type: "string" }
const bool = { type: "boolean" }
const multiple = { ...string, multiple: true, default: [] }

function bundleConfigs(values, plans) {
  const configs = Object.create(null)
  for (const value of values) {
    const match = value.match(/^([a-z][a-z0-9_-]*)=(.+)$/)
    const key = match?.[1] ?? (plans.length === 1 ? plans[0].id : null)
    if (!key || configs[key] || !plans.some((p) => p.id === key))
      throw Error("Specify one --bundle-config <entry>=<file> per selected entry")
    configs[key] = resolve(match?.[2] ?? value)
  }
  return configs
}

export async function command({ name, usage, plans, react, tools }) {
  try {
    const [action, ...args] = process.argv.slice(2)
    if (!action || action === "--help" || args.includes("--help")) return console.log(usage)
    if (action === "--version") return console.log(name + " " + tool.version)
    if (action === "generate" && args[0] === "react" && react) {
      const { values } = parseArgs({
        args: args.slice(1),
        options: { from: string, out: string, "npm-manifest": string },
      })
      if (!values.from || (values["npm-manifest"] && !values.out))
        throw Error("Use --from <package> and provide --out for a standalone npm manifest")
      await react(resolve(values.from), values.out && resolve(values.out), values["npm-manifest"])
      return
    }
    if (!["inspect", "build"].includes(action)) throw Error(usage)
    const build = action === "build"
    const { values } = parseArgs({
      args,
      options: {
        project: string,
        package: string,
        source: bool,
        offline: bool,
        target: string,
        "work-dir": string,
        "dev-cones": string,
        ...(build
          ? {
              out: string,
              "npm-manifest": string,
              "bundle-config": multiple,
              ...(react ? { resource: multiple } : {}),
            }
          : {}),
      },
    })
    if (values.target && values.target !== target) throw Error("Only " + target + " is supported")
    const config = openProvider({
      project: values.project,
      out: values.out,
      packageName: values.package,
      source: values.source,
      offline: values.offline,
      workDir: values["work-dir"],
      devCones: values["dev-cones"],
      npmManifest: values["npm-manifest"],
      tools,
    })
    lock(join(config.work, "build.lock"), () => {
      const info = build && packageInfo(config)
      const versions = build && toolchain()
      const surface = inspect(config)
      const methods = selectExports(surface)
      if (!build) return console.log(JSON.stringify(methods, null, 2))
      const entries = plans(surface, methods, values.resource)
      config.bundleConfigs = bundleConfigs(values["bundle-config"], entries)
      const items = entries.map((plan) => {
        console.error("Building " + plan.id + " for " + config.provider)
        return { plan, delivery: buildEntry(config, surface, plan) }
      })
      const binding = assemblePackage(config, items, versions, info)
      console.log(binding.package.name + "@" + binding.package.version + " → " + config.out)
    })
  } catch (error) {
    console.error(name + ": " + error.message)
    process.exitCode = 1
  }
}
