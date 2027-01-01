# @scoop-lang/js-bridge

Generate a typed ESM client for a Scoop library targeting `wasm32-unknown-wasmgc`. This is a development tool. Consumers of the generated package only need a Wasm GC host.

Install Node 22.14 or newer, matching Scoop, PM and LSP tools with the Wasm GC target, Emscripten and `scoop install scoop:scoop-bundle:0.3.0`. Add `"scoop:scoop.js" = "=0.1.0"` under `[dependencies]` in the library's Cone.toml. Mark synchronous methods on a public object with `@JsExport` from `scoop.js`.

```sh
npm exec -- scoop-js inspect --project scores
npm exec -- scoop-js build --project scores --out dist/scores
```

The output is private by default. Pass `--npm-manifest publishing/package.json` with a name, version, description and license plus sibling README.md and LICENSE files to produce a publishable package. Generation never publishes.

```js
import { createClient } from "./dist/scores/index.mjs"
const client = await createClient()
try {
  console.log(await client.percent({ value: 4 }))
} finally {
  client.close()
  await client.done
}
```

For browsers run `await copyAssets({ publicDir: "public" })` from the generated package's `/assets` entry in Node. Resolve the exported `entryPath` against the site base and pass the resulting URL to `createClient({ entry })`. Keep the entire content-addressed directory together.

[Examples and CLI reference](https://github.com/scoop-lang/scoop-ui-wasm/tree/main/js-binding)
