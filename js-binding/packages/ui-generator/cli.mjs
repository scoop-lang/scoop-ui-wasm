#!/usr/bin/env node
import { readFileSync } from "node:fs"
import { command, official, planService } from "#generator"
import { isWidget, planWidgets } from "./widgets.mjs"
const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url)))
await command({
  name: "scoop-ui-js",
  tools: { "@scoop-lang/ui-bridge": version },
  usage: `scoop-ui-js inspect|build --project <library> [--package <Scoop package>] [--source] [--offline]
  [--out <dir>] [--work-dir <dir>] [--dev-cones <dir>] [--resource <file> ...]
  [--bundle-config [widgets=|service=]<file> ...] [--npm-manifest <package.json>]
scoop-ui-js generate react --from <package> [--out <dir> [--npm-manifest <package.json>]]`,
  plans(surface, methods, resources) {
    const widgets = methods.filter(isWidget)
    if (!widgets.length) throw Error("No View factories found. Use scoop-js for ordinary methods.")
    official({}, surface.nodes, "scoop.ui")
    const entries = [planWidgets(surface, widgets, resources)]
    const services = methods.filter((m) => !isWidget(m))
    if (services.length) entries.push(planService(surface, services))
    return entries
  },
  async react(...args) {
    const { generateReact } = await import("../react/generate.mjs")
    generateReact(...args)
  },
})
