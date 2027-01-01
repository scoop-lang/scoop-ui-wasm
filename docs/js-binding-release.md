# Scoop UI Wasm 的 JavaScript 绑定发布方案

本文以 [scoop-ui-wasm 的 ccaa30d 提交](https://github.com/scoop-lang/scoop-ui-wasm/tree/ccaa30d0b45d0379608d21c848d130032feebc5f/js-binding) 为基线。只支持 `wasm32-unknown-wasmgc` 目标，CI 和发布使用 GitHub 托管的 Linux runner。

**三个 Scoop Cone 的 `0.1.0` 已在公共 registry 发布。** [发布操作说明](release.md) 记录实际流程。两个 npm 开发工具已提供 Linux CI 验证的候选包，供库作者把 Scoop 方法和 UI 组件打成 npm 包，尚未公开发布。B 批官方预编译控件留待单独评估。

[工具设计与实施计划](js-binding-npm.md) 记录 Scoop Bundle 0.3.x 的对接方式。每个最终可执行入口的依赖收集、完整 `.web`、资源索引和随包材料由 Bundle 负责。npm 工具负责绑定、类型、框架入口、`assets.json` 和 npm 包组装。本文后续从 npm registry 安装的命令是目标用法，当前请按 [js-binding README](../js-binding/README.md) 安装 tarball。

库作者负责生成、测试和发布成品。前端开发者安装成品和所选框架，浏览器应用还要部署成品内的 Wasm、字体等资源。前端项目无需安装 Scoop、LSP 或 Emscripten。

**待定事项**包括 npm 组织及发布权限、第二批官方控件的范围与字体策略。npm 包名称与版本以最终发布记录为准。现有实现可在 [Orbit Press](https://scoop-lang.github.io/scoop-ui-wasm/orbit-press/) 和[组件实验室](https://scoop-lang.github.io/scoop-ui-wasm/orbit-press/#lab) 体验。

## 阅读导航

- 想接入组件，先看[React 安装与资源部署](#31-在-react-项目中安装组件包)和[原生 DOM、Vue 与 Svelte](#32-在其他宿主中挂载组件)。
- 想发布自己的库，先看[生成 JS SDK](#33-为普通-scoop-库生成-js-sdk)、[生成 UI 组件包](#34-为-scoop-ui-库生成多框架组件包)和[包结构](#4-npm-包和资源设计)。
- 维护发布流程时，依次核对[仓库外构建](#5-让仓库外的构建可靠运行)、[发行流程](#6-维护者如何发布)和[实施与验收](#7-实施顺序和验收)。

## 1. 发布范围与职责

### 1.1 官方维护的发布物

首版建议统一从 `0.1.0` 开始。后续按各包的公开接口和依赖变化独立升版。

| Scoop registry 第一批 | 包含内容 | 直接使用方 |
|---|---|---|
| `scoop:scoop.js` | `@JsExport` 注解，仅依赖核心能力 | 声明导出方法的 Scoop 库 |
| `scoop:scoop.js.runtime` | 消息通道、值编解码、无窗口服务和 `native/bridge.c` | 生成的服务入口、组件入口和 UI bridge |
| `scoop:scoop.ui.wasm.bridge` | UI 根组件、模型写入与确认、事件和 UI 调度 | 生成的组件入口 |

| npm 包 | 包含内容 | 安装方式 |
|---|---|---|
| `@scoop-lang/js-bridge` | `scoop-js` 命令、LSP 分析、公共生成接口、JS 客户端模板 | 第一批。SDK 作者安装为开发依赖 |
| `@scoop-lang/ui-bridge` | `scoop-ui-js` 命令、组件描述生成、DOM 和 React 模板 | 第一批。组件库作者安装为开发依赖，自动带入通用工具 |
| `@scoop-lang/ui-widgets` | 通用组件、类型、DOM 与 React 入口、`widgets.web` 和许可 | 第二批。前端项目安装为应用依赖 |

**第一批（A）**以第三方能独立生成并分发业务包为验收标准。**第二批（B）**以普通 React 应用直接使用官方控件为验收标准。建议从 `Rating`、`RangeSlider`、`ActionButton` 起步，确定长期维护范围后再发 B 批。

2027-01-01（UTC）立项时核对公开索引，上述三个 npm 候选名均未返回公开包记录。已有的 [scoop:scoop.ui.wasm](https://registry.scoop-lang.org/packages/scoop/scoop.ui.wasm.json) 发布到了 0.1.2。**npm scope 所有权和发布权限仍待确认**，包记录返回 404 只说明本次未读到公开版本。npm scope 归 npm 用户或组织管理，GitHub 组织名不能证明同名 npm 权限。[npm scope 规则](https://docs.npmjs.com/about-scopes/)

### 1.2 谁拥有业务包

| 需求 | 谁打包 | 应用安装什么 | 是否需要 Scoop 工具链 |
|---|---|---|---|
| Node 里调用一段 Scoop 计算逻辑 | 业务库作者 | 例如 `@acme/scores` | 生成时需要，使用时不需要 |
| 浏览器或 React 中使用自研控件 | 业务库作者 | 例如 `@acme/widgets`，按需导入 `/dom` 或 `/react` | 生成 Wasm 时需要，前端安装和运行时不需要 |
| 从已发布的 UI 包派生框架入口 | 适配器维护者 | 例如 `@acme/widgets-react`，依赖原包 | 读取描述、生成包装时只需 Node |
| 试用通用组件 | 官方组件包维护者 | `@scoop-lang/ui-widgets` | 业务应用不需要 |
| 公司内部单仓库使用 | 同一团队 | 本地目录、workspace 或打好的 `.tgz` | 仅生成任务需要 |

业务库作者负责选择包名和版本，提供文档并核实字体等资源的分发许可。只有需要让其他 **Scoop** 项目也能依赖该库时，才另行向 Scoop registry 发布作者自己的 library Cone。内部源码保持私有也能生成 npm 包，交付的 Wasm 会下载到客户端，敏感凭据应留在服务端。

### 1.3 首发边界

- 原有 `scoop.ui.wasm` 提供 `htmlView`，用于在 Scoop 场景中嵌入 HTML。此次的反向嵌入使用独立的 `scoop.ui.wasm.bridge`。现有 Cone、Poster Lab 和 Underglass 版本保持不变。普通反向挂载不会强制下载 HTML in Canvas 补丁。
- 保留 `js-binding/package.json` 的 `private: true`。开发工作区、两个示例 Cone、Orbit Press、`TwoRatings` 测试夹具、`@generated/*` 和各个临时 executable 都不直接发布。示例继续交付到 GitHub Pages。npm 会拒绝发布标为 private 的包。[npm 清单规则](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/#private)
- `service.web`、`widgets.web` 和各自的 native 模块是对应 npm 成品包的一部分。它们没有可供所有用户共用的业务 API，单独发布通用 Wasm 二进制会让接口与业务实现脱节。
- 首发把小型 JS runtime、DOM host、React runtime 模板复制进成品包。当前普通 SDK 所需的三个 JS 文件合计约 8 KB，UI 共用的 JS 和 React 运行时代码合计约 14 KB。独立包的额外版本协商成本高于这点拷贝开销。模板修复后，已发布的业务包需要重新生成并发行补丁版本。
- Vue、Svelte 继续通过 `/dom` 做最小消费验证。保留面向后续框架的描述文件和插件边界，暂不注册空的 `/vue`、`/svelte` 入口。React 生成器随 UI 开发工具交付，仅在生成 React 入口时加载。

## 2. 从当前实现到可发布版本

### 2.1 依赖方向

提供方在 Scoop 库里用 `@JsExport` 声明公开方法。两个工具都从 LSP 取得方法签名。UI 工具复用通用工具的分析和构建接口，另行处理 `View`、`Binding` 和事件。

| 阶段 | 普通 JS SDK | UI 组件包 |
|---|---|---|
| 作者运行 | `scoop-js build` | `scoop-ui-js build` |
| 生成的可执行入口 | 业务库、`scoop.js.runtime`、`scoop.json` | 业务库、`scoop.js.runtime`、`scoop.json`、`scoop.ui` 和 `scoop.ui.wasm.bridge` |
| 交付给使用者 | `@acme/scores`，含 ESM、类型和 `service.web` | `@acme/widgets`，含组件描述、DOM 入口、类型和 `widgets.web` |
| 框架适配 | 在支持 Wasm GC 的 Node 和浏览器中调用 | 读取描述生成 `/react` 或独立适配包，复用同一份 Wasm |

业务侧只需引入自己实际使用的 Scoop API 和标记注解。生成器替用户建立临时 executable 及其直接依赖。UI 入口直接导入了 `scoop.js.runtime`，即使它已被 bridge 间接依赖，也要保留直接声明。一个普通 SDK 能否完全避开 UI 取决于其提供方本身的依赖图。

### 2.2 基线问题与改动范围

下表记录基线提交的情况。前两项由 Scoop 侧实现，其余项归入下一阶段的 npm 工具。

| 已验证的现状 | 首发前的处理 | 验收依据 |
|---|---|---|
| [根工作区](https://github.com/scoop-lang/scoop-ui-wasm/blob/ccaa30d0b45d0379608d21c848d130032feebc5f/Cone.toml) 尚未列出三个新库。[release.yml](https://github.com/scoop-lang/scoop-ui-wasm/blob/ccaa30d0b45d0379608d21c848d130032feebc5f/.github/workflows/release.yml) 只匹配 `scoop.ui.wasm` | 在根 workspace 添加三个 `js-binding/src/*` 库成员，补每个库的 README、描述、作者、许可、用途、仓库及文档链接。原发布工作流按允许列表选择单个库 | 四个库各自按标签可选，示例和未知名称被拒绝。老库 dry-run 结果保持一致 |
| [UI bridge 的清单](https://github.com/scoop-lang/scoop-ui-wasm/blob/ccaa30d0b45d0379608d21c848d130032feebc5f/js-binding/src/scoop.ui.wasm.bridge/Cone.toml) 通过带版本的 path 引入 runtime | 仓库联调可保留 path。在候选归档内检查 PM 已把该依赖转换成正式 registry 依赖，原生源文件确实打入 runtime 包 | 解压后没有开发机路径、工作区覆盖或外部源码引用，临时项目能从归档构建 |
| [project.mjs](https://github.com/scoop-lang/scoop-ui-wasm/blob/ccaa30d0b45d0379608d21c848d130032feebc5f/js-binding/packages/generator/project.mjs) 与 [widgets.mjs](https://github.com/scoop-lang/scoop-ui-wasm/blob/ccaa30d0b45d0379608d21c848d130032feebc5f/js-binding/packages/ui-generator/widgets.mjs) 根据工具目录拼出 Scoop 运行时路径，缓存也在工具内 | 正式模式从 registry 解析运行时。临时工程和缓存放在使用者项目的 `target/js-binding/` 或用户指定的缓存目录中。保留显式开发模式 | 从只读的 `node_modules` 启动，在没有源码仓库的临时目录构建成功 |
| [标记选择](https://github.com/scoop-lang/scoop-ui-wasm/blob/ccaa30d0b45d0379608d21c848d130032feebc5f/js-binding/packages/generator/surface.mjs) 和 UI 类型识别把补丁版本写进字符串 | 对照实际锁定图核对 group、name、包路径、声明身份和已验证的版本范围。对版本不兼容单独报错，禁止只按短名称识别 | 同名伪注解不生效，支持范围内的补丁版本通过，不支持版本给出升级建议 |
| 两个 CLI 通过相对路径共享文件，业务输出自动使用 `@generated/<cone>` 和 Cone 版本 | 生成两个独立 npm 工具。业务发布时提供显式 npm 清单，缺失时一律生成私有本地产物 | 分别安装真实 tarball，检查 bin、模板、生成声明和包名。更改业务 npm 版本不会强迫 Scoop 库升版 |
| [UI CLI](https://github.com/scoop-lang/scoop-ui-wasm/blob/ccaa30d0b45d0379608d21c848d130032feebc5f/js-binding/packages/ui-generator/cli.mjs) 会把普通服务输出到 `api/`。外层清单没有导出 `./api` | 为混合包生成明确的 `./api` 子路径和声明，去掉与父包重名的嵌套清单。服务和 UI 各自懒加载各自的资源 | 真实 npm 安装后可以 `import {createClient} from "@acme/widgets/api"`。纯组件包无此入口 |
| [demo 构建脚本](https://github.com/scoop-lang/scoop-ui-wasm/blob/ccaa30d0b45d0379608d21c848d130032feebc5f/js-binding/scripts/demo.mjs) 手动复制两套 `.web`，应用依赖特定目录布局 | 成品提供 Node 资产复制接口和浏览器用相对入口。所有字体、NOTICE、许可跟随成品 | 一次安装后，在根目录、子目录和带版本缓存的环境中均能运行生产构建 |

Scoop 发布工具通过根工作区寻找目标库。PM 普通打包会将带版本要求的 path 依赖转换为 registry 依赖，`--registry local` 采用不同的本地来源语义。因此本地安装演练还要检查正式归档里的清单。[当前固定的打包工具](https://github.com/scoop-lang/scoop-base-cones/blob/0330ff358900f3d671860cc20cf839df88e2e06bdfcb3e7564b78b6a4370a3d7/scripts/registry/release.py)、[Scoop PM 规范第 9 节](https://github.com/scoop-lang/scoop/blob/v0.2.0-alpha.3/docs/specs/SCOOP-PACKAGE-SPEC.md)

## 3. 用户使用流程

> [!IMPORTANT]
> 以下示例展示**计划中的发布用法**。当前版本已支持 `inspect`、`build`、`generate react`、`--project`、`--out`、`--resource` 和 `entry`。官方 npm 包、`--npm-manifest`、`/assets` 与 `entryPath` 尚未交付。要运行现有 demo，请按[本地运行说明](../js-binding/README.md#本地运行-orbit-press)操作。

### 3.1 在 React 项目中安装组件包

假定已有一个 React + Vite 应用。安装官方组件包，或将各处包名替换成公司内部的 `@acme/widgets`。消费者无需安装 Scoop、LSP、Emscripten 或两个生成 CLI。

```sh
npm install @scoop-lang/ui-widgets@0.1.0
```

在应用中新增一段构建准备脚本，每次启动开发服务器或生产构建前执行一次。只写入项目的静态资源目录。

```js
// scripts/prepare-scoop.mjs
import { copyAssets } from "@scoop-lang/ui-widgets/assets"

await copyAssets({ publicDir: "public" })
```

```json
{
  "scripts": {
    "dev": "node scripts/prepare-scoop.mjs && vite",
    "build": "node scripts/prepare-scoop.mjs && vite build"
  }
}
```

组件正常参与 React 受控状态管理。`entryPath` 是不带前导斜杠的相对资源路径。这里将它解析到 Vite 应用部署的根路径，并以稳定的字符串传给组件，防止重复 render 造成重新挂载。

```tsx
import { useState } from "react"
import { Rating } from "@scoop-lang/ui-widgets/react"
import { entryPath } from "@scoop-lang/ui-widgets/dom"

const entry = typeof document === "undefined" ? undefined
  : new URL(entryPath, new URL(import.meta.env.BASE_URL, document.baseURI)).href

export function Review() {
  const [score, setScore] = useState(3)
  return (
    <Rating
      value={score}
      onChange={setScore}
      maximum={5}
      entry={entry}
      style={{ width: 170, height: 36 }}
      hostProps={{ "aria-label": "评分" }}
      onError={console.error}
    />
  )
}
```

用户点击星星时，Scoop 先同步读回当前草稿，再向 React 报告编辑。父组件可以按原值接受、限制最大分数，或保留旧值拒绝本次修改。更换普通 props 时保留画布，卸载组件时自动释放会话。SSR 阶段只渲染宿主元素。需要客户端组件边界的框架应把上述交互放在客户端组件中。

Vite 的 `public` 文件在生产构建中按原名复制。部署在 `/shop/` 等子目录时使用配置的 `BASE_URL`。其他打包器也可以直接复制整棵资源目录，并传入绝对 `entry` 地址。[Vite 静态资源](https://vite.dev/guide/assets.html#the-public-directory)、[Vite 公共基础路径](https://vite.dev/guide/build.html#public-base-path)

### 3.2 在其他宿主中挂载组件

只安装同一份组件包，按 3.1 准备资源。原生 DOM 使用方负责确认编辑和释放实例。

```js
import { Rating, mountWidget, entryPath } from "@scoop-lang/ui-widgets/dom"

const host = document.querySelector("#review") // 已设置宽高
const widget = mountWidget(host, Rating, {
  entry: new URL(entryPath, new URL("/shop/", location.origin)),
  inputs: { value: 3 },
  onEdit({ value, id, epoch }) {
    widget.commit({ value: Math.min(value, 4) }, { through: id, epoch })
  },
  onError: console.error,
})
await widget.ready

// 在页面或组件卸载时调用
widget.dispose()
await widget.done
```

- Vue 3 在 `onMounted` 内挂载，向父级发出 `update:modelValue`，在 `nextTick` 后把实际模型和确认编号提交给宿主，`onBeforeUnmount` 释放。可参考[现有 Vue 示例](https://github.com/scoop-lang/scoop-ui-wasm/blob/ccaa30d0b45d0379608d21c848d130032feebc5f/js-binding/demo/vue.mjs)。
- Svelte 5 用 `$bindable` 暴露模型，`tick` 后确认，`onMount` 的清理函数负责释放。可参考[现有 Svelte 示例](https://github.com/scoop-lang/scoop-ui-wasm/blob/ccaa30d0b45d0379608d21c848d130032feebc5f/js-binding/demo/Rating.svelte)。
- 主模型通知使用 `onChange`，多个模型按字段名映射，普通回调按事件名输出。DOM 声明不引用 React 类型。需要 JS 异步校验时带上原始 `id` 和 `epoch`，重置前的迟到确认会被丢弃。

### 3.3 为普通 Scoop 库生成 JS SDK

准备一个 library Cone。若原库还面向桌面或移动平台，建议用单独的 Wasm GC 导出库调用原库，在这个导出库中依赖 `scoop.js`。这样可保留原库的目标范围。

```toml
# scores/Cone.toml
schema = 1
[cone]
group = "acme"
name = "scores"
version = "1.3.0"
kind = "library"
supported-targets = ["wasm32-unknown-wasmgc"]

[dependencies]
"scoop:scoop.js" = "=0.1.0"
```

```scoop
package acme.scores

import scoop.js.JsExport

public object Scores {
    @JsExport
    public fun percent(value: Double, maximum: Double = 5.0): Double =
        value / maximum * 100.0
}
```

库作者准备 npm 发布元数据，放在业务项目内。示例使用自有组织。README 和 LICENSE 与这份文件放在同一目录。npm 包可以采用与 Scoop 库 `1.3.0` 不同的版本。

```json
{
  "name": "@acme/scores",
  "version": "1.0.0",
  "private": false,
  "description": "Scores SDK for Node and browser applications",
  "license": "MIT",
  "repository": { "type": "git", "url": "git+https://github.com/acme/scores.git" }
}
```

```sh
npm install --save-dev --save-exact @scoop-lang/js-bridge@0.1.0
npm exec -- scoop-js inspect --project ./scores
npm exec -- scoop-js build --project ./scores --out ./dist/scores \
  --npm-manifest ./publishing/scores/package.json
npm pack ./dist/scores --json
```

把生成的 tarball 装到一个独立项目里验收。可以交付内部 registry、共享 tarball，或由包拥有者发布到 npm。独立 Node 消费工程只安装 SDK。

```js
import { createClient } from "@acme/scores"

const scores = await createClient()
try {
  console.log(await scores.percent({ value: 4 })) // 80
} finally {
  scores.close()
  await scores.done
}
```

Node 直接从安装包内按相对位置加载 `service.web`。浏览器打包时使用该 SDK 的 `/assets` 复制服务资源，`createClient({ entry })` 接受解析后的入口。调用采用命名参数，省略字段由 Scoop 求默认值。`Long` 对应 `bigint`，可空值用 `null`，业务异常只拒绝对应的 Promise。首发继续限制在可以复制的值和经校验的公开方法。

### 3.4 为 Scoop UI 库生成多框架组件包

在一个独立的 `acme:widgets` library Cone 中依赖以下库。这里展示的是首版验证组合。

```toml
[dependencies]
"scoop:scoop.js" = "=0.1.0"
"scoop:scoop.ui" = "=0.2.0"
"scoop:scoop.ui.component" = "=0.2.4"
```

```scoop
package acme.widgets

import scoop.js.JsExport
import scoop.ui.Binding
import scoop.ui.View
import scoop.ui.component.rating as makeRating

public object Widgets {
    @JsExport("Rating")
    public fun rating(value: Binding<Double>, maximum: Int = 5): View =
        makeRating(value, maximum = maximum)
}
```

在 `publishing/widgets/package.json` 中声明 `@acme/widgets` 和独立版本，其他元数据同前。

```sh
npm install --save-dev --save-exact @scoop-lang/ui-bridge@0.1.0
npm exec -- scoop-ui-js build --project ./widgets --out ./dist/widgets \
  --npm-manifest ./publishing/widgets/package.json
npm exec -- scoop-ui-js generate react --from ./dist/widgets
npm pack ./dist/widgets --json
```

第一条生成命令输出可用的 `/dom`、描述和 Wasm。第二条只读描述并向本地待发布目录追加 `/react`，不再编译 Scoop。带文字的控件按需追加 `--resource`，并为每个外部资源提供分发许可。主题和字体由组件包的 Scoop 入口决定。

**分包场景。** 如果组件团队和 React 团队不同步发版，组件团队只发 `@acme/widgets`。React 团队从已安装的只读组件包生成独立产品。以下示例在独立前端工程运行。

```sh
npm install --save-dev --save-exact @scoop-lang/ui-bridge@0.1.0 @acme/widgets@1.0.0
npm exec -- scoop-ui-js generate react \
  --from ./node_modules/@acme/widgets --out ./dist/widgets-react \
  --npm-manifest ./publishing/widgets-react/package.json
npm pack ./dist/widgets-react --json
```

独立包 `@acme/widgets-react` 可以有自己的版本。它精确依赖已验证的 `@acme/widgets@1.0.0`，对 React 声明必需的 peer。包装只含 JS、类型和许可，不复制基础包的 Wasm。建议重新导出基础包的资产辅助接口，使前端不用假设传递依赖位于顶层 `node_modules`。

## 4. npm 包和资源设计

### 4.1 两个工具包的组装

保持所有源码在 `scoop-ui-wasm/js-binding/`。根 npm 项目继续承担开发、测试和 demo 构建。建议在 `js-binding/npm/` 维护两份公开清单和 README，在临时目录组装发布物。生产清单与开发清单物理分开，防止打入整仓依赖。

| 公开工具 | 从现有源码取得 | 生产依赖及边界 |
|---|---|---|
| `@scoop-lang/js-bridge` | `packages/generator` 与 `packages/runtime`，可执行文件 `scoop-js` | 保留 `smol-toml`。公开 `/generator` 供 UI 工具使用。无 React、DOM、Scoop UI、Skia 或业务 Wasm |
| `@scoop-lang/ui-bridge` | `packages/ui-generator`、`packages/dom` 与 `packages/react`，可执行文件 `scoop-ui-js` | 精确依赖测试过的 `@scoop-lang/js-bridge`。工具本身不安装 React、Vue、Svelte，框架模板只在生成时复制 |

通用工具的 `/generator` 负责提供声明发现、值类型与编解码、静态调用、服务生成、Wasm 构建、共享模板复制和协议能力查询。UI 通过这个入口调用，逐步移除 `../generator/*.mjs` 和跨 npm 包的目录拼接。UI 工具在自己的 CLI 内注册 React 生成命令，DOM 导出不导入框架代码。后续生成器只读公开的描述和类型信息。两个工具只按自身 `import.meta.url` 读取随包模板。`exports` 显式声明内部协作入口和类型，未导出的深层路径无法用于普通包导入。[Node 包入口规则](https://nodejs.org/api/packages.html#package-entry-points)

每份正式清单应设置 `name`、`version`、`description`、`license`、`repository.url`、`repository.directory`、`type: module`、`bin`、`files`、`engines` 和明确的发布目标。可执行文件必须有 Node shebang，打包测试通过安装后的 `node_modules/.bin` 调用。从生产依赖排除 Playwright、esbuild、字体、测试、示例、缓存、用户锁文件、Scoop 编译器与 SDK。安装期间不运行网络下载或原生编译。

**暂缓更细的包拆分。** 等第二个正式框架适配器出现、同一应用加载多个独立组件包确有明显重复，或需要单独修补浏览器运行时，才评估公开 `js-runtime`、`dom-host`、框架适配器包。判据是独立升级收益和实测体积。没有这些需求时，成品携带匹配的运行时可减少协议版本组合。

### 4.2 每次生成得到一个可审计的目录

| 内容 | 服务包 `@acme/scores` | 组件包 `@acme/widgets` |
|---|---|---|
| JS 与类型 | `index.mjs`、`index.d.mts`、`runtime/` | `dom/` 和可选的 `react/`，各含入口和类型 |
| 公开描述 | `schema.json` | `schema/widgets.json`、`schema/types.json` |
| Wasm 和资源 | `service.web/` | `widgets.web/`。混合包另有 `api/` 及对应的 `service.web/` |
| 资产接口 | `assets.mjs`、`assets.d.mts`、`assets.json` | 同服务包，按入口区分 UI 和服务 |
| 清单与许可 | `package.json`、`binding.json`、README、LICENSE、`licenses/` | 同服务包，补齐字体和图形库许可 |

- **发布元数据。** 新增 `--npm-manifest`，保留 `--package` 的 Scoop 包过滤语义。没有清单时输出 `private: true`，继续支持本地导入和打包测试。公开发布要求显式包名、npm 版本、许可、文档和目标 registry。拒绝把 `@generated/*` 当正式名。第三方可选择公开或内部 registry，官方流程固定使用预先配置的目标。
- **生成器所有的字段。** `exports`、`files`、`type`、运行时依赖、peer、入口与声明路径由生成器合成。对冲突字段报错。拒绝从业务元数据继承任意生命周期脚本、工作区地址、绝对路径和本机依赖。资源、README 与许可来自显式允许的相对路径。
- **可重复构建。** 在新的临时目录生成并校验，再替换有生成标记的旧输出。拒绝覆盖源目录、已安装的依赖和未知目录。构建失败时保留上次有效结果，删除上次才有的旧入口交由整目录替换完成。独立 React 生成必须校验写入目录，保持基础包只读。
- **成品契约。** `binding.json` 记录提供方坐标、实际依赖版本、目标、工具版本、协议版本、描述版本、契约指纹和内容摘要，不记录机器路径。普通服务用 `.`，组件用 `./dom`，按需提供 `./react`，混合包追加 `./api`。若普通服务需要完全避开 UI 依赖，优先独立拆出业务计算 Cone。
- **类型隔离。** 聚合包将 React 设为可选 peer，使用 `/react` 的项目自行安装 React 和所需类型。只有独立 React 包要求 React peer。当前声明使用 `NoInfer`，首发验证 TypeScript 5.4 和当前工具版本，分别在 React 18、19 环境跑类型与浏览器测试。验证失败就收窄声明范围。[npm 可选 peer](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/#peerdependenciesmeta)、[TypeScript 5.4](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-4.html#the-noinfer-utility-type)
- **独立版本。** 同一份 npm 产物中的 DOM、React、描述和 Wasm 作为整体发布。框架分包模式保留基础包名称、版本和契约指纹，避免把错误的描述配到另一版宿主。

### 4.3 把 .web 当作一个整体部署

现有组件产物 `widgets.web` 约 28 MiB，其中中文字体约 16 MiB，两个 Wasm 文件合计约 12 MiB。普通服务 `service.web` 约 210 KiB。这是本次示例的本地未压缩体积，不能直接当成其他库的下载体积。

1. 由 Bundle 校验和整理每个入口的 `app.mjs`、`app.wasm`、`native.mjs`、`native.wasm`、`resources.json` 与其引用的资源。npm 工具根据最终文件生成 `assets.json`，记录逻辑入口、每个文件的相对路径、长度、摘要和许可归属，验证清单覆盖全部部署文件。
2. `copyAssets({ publicDir })` 仅从 Node 子路径 `/assets` 导出。使用包名、版本及覆盖全部资源字节的内容摘要生成相对目录，如 `scoop-assets/acme/widgets/1.0.0/<digest>/widgets.web/`。不同版本和不同包可以共存。拒绝目录越界、符号链接逃逸、重名覆盖。重复执行时校验并复用相同内容。
3. `entryPath` 随浏览器入口生成，值指向 `app.mjs`。默认相对模块加载保留给 Node 或完整保留 npm 目录结构的部署。经过打包器的项目优先显式传入 `entry`。混合包的 UI 和服务入口分别携带路径，复制函数支持挑选所需资源。
4. 站点需以 JavaScript 类型返回 `.mjs`，以 `application/wasm` 返回 `.wasm`。缺文件应报告原始 URL 与加载阶段。校验 SPA 路由回退、子路径、同源或已配置跨域资源的生产部署。内容摘要目录可长期缓存，先上传新资源，再切换 JS 入口，保留旧目录至旧构建失效。
5. 首版提供可移植的复制脚本。后续可把这一步封装为 Vite 插件，复用同一资源清单。CLI 和 TS 类型不依赖 Vite。无框架使用方可只安装业务成品。
6. 官方组件包单独维护 `js-binding/providers/ui-widgets/`。把具备稳定 API 的控件封装迁入该库，演示应用复用它们。将 `OrbitPrint`、海报字体和业务配置留在 demo。先验证中英文、字体缺失回退和许可证，再决定成品包默认字体。分别记录压缩包、安装后、冷启动、交互就绪和多实例成本。

### 4.4 哪些改动需要发版

| 变化 | 需要发版或重建的部分 |
|---|---|
| 改 CLI 帮助和诊断，输出无变化 | 对应 npm 工具 |
| 改 `@JsExport` 的公开含义 | `scoop.js` 与消费该变化的生成器。重新检查兼容范围 |
| 修复 Wasm 通道或消息协议 | `scoop.js.runtime`、相关模板和工具。需要修复的成品重新生成并发版。协议破坏性变化升级协议号 |
| 改模型确认或 DOM 生命周期 | 发布实际改动的 UI bridge Cone 或 UI 工具。更新包含旧实现的成品包 |
| 仅修改 React 模板 | 发 UI 工具，再从原描述生成 React。独立适配包可单独升版，组件 Wasm 的摘要必须不变 |
| 修改业务组件、资源或默认主题 | 对应业务成品重建并升版。若同时公开其 Scoop 库，再发受影响的业务 Cone |
| 仅修改示例页面 | Pages 验证与部署 |

在 `0.x` 阶段约定兼容修复升级补丁号，破坏既有调用或安装方式的变化升级次版本并提供迁移说明。npm 工具只在自身声明或内容发生变化时升级。预编译成品不会因开发工具升级自动变化。保留来源记录可定位需要重建的下游包。

## 5. 让仓库外的构建可靠运行

### 5.1 正式、开发和候选验证三种来源

| 模式 | 提供方 | 自动生成的依赖 | 限制 |
|---|---|---|---|
| 正式，CLI 默认 | 作者通过 `--project` 指定的 library | registry 的 `scoop.js.runtime`，UI 再加 `scoop.ui.wasm.bridge`，以及生成源码实际 import 的基础库 | 不能查找相邻仓库，也不从 npm 包里复制 Scoop 源码 |
| 仓库开发 | 当前 checkout 的示例或测试库 | 显式传入开发目录，使用配套本地 Cone | 仅在开发命令开启，禁止在发布验收中自动回退 |
| 候选验证 | 工作区外临时创建的库 | 从待发布的归档组装临时静态 registry，按坐标覆盖三个新库的来源，其余使用已锁定的正式依赖 | 不使用工作树 path 伪装已发布包。覆盖只在临时消费根有效，不能混进正式清单 |

### 5.2 构建约束

1. 工具启动时确认 Scoop、配套的 `scoop-lsp`、PM、Emscripten、Node 和目标 SDK。只有 `generate react` 时跳过 Scoop 工具链检查。以本地已验证的 Node 26、Scoop 0.2.0-alpha.4、Emscripten 7.0.5 为起始组合，记录每次候选实际使用的版本。兼容矩阵通过后再放宽。
2. 生成器从实际解析结果取得 provider 坐标、依赖图和类型身份。首版继续使用 `scoop-lsp query members`。检查外层 schema 2、结果 schema 1、provider、target 和诊断。`--source` 与默认 `.slib` 的公开签名应等价。对读取 workspace 继承字段的 provider 使用 PM 元数据，避免假定清单里所有字段都是字面量。
3. 锁定版本时使用 `=0.1.0`。在 Scoop PM 中裸写 `0.1.0` 是兼容范围。工具内维护一份经过验证的版本表，列出注解范围、运行时精确版本、UI bridge 版本、支持的 UI 类型范围、协议和描述 schema。生成器应检查相同坐标的版本与来源冲突，并指出冲突依赖链。[Scoop PM 版本与来源规则](https://github.com/scoop-lang/scoop/blob/v0.2.0-alpha.3/docs/specs/SCOOP-PACKAGE-SPEC.md)
4. 将解析、查询和生成入口的锁及缓存隔离。复用提供方已确定的版本约束，比较分析与链接图中的公共依赖。图不一致则停止。保留 `scoop check` 和受锁约束的真实构建。仓库外运行不得改写用户源清单、工具安装目录或已有锁。发布任务归档可移植的依赖清单、实际工具版本和摘要。
5. 当前服务与 UI 的运行时握手已经有 `protocol: 1` 和 `contract`。UI 描述已有 schema 1，为通用服务描述补齐独立的 schema 版本。加载前检查描述兼容性，启动握手再核对运行时。标注 ABI、组件描述与包版本分别演进，契约指纹只校验配套关系。
6. 把现有 `Module["scoopWindow"]` 生命周期钩子视为与 Scoop 工具链相关的实现细节。每次升级至少验证无窗口多次调用、双实例、关闭与重入、加载失败、UI 快速卸载及确认顺序。首次发布不要求编译器改动。

## 6. 维护者如何发布

### 6.1 工作流和权限

| 工作流建议 | 用途 | 可以写入的目标 |
|---|---|---|
| 现有 `ci.yml` 与 `pages.yml` | 保留 Wasm 基线、Poster Lab 和 Orbit Press 回归。抽出可复用的绑定检查任务供发布引用 | 仅原有 Pages 任务能发布站点 |
| 扩展 `release.yml` | 单个 Cone 的标签校验、打包、归档检查、模拟 R2、正式上传 | 仅受保护的 Scoop 发布任务读取 R2 凭据 |
| 新增 `release-js.yml` | 按清单构建 npm tarball、独立安装、验证及发行。支持两个工具与一个预编译组件包 | npm 正式发布 job 获得 OIDC 凭据，不接触 R2 |
| PR 与手动候选 | 构建跨 registry 的完整候选组合，上传供检查的产物及报告 | 只写 Actions artifacts，不上传正式 registry |

**统一约束。** 使用 GitHub 托管 Linux runner。相同候选只选择一次 Scoop 版本，固定 Node、npm、Emscripten、依赖锁和打包工具提交。发布任务核对提交、标签、清单、包名、版本及候选摘要。按包和版本排队防止重复，写共享 registry 索引时保持原有冲突重试。PR、普通 main push 和手动 dry-run 均不能触发正式上传。

### 6.2 Scoop registry

[CI](../.github/workflows/ci.yml) 为每个库生成独立候选，[Release](../.github/workflows/release.yml) 按标签选择单个 Cone 上传。目标名称必须精确匹配允许列表，不能让外部输入任选清单或任意工作区成员。

| 正式标签示例 | 工作区路径 | 前置条件 |
|---|---|---|
| `scoop/scoop.js/v0.1.0` | `js-binding/src/scoop.js` | 注解可在编译产物中被识别 |
| `scoop/scoop.js.runtime/v0.1.0` | `js-binding/src/scoop.js.runtime` | 原生桥接源码在归档中，独立服务可运行 |
| `scoop/scoop.ui.wasm.bridge/v0.1.0` | `js-binding/src/scoop.ui.wasm.bridge` | 所需 runtime 版本已可从公共索引解析 |
| `scoop/scoop.ui.wasm/v…` | `src/scoop.ui.wasm` | 保留原发布流程，本次不打该标签 |

1. 扩展标签匹配、手工输入校验、计划路径和候选索引检查，消除工作流内写死的单一包名。检查目标列表只有 `wasm32-unknown-wasmgc`。有 C 源码时验证源码归档及最终 Emscripten 链接。只有实际声明了静态库输入才要求相应的目标归档。
2. 用固定版本的 `release.py plan/package` 为每个目标产生独立候选，校验 README、许可证、依赖来源、入口和原生文件。复用现有模拟 S3 的发布、冲突和重试测试。只在干净 checkout 中组装归档。
3. 对首发三个候选，在独立临时目录用 `scoop pm registry init/add` 建立联合验证源。以 HTTP 提供静态索引与归档，消费根用 `[overrides]` 定向新库。既有公共依赖保持原来源。用空缓存执行 `scoop pm resolve` 和 `scoop pm fetch --locked`。后者还准备目标原生归档。核对锁中三个新库的实际来源并用 LSP 查询两个业务库。再断开候选服务，离线链接两个入口并运行服务。
4. 所有候选都通过后，先公开 `scoop.js` 与 `scoop.js.runtime`，核对可读索引、版本详情和归档，再发 UI bridge。正式 npm 工具发行前，在新环境移除所有覆盖，用公共 registry 完整重跑。
5. 现有 `R2_BUCKET_NAME`、`R2_ENDPOINT_URL` 和两个 R2 secret 由原工作流管理。沿用当前发布工具的不可变归档和撤回流程。这里的公共发布由 CI 完成，`scoop pm publish --registry local` 仅用于本机演练。[Scoop Registry 运维说明](https://github.com/scoop-lang/scoop/blob/v0.2.0-alpha.3/tooling/registry/README.md)

### 6.3 npm

建议标签用 `npm/js-bridge/v0.1.0`、`npm/ui-bridge/v0.1.0` 和 `npm/ui-widgets/v0.1.0`。固定映射到允许的 scope、包名和构建目录。稳定发行从验证过的 main 提交创建标签，生成 tarball 时使用干净目录，安装、测试和实际上传复用同一份文件。

**首次建立发布身份**

- 先确认 npm 组织、维护者和包写入权限。现有 GitHub 组织和 R2 凭据不能代替此项。新增包可由有权限的维护者使用 2FA，对已验证的首版候选 tarball 完成引导发布。建议先使用 `0.1.0-rc.1` 和 `next`。公开 scoped 包显式传入 `--access public`。也可以走 npm 的 staged publishing，首次暂存新包会建立公开占位版本，先确认可接受该行为。[npm scoped 包发布](https://docs.npmjs.com/creating-and-publishing-scoped-public-packages/)、[npm 暂存发布](https://docs.npmjs.com/staged-publishing/)
- 包设置可用后，逐包配置 Trusted Publisher，绑定 `scoop-lang/scoop-ui-wasm`、`release-js.yml` 和受保护的 `npm-release` 环境。发布 job 单独授予 `contents: read`、`id-token: write`。将实际发布命令放在已登记的顶层工作流中。清单的 `repository.url` 与仓库匹配，用 `directory` 指明子目录。
- 按 npm 当前规则，OIDC 直接发布要求 npm CLI 至少 11.5.1、Node 至少 22.14.0。为同时使用 OIDC 管理标签，计划固定 Node 26 和 npm 11.21.3，并单独授权 `npm publish` 与 `npm dist-tag`。若选择纯暂存审批，维护者需人工批准。新建信任配置后应在两天内完成首次成功验证。公开仓库向公开包使用可信发布可自动生成来源证明。[npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/)
- 在 GitHub 受保护环境中明确允许相应标签，限制工作流改动的合并权限。正式发布 job 只下载并校验 tarball，避免在有写权限的步骤执行未审计的业务构建脚本。常规发布无需保存长期 npm 写令牌。

**把候选包提升为默认版本**

1. 在干净的工作目录执行 `npm pack --json`，核对文件清单和摘要。在空项目中安装生成的 tarball。
2. 使用 `npm publish <已验证的 tgz> --access public --tag next` 上传同一份候选包。先用精确版本从公开 registry 安装并回归。
3. 稳定版本完成验收后，使用 `npm dist-tag add <包名>@<稳定版本> latest` 更新默认版本。

- RC 用独立预发布版本，稳定版使用新的稳定版本号并重跑同一组检查。不能把 RC 只改标签就当作新版本。正式版先经 `next` 验收，再将同一稳定版本指向 `latest`。`next` 仍是公开发布，严格保密的测试仅使用内部候选。版本范围也可能选中已公开的稳定版本。
- 先发通用工具，验证其公开 tarball。UI 工具精确引用该通用版本，验证后再发。官方组件包最后使用已公开工具从独立项目构建。每次晋级前对比 tarball 摘要与 registry 的 `dist.integrity`，以及 tarball 文件列表、CLI 和类型测试。包名和版本组合一旦发布就不能重用。[npm publish](https://docs.npmjs.com/cli/v11/commands/npm-publish/)、[npm dist-tag](https://docs.npmjs.com/cli/v11/commands/npm-dist-tag/)
- 第三方业务产物不进入官方 npm 发布任务，官方工具只负责生成。是否公开、选用哪个组织或内部 registry 由业务包维护者决定。

### 6.4 首发顺序

| 次序 | 操作 | 继续条件 |
|---|---|---|
| 0 | 对同一提交完成三个 Cone 的联合演练 | 无正式写入，工作区外解析、离线链接和服务调用通过 |
| 1 | 分别发布 `scoop.js`、`scoop.js.runtime` | 两者互相独立，均有可公开读取的精确版本 |
| 2 | 发布 `scoop.ui.wasm.bridge` | 新缓存中确认 runtime 来自正式 registry，组件入口可链接 |
| 2a | 下一阶段对两份工具 tarball 和正式 Cone 做联合演练 | 仓库外生成、安装和独立消费通过 |
| 3 | 发布 `@scoop-lang/js-bridge` | 从 npm 安装工具，使用正式 Cone 生成普通服务并在 Node 与浏览器调用 |
| 4 | 发布 `@scoop-lang/ui-bridge` | 从 npm 安装工具，生成 DOM 和 React 包，前端消费环境无 Scoop。到此完成 A 批 |
| 5 | 可选，独立发布 `@scoop-lang/ui-widgets` | 在不含仓库源码的 React 项目跑通第 3.1 节，并核对纯 DOM 和最小 Vue、Svelte 示例 |

表中顺序针对首次发行。后续仅发布实际受影响的包，依据第 4.4 节决定重建范围。若依赖尚处于 RC 阶段，候选版本表应精确指向相应 RC，稳定版发布前重建并验收稳定依赖组合。

### 6.5 失败处理

| 失败点 | 处理 |
|---|---|
| 候选包不完整，或真实安装与源码测试不同 | 停止晋级。保留日志、解析图和 tarball 文件清单，修复后重新构建候选 |
| 部分 Cone 已公开，下游发布失败 | 保留已经验证的有效版本，从失败步骤继续。同一归档按摘要检查并重试。内容需更改时发新版本。严重错误版本按 registry 规则 yank，再测试新解析和已有锁 |
| npm 某个包已上传，下一步失败 | 检查公开精确版本及完整性。摘要一致时恢复余下步骤，摘要不同则停止并调查。已有稳定版可把 `latest` 调回上一版，对问题版本加弃用说明并发补丁。首次发版没有前一稳定版时阻止进一步晋级 |
| 已发布 JS 与 Wasm 不配套 | 按 `binding.json` 和资源摘要定位构建。恢复上一个完整的 JS 与资源集合，修正缓存或路径。不要只覆盖单个 `.wasm` |
| 安全或协议问题影响已经生成的下游包 | 由工具版本、runtime 版本和 contract 生成影响清单。通知相关包维护者重建并发行。回退 dist-tag 不能自动修复已有锁文件或已上线的静态站点 |

## 7. 实施顺序和验收

第 1 项完成后即可按第 6.4 节发布三个 Cone。第 2 至第 5 项是后续 npm 阶段，细分计划见 [npm 工具设计](js-binding-npm.md)。确认 npm 组织权限、包名和首发维护者可以并行进行。

| 阶段 | 改动位置和结果 | 合并前验收 |
|---|---|---|
| 1. Cone 验证与发布 | 根 `Cone.toml`、`js-binding/src/*/Cone.toml`、各库文档、`release.yml`。扩充允许列表，生成三个独立候选 | 旧库及新库均可 dry-run。归档检查、单目标、许可证、原生源码、registry 依赖及模拟 R2 全通过。演示 Cone 无法进入发布 |
| 2. 生成器脱离工作树 | `packages/generator/project.mjs`、`surface.mjs`、`packages/ui-generator/widgets.mjs`。实现正式与开发来源切换、独立缓存、依赖图检查、类型身份与兼容表 | 从工作区外构建 `scores` 与 `widgets`，安装目录只读。采集实际依赖及工具版本，验证源码和 `.slib` 一致、同名注解隔离和负例诊断 |
| 3. 两个 npm 工具 | 新增可发布清单、模板定位与公开生成接口。移除跨包相对导入。补 `--npm-manifest`、混合包和基础输出元数据 | 分别用 `npm pack` 得到两个 tarball。在不含仓库路径的消费工程安装，CLI 可执行。普通工具依赖树没有 UI，UI 工具不要求安装 React |
| 4. 前端成品 | `service.mjs`、`widgets.mjs`、`react/generate.mjs`、资源清单与复制接口。新增无框架、React 和 Vite 生产构建消费用例 | npm 成品独立安装，按下表验证根路径、子目录、两份版本、缺文件、SSR 和无 Scoop 生成。现有 Pages 两个入口继续通过 |
| 5. 联合验收和 A 批发布 | 工作流抽取共享测试、新建 `release-js.yml`、发行说明和版本记录。按第 6 节演练首发、断点恢复和权限边界 | 手工演练无写入。正式阶段验证三个公开 Cone，再验证两个正式 npm 工具。第三方用公开依赖生成自己的包并跑通 Node 和 React |
| 6. B 批官方成品 | 新增独立 `providers/ui-widgets`、支持清单、字体策略、版本与无 Scoop 快速开始。使用 A 批正式工具生成 | 干净 Vite 应用安装一个成品包即可运行。脱离示例源码、无需 Scoop 和 CLI。验证首版三类组件、React 类型、原生 DOM、Vue 和 Svelte 消费 |
| 7. 后续扩展 | 按真实需要安排 Vite 插件、Vue/Svelte 正式生成器、更多控件或更细的运行时拆分 | 增加适配器不重编已有 Wasm，不让通用工具新增框架依赖。每个新增发布物单独通过干净安装验证 |

### 7.1 CI 验收矩阵

| 场景 | 验证内容 |
|---|---|
| 两套干净环境 | Linux 构建任务拥有 Scoop、LSP、PM 和 Emscripten。独立消费任务只收 tarball、描述及资源，不使用工作树模板。以只读方式安装工具内容，禁用安装脚本 |
| 官方工具候选尚未公开 | 临时 npm registry 提供两个候选，或在同一测试工程显式安装两份精确匹配的 tarball，并检查实际依赖树。下游不得意外从公开 registry 取上个版本 |
| 普通服务 | Node 无浏览器环境和浏览器端分别调用。验证默认值、空值、整数边界、Unicode、异常后继续、并发、关闭和多实例。检查不存在 UI、React 或图形资源 |
| 独立 DOM 和 React | 无 React 的工程导入 `/dom` 并通过 TS。React 18/19 分别验证 SSR、开发模式重复挂载、受控拒绝与校正、多 Binding、回调替换、焦点、重置及销毁 |
| 框架分离 | 从只读 UI 包生成独立 React 包。前后比较描述、DOM 与 Wasm 摘要。Vue 与 Svelte 分别在自己的项目中只装本框架和成品，验证双向绑定和卸载 |
| 生产打包 | Vite 开发和生产预览覆盖 `/`、`/shop/`、带历史路由的页面和并存版本。浏览器检查 Wasm、模块、字体及授权清单，验证资源返回 HTML、版本错配、请求失败和资源替换 |
| 发布可靠性 | 包名冲突、错误 tag、未知目标、丢失源码、额外私有文件、过期候选、重复上传、部分上传中断、并发更新和权限不足。任何一种都不应导致静默发布 |
| 回归与成本 | 保留 50 次装卸、300 帧更新、1/4/16 个实例对照、PNG 导出与原 Poster Lab 交互。保存每个成品的打包字节数、未压缩资源、首次就绪和更新耗时，对比上次结果 |

现有基线已经包含 [SDK 测试](https://github.com/scoop-lang/scoop-ui-wasm/blob/ccaa30d0b45d0379608d21c848d130032feebc5f/js-binding/tests/sdk.test.mjs)、[独立安装测试](https://github.com/scoop-lang/scoop-ui-wasm/blob/ccaa30d0b45d0379608d21c848d130032feebc5f/js-binding/tests/package.test.mjs)、[浏览器回归](https://github.com/scoop-lang/scoop-ui-wasm/blob/ccaa30d0b45d0379608d21c848d130032feebc5f/js-binding/tests/browser.mjs) 和 [Pages 两阶段构建](https://github.com/scoop-lang/scoop-ui-wasm/blob/ccaa30d0b45d0379608d21c848d130032feebc5f/.github/workflows/pages.yml)。这些测试覆盖了生成结果。此次需要额外证明从 npm 安装工具后能在仓库外、只靠 registry 中的 Cone 重新生成这些结果。

### 7.2 发布前检查清单

- [ ] 确认 `@scoop-lang` 的实际所有者、两个工具名、首发维护者，以及 npm 公开发布权限。若 scope 不可用，在首次公开前统一调整示例和清单。
- [ ] 三个官方 Cone、两份 npm 工具和业务生成目录各有明确的版本归属。正式发布清单写明兼容版本、许可、目标和资源体积。
- [ ] 从空目录按文档把一个 Scoop 方法生成 SDK，再把一个 `Binding` 组件生成可供 React 使用的 npm 包。整个过程不依赖相邻的 `scoop-ui` 或 `scoop-ui-wasm` checkout。
- [ ] 在只有 Node、没有 Scoop 的机器上使用已生成的包，确认不访问原仓库。分包时可从已发布 UI 包单独生成 React 包。
- [ ] A 批的官方坐标可以公开解析，npm 标签和归档摘要已核对。保留构建记录、回退方案与实际安装说明。
- [ ] B 批启用前确认官方组件维护范围及字体策略。它可以延后，不阻塞第三方作者自行发布成品。

**建议先在仓库外验证三个候选 Cone。** 这一步可以尽早发现来源冲突、打包遗漏和工具链兼容问题。确认这条路径可靠后再开放 npm 发布权限，避免外部用户装到依赖开发仓库的工具。
