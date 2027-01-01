import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"

export const target = "wasm32-unknown-wasmgc"
export const abi = Object.freeze({ protocol: 1, schema: 1, runtime: "0.1.0", marker: "0.1" })
export const tool = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url)))
export const sha256 = (data) => createHash("sha256").update(data).digest("hex")
export const contract = (data) => sha256(JSON.stringify(data)).slice(0, 24)
export const text = (value) => JSON.stringify(value, null, 2) + "\n"
export const read = (file) => JSON.parse(readFileSync(file, "utf8"))
export const runtime = (name) => readFileSync(new URL("../runtime/" + name, import.meta.url), "utf8")

export function write(file, data) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, data)
}

export function run(command, args) {
  const { status, error, stdout, stderr } = spawnSync(command, args, {
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
  })
  if (error) throw error
  if (status !== 0) throw Error([command, ...args].join(" ") + "\n" + (stderr || stdout).slice(-6000))
  return stdout
}

export function compatible(coordinate, key, series) {
  if (!coordinate?.startsWith(key + ":")) return false
  const v = coordinate.slice(key.length + 1)
  if (!v.startsWith(series + ".") || !/^\d+\.\d+\.\d+$/.test(v))
    throw Error(`Unsupported ${coordinate}. Expected ${key}:${series}.x`)
  return true
}
