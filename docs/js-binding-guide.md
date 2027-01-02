# 把 Scoop 评分组件打成 npm 包，在 JavaScript 和 React 中使用

做完这篇教程，你会得到一个可以交给前端同事的文件 **`generated-widgets-0.1.0.tgz`** 和一个能运行的网页。页面初始显示 **3 星，60%**。点第一颗星，文字变为 **1 星，20%**。点“恢复 3 星”，星星和百分比一起恢复。

星星由 Scoop UI 绘制，百分比由 Scoop 函数计算。React 保存分数、显示文字和按钮。可以先到[组件实验室](https://scoop-lang.github.io/scoop-ui-wasm/orbit-press/#lab)体验同类交互。

| 你的目标 | 从哪里开始 | 准备工作 |
| --- | --- | --- |
| 自己开发并打包 | [写 Scoop 代码](#scoop) → [安装工具](#pack) → [打包](#build) | Scoop、Emscripten、Node.js、npm 和 Git |
| 拿到成品包后接入网页 | [装包](#install) → [调用函数](#js) → [复制资源](#assets) → [写组件](#react) → [运行](#run) | Node.js 26、npm 和支持 Wasm GC 的浏览器 |
| 查阅调用方式 | [普通函数](#js) · [React 组件](#react) · [原生 DOM](#dom) | 已安装成品包 |

<a id="when-to-use"></a>

## 哪些界面值得用 Scoop

**把复杂的交互区域作为一个整体交给 Scoop，普通网页控件优先用 HTML。** 本文选星级评分，是为了用很少的代码演示双向绑定。实际项目里，单独做一个五星评分，用原生单选按钮配合 CSS 通常更轻。

在当前实现中，**每个独立挂载的 Scoop UI 组件都有自己的画布和 Wasm 会话**。即使浏览器已经缓存了同一份 Wasm 文件，新实例仍需初始化、分配内存并绘制首帧。在 Scoop 内先组合多个控件，只导出并挂载它们共同的根视图，就能共用一张画布和一个会话。

| 页面场景 | 建议做法 |
| --- | --- |
| 海报编辑器、图形标注、带缩放和拖动的预览区 | 在 Scoop 内完成绘制、命中测试和拖动。像 [Orbit Press](https://scoop-lang.github.io/scoop-ui-wasm/orbit-press/) 一样，让 React 负责工具栏、设置表单和页面导航 |
| 已有一组相互联动的 Scoop 控件，想在网页里复用 | 在 Scoop 里把它们组合成一个面板，再给返回整个面板的工厂加 `@JsExport`。只向网页暴露需要读写的值和事件 |
| 商品列表、评论流、表格中反复出现评分或缩略图 | 列表用 HTML、CSS 或静态图片展示。确实需要复杂编辑时，等用户选中一项再打开一个可复用的 Scoop 编辑器 |
| 按钮、链接、表单、需要搜索和复制的正文 | 优先保留原生 HTML 的语义、键盘操作和浏览器表单行为 |

举个例子，React 分别渲染两个 `<Rating>` 会创建两张画布。即使外面再套一层 React 组件，仍是两张。仓库的 [`TwoRatings` 示例](../js-binding/examples/widgets/src/widgets.scoop) 在 Scoop 的 `column` 中组合两组评分，React 只挂载一次，仍能通过 `onFirstChange` 和 `onSecondChange` 分别接收修改。[查看多实例实测和测量方法](#mount-cost)。

## 示例目录

下文按 macOS 或 Linux 终端编写。**文件标题都相对于 `rating-demo/`**。第 1 至 3 节在 `author/` 工作，第 4 节起切换到独立项目 `web/`。完成后，主要文件如下。

```text
rating-demo/
├── author/
│   ├── widgets/                    你写的 Scoop 库
│   ├── tools/                      两个生成器的安装包
│   ├── dist/widgets/               工具生成的 npm 包目录
│   └── generated-widgets-0.1.0.tgz  交给前端的成品
└── web/
    ├── scores.mjs                 包装 Scoop 计算方法
    ├── check.mjs                  用 Node 验证计算结果
    ├── prepare.mjs                复制 Wasm 文件
    ├── RatingField.jsx            封装 React 组件
    ├── main.jsx                   页面与状态
    └── index.html                 网页入口
```

<a id="scoop"></a>

## 1. 写一个 Scoop 库

任选一个工作目录，先建好项目骨架。接着在 `widgets/` 下新建下面两个文件。

```sh
mkdir -p rating-demo/author/widgets/src rating-demo/web
cd rating-demo/author
```

### author/widgets/Cone.toml

Cone 是 Scoop 的包。把 `kind` 设为 `library`，这样只需提供公开方法，启动 Wasm 的 `main` 由工具生成。

```toml
schema = 1

[cone]
group = "demo"
name = "widgets"
version = "0.1.0"
kind = "library"
supported-targets = ["wasm32-unknown-wasmgc"]

[dependencies]
"scoop:scoop.js" = "=0.1.0"
"scoop:scoop.ui" = "0.2.0"
"scoop:scoop.ui.component" = "0.2.4"
```

`scoop.js` 提供导出标记，另外两个库提供 UI 类型和评分控件。工具会给生成的入口添加 `scoop.js.runtime` 和 `scoop.ui.wasm.bridge`，业务库无需手动声明它们。

### author/widgets/src/widgets.scoop

```scoop
package demo.widgets

import scoop.js.JsExport
import scoop.ui.*
import scoop.ui.component.rating as makeRating

public object Widgets {
    @JsExport("Rating")
    public fun rating(value: Binding<Double>, enabled: Boolean = true): View = makeRating(
        value,
        maximum = 5,
        enabled = enabled
    )

    @JsExport
    public fun percent(value: Double): Double = value * 20.0
}
```

这里导出了两个方法。`makeRating` 是给库里的 `rating` 起的导入别名，方便与自己的同名方法区分。

| Scoop 写法 | JavaScript 端会得到什么 |
| --- | --- |
| `@JsExport("Rating")` 标记返回 `View` 的 `rating` | 名为 `Rating` 的组件。大写名称可直接用于 JSX |
| `value: Binding<Double>` | React 用 `value` 传入数字，用户点星星时 `onChange` 收到新数字 |
| `enabled: Boolean = true` | 可选的 `enabled` 属性。省略时用 Scoop 的默认值 |
| `@JsExport` 标记 `percent` | 保留方法名。调用 `await client.percent({ value: 3 })` 得到 `60` |

导出方法要放在公开的 `object` 上，使用 `public fun`。这里用同步、非泛型方法。未标记的方法留在 Scoop 内部。

<a id="pack"></a>

## 2. 安装打包工具

以下命令都在 **`rating-demo/author/`** 执行。只用成品包的读者可以[跳到第 4 节](#install)。

### 先检查编译环境

本例用 Node.js 26、Scoop / PM / LSP `0.2.0-alpha.4`、Emscripten `7.0.5` 和 Scoop Bundle `0.3.0` 验证。先安装带宿主 SDK 的 [Scoop](https://scoop-lang.org/) 和 Emscripten，并在已启用 Emscripten 环境的终端操作。首次安装 Wasm GC 目标和 Bundle 时执行下面两条命令。

```sh
scoopup target add wasm32-unknown-wasmgc
scoop install scoop:scoop-bundle:0.3.0
```

如果已装好，直接检查版本。`scoop`、`scoop pm`、`scoop-lsp` 的版本需要一致，`scoop bundle` 应显示 `0.3.x`。

```sh
node --version
npm --version
scoop --version
scoop pm --version
scoop-lsp --version
scoop bundle --version
emcc --version
```

### 取得两个作者工具

Scoop 依赖会从公共 registry 下载。两个 npm 作者工具目前以候选包提供。下面用 GitHub CLI（`gh`）取一份与本文匹配的源码，临时放到 `rating-demo/scoop-ui-wasm/`，生成两个安装文件。没有 `gh` 也可以将第一条命令换成 `git clone https://github.com/scoop-lang/scoop-ui-wasm.git ../scoop-ui-wasm`。已有这两个文件时，把它们放到 `author/tools/`，跳过这组命令。

```sh
gh repo clone scoop-lang/scoop-ui-wasm ../scoop-ui-wasm
git -C ../scoop-ui-wasm checkout --detach f79557fc5029fd2c683d295519f1df1b883888e5
npm --prefix ../scoop-ui-wasm/js-binding run pack:tools
mkdir -p tools
cp ../scoop-ui-wasm/js-binding/target/npm-tools/*.tgz tools/
```

安装后运行一次 `--version`，预期看到 `scoop-ui-js 0.1.0`。

```sh
npm init -y
npm install --save-dev --ignore-scripts \
  ./tools/scoop-lang-js-bridge-0.1.0.tgz \
  ./tools/scoop-lang-ui-bridge-0.1.0.tgz
npm exec -- scoop-ui-js --version
```

`scoop-js` 处理普通方法。`scoop-ui-js` 使用同一套生成器，还认识返回 `View` 的方法。我们的库同时包含两种方法，**用 `scoop-ui-js` 构建一次就够了**。这两个工具只装在 `author/`。

<a id="build"></a>

## 3. 生成 JS 接口，加入 React 入口，再打成一个包

仍在 `author/`。首次构建会下载依赖并编译 UI 库，可能需要几分钟。想先检查代码和导出名称，可以运行下面这组命令。最后一行应列出 `Rating` 和 `percent`，顺序不限。

```sh
scoop check ./widgets --target wasm32-unknown-wasmgc --release
npm exec -- scoop-ui-js inspect --project ./widgets > exports.json
node -p 'require("./exports.json").map(m => m.name)'
```

接下来依次执行三条命令。`--project` 指向含有 `Cone.toml` 的库目录。`--out` 选择一个新的输出目录，`--from` 指向刚生成的目录。

```sh
npm exec -- scoop-ui-js build --project ./widgets --out ./dist/widgets
npm exec -- scoop-ui-js generate react --from ./dist/widgets
npm pack ./dist/widgets --ignore-scripts --silent
```

| 命令 | 做了什么 | 去哪里看结果 |
| --- | --- | --- |
| `build` | 编译 Scoop，调用 Bundle 打包 Wasm，生成 JS 接口和 TypeScript 声明 | `dist/widgets/dom/` 是组件宿主，`dist/widgets/api/` 是普通函数客户端 |
| `generate react` | 根据上一步生成的组件描述增加 React 包装，复用同一份 UI Wasm | `dist/widgets/react/`，包括 `index.mjs` 和 `index.d.mts` |
| `npm pack` | 将以上内容和运行时资源一起压缩，保存在当前目录 | `author/generated-widgets-0.1.0.tgz` |

**交给前端的只有最后这个文件。** `tools/` 里的两个 `.tgz` 是生成器。成品已经带有 Wasm、JS 和类型声明，安装它的项目无需再运行 Scoop。

打开 `author/dist/widgets/package.json` 能看到 `"name": "@generated/widgets"`。默认包名取自 Cone 的 `name = "widgets"`，加上 `@generated/` 前缀。安装时用文件路径，写 `import` 时用包名。默认包是私有包，适合这样本地安装和分发。

<a id="install"></a>

## 4. 在独立的 JS 项目安装成品包

从 `author/` 切到旁边的 `web/`。如果从本节开始，请先按上面的目录图创建 `rating-demo/author/` 和 `rating-demo/web/`，把收到的文件放入 `author/`，从 `author/` 运行下面的命令。

```sh
cd ../web
npm init -y
npm install ../author/generated-widgets-0.1.0.tgz react@18.3.1 react-dom@18.3.1
npm install --save-dev vite@8.4.6
```

已有 Vite + React 项目时，直接在项目根目录运行 `npm install` 加上实际的 `.tgz` 路径即可。保留已有的 React、Vite 和启动脚本，把[资源复制](#assets)加入自己的构建步骤。

接下来所有文件都放在 **`rating-demo/web/`**，命令也在这里执行。这个包有四个常用入口。应用代码只从这里导入，无需导入 `@scoop-lang/js-bridge` 或 `@scoop-lang/ui-bridge`。

| 导入路径 | 用途 |
| --- | --- |
| `@generated/widgets/api` | 从 Node 或浏览器调用 `percent` |
| `@generated/widgets/assets` | 在 Node 构建步骤里复制浏览器所需的文件 |
| `@generated/widgets/react` | 导入 `Rating` 和 UI 的入口路径 |
| `@generated/widgets/dom` | 不使用 React 时直接挂载评分组件 |

<a id="js"></a>

## 5. 先用 Node 调一个 Scoop 函数

生成器已把 `percent` 变成返回 Promise 的方法。它接收按名称传参的对象，例如 `client.percent({ value: 3 })`。如果希望业务代码写成 `scores.percent(3)`，可以自己写下面这个很小的 JS 包装。

### web/scores.mjs

```js
import { createClient, entryPath } from "@generated/widgets/api"

export async function openScores(base) {
  const entry = base ? new URL(entryPath, base) : undefined
  const client = await createClient({ entry })
  return {
    percent(score) {
      return client.percent({ value: score })
    },
    async close() {
      client.close()
      await client.done
    }
  }
}
```

`openScores()` 会另外启动一个无界面的 Wasm 实例。Node 能直接从安装包加载它。浏览器要传站点地址 `base`，后面会用到。

本例用 `percent` 演示如何调用已有的 Scoop 逻辑。如果业务只需要把五星评分换算成百分比，直接在 JS 中算 `score * 20` 就够了，可以省去整个计算入口。确实要复用 Scoop 计算逻辑时，在页面或功能模块打开时创建一次客户端，多次调用，结束时关闭。

### web/check.mjs

```js
import { openScores } from "./scores.mjs"

const scores = await openScores()
try {
  console.log(await scores.percent(3))
  console.log(await scores.percent(5))
} finally {
  await scores.close()
}
```

在 `web/` 中执行下面的命令。

```sh
node check.mjs
```

终端应依次打印 `60` 和 `100`。这两个结果来自第 1 节的 Scoop 方法。到这里，打包、安装和普通函数调用都已经验证了。

<a id="assets"></a>

## 6. 让浏览器能加载 Wasm

Vite 会打包页面导入的 JS。Scoop 的加载器还需要按相对位置找到 `.wasm` 和资源文件。先在 Node 中把它们复制到 Vite 的 `public/`，再把入口 URL 传给组件和函数客户端。

### web/prepare.mjs

```js
import { copyAssets } from "@generated/widgets/assets"

await copyAssets({ publicDir: "public" })
```

在 `web/` 运行一次下面的命令，把复制步骤接到开发和生产构建中。

```sh
npm pkg set 'scripts.dev=node prepare.mjs && vite' \
  'scripts.build=node prepare.mjs && vite build' \
  'scripts.preview=vite preview'
```

运行 `npm run dev` 或 `npm run build` 时，将自动生成 `public/scoop-assets/`。本例既要画星星，又要计算百分比，所以复制两个入口。只显示控件时，可以改用 `copyAssets({ publicDir: "public", entries: ["widgets"] })`，并移除页面中调用普通函数的部分。

**两个模块都导出 `entryPath`，指向不同文件。** `/react` 指向绘制组件用的 `widgets.web/app.mjs`，`/api` 指向计算用的 `api/service.web/app.mjs`。路径中含有版本和内容摘要，直接使用各自导出的值即可。

<a id="react"></a>

## 7. 在 React 中包装和使用

### web/RatingField.jsx

第 3 节的 `generate react` 已经生成了能直接使用的 `<Rating>`，并处理挂载、更新和卸载。这里再写一个可选的业务组件 `RatingField`，统一指定资源地址、控件尺寸，并把网页常用的 `disabled` 转成 Scoop 需要的 `enabled`。

```jsx
import React from "react"
import { Rating, entryPath } from "@generated/widgets/react"

const base = new URL(import.meta.env.BASE_URL, document.baseURI)
const entry = new URL(entryPath, base)

export function RatingField({ value, onChange, disabled = false }) {
  return (
    <Rating
      entry={entry}
      value={value}
      onChange={onChange}
      enabled={!disabled}
      style={{ width: 216, height: 48 }}
      onError={console.error}
    />
  )
}
```

页面以后只需写 `<RatingField value={score} onChange={setScore} />`。`onChange` 收到的是新分数，可以直接传给 React 的状态更新函数。星星需要一个有宽高的宿主，示例给它留出 216 × 48 像素。

### 怎样减少挂载和更新开销

- **更新属性，保留实例。** 示例把 `entry` 放在组件函数外。每次渲染都执行 `new URL(...)` 会创建新对象，即使地址相同，适配器也会重新挂载。保持 `entry` 和 `renderer` 稳定，直接更新 `value`，避免用变化的分数当 React 的 `key`。
- **按需挂载。** 弹窗或次要标签页可以等第一次打开时再挂载。短时间频繁切换可以保留实例，长期不用则卸载。用 CSS 隐藏已经启动的画布仍会占用内存。React 卸载时会自动清理，原生 JS 需要调用 `dispose()`。
- **让拖动反馈跟手。** 受控输入的 `onChange` 及时更新本地状态。保存到服务器、生成预览等耗时操作可以延后，或交给支持 `onCommit` 的组件在操作结束时触发。尽量让 Scoop 在内部处理逐帧绘制，避免每帧把整份文档传回网页。

### web/index.html

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <title>我的评分</title>
    <link rel="icon" href="data:,">
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/main.jsx"></script>
  </body>
</html>
```

### web/main.jsx

页面把 `score` 作为唯一的评分值。点星星和点按钮都会调用 `setScore`。每当分数变化，`useEffect` 就调用一次第 5 节的 JS 包装。快速切换时，`current` 让过期的计算结果失效。

```jsx
import React, { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { RatingField } from "./RatingField.jsx"
import { openScores } from "./scores.mjs"

const base = new URL(import.meta.env.BASE_URL, document.baseURI)
const scores = await openScores(base)

function App() {
  const [score, setScore] = useState(3)
  const [label, setLabel] = useState("计算中")

  useEffect(() => {
    let current = true
    scores.percent(score).then(
      n => { if (current) setLabel(n + "%") },
      () => { if (current) setLabel("换算失败") }
    )
    return () => { current = false }
  }, [score])

  return (
    <main>
      <h1>我的评分</h1>
      <RatingField value={score} onChange={setScore} />
      <p>{score} 星，{label}</p>
      <button onClick={() => setScore(3)}>恢复 3 星</button>
    </main>
  )
}

createRoot(document.getElementById("root")).render(<App />)
window.addEventListener("pagehide", event => {
  if (!event.persisted) void scores.close()
})
```

<a id="run"></a>

### 运行和检查

```sh
npm run dev
```

打开 Vite 在终端打印的地址，用下面三步确认双向交互。

| 操作 | 页面应显示 | 验证了什么 |
| --- | --- | --- |
| 第一次打开 | 三颗星亮起，`3 星，60%` | React 传初值，Scoop 绘制并计算 |
| 点第一颗星 | 一颗星亮起，`1 星，20%` | Scoop 更新绑定，React 收到新分数 |
| 点“恢复 3 星” | 三颗星重新亮起，`3 星，60%` | React 从外部控制同一个 Scoop 组件 |

按 `Ctrl+C` 停止开发服务器。仍在 `web/` 中构建并预览生产版。

```sh
npm run build
npm run preview
```

部署网站时上传 **`web/dist/` 的全部内容**。如果站点在 `/shop/` 子目录，将构建命令改为 `npm run build -- --base=/shop/`，预览时也传 `npm run preview -- --base=/shop/`。上面的代码会根据 Vite 的 `BASE_URL` 计算地址。服务器要能以 JavaScript 模块和 `application/wasm` 分别提供 `.mjs` 和 `.wasm`。

---

<a id="dom"></a>

## 不用 React 时怎样挂载组件

这段示例独立使用 `/dom`，只需要成品包和 Vite。保留第 6 节的资源复制步骤，在 `web/` 新建 `plain.html`，用 `npm run dev` 启动后打开 `/plain.html`。若希望把它作为生产站点首页，可用这份内容替换 `web/index.html`，再运行 `npm run build`。

```html
<!doctype html>
<html lang="zh-CN">
  <head><meta charset="utf-8"><title>原生评分</title></head>
  <body>
    <div id="rating" style="width:216px;height:48px"></div>
    <output id="score">3</output> 星
    <button id="remove">卸载</button>
    <script type="module">
      import { Rating, mountWidget, entryPath } from "@generated/widgets/dom"

      const base = new URL(import.meta.env.BASE_URL, document.baseURI)
      const widget = mountWidget(document.querySelector("#rating"), Rating, {
        entry: new URL(entryPath, base),
        inputs: { value: 3 },
        onEdit({ value, id, epoch }) {
          document.querySelector("#score").value = value
          widget.commit({ value }, { through: id, epoch })
        },
        onError: console.error
      })
      await widget.ready
      document.querySelector("#remove").onclick = async () => {
        widget.dispose()
        await widget.done
      }
    </script>
  </body>
</html>
```

点星星会触发 `onEdit`。页面用 `commit` 交回自己接受的输入值，并用 `id` 和 `epoch` 标识正在确认的那次编辑。点“卸载”会释放画布和 Wasm 实例。React 版本由生成的适配器负责这些操作。

## 换成自己的项目时

### 只想导出计算方法

只导出普通方法时，Scoop 库只需引入 `scoop.js` 和业务代码用到的依赖。作者工具只要 `@scoop-lang/js-bridge`。在 `author/` 里可以直接拿第 2 节下载的 [Scores 示例](../js-binding/examples/scores/src/scores.scoop) 试一次。

```sh
npm exec -- scoop-js build \
  --project ../scoop-ui-wasm/js-binding/examples/scores --out ./dist/scores
npm pack ./dist/scores --ignore-scripts --silent
```

这个 Cone 名为 `scores`，所以得到 `generated-scores-0.1.0.tgz`。在 `web/` 中执行 `npm install ../author/generated-scores-0.1.0.tgz`。如果只做第 5 节的 Node 测试，把 `scores.mjs` 第一行改为下面这行即可。纯函数包把客户端放在根入口，混合包才使用 `/api`。

```js
import { createClient, entryPath } from "@generated/scores"
```

如果网页也改用这个独立计算包，`prepare.mjs` 需要同时复制两个包的资源。原来的 `RatingField.jsx` 可以直接复用。

```js
import { copyAssets as copyUI } from "@generated/widgets/assets"
import { copyAssets as copyScores } from "@generated/scores/assets"

await copyUI({ publicDir: "public", entries: ["widgets"] })
await copyScores({ publicDir: "public" })
```

### 给自己的包命名和升级

默认 `@generated/widgets` 适合本地试用。需要自己的包名时，先在 `author/publishing/` 准备 `package.json`、描述用法的 `README.md` 和实际采用的 `LICENSE`。例如，下面是一个使用 MIT 许可的示例清单。请替换成你有权限使用的名称和适用的许可。

```json
{
  "name": "@my-team/widgets",
  "version": "1.0.0",
  "description": "Five-star rating for the web",
  "license": "MIT"
}
```

在 `author/` 执行下面的命令。这里的 `publishing/package.json` 只描述要分发的组件包，生成器会设置依赖和导出路径。这次输出到单独的 `dist/release/`，保留教程原来的 `dist/widgets/`。

```sh
npm exec -- scoop-ui-js build --project ./widgets --out ./dist/release \
  --npm-manifest ./publishing/package.json
npm exec -- scoop-ui-js generate react --from ./dist/release
npm pack ./dist/release --ignore-scripts --silent
```

新文件名是 `my-team-widgets-1.0.0.tgz`。前端安装新文件后，将导入前缀从 `@generated/widgets` 统一改成 `@my-team/widgets`，包括 `prepare.mjs` 中的路径。`npm pack` 只在本地生成文件。

请把自己写的 JS 包装保存在 `web/` 或单独维护的包里，重建会整体替换 `--out` 指定的目录。只改页面时，运行 Vite 即可。

修改 Scoop 代码后，给 `Cone.toml` 中的库升级版本。默认生成的包沿用该版本。使用 `--npm-manifest` 时，还要独立更新清单里的 npm 版本。若已有 `Cone.lock`，在 `author/` 运行 `scoop check ./widgets --target wasm32-unknown-wasmgc --release` 同步依赖。重新执行 `build`、`generate react` 和 `npm pack`，在 `web/` 安装新文件并重启开发服务器。

<a id="mount-cost"></a>

## 同时挂载多少个组件合适

先在目标设备上比较单个实例和页面实际需要的数量。除了等多久才能看到内容，还要看滚动和拖动是否流畅，以及反复打开、关闭编辑器后内存是否持续增长。

下面是用仓库的 [`Rating` 挂载测试](../js-binding/tests/mounts.jsx)做的一次对照。测试在 Apple M4 Pro、无头 Chrome 159、React 19 和默认 raster 渲染下运行，表中为三轮中位数。计时从 React 开始挂载到所有评分画布首次显示正确像素，包含等待浏览器绘制和读取像素的时间。

| 同时挂载的 `<Rating>` 数量 | 1 个 | 4 个 | 16 个 |
| --- | ---: | ---: | ---: |
| 全部画布显示首帧 | 71 ms | 230 ms | 871 ms |

这些数据只说明本机增加独立挂载数量带来的启动成本，不能据此推算普通 HTML 的耗时或设定通用数量上限。想在本机复测，按[仓库验证说明](../js-binding/README.md#验证)先构建示例，再在 `js-binding/` 运行 `BENCH=1 npm run test:browser`。输出中的 `DOM` 和 `React` 两组都使用 Scoop 画布，区别在于谁负责挂载。

## 遇到问题先看这里

| 现象 | 先检查 |
| --- | --- |
| `scoop bundle` 找不到或版本为 `0.1.x` | 在执行 `npm exec` 的同一终端安装 Bundle 0.3.0 并检查版本。若安装时提示宿主 `scoop.core` 缺失，按提示用 `scoopup target add` 安装宿主 SDK |
| 找不到 `@generated/widgets/react` | 确认打包前执行了 `generate react`，再看 `web/node_modules/@generated/widgets/package.json` 的 `exports` 有没有 `./react` |
| Node 测试通过，网页请求 `app.mjs` 却返回 404 或 HTML | 检查 `web/public/scoop-assets/` 是否生成、Vite 的部署前缀是否正确、静态服务器是否把资源请求重定向到首页 |
| Vite 提示 `"use client"` 指令可能无法保留 | 本例在浏览器中运行。构建成功后，用 `npm run preview` 验证上面的三步交互 |
| 星星没有显示 | 打开浏览器控制台查看 `onError`，检查宿主实际宽高是否大于零，浏览器是否支持 Wasm GC |
| 点星星后又跳回旧分数 | 检查 `onChange` 是否把新分数写入了传给 `value` 的那份状态 |

更多选项见[生成器参数、资源与类型说明](../js-binding/README.md)。
