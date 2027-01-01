export const target: "wasm32-unknown-wasmgc"
export const abi: Readonly<{ protocol: 1; schema: 1; runtime: string; marker: string }>
export interface ProviderOptions {
  project?: string
  out?: string
  workDir?: string
  npmManifest?: string
  devCones?: string
  packageName?: string
  source?: boolean
  offline?: boolean
  bundleConfigs?: Record<string, string>
}
export interface Provider extends ProviderOptions {
  provider: string
  project: string
  out: string
  work: string
  cache: string
  lock: string
  locked: boolean
}
export type Resolved = { coordinate: string; version: string; kind: string }
export interface Surface {
  provider: string
  nodes: Map<string, Resolved>
  items: ReadonlyArray<unknown>
  type(reference: unknown): unknown
}
export type Method = { name: string; label: string; method: Record<string, unknown> }
export type EntryPlan = {
  id: string
  source: string
  schema: { schema: number; contract: string }
  files: ReadonlyMap<string, string>
  dependencies: Record<string, string>
  resources: readonly string[]
  managed?: readonly string[]
  module: string
  description: string
  types?: string
  subpath?: string
  schemaExports?: Record<string, string>
}
export interface WebDelivery {
  id: string
  root: string
  primaryWeb: string
  requirements: ReadonlyArray<{ kind: string; to: string; origins: string[] }>
  dependencies: ReadonlyArray<{ coordinate: string; source: string; sha256?: string }>
}
export type Tools = { scoop: string; pm: string; lsp: string; bundle: string; emcc: string }
export function openProvider(options?: ProviderOptions): Provider
export function inspect(
  project: Provider,
  options?: Pick<ProviderOptions, "packageName" | "source">,
): Surface
export function selectExports(surface: Surface): Method[]
export function planService(surface: Surface, methods: Method[]): EntryPlan
export function toolchain(): Tools
export function buildEntry(project: Provider, surface: Surface, plan: EntryPlan): WebDelivery
export function assemblePackage(
  project: Provider,
  items: { plan: EntryPlan; delivery: WebDelivery }[],
  tools: Tools,
): {
  schema: 1
  provider: string
  package: { name: string; version: string }
  target: typeof target
}
export function contract(value: unknown): string
export function compatible(coordinate: string, key: string, series: string): boolean
export function official(project: ProviderOptions, nodes: Surface["nodes"], name: string): string
export class Values {
  constructor(surface: Surface)
  type(t: unknown, location: string, result?: boolean): unknown
  imports(): string
  helpers(): string
}
export function encode(type: unknown, expression: string): string
export function decode(type: unknown, expression: string): string
export function fields(inputs: unknown[]): string
export function ts(type: unknown): string
export function scoop(type: unknown): string
export function invocation(method: Method, index: number, parameters: unknown[], object?: string): string
export function providerImports(methods: Method[]): string
export function runtime(file: string): string
export function text(data: unknown): string
export function sha256(data: string | Uint8Array): string
export function contains(parent: string, child: string): boolean
export function replaceOutput<T>(path: string, provider: string, emit: (stage: string) => T): T
export function templates(out: string): void
export function metadata(
  file: string | undefined,
  defaults: { name: string; version: string },
): {
  pkg: Record<string, unknown>
  files: Map<string, string | Uint8Array>
  notices: Map<string, unknown>
}
export function verifyEntry(root: string, entry: unknown): void
export function command(options: {
  name: string
  usage: string
  tools?: Record<string, string>
  plans(surface: Surface, methods: Method[], resources?: string[]): EntryPlan[]
  react?(from: string, out?: string, manifest?: string): Promise<void>
}): Promise<void>
