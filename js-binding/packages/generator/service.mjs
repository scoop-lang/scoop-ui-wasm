import { contract, runtime, text } from "./core.mjs"
import { Values, encode, fields, ts, providerImports, invocation } from "./surface.mjs"

export function planService(surface, exports) {
  const values = new Values(surface)
  const methods = exports.map(({ name, label, method }) => ({
    name,
    inputs: method.parameters.map((p) => ({
      name: p.name,
      type: values.type(p.type, label + "." + p.name),
      required: p.calling === "required",
    })),
    result: values.type(method.result, label + " return", true),
  }))
  const schema = { schema: 1, contract: contract(methods), methods }
  const cases = methods
    .map((m, i) => {
      const call = invocation(exports[i], i, m.inputs)
      return (
        "case " +
        JSON.stringify(m.name) +
        " -> { " +
        (m.result === "void" ? call + "; JsonValue.nullValue()" : encode(m.result, call)) +
        " }"
      )
    })
    .join("\n")
  const entry = `package bindings.services
import scoop.js.runtime.*
import scoop.json.*
${providerImports(exports)}
${values.imports()}
${values.helpers()}

private fun invoke(op: String, data: JsonValue): JsonValue = when (op) {
${cases}
else -> throw IllegalArgumentException(Some("Unknown method"))
}

fun main(args: Array<String>): Int = try {
    serve(args[0L], "${schema.contract}", ::invoke)
    0
} catch (error: Throwable) {
    error.printStackTrace()
    1
}
`
  const files = new Map([["schema.json", text(schema)]])
  for (const file of ["session.mjs", "value.mjs", "client.mjs"])
    files.set("runtime/" + file, runtime(file))
  files.set(
    "index.mjs",
    `import {client} from "./runtime/client.mjs"
import {loadEntry} from "./runtime/session.mjs"
const api=${JSON.stringify(schema)}
export function createClient(options={}) {
  return client(api, () => loadEntry(options.entry,"./service.web/app.mjs",import.meta.url))
}
`,
  )
  files.set(
    "index.d.mts",
    `export declare const entryPath: string
export interface Client {
  close(): void
  readonly done: Promise<void>
${methods.map((m) => "  " + m.name + "(args" + (m.inputs.some((x) => x.required) ? "" : "?") + ": { " + fields(m.inputs) + " }): Promise<" + ts(m.result) + ">").join("\n")}
}
export declare function createClient(options?: {entry?:string | URL}): Promise<Client>
`,
  )
  return {
    id: "service",
    source: entry,
    schema,
    files,
    dependencies: {},
    resources: [],
    module: "index",
    description: "schema.json",
  }
}
