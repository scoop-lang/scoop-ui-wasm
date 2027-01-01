# scoop.ui.wasm.bridge

让 JavaScript 宿主在自己的 canvas 上挂载 Scoop UI 根组件。目标为 `wasm32-unknown-wasmgc`。适配层可以使用原生 DOM、React 或其他框架。组件渲染不依赖浏览器的 HTML in Canvas 实验功能。

以下依赖供生成的组件入口使用。声明导出方法的业务库只需引入 `scoop.js` 和实际用到的 UI 库。

```toml
[dependencies]
"scoop:scoop.ui.wasm.bridge" = "0.1.0"
"scoop:scoop.js.runtime" = "0.1.0"
"scoop:scoop.json" = "0.2.0"
"scoop:scoop.ui" = "0.2.0"
```

1. `mountWidget(token, contract, create)` 验证连接，为本次挂载创建独立的 `WidgetState`，调用工厂并启动 UI 应用。挂载与卸载由根组件管理通道。
2. 工厂在组件生命周期内保留 `WidgetState.model` 创建的 `Binding<T>`。`Widget.render(data)` 接受来自宿主的输入快照。组件调用 `WidgetState.event` 上报回调参数。
3. 本地编辑立即可读。宿主提交 `ui.commit` 时用 `revision` 排序，`through` 确认已处理的编辑。尚未确认的字段保留草稿。宿主重置时递增 `epoch` 并将 `through` 归零。旧世代的确认不会清除新编辑。

需要支持 Wasm GC 的浏览器、Emscripten 构建的完整 `.web` 和兼容的 [DOM 宿主](https://github.com/scoop-lang/scoop-ui-wasm/blob/main/js-binding/packages/dom/host.mjs)。参见 [组件源码](https://github.com/scoop-lang/scoop-ui-wasm/tree/main/js-binding/examples/widgets) 和[在线组件实验室](https://scoop-lang.github.io/scoop-ui-wasm/orbit-press/#lab)。
