# 用 Scoop Bundle 生成可发布的 JavaScript SDK 和 UI 组件包

**当前进度**　三个 Wasm GC Cone 的 `0.1.0` 已在 Scoop registry 发布。两个 npm 作者工具已实现，使用 `scoop-bundle 0.3.0` 做真实入口验收。当前用[独立 tarball 安装](../js-binding/README.md#安装作者工具候选包)，下文的 npm registry 安装命令供公开发布后使用。

[发布方案](js-binding-release.md) 说明由谁发行哪些包。本文记录工具怎样消费 [Scoop Bundle 的 Web 交付结果](https://github.com/scoop-lang/scoop-bundle/blob/main/docs/bundle-dependencies.md)，以及后续公开发行的验收计划。

**核心决策是让每个最终 Wasm 入口只编译一次，交给 Bundle 打包一次。** npm 工具生成接口、编排构建并组装 npm 包。库声明的识别、资源合并、加载器文件检查和随包许可收集统一交给 Bundle。框架适配器只消费组件描述和 DOM 接口。

## 1. 两种作者工具，一套交付流程

| 使用者 | 安装的开发依赖 | 构建结果 |
|---|---|---|
| 只导出计算方法的库作者 | `@scoop-lang/js-bridge`，提供 `scoop-js` | 命名参数的异步 SDK、类型、服务入口 |
| 导出 Scoop UI 工厂的作者 | `@scoop-lang/ui-bridge`，提供 `scoop-ui-js`，精确依赖通用工具 | DOM 组件、描述、类型、UI 入口。可加 React，有普通方法时再加独立的服务入口 |
| 为已有组件包生成 React 适配的团队 | 同一 UI 工具，调用 `generate react` | 本地待发布目录的 `./react` 或独立 React 包。只运行 Node |
| 前端或 Node 应用 | 仅安装作者发布的业务包及实际使用的框架 | 使用已生成的接口。浏览器应用还需部署对应入口的资产 |

两个工具先供第三方作者使用。官方预编译控件另行评估。Vue 3 和 Svelte 5 继续用原生 DOM 接口做最小消费验证。目标固定为 `wasm32-unknown-wasmgc`，与 `scoop.ui.wasm` 提供的 HTML in Canvas 功能相互独立。

### 1.1 普通服务

库作者准备一个带 `@JsExport` 的 library Cone，业务库示例见 [Scores](../js-binding/examples/scores/src/scores.scoop)。独立工程的 `[dependencies]` 使用 `"scoop:scoop.js" = "=0.1.0"`。需要 UI 时，再声明业务代码实际导入的 UI 库。

```sh
npm install --save-dev --save-exact @scoop-lang/js-bridge@0.1.0
npm exec -- scoop-js inspect --project ./scores
npm exec -- scoop-js build --project ./scores --out ./dist/scores \
  --npm-manifest ./publishing/scores/package.json
npm pack ./dist/scores --json --ignore-scripts
```

`inspect` 查看公开签名。`build` 在暂存目录生成 SDK，完成 Wasm 链接、Bundle 打包和 npm 目录校验后再提交结果。作者可把 tarball 装到空目录验证 [createClient 调用、关闭与异常处理](js-binding-release.md#33-为普通-scoop-库生成-js-sdk)。构建不会自动上传。

### 1.2 UI 和混合包

```sh
npm install --save-dev --save-exact @scoop-lang/ui-bridge@0.1.0
npm exec -- scoop-ui-js build --project ./widgets --out ./dist/widgets \
  --npm-manifest ./publishing/widgets/package.json
npm exec -- scoop-ui-js generate react --from ./dist/widgets
npm pack ./dist/widgets --json --ignore-scripts
```

以 [Widgets](../js-binding/examples/widgets/src/widgets.scoop) 的 `Rating` 为例，第一步生成 `@acme/widgets/dom`，第二步增加 `@acme/widgets/react`。若还导出 `percent` 等普通方法，额外生成 `@acme/widgets/api`。这两个 Wasm 入口独立启动，调用 `percent` 无需挂载画布。若业务库自身依赖 UI，服务的实际依赖和资源仍以它的最终生产图为准。追求轻量服务时应拆出计算库。

### 1.3 CLI 参数与输入边界

| 参数 | 约定 |
|---|---|
| `--project`、`--package`、`--source` | 维持现有含义。前者选择唯一 library，第二个过滤 Scoop 包名，最后一个改用源码查询。虚拟工作区选择不唯一时提示指定成员目录 |
| `--out`、`--work-dir` | 输出目录和可写工作目录。默认分别为业务项目的 `dist/`、`target/js-binding/`。工作目录隔离查询、服务、组件三个工程。输出与工作目录不能互相覆盖 |
| `--npm-manifest` | 只读取 npm 发布元数据，路径相对当前工作目录。缺省输出 `private: true` 的本地包。不得据此改变 Scoop 坐标或工具链 |
| `--resource` | 保留现有可重复的 UI 资源参数。转给 UI 入口的 `scoop build --web-resource`。库级资源优先放入库自己的 Bundle 声明。混合包不会把此列表追加到服务 |
| `--bundle-config` | 把作者准备的应用级 Bundle 配置传给当前入口，例如绑定外部 provider。混合包可写 `--bundle-config widgets=./UI.toml` 和 `--bundle-config service=./API.toml`。多入口时拒绝无入口名的配置。文件内相对路径始终由 Bundle 按原定义文件解析 |
| `generate react --from DIR [--out DIR]` | 缺省只允许在工具生成的本地成品中追加或替换 React 子路径。显式 `--out` 生成独立包，可另传 `--npm-manifest`。来源是已安装包时要求独立输出 |
| `--target` | 保留已有入口的兼容参数，拒绝其他 target。对不适用的选项、未知字段和重复入口立即报错 |

`--bundle-config` 透传给 Bundle 的 `--config`。`--offline` 使用已准备的依赖，`--dev-cones` 仅用于本地私有产物。简单项目无需额外配置。首发工具不内置编译器、Bundle 可执行文件、Scoop 库源码或预编译业务 Wasm，安装阶段不下载工具链。

## 2. 共用生成器与框架边界

保留 `js-binding/package.json` 的私有开发工作区。在 `js-binding/npm/js-bridge/` 与 `js-binding/npm/ui-bridge/` 各维护公开清单、README 和许可证说明。使用明确文件列表从现有源码组装两份候选。模板由所属包相对自身 `import.meta.url` 定位，运行时不写安装目录。

| 模块 | 修改重点 |
|---|---|
| [generator/project.mjs](../js-binding/packages/generator/project.mjs) | 分离成员发现、LSP 查询与入口构建。去掉对安装根的 `src/`、`target/cache` 假设。对外暴露受版本约束的 `@scoop-lang/js-bridge/generator` |
| [generator/surface.mjs](../js-binding/packages/generator/surface.mjs) 与 [service.mjs](../js-binding/packages/generator/service.mjs) | 提供导出筛选、值类型、调用与服务计划。服务计划返回入口源码、描述及 JS/TS 文件。由包组装阶段统一生成清单 |
| [Bundle 适配](../js-binding/packages/generator/bundle.mjs)、[npm 组装](../js-binding/packages/generator/package.mjs) | 前者只与 Bundle 交换构建记录和输出位置，后者接收一个或多个完整交付目录、生成 npm 文件和资产索引。两个工具共用实现 |
| [ui-generator](../js-binding/packages/ui-generator) | 通过 `/generator` 调用通用能力。识别 `View`、`Binding<T>` 和事件，输出组件计划。移除跨 npm 包的相对导入和工作区路径拼接 |
| [runtime](../js-binding/packages/runtime)、[dom](../js-binding/packages/dom)、[react](../js-binding/packages/react) | 成品携带需要的 JS 模板。通用工具拥有会话与值转换，UI 工具拥有 DOM 与 React 模板。React 生成器只读公开描述、类型及包元数据 |

### 2.1 通用接口

[`/generator` 的类型声明](../js-binding/packages/generator/index.d.mts) 与 ESM 一并导出。以下为单次同步调用。CLI 另负责参数、工作目录锁、日志和退出码。多任务使用独立工作目录。

```ts
import {
  openProvider, inspect, selectExports, planService, buildEntry, assemblePackage, toolchain,
} from "@scoop-lang/js-bridge/generator"

const project = openProvider({ project: "./scores", out: "./dist/scores" })
const surface = inspect(project)
const methods = selectExports(surface)
const plan = planService(surface, methods)
const delivery = buildEntry(project, surface, plan)
assemblePackage(project, [{ plan, delivery }], toolchain())
```

`EntryPlan` 和 `WebDelivery` 是两个 npm 工具之间的内部数据约定。`WebDelivery` 中只有 `root` 是本次构建的本机目录，其余路径均相对该根。它不要求 Bundle 输出同名 JSON。通用工具还提供值类型、编码、调用源代码生成、运行时模板和协议能力查询。保留现有 `smol-toml` 用于生成清单等有限操作。

UI 工具复用一次查询结果，按已验证的 `View` 声明身份拆分方法。零个组件时报错并建议使用 `scoop-js`。有组件就创建 `widgets` 计划，有普通方法才创建 `service` 计划。两份计划交同一个组装器。仅在两份计划都成功后才替换混合包。独立使用 `scoop-js` 遇到不能按值复制的导出时保留明确诊断，禁止跳过方法。

### 2.2 协议与兼容

- 标记导出仍限定为安全、同步、非泛型的公开 object 方法。保留 [值映射与默认参数规则](../js-binding/README.md#调用)，例如 `Long` 对应 `bigint`，省略和显式 `null` 有不同语义。重复 JS 名、保留名、递归类型和需同步求值的回调在编译前报错。
- 通用工具维护注解身份、runtime 精确版本、服务描述版本和通道协议。UI 工具追加受支持的 UI 声明、bridge 版本、组件与类型描述版本。起点为 `scoop.js`、`scoop.js.runtime`、`scoop.ui.wasm.bridge` 的 `0.1.0` 与 `scoop.ui` 的 `0.2.0`。扩展支持范围前先让兼容矩阵通过。
- 用实际锁定的 group、name、版本、来源、包路径和声明身份读取 `JsExport`、`View` 与 `Binding`。拒绝同名伪标记和不兼容的真实依赖。未知 LSP schema 立即失败，不能当作零个导出。
- 服务 `schema.json` 新增 `schema: 1`。组件 `schema/widgets.json` 与 `schema/types.json` 继续使用 schema 1 并检查同一 `contract`。保持现有 `protocol: 1` 握手和按入口计算的契约指纹。契约标识调用接口，资源摘要标识部署字节，npm 版本由发行者管理。

## 3. 从 library 到最终入口

### 3.1 构建与锁文件

1. 用 `scoop pm members --json` 确认选中唯一的 library 和继承后的坐标。默认查询先构建该库的 `.slib`，从临时消费项目运行 `scoop-lsp query members`。检查外层 schema、结果 schema、provider、target、诊断和类型身份。`--source` 用源码消费项目做等价查询。
2. 提供方有适用锁时，原地只读并以 `--locked` 验证。缺锁时显式指定工作目录内的 `--lockfile`。已有锁缺相应生产记录或已失效时，告诉作者需要更新哪条记录。不要原样搬移带相对路径的锁，路径以实际锁文件所在目录为基准。工具不得覆写作者的清单或锁。
3. 查询工程、`service` 与 `widgets` 各有自己的 `Cone.toml`、`Cone.lock`、源码与输出。每个入口的主方法由模板完整生成，直接依赖必须覆盖实际导入。业务库用指向作者所选目录的带版本 path。正式运行时来自 registry。入口均为 `executable`。
4. 分别解析入口，在 `scoop check` 和最终 `scoop build --locked --release` 前后核对同一锁。只比较目标生产图。提供方构建与最终链接对共同依赖使用相同的版本和来源。registry 对比地址及归档摘要，Git 对比提交与子目录，path 对比实际目录，sysroot 对比工具链身份。分析用的 `.slib` 通过构建记录回溯提供方，避免把人工建立的 artifact 查询路径误判成来源变化。
5. 需要位置时优先复用 Bundle 对 PM 的适配。若由调用方传入，使用入口对应的 `scoop pm metadata --offline --json` 和实际构建记录提供已知位置。版本选择、覆盖与冲突求解由 PM 执行。工具仅比较已选结果，不猜 PM 缓存路径，也不在 JS 中再实现 `scoop.project` 的工作区、图遍历和资源条件规则。

| 入口 | 直接依赖 | 用途 |
|---|---|---|
| `service` | 提供方、`scoop.js.runtime`、`scoop.json` | `serve` 分发调用，无窗口运行 |
| `widgets` | 提供方、`scoop.js.runtime`、`scoop.json`、`scoop.ui`、`scoop.ui.wasm.bridge` | `mountWidget` 挂载生成的工厂，转发受控模型与事件 |

自动加入的 bridge 和 runtime 使用已验证的精确版本，例如 `=0.1.0`。对提供方已选择的兼容基础库优先复用该版本。正式发布检查官方三库来源。仓库联调可由内部测试脚本显式使用本地 Cone，候选联调只在临时消费根覆盖待验证坐标。禁止从正式解析失败自动退回相邻仓库。

### 3.2 交给 Bundle 的内容

以 `service` 为例，生成器调用一次构建驱动，把输出留在工作目录。这里沿用 Bundle 的 `--result-json` 读取方式。该参数与 `--message-format json` 不能组合使用，集成测试需覆盖所选版本实际返回的记录。

```sh
scoop build "$ENTRY" --target wasm32-unknown-wasmgc --release --locked \
  --result-json --target-dir "$WORK/build" -o "$WORK/raw/service.web"
```

| 交付项 | 要求 |
|---|---|
| 项目与锁 | 实际生成的 executable 项目和本次使用的锁。选择 `(root, production, wasm32-unknown-wasmgc)`。单项目通常为 `root = "."` |
| 构建记录 | 对照实际 root 坐标、`kind = executable`、target、release profile 及 `output_layout = web-application`。完整保留 `output`、`entry`、依赖与指纹，直接传给 Bundle |
| 位置和配置 | 匹配这张图的只读位置表或 Bundle 可读取的定位上下文。可选传递该入口独立的应用配置与外部 provider 绑定 |
| 输出位置 | 每个入口独占一个空暂存根。记录 Bundle 返回的交付位置，整体接收主 `.web`、额外 `.web`、`documents/` 和 `licenses/` |

[生成器](../js-binding/packages/generator/bundle.mjs) 将 schema 2 的构建记录写到 `$ENTRY/build.json`。`plan` 读取依赖材料的归属，实际打包只有一次。两次命令均使用已有的构建结果。在命令行重现时，将上方 `scoop build` 的标准输出重定向至该文件。

```sh
scoop bundle plan "$ENTRY" --build-result "$ENTRY/build.json" --format web \
  --target wasm32-unknown-wasmgc --output-dir "$ENTRY/bundle" --json
scoop bundle "$ENTRY" --build-result "$ENTRY/build.json" --format web \
  --target wasm32-unknown-wasmgc --output-dir "$ENTRY/bundle" --json
```

工具校验 schema 1 的 `bundle-plan` 和 `bundle`，核对实际 executable、目标、profile、格式和输出边界。Bundle 0.3.0 负责从 PM 获取位置。对于来源为 sysroot 且没有清单的预编译 `scoop:scoop.core`，Bundle 有专门处理。其他缺少清单的依赖仍由 Bundle 报告 `SourceUnavailable` 和引入链。

### 3.3 资源、许可与独立 Web 目录

优先让库作者在分发的 Cone 内声明资源和随包许可，使用 Bundle 0.3.0 的 schema。比如组件库随包提供一份字体时，可按下列方式声明。字体、许可文件需要实际进入 Cone 归档。

```toml
[tool.bundle]
schema = 1

[[tool.bundle.requires]]
kind = "resource"
from = "fonts/Regular.ttf"
when = { arch = "wasm32", env = "wasmgc" }

[[tool.bundle.requires]]
kind = "license"
from = "fonts/OFL.txt"
when = { arch = "wasm32", env = "wasmgc" }
```

- Bundle 负责检查加载器固定文件，平铺字体等资源，合并暂存副本的 `resources.json`，处理重复项、缺失、越界与大小写冲突。通过 `--resource` 注入的外部字体可在[业务发布清单](../js-binding/README.md#生成可分发的业务包)用 `scoopNotices` 显式关联许可。
- Bundle 交付 `kind = "web"` 的独立目录时，npm 工具将其随所属入口整组保留，维持相对位置和独立索引。不会为这些目录自动合成新的 JS API。需另一个可调用 SDK 时，显式提供该入口的接口描述和配套产物留待后续设计。
- npm 工具只验证交付边界、根级命名冲突、复制完整性和可追溯性。它不展开 `tool.bundle.requires`，不修改 `resources.json`，也不重写 `app.mjs` 或 `native.mjs`。不将 `native/bridge.c`、编译器输出记录、临时项目和锁文件分发给浏览器。

## 4. npm 成品与资产

### 4.1 组装规则

普通服务在根导出 `.` 和 `./assets`。组件导出 `./dom`、公开描述和 `./assets`，仅在生成后导出 `./react`。混合包增加 `./api`。下图以混合包为例，服务子目录不再携带同名嵌套 `package.json`。

```text
@acme/widgets/
├── package.json, README.md, LICENSE
├── binding.json, assets.json, assets.mjs, assets.d.mts
├── schema/{widgets.json,types.json}
├── dom/                         # ESM、声明、DOM 宿主与会话
├── react/                       # 可选，同一份 UI Wasm
├── widgets.web/                 # UI 的完整 Bundle 输出
├── documents/, licenses/        # UI 随包材料及模板许可
└── api/
    ├── index.mjs, index.d.mts, schema.json, runtime/
    ├── service.web/             # 服务的完整 Bundle 输出
    └── documents/, licenses/    # 服务随包材料
```

每个入口的附加 `.web` 与主目录保持同级。用目录前缀隔离两个入口，避免覆盖同名资源、文档和许可。构建工作目录与 npm 暂存目录分开，避免把现有直接输出到 `dist` 时可能出现的 `.scoop-output-*` 记录带入 tarball。

业务清单只接受明确的发布元数据，例如 `name`、`version`、`private`、`description`、`license`、`repository`、`homepage`、`keywords` 及受限的发布目标。README、LICENSE 和附加说明从清单目录按允许列表读取。要求公开包有独立名称、版本、许可和文档。拒绝 `@generated/*` 公开发行、任意脚本和覆盖生成器控制的 `exports`、`files`、`type`、依赖、peer 与声明路径。工具自己的模板许可和第三方通知也需进入成品。

### 4.2 三份清单分别回答什么问题

| 文件 | 生成方 | 读取者与用途 |
|---|---|---|
| 每个 `.web/resources.json` | 构建驱动和 Bundle | Wasm 加载器读取的文件名数组。不同入口互不合并 |
| 包根 `assets.json` | npm 组装器 | 给部署工具列出最终要复制的文件、字节数、SHA-256、归属、许可引用及逻辑入口 |
| 包根 `binding.json` | npm 组装器 | 给维护者说明提供方、实际依赖、工具版本、模板版本、入口协议、描述及资源对应关系 |

`assets.json` 采用下述结构，路径以 npm 包根为基准。`files` 对每个选中入口枚举其所有 `.web` 文件和随包材料。原始目录清点和 tarball 解包后清点必须一致。

```ts
type Assets = {
  schema: 1
  entries: Array<{
    id: "service" | "widgets"
    target: "wasm32-unknown-wasmgc"
    entry: string
    digest: string
    files: Array<{
      path: string
      bytes: number
      sha256: string
      role: "web" | "license" | "document"
      origin: string
      notices: string[]
    }>
  }>
}
```

- `origin` 记录可分发的来源标识，`notices` 指向包内文件。从 `plan.requirements` 读取可确认的声明来源，对应收录同来源的 Bundle 许可。可通过 `scoopNotices` 显式补充映射。公开包的额外资源必须具备关联许可。作者负责核对许可适用范围。
- 在最终字节上按入口计算 `digest`。将每项 `[path, bytes, sha256]` 按规范相对路径的 UTF-8 字节序排序，序列化为无多余空白的 JSON 数组，对 UTF-8 字节取 SHA-256 小写十六进制。路径使用 `/`，禁止绝对路径、空段、`.`、`..` 及逃逸链接。入口摘要不含 `assets.json` 自身、机器路径或时间戳。
- `binding.json` 以 schema 1 记录 npm 包身份、提供方坐标、每个入口的契约和描述摘要、实际依赖版本及可公开的来源标识、目标、工具与协议版本、对应的资产摘要。排除本地路径、凭证、未脱敏仓库 URL 和原始 PM 输出。发布工作流另存 tarball 摘要，避免自引用。

### 4.3 浏览器和 Node 如何找到入口

`./assets` 仅导出供 Node 使用的 `copyAssets` 及其类型。Node 服务默认加载包内相对模块。浏览器应用通过构建准备脚本把所需入口复制到站点目录，再传入明确的 `entry`。

```js
// scripts/prepare.mjs
import { copyAssets } from "@acme/widgets/assets"

await copyAssets({ publicDir: "public", entries: ["widgets"] })
```

省略 `entries` 复制全部入口。示例只部署 UI，混合包还要使用 `/api` 时加上 `service`。使用 `scoop-assets/acme/widgets/1.0.0/<digest>/` 作为这个入口的部署前缀，后面保留 `assets.json` 中的相对路径。命名规则应区分带 scope 和不带 scope 的包。每个入口独立计算摘要，因此服务变动不会改变 UI 的内容摘要。

`copyAssets` 逐项核对摘要和目标边界，复制所选入口的 Web 文件及对应材料，先写临时目录，再切换到完整目录。已有相同内容时复用，发现同路径异内容立即失败。返回各逻辑入口的相对 URL。仅使用浏览器模块的应用不会引入 Node 文件 API。

```tsx
import { useState } from "react"
import { Rating } from "@acme/widgets/react"
import { entryPath } from "@acme/widgets/dom"

const entry = typeof document === "undefined" ? undefined
  : new URL(entryPath, new URL(import.meta.env.BASE_URL, document.baseURI)).href

export function Review() {
  const [value, setValue] = useState(3)
  return <Rating value={value} onChange={setValue} entry={entry}
    style={{ width: 170, height: 36 }} />
}
```

`entryPath` 从同一清单生成，输出不带前导斜杠的相对路径。上述写法适用于以 `/` 或 `/shop/` 为基础路径的 Vite 应用，使用相对基础路径的嵌套路由应显式提供站点根 URL。纯服务从 `.`、混合服务从 `./api` 各自读取 `entryPath`。浏览器应用可改用可信 CDN 的完整入口地址。站点先上线新资产目录，再更新 JS。旧目录保留到旧页面缓存失效。

## 5. 框架适配只依赖公开契约

- DOM 入口负责创建和释放独占画布、等待可见尺寸、监听事件和提交完整输入。保留 `ready`、`done`、`commit`、`reset`、`dispose` 等 [宿主接口](../js-binding/packages/dom/host.d.mts)。只要入口与渲染器不变，普通属性更新继续使用同一挂载。
- 单个 `Binding<T>` 映射为同名输入和 `onChange`，多个模型分别生成 `onFirstChange` 等回调。每次编辑带 `field/value/id/epoch`。Scoop UI 同步保留草稿，框架提交实际输入后用 `through/epoch` 确认。父组件拒绝或限制修改也必须确认。旧 epoch 的事件和确认不可污染新实例。
- React 生成器读取组件及类型描述，交叉核对 schema、契约指纹、组件集合和名称冲突，再生成调用 DOM 的薄封装。SSR 只渲染宿主，客户端提交后启动。聚合包声明 React 可选 peer，只有使用 `/react` 的应用需要 React。纯 DOM 类型不能引用 React。
- 独立 React 包使用 `--from ./node_modules/@acme/widgets --out ./dist/widgets-react`，显式声明自身 npm 版本，精确依赖已验证的基础包，要求 React peer。包装只含适配代码、声明和许可，转出基础包的 `./assets` 与 `entryPath`，不拷贝或重编 Wasm。输出目录与只读基础包隔离。
- Vue 使用 [onMounted 和 nextTick](../js-binding/demo/vue.mjs)，Svelte 使用 [onMount 和 tick](../js-binding/demo/Rating.svelte) 做绑定、确认及卸载验证。后续新增框架只需要公开 schema、DOM 类型和宿主协议。若适配必须读取 Scoop 源码或导入 React 模板，先补足公共契约。

## 6. 失败恢复和发行

所有产物先写入本次构建独占的临时目录。对最终路径加写锁，只替换有工具生成标记且归属匹配的旧成品，拒绝覆盖源码、已安装包、未知目录及其链接。保留上次成功结果直到新目录全部验证完毕。追加 React 时同样整包暂存，核对追加前后 Wasm 和资产摘要一致。

| 失败 | 给作者的信息和恢复动作 |
|---|---|
| 缺少兼容 Bundle、位置表不完整 | 指出实际工具版本、缺少的能力、入口及原始 Bundle 诊断。允许继续做接口分析和已有描述的框架生成。正式构建禁止静默切回直接复制原始 `.web` |
| 查询与链接来源不同 | 列出冲突坐标、入口、两个已选来源与可用的引入链。保留临时项目供复现，提示对齐 provider 的锁或依赖 |
| 资源冲突、缺文件、许可不完整 | 保留 Bundle 的来源与目标路径，指出需要调整的库声明或作者配置。npm 组装只对自身新增的文件与路径冲突负责 |
| 安装后找不到模板、入口或声明 | 报告包名、子路径和 tarball 缺项。禁止从开发仓库补文件 |
| 浏览器加载失败 | 标记入口、出错阶段及去除敏感参数的实际 URL，检查站点基路径、MIME、跨域、SPA 回退和是否混用不同发行版本 |
| npm 上传后验收失败 | 比对精确版本和已验 tarball 的完整性，阻止晋级 `latest`。修复内容另发新版本，回滚时同步恢复匹配的 JS 和资源集合 |

**官方 npm 发布**沿用[发行流程设计](js-binding-release.md#63-npm)。Linux runner 的候选任务只生成并验证 tarball。独立受保护的 npm 任务只接收已验摘要和同一份 tarball，先通用工具、后 UI 工具。UI 工具正式发版前从公开 npm 精确安装通用版本重新验证。PR、手动演练和普通 main push 不上传 npm，不复用 Scoop registry 凭据。第三方业务包由各自维护者选择 registry 并发布。

## 7. 实施拆分与验收

下表保留分阶段验收目标。前五阶段通过[仓库外工具测试](../js-binding/scripts/test-tools.mjs)、[隔离消费工程](../js-binding/tests/consumer)和[示例工作流](../.github/workflows/pages.yml)执行。第六阶段尚未启用。

| 阶段 | 交付与依赖 | 通过条件 |
|---|---|---|
| 1. 冻结对接样本 | 取现有 `scores`、`widgets`，增加一个同时导出服务和组件的测试库。保存脱敏的构建记录、图、位置覆盖报告和 Bundle 交付目录样本 | 能复现 `scoop.core` 位置缺口，确认谁提供依据。与 Bundle 确认版本、输入与输出位置约定 |
| 2. 分离工具和来源 | 提取 `/generator`，改造查询与时序，加入独立清单、工作目录和兼容表。依赖三个公开 Cone，可与 Bundle 开发并行 | 临时项目使用正式 registry，安装目录只读。源码与 `.slib` 签名相同。伪注解、版本和来源冲突准确失败 |
| 3. 组装 npm 目录 | 用固定交付样本完成资产、类型、混合包、独立 React 包和安全替换逻辑 | 无需 Scoop 即可从样本生成 npm 目录。重跑清理过期入口，出错保留旧目录。安装实际 tarball 后所有导出与声明可解析 |
| 4. 接入真实 Bundle | 在其 Wasm 阶段可用后实现唯一的调用适配，替换正式构建路径。验证外部配置、资源与许可 | 分别记录服务、UI、混合构建的最终链接与打包次数为 1、1、2。移动产物后可运行，原构建输出与加载模块字节未改。正式候选不能使用样本代替真实打包 |
| 5. 消费验收 | 在现有 [测试](../js-binding/tests) 基础上增加独立生产与消费任务，验证两套真实工具 tarball 和业务 tarball | 工具脱离源码仓库，消费任务只收到 tarball 和前端测试工程。下表全部通过，现有 Pages 示例保持可用 |
| 6. 发行工具 | 新增 npm 标签工作流，核实组织、包名、环境和可信发布身份 | 手动演练无上传。按顺序公开验证两个精确版本，确认新用户能从公共依赖构建并消费自己的包 |

### 7.1 最小回归矩阵

| 场景 | 必验行为 |
|---|---|
| 构建隔离 | 无工作树路径、空缓存首次构建、已准备依赖离线重建、workspace 继承、只读工具安装目录。检查启动前后作者清单与已有锁字节相同 |
| 包内容 | `npm pack --json --ignore-scripts` 后解包复核文件、大小与摘要。缺字体、缺许可、未知版本、同名冲突、链接越界、篡改文件、无关缓存和绝对路径均有负例 |
| 服务 | 无 DOM 的 Node 双实例、默认参数与空值、整数边界、异常隔离、并发与关闭。浏览器加载同一份 SDK。纯服务不引入 UI 工具 |
| 多入口 | 纯组件无 `./api`。混合包按选择部署一个或两个入口。各自的字体、索引与独立 `.web` 分开，验证单独启动和同时启动 |
| 框架 | 只装 DOM、React 18/19、Vue 3、Svelte 5。类型测试覆盖 TypeScript 5.4 和当前验证版本。React 覆盖 SSR、Strict Mode、接受与拒绝编辑、并发模型、重置后的迟到确认和快速卸载 |
| 站点 | 根路径、子路径、两个版本共存、重复复制、入口 404、SPA 返回 HTML、错误 MIME。核对 `.mjs` 与 `application/wasm`，恢复旧站点后仍可加载 |
| 发行 | 新用户从 tarball 安装后调用 `node_modules/.bin`。无 npm 写入凭据也能执行全部 PR 验收。错误标签、版本与摘要不一致不得进入上传 |

### 7.2 后续发行

Bundle 的交接和预编译依赖处理见[第 3.2 节](#32-交给-bundle-的内容)。当前 [npm candidates 工作流](../.github/workflows/release-js.yml) 只保存通过验证的候选文件和校验值。公开发布前需确认 scope、包名、首次发行权限和维护者，并单独配置可信发布。
