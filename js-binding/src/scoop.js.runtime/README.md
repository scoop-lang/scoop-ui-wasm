# scoop.js.runtime

为 `wasm32-unknown-wasmgc` 的可执行入口提供 JavaScript 消息通道。普通服务可在支持 Wasm GC 的 Node 和浏览器中运行，无需窗口和 UI。

```toml
[dependencies]
"scoop:scoop.js.runtime" = "0.1.0"
"scoop:scoop.json" = "0.2.0"
```

下面的入口由宿主传入一次性令牌。宿主和入口需要使用相同的契约标识。

```scoop
package demo.service

import scoop.js.runtime.serve
import scoop.json.*

fun main(args: Array<String>) {
    serve(args[0L], "echo-v1") { op, input ->
        if (op != "echo") throw IllegalArgumentException(Some("Unknown method"))
        JsonValue.fromString(input["message"]!!.asString())
    }
}
```

- `serve` 验证协议版本和契约，注册请求处理函数，随宿主关闭释放回调。`reply` 将调用结果或异常消息与请求 ID 配对。
- 已持有窗口的入口可使用 `connect` 领取初始值，用 `Channel.open` 和 `Channel.close` 管理收发，用 `notify` 发送事件。
- `intValue` 检查 32 位有符号范围。`readOptional`、`writeOptional`、`readArray`、`writeArray` 组合处理可空值和数组。

构建时需要 Emscripten。归档含 `native/bridge.c`，由工具链链接进最终的 `.web`。宿主实现见 [JavaScript 会话](https://github.com/scoop-lang/scoop-ui-wasm/blob/main/js-binding/packages/runtime/session.mjs)，完整示例见 [绑定说明](https://github.com/scoop-lang/scoop-ui-wasm/tree/main/js-binding)。
