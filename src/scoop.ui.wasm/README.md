# scoop.ui.wasm

在 Scoop UI 的 Wasm GC 画布中显示真实 HTML。目标为 `wasm32-unknown-wasmgc`。应用在现有的 `[dependencies]` 中加入 `"scoop:scoop.ui.wasm" = "0.1.2"`，在入口初始化画布时选择 `renderer: "auto"`、`"webgl2"` 或 `"webgpu"`。

## 最小用法

```scoop
import scoop.ui.*
import scoop.ui.wasm.*

fun counter(fallback: View): View = htmlView(
    "counter",
    data = "Count",
    key = ViewKey.Text("counter"),
    height = HtmlExtent.Content,
    fallback = fallback,
    onEvent = { value -> println(value) }
)
```

在调用应用入口前，给**同一张**画布登记工厂。页面应为画布指定 CSS 尺寸。

```js
import run from "./app.web/app.mjs";

const canvas = document.querySelector("canvas");
canvas.scoopHtmlViews = {
  counter(root, initial, emit, signal) {
    let count = 0;
    const button = document.createElement("button");
    const update = label => { button.textContent = label; };
    update(initial);
    button.addEventListener("click", () => emit(String(++count)), {signal});
    root.append(button);
    return {update};
  }
};
const app = await run({canvas, renderer: "auto"});
```

工厂同步返回可选的 `{update(data), dispose(), scrollElement}`。应用只管理传入根的内容。桥接层管理外层的 `drawable`、几何和可交互状态。相同的挂载身份和工厂名会保留节点，仅在 `data` 字符串变化时调用 `update`。动态属性需要实现这个方法。卸载会中止 `signal` 并调用 `dispose`。请把异步任务绑定到这个信号。页面端不需要接触原生指针。

`data` 和 `emit` 使用字符串，可以自行约定 JSON。仅注册可信同源工厂。显示外部文本时使用 `textContent`，避免将用户输入当作脚本或标记。不要在每次更新时替换输入框。受控编辑器应检查值是否改变并尊重组合输入。

## 按需加载 Underglass

不需要根据浏览器名称或版本分支。首次挂载时，库检测画布接口和实际使用的 WebGL 2 或 WebGPU 上传方法。原生支持或选择 Raster 时不会调用加载器。

本仓库的示例已准备好本地资源。自行分发时，安装 `@underglass/html-in-canvas-polyfill@1.2.0`，把包内 `dist/index.js` 和 `dist/chunk-*.js` 放入与 `app.web/` 同级的 `underglass/` 目录，并附上包的 MIT 许可。默认路径相对于生成的 `app.web/native.mjs` 解析。

如果页面使用打包工具，可以在 `run` 前指定自己的动态导入函数，交给打包工具生成独立的模块。此时无需复制上述目录。

```js
canvas.scoopHtmlPolyfill = () => import("@underglass/html-in-canvas-polyfill");
```

加载器返回提供同步 `install()` 的模块。设为 `false` 可禁用自动加载。多个挂载共享同一窗口内正在进行的加载。加载器返回的 Promise 尚未完成时，组件保持 `Loading`。应用如需超时或重试，可在自定义加载器中处理。

模块加载或安装失败、安装后仍缺少接口时，该窗口的挂载转入 `Unavailable` 并显示 `fallback`。工厂、快照或纹理导入出错时，出错的组件进入 `Failed` 并显示自己的 `fallback`。

Underglass 在画布旁创建透明的 DOM 宿主，使用 SVG 快照绘制。为工厂中的元素使用根节点或类名定位，避免依赖 `canvas .selector` 这样的祖先选择器。字体、外部图片和部分 CSS 的快照效果受浏览器和资源访问权限影响。

## 布局和交互

| 参数 | 默认值与行为 |
|---|---|
| `width`、`height` | 默认填满有限宽度并测量自然高度。每个轴可选 `Fixed(逻辑像素)`、`Fill`、`Content`。最终受父约束限制。 |
| `estimate`、`baseline` | 无测量结果或没有有限上限时使用估算尺寸，默认为 240 × 72。可指定局部字母基线。 |
| `key` | 采用普通 `ViewKey`。列表中应使用稳定的业务标识。 |
| `interactive` | 默认为真。关闭后参与绘制和布局，跳过指针与焦点。 |
| `focus` | `FocusOptions` 支持焦点句柄、遍历顺序和 Tab 停靠。DOM 内部遍历到边界时交给 Scoop。 |
| `scroll` | `Parent` 交给外层 Scoop，`Nested` 先由浏览器滚动，到达边界后下一次增量交给外层，`Managed` 在同一次输入中传递剩余量，`Contained` 限制在内部。 |
| `fallback` | 选用 Raster、补丁不可用、工厂或图像导入失败时，在原约束中显示此视图。默认空视图。 |
| `onStatus`、`onEvent` | 状态包括 `Loading`、`Ready`、`Unavailable`、`Failed(message)`。业务回调接收工厂发出的字符串。 |

内层滚动需要为工厂返回的 `scrollElement` 设置有限尺寸和 CSS overflow。默认为传给工厂的根元素。`Managed` 适合由应用控制的滚动区，会同步设置滚动位置并暂时关闭 CSS 滚动吸附。例如内层还可以下滚 12 像素，收到 40 像素的滚轮事件，外层就会收到 28 像素。依赖原生平滑滚动或吸附的控件可使用 `Nested`。

请在页面结束时调用 `app.close()` 并等待 `app.done`。显式要求不可用的 GPU 后端可能在应用入口前失败，这时由页面处理启动错误。

[可运行示例与限制](https://github.com/scoop-lang/scoop-ui-wasm)
