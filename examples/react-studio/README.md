# Poster Lab · Scoop UI × React

[在线打开 Poster Lab](https://scoop-lang.github.io/scoop-ui-wasm/)，用同一张 Wasm GC 画布编辑圣托里尼、阿尔卑斯和撒哈拉三张旅行海报。图形由 Scoop 绘制，票根、表单和工具栏都是通过 `htmlView` 嵌入的 React 组件。编辑记录只保存在当前页面，刷新后恢复默认模板。

## 在本机运行

按[仓库说明](../../README.md)准备 Scoop、Emscripten 和 Node.js，确认 npm 可用。从仓库根目录执行以下命令。

```sh
WEBGPU=1 scripts/build-react-studio.sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory target/react-studio
```

在启用图形加速的 Firefox 或 Chrome 中打开 [Poster Lab](http://127.0.0.1:4173/)。默认自动选择渲染器，也可以指定 [WebGL 2](http://127.0.0.1:4173/?renderer=webgl2) 或 [WebGPU](http://127.0.0.1:4173/?renderer=webgpu)。只需 WebGL 2 时可以省略 `WEBGPU=1`。原生接口齐全时直接使用。缺少接口时按需加载本地 Underglass。补丁不可用或使用 Raster 时，可以切换模板预览海报，React 控件、票根编辑和导出不可用。

构建脚本会在本示例目录安装锁定的 npm 依赖。它优先复用相邻 `scoop-ui` 仓库的中文字体，缺少时从固定提交下载并校验。应用运行时只加载本地资源。修改 JSX 或 CSS 后可单独执行 `npm run bundle --prefix examples/react-studio` 并刷新页面。

## 在海报里操作 React

1. 在 **React Air** 票面上沿航线拖动飞机，松手后右侧面板会显示新的航程百分比。也可以点击航线定位，用方向键微调。拖动票头、两侧机场代码或条形码可以移动整张票根。在右侧改变票根尺寸和角度，再试试拖飞机。
2. 点击「遮挡演示」。Scoop UI 的圆形邮戳会盖住 React 爱心。点一下邮戳，票根会移到前面。再点同一位置，就能操作收藏按钮。
3. 点击「移到边缘」。画框会裁掉票根右半边，仍能编辑露出的姓名。点击「票根归位」恢复该模板的票根位置、大小和角度。
4. 在「海报视图」中选 150% 或 200%，在画面或票面上滚动，再调整整张海报的倾斜角度。点击「适应窗口」恢复视图。滚动、缩放和倾斜只影响预览。
5. 在「设计参数」中修改标题、配色和景物。打开「联动记录」再拖动飞机、编辑乘客姓名或点击爱心，查看最近 30 条数据变化。
6. 点撤销或重做。一次拖动会合并为一步。导出得到 1200 × 1600 的 PNG，包含飞机位置、票面文字、图层顺序和画框裁剪。文字输入框外可用 Ctrl 或 ⌘ 配合 Z、Shift+Z、S 操作。

## 代码入口

- [main.scoop](src/main.scoop) 持有设计状态、撤销栈和预览参数。三个带稳定键的 `htmlView` 分别接收工具栏、属性面板和票面数据。
- [workspace.scoop](src/workspace.scoop) 测量并放置工具栏、属性面板、海报视口。窄屏时模板移到顶部，属性面板在海报下方独立滚动。
- [stage.scoop](src/stage.scoop) 使用 `ScrollViewport` 放置海报。底图、票根和景物共用视口的坐标变换。票根通过 `SceneContext.children()` 插入景物前方或后方，邮戳和前景使用相应的形状接收指针。
- [app.jsx](web/app.jsx) 在 `canvas.scoopHtmlViews` 中登记工厂。[boarding.jsx](web/boarding.jsx) 负责 React 票面、原生输入框和票根控制面板。移动和滚动无需重挂 React 根。
- 票面上的 `FlightPath` 用指针捕获跟踪拖动。浏览器根据 `HtmlView` 提交的变换将指针映射到控件局部坐标，React 再用 `offsetX / currentCSSZoom` 换算到航线的布局单位。拖动期间由 React 更新预览，松手时向 Scoop 提交一次 `progress`，手势取消时恢复原位。
- [poster.scoop](src/poster.scoop) 负责分层绘制。导出时，浏览器用临时 2D 画布单独绘制未裁剪的票面。[download.c](native/download.c) 把票面像素交给 Scoop，Skia 按相同的变换、顺序和裁剪合成 PNG，再交回浏览器下载。

## 浏览器测试

从仓库根目录构建后运行下列命令。测试会启动临时 HTTP 服务，并使用真实的指针、键盘、滚动和下载操作。

```sh
npm ci --ignore-scripts
npx playwright-core install --only-shell chromium
npx playwright-core install firefox
node tests/react-studio.mjs
TEST_FIREFOX=1 node tests/react-studio.mjs
```

可设置 `CHROME_PATH` 指向本机 Chrome 可执行文件。构建包含 WebGPU 且机器支持时，设置 `TEST_WEBGPU=1` 会额外以两倍像素密度运行 WebGPU 测试。Firefox 的 WebGPU 验证需要图形会话。

[Poster Lab 工作流](../../.github/workflows/pages.yml) 在 Linux 上构建并测试示例。推送至 `main` 或在 `main` 手动运行工作流时，测试通过的 `target/react-studio` 目录会部署到 GitHub Pages。PR 只构建和测试。

## 字体和许可

Outfit ExtraBold 与 Noto Sans CJK SC 使用 SIL Open Font License。构建会将字体、React、Lucide、Underglass 和 Skia 等第三方许可复制到 `target/react-studio/licenses`，分发示例时一并保留。
