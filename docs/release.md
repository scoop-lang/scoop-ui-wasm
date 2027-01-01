# CI 与发布

[CI](../.github/workflows/ci.yml) 和 [Release](../.github/workflows/release.yml) 使用 Linux runner。唯一目标为 `wasm32-unknown-wasmgc`。按项目惯例从固定提交的 scoop-base-cones 工作流选择工具链、安装 Emscripten 和构建 registry 候选包。

在仓库的 [Actions 配置](https://github.com/scoop-lang/scoop-ui-wasm/settings/secrets/actions) 中设置以下名称。不要在源码、日志、PR 或命令参数中提交实际密钥。

| 类型 | 名称 |
|---|---|
| Variables | `R2_BUCKET_NAME`、`R2_ENDPOINT_URL` |
| Secrets | `R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY` |

先更新库清单版本并等待 main 的 CI 通过。手动运行 Release 只创建候选包，使用模拟的本地 S3 验证发布、重试和冲突处理。它不会向 R2 写入。

```sh
gh workflow run release.yml --ref main -f tag=scoop/scoop.ui.wasm/v0.1.1
gh run list -w release.yml -L 1
```

正式发布需要推送与清单完全一致的 `scoop/scoop.ui.wasm/vVERSION` 标签。只有标签事件才会进入 publish。该步骤会拒绝空值或占位密钥，使用同一流水线验证过的归档更新 registry。发布后应在工作区外按版本重新解析并构建示例。
