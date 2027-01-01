# Scoop UI Wasm

[![CI](https://github.com/scoop-lang/scoop-ui-wasm/actions/workflows/ci.yml/badge.svg)](https://github.com/scoop-lang/scoop-ui-wasm/actions/workflows/ci.yml)

`htmlView` 把真实的 HTML 子树放进 Scoop UI 的 Skia 场景。它返回普通的 `View`，可以放进行列布局、滚动容器、虚拟列表和弹层。文本选择、表单编辑、按钮和辅助功能仍使用浏览器的 DOM。

**[在线体验 Poster Lab · Scoop UI × React](https://scoop-lang.github.io/scoop-ui-wasm/)**　在海报里的 React 登机牌上拖动飞机、改姓名、点爱心，或试试「遮挡演示」。

只支持 `wasm32-unknown-wasmgc`。需要支持 [HTML in Canvas](https://developer.chrome.com/docs/web-platform/html-in-canvas) 和相应 GPU 上传接口的浏览器。运行时逐项检测能力，缺少接口或选用 Raster 时显示调用方提供的 Scoop 视图。

## 运行示例

安装带 Wasm GC 目标的 Scoop 和 Emscripten 7.0.5，确保 `scoop`、`emcc` 和 `node` 可用。在本仓库根目录执行以下命令。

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

用支持 HTML in Canvas 的 Chrome 打开 [本地编辑器](http://127.0.0.1:4173/)。首次构建需要 npm 和中文字体，脚本会自动准备依赖。

## 接入与验证

- [库接口和工厂协议](src/scoop.ui.wasm/README.md)
- [示例的 Scoop 布局](examples/html-view/src/main.scoop) 和 [浏览器工厂](examples/html-view/index.html)
- [实现、资源寿命与限制](docs/design.md)
- [Linux CI 和发布流程](docs/release.md)

```sh
scoop test src/scoop.ui.wasm --target wasm32-unknown-wasmgc --release
WEBGPU=1 scripts/build-example.sh
npm ci --ignore-scripts
npx playwright-core install --only-shell chromium
npm test
```

用 `CHROME_PATH` 指定本机 Chrome 可执行文件。用 `TEST_WEBGPU=1` 额外执行 WebGPU 场景。用 `STRESS=1` 验证 50 次独立实例重挂和 300 帧滚动。浏览器测试使用临时本地 HTTP 服务、真实指针和键盘事件，核对像素、命中、资源和清理行为。

## 许可

代码使用 MIT 或 Apache-2.0。示例中的 Roboto Regular 来自 Skia `f326a1e25fc736704063922b9ce76b527b1c5efe` 的测试字体，Copyright 2011 Google Inc.，见 [Apache 2.0 许可](examples/html-view/Roboto-LICENSE.txt)。分发示例时保留 [Skia 与第三方许可](examples/html-view/licenses)。
