# CI 与发布

[CI](../.github/workflows/ci.yml) 和 [Release](../.github/workflows/release.yml) 使用 Linux runner。唯一目标为 `wasm32-unknown-wasmgc`。按项目惯例从固定提交的 scoop-base-cones 工作流选择工具链、安装 Emscripten 和构建 registry 候选包。

在仓库的 [Actions 配置](https://github.com/scoop-lang/scoop-ui-wasm/settings/secrets/actions) 中设置以下名称。不要在源码、日志、PR 或命令参数中提交实际密钥。

| 类型 | 名称 |
|---|---|
| Variables | `R2_BUCKET_NAME`、`R2_ENDPOINT_URL` |
| Secrets | `R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY` |

## 标签与验证

只给需要发布的库打标签。名称和版本必须与下列目录的 `Cone.toml` 匹配。示例、未知库名和错误版本不能进入发布。

| 库清单 | 标签示例 |
|---|---|
| [HTML in Canvas](../src/scoop.ui.wasm/Cone.toml) | `scoop/scoop.ui.wasm/v0.1.2` |
| [导出注解](../js-binding/src/scoop.js/Cone.toml) | `scoop/scoop.js/v0.1.0` |
| [JavaScript 通道](../js-binding/src/scoop.js.runtime/Cone.toml) | `scoop/scoop.js.runtime/v0.1.0` |
| [UI bridge](../js-binding/src/scoop.ui.wasm.bridge/Cone.toml) | `scoop/scoop.ui.wasm.bridge/v0.1.0` |

PR、main 和 Release 复用同一组 Linux 检查。[候选脚本](../scripts/registry_candidates.py) 为四个库各建一份独立索引，检查目标、归档、原生源码、元数据和依赖，再用模拟 S3 验证发布、重试和冲突处理。[消费测试](../scripts/verify-bindings.py) 把三个绑定归档加入单独的临时 HTTP registry，以空缓存在仓库外解析示例并检查锁定来源和 LSP 标记。关闭服务器后按锁离线链接两个入口，用 Node 运行无窗口服务。联合测试索引不上传。

先更新库清单版本并等待 main 的 CI 通过。手动运行 Release 只保留标签指定的单库候选包，不向 R2 写入。

```sh
gh workflow run release.yml --ref main -f tag=scoop/scoop.js.runtime/v0.1.0
gh run list -w release.yml -L 1
```

## 正式发布

把标签推送到通过 CI 的 main 提交。只有标签推送能进入 publish。该步骤拒绝空值和占位密钥，使用同一流水线验证过的单库归档更新 registry。首次发布先推送 `scoop.js` 和 `scoop.js.runtime` 的标签，确认索引、版本详情与归档都能公开读取后再推送 `scoop.ui.wasm.bridge`。UI bridge 的正式流程只在临时源提供 bridge，强制使用公共 registry 中的注解与运行时。后续按变更范围独立升级。

三个绑定库发布后，在仓库根目录执行以下命令。需要 CI 所用的 Scoop、Wasm GC target、Node、Emscripten 和安装了 `tomli-w` 的 Python 3.11 或更新版本。

```sh
python3 scripts/verify-bindings.py
```

不带 `--candidates` 时不会创建本地 registry 或写入来源覆盖。检查输出的坐标、公共来源和 SHA-256，确认两个入口均通过。三个绑定库的 `0.1.0` 已发布。

## npm 工具候选包

[release-js.yml](../.github/workflows/release-js.yml) 在 PR、合入 main 和手动运行时使用 Linux runner。工作流安装 `scoop-bundle 0.3.0`，打包两个作者工具，在仓库外验证生成的业务包，并在无 Scoop 的独立任务中执行 Node 和 Vite 测试。该工作流只有读取权限，不上传 npm，也不需要 npm 凭据。

```sh
gh run list --workflow release-js.yml --branch main --status success
gh run download "$RUN_ID" --name npm-tool-candidates --dir target/npm-tools
```

下载前将 `RUN_ID` 设为目标 main 提交对应的成功运行编号。`artifacts.json` 记录文件名和 SHA-256。见[本地安装与构建](../js-binding/README.md#安装作者工具候选包)。正式 npm 发布流程留待单独启用。
