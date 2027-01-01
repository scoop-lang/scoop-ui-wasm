import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  copyFileSync,
  cpSync,
  lstatSync,
  readdirSync,
} from "node:fs"
import { join, resolve, sep } from "node:path"
import {
  contains,
  contract,
  metadata,
  replaceOutput,
  templates,
  text,
  verifyEntry,
  sha256,
} from "#generator"
import { fileURLToPath } from "node:url"
const read = (path) => JSON.parse(readFileSync(path, "utf8"))
const cap = (name) => name[0].toUpperCase() + name.slice(1)

function declaration(spec, types) {
  const slots = new Set([
    "key",
    "ref",
    "className",
    "style",
    "hostProps",
    "entry",
    "renderer",
    "onError",
  ])
  function reserve(key) {
    if (slots.has(key)) throw Error(spec.name + ": React prop collision: " + key)
    slots.add(key)
    return key
  }
  const callbacks = []
  for (const p of spec.inputs) reserve(p.name)
  for (const model of spec.models) {
    const handler = reserve(model.primary ? "onChange" : "on" + cap(model.input) + "Change")
    callbacks.push(
      handler + "(value: DOM." + spec.name + "Inputs[" + JSON.stringify(model.input) + "]): void",
    )
  }
  for (const event of spec.events) {
    const handler = reserve("on" + cap(event.name))
    const signature = types.events[event.name]
    callbacks.push(handler + "?: (" + signature + ") => void")
  }
  return `export type ${spec.name}Props = DOM.${spec.name}Inputs & HostProps & {
  ${callbacks.join("\n  ")}
}
export declare const ${spec.name}: React.ForwardRefExoticComponent<${spec.name}Props & React.RefAttributes<WidgetHandle>>
`
}

function emit(out, dom, schema, decl) {
  mkdirSync(out, { recursive: true })
  copyFileSync(fileURLToPath(new URL("runtime.mjs", import.meta.url)), join(out, "runtime.mjs"))
  writeFileSync(
    join(out, "index.mjs"),
    `"use client"
import * as DOM from ${JSON.stringify(dom)}
import { component } from "./runtime.mjs"
export const entryPath = DOM.entryPath
${schema.widgets.map((s) => "export const " + s.name + " = component(DOM." + s.name + ", DOM.mountWidget)").join("\n")}
`,
  )
  writeFileSync(
    join(out, "index.d.mts"),
    `import type * as React from "react"
import type * as DOM from ${JSON.stringify(dom)}
export declare const entryPath: string
export interface WidgetHandle {focus():void; readonly ready:Promise<void> | undefined}
export type HostProps = DOM.MountOptions & {
  style?: React.CSSProperties
  className?: string
  hostProps?: Omit<React.HTMLAttributes<HTMLDivElement>,"children" | "dangerouslySetInnerHTML" | "className" | "style">
  onError?: (error:unknown)=>void
}
${decl.join("\n")}
`,
  )
}
export function generateReact(from, out, npmManifest) {
  from = resolve(from)
  const local = out === undefined
  if (!local && (contains(from, resolve(out)) || contains(resolve(out), from)))
    throw Error("Choose a separate output directory for the React package")
  if (local && from.split(sep).includes("node_modules"))
    throw Error("Choose a separate --out for an installed package")
  const schema = read(join(from, "schema/widgets.json"))
  const types = read(join(from, "schema/types.json"))
  if (schema.schema !== 1 || types.schema !== 1 || schema.contract !== types.contract)
    throw Error("Unsupported or mismatched widget schema")
  if (
    !schema.widgets.length ||
    schema.widgets.length !== types.types.length ||
    new Set(types.types.map((t) => t.name)).size !== schema.widgets.length ||
    schema.widgets.some(
      (s) => !/^[A-Z][a-zA-Z0-9_]*$/.test(s.name) || !types.types.some((t) => t.name === s.name),
    )
  )
    throw Error("Unsupported or mismatched widget type names")
  const manifest = read(join(from, "package.json"))
  const binding = read(join(from, "binding.json"))
  const decl = schema.widgets.map((s) =>
    declaration(
      s,
      types.types.find((t) => t.name === s.name),
    ),
  )
  const base = binding.entries?.find((e) => e.id === "widgets")
  if (
    binding.schema !== 1 ||
    binding.protocol !== 1 ||
    binding.generator !== "scoop-js" ||
    manifest.name !== binding.package.name ||
    manifest.version !== binding.package.version ||
    base?.contract !== schema.contract ||
    contract(schema.widgets) !== schema.contract ||
    base.descriptionSha256 !== sha256(readFileSync(join(from, "schema/widgets.json"))) ||
    base.typesSha256 !== sha256(readFileSync(join(from, "schema/types.json")))
  )
    throw Error("Unsupported or mismatched widget binding")
  const peerDependencies = { react: "^18.0.0 || ^19.0.0" }
  const adapter = {
    kind: "react",
    version: read(new URL("../../package.json", import.meta.url)).version,
    base: binding.package,
    contract: schema.contract,
  }
  if (local) {
    const assets = read(join(from, "assets.json"))
    if (
      assets.schema !== 1 ||
      !assets.entries.some((e) => e.id === "widgets" && e.digest === base.digest)
    )
      throw Error("Mismatched widget assets")
    replaceOutput(from, binding.provider, (stage) => {
      cpSync(from, stage, {
        recursive: true,
        filter: (src) => {
          if (lstatSync(src).isSymbolicLink()) throw Error("Linked files are not supported: " + src)
          return src !== join(from, "react")
        },
      })
      for (const entry of assets.entries) verifyEntry(stage, entry)
      emit(join(stage, "react"), "../dom/index.mjs", schema, decl)
      const pkg = {
        ...manifest,
        files: [...new Set([...manifest.files, "react"])].sort(),
        exports: {
          ...manifest.exports,
          "./react": { types: "./react/index.d.mts", import: "./react/index.mjs" },
        },
        peerDependencies,
        peerDependenciesMeta: { react: { optional: true } },
      }
      writeFileSync(join(stage, "package.json"), text(pkg))
      writeFileSync(join(stage, "binding.json"), text({ ...binding, adapter }))
    })
  } else {
    const { pkg, files, notices } = metadata(npmManifest, {
      name: manifest.name + "-react",
      version: manifest.version,
    })
    if (pkg.name === manifest.name || (!pkg.private && manifest.private) || notices.size)
      throw Error("A standalone React package needs its own name and a distributable base")
    replaceOutput(out, binding.provider, (stage) => {
      for (const [name, data] of files) writeFileSync(join(stage, name), data)
      templates(stage)
      emit(stage, manifest.name + "/dom", schema, decl)
      const assets = JSON.stringify(manifest.name + "/assets")
      writeFileSync(join(stage, "assets.mjs"), "export { copyAssets } from " + assets + "\n")
      writeFileSync(join(stage, "assets.d.mts"), "export { copyAssets } from " + assets + "\n")
      writeFileSync(
        join(stage, "binding.json"),
        text({
          schema: 1,
          generator: "scoop-js",
          provider: binding.provider,
          package: { name: pkg.name, version: pkg.version },
          adapter,
        }),
      )
      writeFileSync(
        join(stage, "package.json"),
        text({
          ...pkg,
          files: readdirSync(stage).sort(),
          exports: {
            ".": { types: "./index.d.mts", import: "./index.mjs" },
            "./assets": { types: "./assets.d.mts", node: "./assets.mjs" },
          },
          peerDependencies,
          dependencies: { [manifest.name]: manifest.version },
        }),
      )
    })
  }
}
