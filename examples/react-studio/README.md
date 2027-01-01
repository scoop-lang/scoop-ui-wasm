# Poster Lab · Scoop UI × React

[在线打开 Poster Lab](https://scoop-lang.github.io/scoop-ui-wasm/)，用同一张 Wasm GC 画布编辑圣托里尼、阿尔卑斯和撒哈拉三张旅行海报。图形由 Scoop 绘制，真实的 React 组件负责表单和工具栏。编辑记录只保存在当前页面，刷新后恢复默认模板。

## 在本机运行

按[仓库说明](../../README.md)准备 Scoop、Emscripten 和 Node.js，确认 npm 可用。从仓库根目录执行以下命令。

```sh
WEBGPU=1 scripts/build-react-studio.sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory target/react-studio
```

在支持 HTML in Canvas 和硬件加速的 Chrome 中打开 [Poster Lab](http://127.0.0.1:4173/)。默认自动选择渲染器，也可以指定 [WebGL 2](http://127.0.0.1:4173/?renderer=webgl2) 或 [WebGPU](http://127.0.0.1:4173/?renderer=webgpu)。只需 WebGL 2 时可以省略 `WEBGPU=1`。

构建脚本会在本示例目录安装锁定的 npm 依赖。它优先复用相邻 `scoop-ui` 仓库的中文字体，缺少时从固定提交下载并校验。应用运行时只加载本地资源。修改 JSX 或 CSS 后可单独执行 `npm run bundle --prefix examples/react-studio` 并刷新页面。

## 试试双向操作

1. 在右侧 React 面板输入中文标题、换配色、关掉帆船，观察中心的 Scoop 画布。
2. 拖动画面中的太阳，观察海面反光和 React 滑块的位置。试试用滑块反向控制太阳。
3. 打开「联动记录」，再换一张模板或点「随机灵感」。面板会列出消息方向、对应的 React 组件和变化的字段，最多保留 30 条。切换模板后再回「设计参数」，检查前景图层的名称。
4. 点撤销或重做。一次拖动会合并为一步。导出得到 1200 × 1600 的 PNG，只有海报本身。文字输入框外可用 Ctrl 或 ⌘ 配合 Z、Shift+Z、S 操作。
5. 缩窄窗口，模板移到顶部，属性面板在海报下方独立滚动。

## 代码入口

- [main.scoop](src/main.scoop) 持有海报状态和撤销栈。两个带稳定键的 `htmlView` 分别接收工具栏状态和海报数据。React 只提交变动字段或操作名。
- [workspace.scoop](src/workspace.scoop) 通过 Scoop UI 的测量和放置接口安排两个子视图，处理模板选择、指针拖动和窗口变化。
- [app.jsx](web/app.jsx) 在 `canvas.scoopHtmlViews` 中登记两个工厂。每个工厂挂载一次 React 根，在 `update` 中更新 props，在 `dispose` 中卸载。快捷键监听随挂载信号自动移除。输入法组合期间保留 DOM 的编辑状态。
- [poster.scoop](src/poster.scoop) 为缩略图、预览和 PNG 导出提供相同的绘制函数。场景分别定义在 [santorini.scoop](src/santorini.scoop)、[alps.scoop](src/alps.scoop) 和 [sahara.scoop](src/sahara.scoop)。[download.c](native/download.c) 复制已编码的 PNG 字节并触发浏览器下载。

## 浏览器测试

从仓库根目录构建后运行下列命令。测试会启动临时 HTTP 服务，并使用真实的指针、键盘、滚动和下载操作。

```sh
npm ci --ignore-scripts
npx playwright-core install --only-shell chromium
node tests/react-studio.mjs
```

可设置 `CHROME_PATH` 指向本机 Chrome 可执行文件。构建包含 WebGPU 且机器支持时，设置 `TEST_WEBGPU=1` 会额外以两倍像素密度运行 WebGPU 测试。

[Poster Lab 工作流](../../.github/workflows/pages.yml) 在 Linux 上构建并测试示例。推送至 `main` 或在 `main` 手动运行工作流时，测试通过的 `target/react-studio` 目录会部署到 GitHub Pages。PR 只构建和测试。

## 字体和许可

Outfit ExtraBold 与 Noto Sans CJK SC 使用 SIL Open Font License。构建会将字体、React、Lucide 和 Skia 等第三方许可复制到 `target/react-studio/licenses`，分发示例时一并保留。
