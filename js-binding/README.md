# Scoop JavaScript bindings

**[从零开始，写一个能在 React 中使用的 Scoop 评分组件](../docs/js-binding-guide.md)**。跟着一个例子写 Scoop、生成 npm 包、包装 JS 接口并运行网页。已有组件包可以直接从[前端安装](../docs/js-binding-guide.md#install)开始。

每个独立挂载的 Scoop UI 组件都需要自己的画布和 Wasm 会话。建议把编辑器、绘图区等复杂界面整体嵌入，普通表单和列表优先用 HTML。参见[场景选择与组件拆分](../docs/js-binding-guide.md#when-to-use)和[多实例首帧实测](../docs/js-binding-guide.md#mount-cost)。

[在线体验 Orbit Press](https://scoop-lang.github.io/scoop-ui-wasm/orbit-press/) · [组件实验室](https://scoop-lang.github.io/scoop-ui-wasm/orbit-press/#lab)

把 Scoop 库中的公开方法生成可安装的 ESM 包。普通方法可以直接从 Node 和浏览器调用。返回 `View` 的工厂另行生成 DOM 组件及 React 入口。目标固定为 `wasm32-unknown-wasmgc`，浏览器需要支持 Wasm GC。普通挂载使用标准 canvas，无需开启 HTML in Canvas 实验。

## Scoop registry 依赖

业务库只需为导出标记添加下面的依赖。仓库示例和外部工程都从公共 registry 解析。UI 业务代码还需声明自己导入的 UI 库。

```toml
[dependencies]
"scoop:scoop.js" = "=0.1.0"
```

- [scoop.js](src/scoop.js/README.md) 提供 `@JsExport`，与框架无关。
- [scoop.js.runtime](src/scoop.js.runtime/README.md) 为可执行入口提供通道、编解码和无窗口服务。链接需要 Emscripten。
- [scoop.ui.wasm.bridge](src/scoop.ui.wasm.bridge/README.md) 为组件入口提供挂载、编辑确认和事件派发。

这三个 Cone 已发布 `0.1.0`。生成器为最终入口添加 runtime 或 UI bridge。作者工具的候选版本可以在仓库外独立安装，尚未发布到 npm。参见[发布方案](../docs/js-binding-release.md)和 [Bundle 接口](../docs/js-binding-npm.md)。

## 安装作者工具候选包

需要 Node.js 22.14 以上、版本一致的 Scoop、PM 和 LSP、Wasm GC target、Emscripten 及 Scoop Bundle 0.3.x。编译 Bundle 命令行本身还需 Scoop 的宿主 SDK。若只安装过 Wasm GC target，在 Linux x64 上先执行 `scoopup target add x86_64-unknown-linux-gnu`。CI 使用 Node.js 26。用以下命令在仓库内生成 tarball，也可直接下载 [npm candidates 工作流](https://github.com/scoop-lang/scoop-ui-wasm/actions/workflows/release-js.yml) 的 `npm-tool-candidates` 并解压。

```sh
cd js-binding
scoop install scoop:scoop-bundle:0.3.0
npm ci --ignore-scripts
npm run pack:tools
```

把 `target/npm-tools/` 中的两个 tarball 放入业务项目的 `tools/`。以下命令在业务项目的 npm 根目录执行。只做普通 JS SDK 时安装第一份即可。UI 工具精确依赖同版本通用工具，在本地一起安装。

```sh
npm install --save-dev --ignore-scripts ./tools/scoop-lang-js-bridge-0.1.0.tgz \
  ./tools/scoop-lang-ui-bridge-0.1.0.tgz
npm exec -- scoop-js inspect --project ./scores
npm exec -- scoop-js build --project ./scores --out ./dist/scores
npm exec -- scoop-ui-js build --project ./widgets --out ./dist/widgets
npm exec -- scoop-ui-js generate react --from ./dist/widgets
npm pack ./dist/widgets --ignore-scripts
```

- `--project` 指向单个 library Cone。`--work-dir` 指定独立的可写构建目录。已有的 `Cone.lock` 会按锁使用。未带锁的库使用工作目录内的锁。依赖准备好后可以传 `--offline`。`--dev-cones` 只用于显式指定本地 bridge 开发目录，产物限私有包。
- 混合库使用 `scoop-ui-js` 一次生成 `/dom` 和 `/api`。可按入口指定 `--bundle-config widgets=./ui.toml --bundle-config service=./api.toml`。`--resource` 只追加到 UI 入口。见[混合库示例](tests/fixtures/mixed)。
- 每个最终入口链接一次，再由 Bundle 打包已有结果。`binding.json` 记录实际版本和接口摘要，`assets.json` 记录每个入口的部署文件和校验值。输出目录会整体更新，须指定新目录或同一提供方先前生成的目录。请把自有文件放在输出目录之外。
- 生成 React 入口只需 Node。已安装的组件包可用 `npm exec -- scoop-ui-js generate react --from node_modules/@acme/widgets --out dist/widgets-react` 生成独立适配包。它精确依赖原组件包，复用原有 Wasm 和 `/assets`。包内 React 入口使用可选 peer，独立适配包要求 React 18 或 19。
- 自定义生成流程可导入 [`@scoop-lang/js-bridge/generator`](packages/generator/index.d.mts)。[调用示例](../docs/js-binding-npm.md#21-通用接口)展示了普通服务的完整构建过程。

### 生成可分发的业务包

默认输出 `private: true` 的本地包。向 `build` 或独立 React 生成命令传入 `--npm-manifest publishing/package.json`，并在清单同一目录准备 `README.md` 和 `LICENSE`。下面的清单适用于另外传入 `--resource ./fonts/Regular.ttf`、许可文件为 `publishing/OFL.txt` 的例子。

```json
{
  "name": "@acme/widgets",
  "version": "1.0.0",
  "description": "Review widgets for WebAssembly GC",
  "license": "MIT",
  "scoopNotices": { "widgets.web/Regular.ttf": "OFL.txt" }
}
```

推荐把库资源和许可写入 Cone 的 `[tool.bundle]`。额外资源用 `scoopNotices` 将**包内路径**映射到清单旁的许可文件，生成器会将其收录到 `licenses/`。无额外映射时可省略该字段。清单不接受脚本、依赖或导出覆盖。工具只生成本地目录，不执行上传。

### 在浏览器站点部署

先在 Node 构建步骤中运行以下代码。省略 `entries` 会部署全部入口，混合包可选 `["widgets", "service"]`。

```js
import { copyAssets } from "@acme/widgets/assets"
await copyAssets({ publicDir: "public", entries: ["widgets"] })
```

`copyAssets` 按包名、版本和内容摘要生成独立目录，校验文件完整性，返回入口的相对 URL。Vite 组件在浏览器端按站点基础路径加载，示例支持 `/` 和 `/shop/`。

```tsx
import { useState } from "react"
import { Rating, entryPath } from "@acme/widgets/react"

const entry = typeof document === "undefined" ? undefined
  : new URL(entryPath, new URL(import.meta.env.BASE_URL, document.baseURI))

export function Preview() {
  const [value, setValue] = useState(4)
  return <Rating value={value} onChange={setValue} entry={entry} style={{ width: 200, height: 40 }} />
}
```

混合包服务从 `@acme/widgets/api` 导入 `entryPath` 和 `createClient`，将同样计算出的 URL 传给 `createClient({ entry })`。Node 可直接加载包内文件。见[完整消费工程](tests/consumer)。

## 本地运行 Orbit Press

在仓库根目录进入 `js-binding`。本地验证使用 Node 26、Scoop 和 scoop-lsp 0.2.0-alpha.4、Emscripten 7.0.5。需要为 Scoop 安装 Wasm GC target，并让 `scoop`、`scoop-lsp`、`emcc` 在 PATH 中可用。首次构建还会解析 Cone 依赖。

```sh
cd js-binding
scoop install scoop:scoop-bundle:0.3.0
npm ci --ignore-scripts
npm run build:wasm
npm run demo
npm start
```

- [设计工作台](http://127.0.0.1:4280/) 的海报是 JSX 中的 `<OrbitPrint>`。React 面板控制样式、配色、文字和坐标。拖动画布会写回 X、Y，松手提交，可撤销、重做、缩放和导出 1200 × 1500 PNG。
- [组件实验室](http://127.0.0.1:4280/#lab) 把同一个 `Rating` 交给 React、Vue 3、Svelte 5 和原生 DOM 挂载。点击星星或用方向键修改评分，另一个无窗口 Scoop 服务计算百分比。范围滑块展示 `onCommit`，按钮展示 `onClick`。可以卸载全部控件再挂载。

`PORT=5000 npm start` 可改端口。服务仅监听本机。仅修改前端时运行 `npm run demo` 再刷新页面即可。该步骤从已构建的 UI 包生成 React 入口，打包独立站点到 `dist/site`。更改 Scoop 或共享运行时后先重跑 `npm run build:wasm`。

## 部署到 GitHub Pages

[Poster Lab 和 Orbit Press 工作流](../.github/workflows/pages.yml) 在 Linux 上构建 Wasm 包，再在独立环境中生成 React 入口并运行浏览器测试。PR 只执行构建和测试。相关改动合入 `main` 后，工作流将测试通过的 `dist/site` 放在 `/orbit-press/` 子目录，和位于首页的 Poster Lab 一起部署到 GitHub Pages。也可在 Actions 中选择 `main` 手动运行该工作流。

## 分层与产物

| 层 | 代码及职责 | 生成物 |
|---|---|---|
| 通用 JS | [注解](src/scoop.js/src/export.scoop)、[Scoop 运行时](src/scoop.js.runtime)、[JS 会话](packages/runtime)、[生成器](packages/generator) 负责发现公开方法、校验数据、生成静态调用和请求响应 | `dist/scores`，含类型、ESM 及 `service.web` |
| UI | [Scoop 根组件](src/scoop.ui.wasm.bridge/src/widget.scoop)、[UI 生成器](packages/ui-generator)、[DOM 宿主](packages/dom) 负责 `View`、模型、事件与画布生命周期 | `dist/widgets` 中的 `schema/`、`dom/` 和 `widgets.web/` |
| React | [生成器与适配器](packages/react) 只读取组件描述、类型和 package.json，生成带声明的命名导出 | `dist/widgets/react` 或单独的 npm 包 |
| 其他消费方 | [Vue](demo/vue.mjs) 使用 `modelValue` 与 `update:modelValue`，[Svelte](demo/Rating.svelte) 使用 `$bindable`，[DOM](demo/dom.mjs) 直接挂载 | 独立打包的最小示例，共用同一份 `widgets.web` |

Vue 和 Svelte 目前验证评分组件的绑定、更新和卸载。增加框架时从 `schema/widgets.json`、`schema/types.json` 和 `/dom` 开始。适配器负责框架的属性映射与生命周期，模型确认由公共宿主处理。框架适配器无需改动 Scoop 或重新编译 Wasm。

## 声明和生成

导出方是一个 library Cone，依赖 [scoop.js](src/scoop.js/Cone.toml)。在公开 object 的同步方法上标记 `@JsExport`，可传入 JS 名称。示例见 [Scores](examples/scores/src/scores.scoop) 与 [Widgets](examples/widgets/src/widgets.scoop)。

```scoop
import scoop.js.JsExport
import scoop.ui.*
import scoop.ui.component.rating as makeRating

public object Widgets {
    @JsExport("Rating")
    public fun rating(value: Binding<Double>, maximum: Int = 5, enabled: Boolean = true): View =
        makeRating(value, maximum = maximum, enabled = enabled)
}
```

```sh
node packages/generator/cli.mjs inspect --project examples/scores --target wasm32-unknown-wasmgc
node packages/generator/cli.mjs build --project examples/scores --out dist/scores
npm run build
node packages/ui-generator/cli.mjs generate react --from dist/widgets --out dist/widgets-react
```

`npm run build` 生成两个示例包和内置 React 入口。[构建脚本](scripts/build.mjs) 展示如何向 `scoop-ui-js build` 多次传入 `--resource` 打包字体。命令最后一行演示单独生成 React 包，原有组件包只读。若省略 `--out`，则生成包内的 `./react` 子路径，并把 React 声明为可选 peer。`npm run generate:react` 可以单独重跑这一步。`@generated/*` 是本地包名，可用 `npm pack ./dist/widgets` 和 `npm pack ./dist/scores` 生成安装包。

默认先构建 `.slib`，再从临时消费 Cone 批量执行 `scoop-lsp query members`。`--source` 可切换到源码路径，`--package demo.scores` 可限定包。入口、独立锁文件和中间结果位于提供方的 `target/js-binding/`。生成的静态调用须通过 `scoop check` 和实际 Wasm 构建。当前识别 `scoop:scoop.js:0.1.0` 的标记与 `scoop:scoop.ui:0.2.0` 的 UI 类型。无需修改编译器或使用 `@Export`。

## 调用

```js
import { createClient } from "@generated/scores"

const scores = await createClient()
try {
  console.log(await scores.percent({ value: 4 })) // 80
} finally {
  scores.close()
  await scores.done
}
```

每个客户端有独立会话。方法接受命名参数并返回 Promise。单次业务异常只拒绝对应请求。关闭会拒绝未完成请求，重复关闭是安全的。`ready` 与 `done` 的生命周期由宿主驱动。会话以一次性令牌配对，启动校验协议版本和描述指纹，回调通过微任务交给 JS。底层使用当前 Wasm GC 加载器的 `scoopWindow` 生命周期钩子，工具链升级时需要重跑运行时测试。

- `Int` 校验 32 位范围，`Long` 使用 `bigint`，浮点值须有限。布尔、字符串、数组、单层可空值、无载荷枚举、带载荷枚举及可按公开主构造器还原的数据 struct 均按值复制。`Unit` 返回 `void`。
- 省略或传入 `undefined` 会调用 Scoop 自身的默认表达式。`null` 只适用于可空值。独立缺省参数按组合生成调用分支，当前上限为 10 个，建议用小型包装方法。设置 `SCOOP_JS_REPORT=1` 可查看分支数和生成体积。
- 开放泛型、递归数据、挂起方法、任意类实例和同步求值回调不在支持范围内。通知型回调会得到转发闭包，没有监听器时丢弃通知。

```tsx
import { useState } from "react"
import { Rating } from "@generated/widgets/react"

export function Review() {
  const [score, setScore] = useState(3)
  return <Rating value={score} onChange={setScore} style={{ width: 170, height: 36 }} />
}
```

React 在提交后更新回调和完整输入，普通属性更新复用同一画布。单个 `Binding<T>` 使用 `onChange`，多个模型按字段生成 `onFirstChange` 等回调。普通事件映射为 `onCommit`、`onClick` 等。可用 `ref` 访问 `ready` 和 `focus()`，用 `hostProps` 设置宿主属性，`onError` 接收错误。服务端渲染输出空宿主，客户端挂载时才加载 Wasm。

```js
import { mountWidget, Rating } from "@generated/widgets/dom"

const widget = mountWidget(document.querySelector("#review"), Rating, {
  inputs: { value: 3 },
  onEdit({ id, epoch, value }) {
    widget.commit({ value: Math.min(4, value) }, { through: id, epoch })
  },
  onError: console.error,
})
await widget.ready
// 在宿主卸载时执行
widget.dispose()
await widget.done
```

- 宿主需要由 CSS 给出尺寸。每个实例独占一个 canvas 和 Wasm 会话。外部布局、滚动、裁剪及层叠遵循 DOM，内部布局由 Scoop UI 负责。零尺寸时等待可见尺寸后启动。大量细粒度控件宜合成一个 Scoop 根。
- `commit` 提交完整快照。编辑时 Scoop 先同步读回草稿，父级可接受、修正或拒绝，再用编辑编号确认。相同值也可确认。旧确认无法覆盖更新的草稿。`reset` 清空草稿并开启新代次，异步确认应始终带上原始 `epoch`。
- 部署时完整复制 `service.web/` 和 `widgets.web/`，保留内部相对路径和资源许可。若打包器改变入口位置，可分别向 `createClient` 或组件的 `entry` 传入对应 `app.mjs` 的绝对 URL。默认使用 raster，其他渲染模式取决于实际工具链及浏览器支持。示例包含完整中文字体，初次加载有额外开销。

## 验证

```sh
# 需要时安装 Chromium，或设置 CHROME_PATH 指向本机 Chrome
npx playwright-core install --only-shell chromium
STRESS=1 npm run ci
npm run pack:tools
npm run test:tools
(cd tests/consumer && npm ci --ignore-scripts && node verify.mjs ../../target/npm-products)
# 可选，比较直接调用 mountWidget 和使用 React 各挂载 1、4、16 个 Scoop 组件的开销
BENCH=1 npm run test:browser
```

`npm test` 验证源码与产物查询、类型转换、并发和错误、SSR、无编译器生成与隔离安装。`npm run typecheck` 验证生成声明。`npm run test:browser` 在临时端口访问子目录部署，覆盖真实画布读像素、交互、跨框架同步、StrictMode、卸载和 PNG 下载。`STRESS=1` 加入 50 次装卸及 300 帧更新。[Linux CI](../.github/workflows/pages.yml) 将 Wasm 构建和无 Scoop 的前端消费分开执行。

`BENCH=1` 统计全部实例就绪时间、首帧以及 30 次同步更新的中位数和第 95 百分位。测试逐帧读取评分画布像素，耗时包含浏览器调度和像素回读。该指标适合在同一台机器上对照两个宿主。
