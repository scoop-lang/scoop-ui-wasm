# @scoop-lang/ui-bridge

Generate typed DOM components from Scoop UI factories. The optional React adapter reuses the same Wasm application. Only the packaged components and the chosen framework are needed at runtime.

The authoring environment needs Node 22.14 or newer, Scoop with its Wasm GC target, PM, LSP, Emscripten and `scoop install scoop:scoop-bundle:0.3.0`. Annotate public object methods returning `scoop.ui.View` with `@JsExport("Rating")` from `scoop:scoop.js:0.1.0`. Each `Binding<T>` becomes a controlled input.

```sh
npm exec -- scoop-ui-js build --project widgets --out dist/widgets
npm exec -- scoop-ui-js generate react --from dist/widgets
```

Use `--npm-manifest` to specify the npm identity and publishing metadata. Otherwise output stays private. A package containing both factories and ordinary methods also exposes a separate `/api` client. `generate react --from node_modules/@acme/widgets --out dist/react` creates an independent adapter without Scoop or Wasm compilation.

In a Node build step call `copyAssets({ publicDir: "public", entries: ["widgets"] })` from the generated `/assets` entry. Import `entryPath` from `/dom` and resolve it relative to the deployed site base.

```tsx
import { useState } from "react"
import { Rating } from "@acme/widgets/react"
import { entryPath } from "@acme/widgets/dom"

export function Review({ base }: { base: URL }) {
  const [value, setValue] = useState(3)
  return <Rating value={value} onChange={setValue}
    entry={new URL(entryPath, base)} style={{ width: 240, height: 56 }} />
}
```

[DOM, React, Vue and Svelte examples](https://github.com/scoop-lang/scoop-ui-wasm/tree/main/js-binding)
