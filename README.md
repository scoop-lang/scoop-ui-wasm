# Scoop UI Wasm

[![CI](https://github.com/scoop-lang/scoop-ui-wasm/actions/workflows/ci.yml/badge.svg)](https://github.com/scoop-lang/scoop-ui-wasm/actions/workflows/ci.yml)

`htmlView` 把真实的 HTML 子树放进 Scoop UI 的 Skia 场景。它返回普通的 `View`，可以放进行列布局、滚动容器、虚拟列表和弹层。文本选择、表单编辑、按钮和辅助功能仍使用浏览器的 DOM。

**[在线体验 Poster Lab · Scoop UI × React](https://scoop-lang.github.io/scoop-ui-wasm/)**　在海报里的 React 登机牌上拖动飞机、改姓名、点爱心，或试试「遮挡演示」。

**[在线体验 Orbit Press · 在 React 中使用 Scoop UI](https://scoop-lang.github.io/scoop-ui-wasm/orbit-press/)**　在 React 面板里调整图形、配色和标题。拖动 Scoop UI 海报上的圆点，面板坐标会同步更新。

目标为 `wasm32-unknown-wasmgc`。首次挂载 `htmlView` 时，库会检查 [HTML in Canvas](https://developer.chrome.com/docs/web-platform/html-in-canvas) 和当前渲染器的纹理上传接口。原生支持时不请求补丁。缺少接口时按需加载本地 [Underglass](https://www.npmjs.com/package/@underglass/html-in-canvas-polyfill)，加载或安装失败后显示调用方提供的 `fallback`。Raster 直接显示 `fallback`。

## 运行示例

安装带 Wasm GC 目标的 Scoop 和 Emscripten 7.0.5，确保 `scoop`、`emcc`、`node` 和 `npm` 可用。两个构建脚本会准备依赖，并将补丁作为独立的 ES 模块复制到站点的 `underglass/` 目录。在本仓库根目录执行以下命令。

```sh
scripts/build-example.sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory target/site
```

打开 [示例](http://127.0.0.1:8080/) 后，先在左侧 HTML 输入框中键入文字，再点 Expand。下方的 Scoop 输入框和内层滚动区会随 HTML 高度变化而移动。右侧按钮可以切换遮挡、圆角、旋转、挂载、模态、两层 HTML 和 1,000 行虚拟列表。底部按钮可以在原生滚动和按轴传递剩余量的托管滚动之间切换。

用 `WEBGPU=1 scripts/build-example.sh` 构建包含 Graphite 的版本。浏览器需要 GPU 支持和安全上下文。通过 [WebGPU](http://127.0.0.1:8080/?renderer=webgpu)、[WebGL 2](http://127.0.0.1:8080/?renderer=webgl2) 或 [Raster 回退](http://127.0.0.1:8080/?renderer=raster) 比较相同场景。

HTML 编辑器使用浏览器字体。示例的 Scoop 标签仅内置 Roboto。需要在标签中显示中文时，可运行 `scripts/build-example.sh --web-resource /path/to/NotoSansCJKsc-Regular.otf`，分发时附上所用字体的许可。

## React 互操作示例

[在线打开 Poster Lab](https://scoop-lang.github.io/scoop-ui-wasm/) · [示例源码和操作说明](examples/react-studio/README.md)

Scoop UI 绘制景物和邮戳，并将 React 登机牌放进海报的滚动视口。试试让邮戳盖住票面的爱心、把票根移到画框边缘，或放大海报后滚动。工具栏和属性面板也由 `htmlView` 承载。

```sh
scripts/build-react-studio.sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory target/react-studio
```

用 Firefox 或 Chrome 打开 [本地编辑器](http://127.0.0.1:4173/)。首次构建还会准备中文字体。HTML 控件不可用时仍可切换海报模板。

## JavaScript 绑定与 React 组件

[Orbit Press](https://scoop-lang.github.io/scoop-ui-wasm/orbit-press/) 在 React 中使用生成的 `<OrbitPrint>` 组件。在[组件实验室](https://scoop-lang.github.io/scoop-ui-wasm/orbit-press/#lab)点击任意一行星星，可以观察 React、Vue、Svelte 与原生 DOM 里的同一个 Scoop UI 评分组件同步变化。普通画布挂载无需启用 HTML in Canvas。

**第一次接入请读[把 Scoop 评分组件打成 npm 包，在 JavaScript 和 React 中使用](docs/js-binding-guide.md)。** 先看[哪些界面值得用 Scoop](docs/js-binding-guide.md#when-to-use)，再从空目录开始写 Scoop 库、打包、封装 JS 方法和 React 组件，并在独立的前端项目里运行。

[生成器参考与本地运行说明](js-binding/README.md)包含 CLI 参数、类型映射、资源部署，以及 Vue 和 Svelte 的最小绑定示例。

Scoop 侧的绑定分为三个 Wasm GC 库。业务代码用 [scoop.js](js-binding/src/scoop.js/README.md) 标记导出方法，生成的服务入口使用 [scoop.js.runtime](js-binding/src/scoop.js.runtime/README.md)，组件入口再使用 [scoop.ui.wasm.bridge](js-binding/src/scoop.ui.wasm.bridge/README.md)。三个库的 `0.1.0` 已发布到 Scoop registry。使用 Scoop Bundle 0.3.x，可通过[独立安装的作者工具](js-binding/README.md#安装作者工具候选包)生成 npm 包。[Linux CI](.github/workflows/release-js.yml) 提供两个工具的候选 tarball，目前尚未上传 npm。

## 接入与验证

- [库接口和工厂协议](src/scoop.ui.wasm/README.md)
- [示例的 Scoop 布局](examples/html-view/src/main.scoop) 和 [浏览器工厂](examples/html-view/index.html)
- [实现、资源寿命与限制](docs/design.md)
- [Linux CI 和发布流程](docs/release.md)

```sh
scoop test src/scoop.ui.wasm --target wasm32-unknown-wasmgc --release
npm ci --ignore-scripts
WEBGPU=1 scripts/build-example.sh
WEBGPU=1 scripts/build-react-studio.sh
npx playwright-core install --only-shell chromium
npx playwright-core install firefox
npm test
node tests/react-studio.mjs
TEST_FIREFOX=1 npm test
TEST_FIREFOX=1 node tests/react-studio.mjs
```

默认使用 Playwright Chromium。可用 `CHROME_PATH` 指定本机 Chrome 可执行文件，或用 `TEST_FIREFOX=1` 选择 Playwright Firefox。两组命令都可加 `TEST_WEBGPU=1` 覆盖 WebGPU，Firefox 在该模式下会打开窗口，需要图形会话和可用的 GPU 适配器。用 `STRESS=1` 验证 50 次独立实例重挂和 300 帧滚动。浏览器测试使用临时本地 HTTP 服务、真实指针和键盘事件，核对像素、命中、资源和清理行为。

## 许可

代码使用 MIT 或 Apache-2.0。两个示例分发的 Underglass 使用 MIT 许可，构建时一并复制到 `licenses/underglass-LICENSE.txt`。示例中的 Roboto Regular 来自 Skia `f326a1e25fc736704063922b9ce76b527b1c5efe` 的测试字体，Copyright 2011 Google Inc.，见 [Apache 2.0 许可](examples/html-view/Roboto-LICENSE.txt)。分发示例时保留 [Skia 与第三方许可](examples/html-view/licenses)。
