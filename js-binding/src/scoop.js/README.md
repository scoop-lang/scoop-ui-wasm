# scoop.js

在 Scoop 库中用 `@JsExport` 标记要暴露给 JavaScript 的公开方法。目标为 `wasm32-unknown-wasmgc`。这个 Cone 只提供注解，普通库无需引入 UI 或运行时。

在库的 `Cone.toml` 中声明依赖。

```toml
[dependencies]
"scoop:scoop.js" = "0.1.0"
```

```scoop
package demo.scores

import scoop.js.JsExport

public object Scores {
    @JsExport
    public fun percent(value: Double, maximum: Double = 5.0): Double = value / maximum * 100.0

    @JsExport("echo")
    public fun echoText(message: String?): String? = message
}
```

省略名称时沿用方法名，显式传入的 `"echo"` 只改变生成的 JavaScript 名称。当前生成器读取公开 `object` 上的同步方法，通过 LSP 查询源码或 `.slib` 中的注解。注解本身不会创建 Wasm 导出或生成 JavaScript 文件。

[绑定示例与本地生成流程](https://github.com/scoop-lang/scoop-ui-wasm/tree/main/js-binding) 展示了普通方法和返回 `View` 的工厂如何分别生成客户端与界面组件。
