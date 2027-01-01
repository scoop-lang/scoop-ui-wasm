#!/usr/bin/env node
import { command } from "./commands.mjs"
import { planService } from "./service.mjs"
await command({
  name: "scoop-js",
  usage: `scoop-js inspect|build --project <library> [--package <Scoop package>] [--source] [--offline]
  [--work-dir <dir>] [--dev-cones <dir>] [--out <dir>] [--npm-manifest <package.json>]
  [--bundle-config <file>]`,
  plans: (surface, methods) => [planService(surface, methods)],
})
