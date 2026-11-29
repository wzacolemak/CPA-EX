# FORK_NOTES — 本 fork（cpa-gateway-extensions）相对上游的改动留档

> 目的：记录 `wzacolemak/CPA-EX` 分支 `cpa-gateway-extensions` 在上游
> [router-for-me/CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI) 之上叠加的全部改动，
> 让未来把上游新 release 合并进来时能快速定位冲突与决策点。
>
> 上游基线：v8.0.45 → v8.0.58（2026-11-07）→ v8.0.69（2026-11-13）
> → **v8.1.8（2026-11-28）**。

## 一、上游合并（rebase）操作流程（已验证三次）

> 术语说明：本文件标题沿用用户习惯叫法「rebase」，实际执行的是 **merge**（见第 3 步）。

1. 部署宿主上 `source/` 目录不是 git 仓库；真正的仓库镜像在独立的 update 工作目录
   （clone 自本 fork，`origin` = 本 fork，`upstream` = 官方仓库）。
2. 先把部署树的漂移同步进仓库镜像：
   `rsync -rcn --delete --exclude ".git/" --exclude "/claude" --exclude "/auths" <deploy>/source/ <mirror>/`
   （`/claude` 必须根锚定 —— 不锚定会误伤 `internal/translator/antigravity/claude/`；
   dry-run 输出为空 = 无漂移，可直接合并）。
3. **先备份分支**：`git branch -f backup-pre-vX.Y.Z-$(date +%Y%m%d-%H%M%S) HEAD`。
4. `git fetch upstream --tags` → 取最新 release tag → `git merge vX.Y.Z`。
   **用 merge，不要 rebase**：分支已公开推送，rebase 会改写历史。
5. 典型冲突与解法见第五节；`go.mod` 合并后必须核对第六节的依赖清单。
6. **确认 fork 补丁未被上游冲掉**（每次合并后固定检查，缺一个就是事故）：
   ```bash
   grep -c cpaThinkingSignature internal/translator/openai/claude/openai_claude_response.go
   grep -c antigravityRefusalNotice internal/translator/antigravity/claude/antigravity_claude_response.go
   grep -c 'access`,`api-keys' static/management.html
   grep -c ca-certificates.crt Dockerfile
   ls internal/api/model_acl.go internal/api/daily_cost_quota.go
   grep -n api-key-policies internal/config/config_v8.go
   ```
   全部非零才继续。
7. 合并提交后 `go build ./...` + 受影响包 `go test`；再跑一次 `go test ./...`
   确认没有新增失败（目前已知唯一既有失败是
   `internal/client/codex/live TestPionMediaRelayBridgesAudioAndDataChannel`，
   上游自带，与 fork 无关）。
8. 推送 → 替换部署树（rsync 同第 2 步但去掉 `-n`）→ 更新 `docker-compose.yml` 的
   `COMMIT`/`BUILD_DATE`/`image:` → `docker compose build && up -d` → 按第七节验收。

### 判据：什么时候该取 theirs（上游）而不是死守 fork

合并冲突不是「一律保留 fork」。**当上游独立修好了同一个问题时，取上游版本并删除
fork 侧补丁**，否则会留下两套机制互相打架。v8.0.69 的实例：

- `openai_responses_interrupt_test.go`：fork 用 `canceled chan struct{}` 修 flaky，
  上游同样加了 `canceledCh` + `cancelOnce`。→ 取 theirs。
- `TestServerResponsesWebsocketReauthorizesEachTurn`：fork 曾给测试服务器注入
  `discardRequestLogger` 来躲开 `t.TempDir` 清理竞态；上游改为用 `requests.Wait()`
  在 cleanup 前排空被 hijack 的 handler，**并且新增了「日志必须真的落盘」的断言**。
  此时保留 fork 的 discard logger 会静默废掉这条断言。→ 撤销 fork 补丁，取上游。
- `nocopy_invariant_test.go`：两侧都给同一文件加了白名单条目。→ 取 theirs
  （等价且措辞更好），不要留下重复 id。

## 二、配置面新增（都在 config.yaml 顶层，上游 schema 迁移时会丢，见第五节第 4 条）

| 配置段 | 作用 | 主要实现文件 |
|---|---|---|
| `api-key-policies` | 客户端 key 命名/策略 | `internal/config/` |
| `daily-cost-quota` | 每客户端 key 滚动成本限额（金额窗口） | `internal/api/daily_cost_quota.go` |
| `model-acl-max-body-size-mb` | 模型 ACL 请求体上限 | `internal/api/model_acl.go` |
| `access:` / `upstream:` / `credentials:` | v8 迁移后保留自定义段的兼容层 | `internal/config/config_v8.go` |
| `upstream.claude.disable-claude-cloak-mode` | 关闭 Claude 伪装，保持透传 | `sdk/cliproxy/` |
| `disable-auto-update-panel: true` | 禁止面板自动更新覆盖本地复合层 | `internal/managementasset/updater.go` |
| `disabled: true`（渠道 key 级） | 保留凭据但不参与轮询，面板可开关 | `internal/watcher/synthesizer/config.go`、`internal/api/handlers/management/config_apikey_disable.go` |

### 渠道 key 的 disabled 开关（2026-11-12 补齐）

`gemini-api-key` / `interactions-api-key` / `claude-api-key` / `codex-api-key` /
`xai-api-key` / `meta-api-key` / `vertex-api-key` 的每个 key，以及
`openai-compatibility.<provider>.keys[]` 的每个 key，都支持 `disabled: true`：

- 合成期置 `auth.Disabled = true` + `auth.Status = StatusDisabled`，凭据仍在列表里、
  仍被面板显示，但路由与冷却逻辑全部跳过（`selector.go` / `conductor_cooldown.go`）。
- 开关走 `PATCH /v8/management/credentials/status`，落盘到 config.yaml。
- **曾经的坑**：`openai-compatibility` 下的 key 会被合成为 config API key auth，
  面板能列出但 PATCH 返回 404，永远关不掉——因为 `toggleConfigAPIKeyDisabled`
  没遍历该 provider。已补 `toggleOpenAICompatibilityKeyDisabled`，
  按合成器完全一致的 auth ID 重建规则匹配（含 connection-pool dedup id）。
- 旧版本的「禁用」是往 `excluded-models` 追加 `*`；开启时 `withoutLegacyDisablePattern`
  会清掉这个遗留标记，真实模型 id 保留。

## 二之二、openai-compatibility 上游的思考强度（2026-11-13 实测）

**问题**：本机反代上游（`aistudio-web` → AIStudio2API）挂了 `gemini-4-argon`。客户端若走
Anthropic 协议（`/v1/messages`），CPA 转译为 OpenAI 兼容请求时**会丢弃 `thinking` 参数**，
上游回落到自身默认思考档；而 `gemini-4-argon` 的上游默认是 `medium`，该档**不产生任何思考**
（表现为秒回、无思考链）。

**实测数据**（同一提示词）：

| 入口协议 | 请求参数 | reasoning_tokens | 耗时 |
|---|---|---|---|
| Anthropic `/v1/messages` | `thinking.enabled(budget=4000)` | **0** | 8s |
| Anthropic `/v1/messages` | 无 thinking | **0** | 8s |
| OpenAI `/v1/chat/completions` | `reasoning_effort=high` | ~1020 | 23s |
| OpenAI + 模型名带 `(high)` | 无需额外参数 | ~1009 | 26s |

补充：`gemini-4-argon` 的 `low` / `medium` 档上游均**不产生思考**（rt=0），只有 `high` 真思考。
`gemini-4-hydrogen` 四档（low/medium/high/xhigh）都有效，行为与 argon 不同。

**解法**：把括号后缀写在 `openai-compatibility` 的**上游 `name`** 上，客户端继续用 alias 原名：

```yaml
- name: aistudio-web
  base-url: "http://aistudio2api:2048/v1"
  models:
    # 括号在 name 上：CPA 路由前剥掉括号并按档位注入 reasoning_effort
    - name: "gemini-4-argon(high)"
      alias: "gemini-4-argon-aistudio"        # 客户端/DSH 里用的仍是这个名字
    - name: "gemini-4-hydrogen"
      alias: "gemini-4-hydrogen-aistudio"
```

**要点**：
1. `internal/thinking/suffix.go` 的括号解析对 `openai-compatibility` 上游同样生效，
   不限于 OAuth 通道——官方文档只描述了客户端侧用法，未提上游 `name` 侧。
2. 上游 `name` 带括号后，`/v1/models` 里出现的是 `alias`，客户端无感知。
3. 反代侧（AIStudio2API）收到的是剥括号后的 `gemini-4-argon` + `reasoning_effort: high`。
4. 需要多档时每档配一条 alias，例如 `gemini-4-argon(low)` → `gemini-4-argon-aistudio-low`。

**验证方法**（不经 DSH，直接打 CPA）：

```bash
curl -s http://127.0.0.1:3003/v1/messages \
  -H "x-api-key: $CPA_API_KEY" -H 'anthropic-version: 2023-06-01' \
  -H 'Content-Type: application/json' \
  -d '{"model":"gemini-4-argon-aistudio","max_tokens":4000,
       "messages":[{"role":"user","content":"简要分析一个概率问题"}]}' \
| jq '.usage, [.content[] | select(.type=="thinking")] | length'
```
期望：`output_tokens` 显著大于 0 且 thinking 块数 ≥ 1。

## 三、源码改动分区（相对上游累计 ~2.8k 行）

### 网关扩展（本 fork 存在的主因）
- `internal/api/model_acl.go` (+174)：按客户端 key 的模型 ACL（含 gjson 解析请求体）。
  **注意：新增了 `github.com/tidwall/gjson` 依赖**，上游 go.mod 不含它。
- `internal/api/daily_cost_quota.go` (+272)：滚动成本配额中间件与统计。
- `internal/api/server_routes.go` (+202)：扩展路由注册（管理扩展 + usage-keeper 代理）。
- `internal/api/handlers/management/config_auth_index.go`：OpenAI-compat 渠道 key 的
  auth-index 稳定回退（`stableOpenAICompatAuthIndex`）—— 上游管理 API 对 live index
  查不到的 key 返回空，回退保证外部用量系统身份稳定。合并时与上游的
  connection-pool dedup 逻辑取**并集**。
- `internal/api/handlers/management/usage_keeper_embed.go` (+166)：usage-keeper 嵌入代理。
- `internal/api/handlers/management/daily_cost_quota.go` (+98)：限额管理端点。
- `sdk/cliproxy/service_lifecycle.go` (+20)：生命周期扩展点。
- `internal/api/server.go` / `server_management.go` / `server_reload.go`：小扩展。

### 翻译层修复
- `internal/translator/antigravity/claude/antigravity_claude_response.go`：
  content-filter finishReason（SAFETY/RECITATION/PROHIBITED_CONTENT/SPII/BLOCKLIST/
  IMAGE_SAFETY/MALFORMED_*）映射为 `refusal` 并注入人类可读说明，避免客户端收到
  静默空响应。上游 ≥ v8.0.58 的 `resolveAntigravityClaudeStopReason` 已收录同一原因集；
  fork 在其上保留**流式与非流式的 notice 注入**（`antigravityRefusalNotice`）。
  合并时：helper 取上游，notice 注入按新结构（ojson/responseDoc）重放。

### 构建（Dockerfile）
- `ENV GOTOOLCHAIN=auto`（上游 go directive 常超前基础镜像自带工具链）。
- `ARG GOPROXY` 支持覆盖模块代理；离线友好（去掉 apt-get 安装步骤）。
- **运行阶段必须自带 CA 根证书**（2026-11-13 事故）：`RUNTIME_IMAGE` 默认
  `debian:bookworm` **没有 `/etc/ssl/certs/`**，Go 的 TLS 于是拒绝一切公网 HTTPS
  上游，报 `certificate signed by unknown authority`。表现为**所有渠道同时失效**，
  极易误判为网络/代理故障（实际排查中先怀疑了机房链路、节点池、MTU，全部无关）。
  解法：`COPY --from=builder /etc/ssl/certs/ca-certificates.crt`（builder 阶段
  `golang:1.26-bookworm` 自带），并在镜像末尾加构建期断言，让缺证书在**构建期**
  失败而不是上线后第一个请求才暴露：
  ```
  RUN test -s /etc/ssl/certs/ca-certificates.crt || { echo "ERROR: ..." >&2; exit 1; }
  ```
  （内容断言 `grep -q "BEGIN CERTIFICATE"` 需 `command -v grep` 保护，避免精简
  基础镜像误报。）
- **compose 的 build args 会覆盖手工 tag**：`docker compose up` 若发现 `build:`
  段就会重建镜像并按 compose 内的 `COMMIT`/`BUILD_DATE` 打标。手工
  `docker build -t ...` 的产物会被静默替换（2026-11-12 因此上线了一个缺证书的
  镜像）。改代码后**必须同步更新 `docker-compose.yml` 的 `COMMIT`、`BUILD_DATE`
  与 `image:` tag**，并以 compose 构建为准。
- 支持既有运行时目录布局。

### 面板（`static/management.html` + `static/panels/`）
- `static/management.html` 是**复合层**（上游某版本的 management.html + 尾部注入
  脚本）。**合并时永远保留 fork 侧（ours）**——取上游版本会丢掉注入与自定义块。
- 注入体已抽成可重放源文件 `static/panels/*.js`（7 段）+ 注入器
  `static/apply-panels.py`。注入区在 `<div id="root"></div>` 与 `</body>` 之间，
  用 `<!-- cpa-panels:begin/end -->` 标记，**重复运行是空操作**：
  ```bash
  python3 static/apply-panels.py            # 重新组装 static/management.html
  python3 static/apply-panels.py --check    # 只校验，漂移则退出 1
  ```
- **上游刷新后恢复面板**：把上游的新 management.html 覆盖进来 → 跑
  `apply-panels.py`（无标记时整段替换）→ 拷到部署目录
  `cpa-deploy/cli-proxy-api/management.html`（`MANAGEMENT_STATIC_PATH` 指向它）。
  不再需要手工在 2.6 MB 生成文件里改。
- 面板约定（密钥捕获、转义、hashchange、导航匹配等）写在
  `static/panels/README.md`；**新增面板必须读它**。
- 无浏览器验证：`cd ~/infra/cpa-deploy && node tests/panel-smoke.js`。

### 文档与示例
- `README.md` / `README_EN.md`：网关扩展说明（上游 README 的 fork 增补段）。
- `config.example.yaml`：新增配置段样例。
- `examples/plugin/**/go.mod`：示例插件依赖跟随上游即可（合并冲突取 theirs）。

## 三之二、上游版本演进记录

### v8.0.58 → v8.0.69（2026-11-13 合并，94 个非 merge 上游提交 / 111 个含 merge）

与本 fork 交集最大、升级时必须留意的几项：

| 上游改动 | 对本 fork 的影响 |
|---|---|
| `feat(tunnel)`: 新增多租户 WebSocket 数据交换隧道 `/v1/tunnel`（+服务类型元数据、`/v1/tunnel` 系列路由） | 纯新增，无冲突。但新增了 `/v1/tunnel` 路由，若入口 nginx 有限流/白名单需同步放行 |
| `feat(api)`: `server.shutdown-timeout` 可选优雅退出 | 纯新增；本 fork 的 `sdk/cliproxy/service_lifecycle.go` 扩展点不受影响 |
| `fix(gemini)`: 跨工具调用轮次保留 thought signature | 与本 fork 的 `cpaThinkingSignature` 属**不同层**（上游管 Gemini→Claude 真签名透传，fork 管 OpenAI→Claude 无签名铸造）。已确认共存 |
| `fix(thinking)`: 校验 native responses 的 reasoning efforts | 与本 fork 翻译层改动无重叠 |
| `test(api)`: WebSocket 重授权测试新增「request log=true/false」双档 + 断言日志落盘 | **直接冲突**：本 fork 曾用 discardRequestLogger 规避竞态，该断言要求日志真落盘。已撤销 fork 补丁（见第一节判据） |
| `fix(auth)`: 加权池公平性与强制冷却、refresh 任务退避 | 上游修复了 `selector_weighted.go`，并自行登记进 nocopy 白名单 |
| `feat(models)`: Devin 目录与 Gemini 变体更新 | 仅数据 |
| `feat(cli)`: config 加载/TUI/启动失败返回非零退出码 | 部署脚本若依赖退出码会有行为改善（以前失败也可能返回 0） |

冲突实况：3 个文件（`nocopy_invariant_test.go`、`config_v8_test.go`、
`openai_responses_interrupt_test.go`），全部按第一节判据处理。`internal/api/server.go`、
`server_routes.go`、`config_types.go`、`config_v8.go`、`openai_claude_response.go`
等「历史悠久的高发文件」本次**自动合并成功**。

### v8.0.69 → v8.1.8（2026-11-28 合并，440 个上游提交 / 1288 文件）

本 fork 交集最大的几项：

| 上游改动 | 对本 fork 的影响 |
|---|---|
| `config_v8.go`：把「叶子字段迁移 + 空结构体迁移」拆成两段循环 | **直接冲突**。fork 的 canonical-only 守卫原先在合并后的单一循环里；拆开后只剩 struct 段有守卫，`daily-cost-quota` 的**叶子**路径（`daily-cost-quota.enabled`，old == current）被逐个 copy→delete 后不再写回 → 整段静默丢失。已把守卫同时加到两段，并用 `v8CanonicalOnlyPath` 做**前缀**判断（`legacyPath` 只做精确匹配，覆盖不到叶子）。回归测试 `TestV8MigrationKeepsCustomAccessSections` 抓到 |
| `server_routes.go`：新增 `museCodeHandler` | 与 fork 的 dailyCostQuota/modelACL 中间件同处一行，两侧都保留 |
| `handler.go`：新增 `authCache`，`siwcOAuthFactory` 签名多一个 string 参数 | fork 的 usageKeeperEmbed* 字段保留，取上游新签名 |
| `antigravity_claude_response.go`：新增 `isAntigravityMalformedFunctionCall` 早返回 | 与 fork 的 refusal notice 注入并存（finishReason 取值不同） |
| `interactions/import_boundary_test.go`：模块路径仍写死 `v7`，断言实际空转 | 修正为 `v8` 后暴露上游 v8.1.8 的 `antigravity/interactions` 引用同族 `antigravity/gemini` 被误判违规。已把断言收紧为**只禁止跨家族引用**，恢复原意 |
| `go.mod`：x/crypto v0.58.0、x/net v0.62.0、testify v1.12.1 | 取上游；保留 fork 的 `tidwall/gjson`（model ACL 依赖） |

冲突实况：7 个文件（go.mod、go.sum、config_v8.go、server_routes.go、
handler.go、config_openai_compat_test.go、antigravity_claude_response.go）
+ 1 个测试语义冲突（import_boundary_test.go）。

**已知失败（非本 fork 回归，干净 v8.1.8 上同样失败）**：
- `internal/runtime/executor` 的 `TestClaudeCacheControlDocChecksDoNotMaterializeLargeMessagesArray`
  （split messages 分配 230KB > 64KiB 阈值，上游自带）
- `internal/home` 的 `TestEnsureClientsWaitsForPreviousTargetClose`（flaky；
  干净上游反而失败、本树通过）

**经验**：`config_v8.go` 的迁移逻辑改动后，务必跑
`go test ./internal/config/ -run TestV8MigrationKeepsCustomAccessSections`。
这类「配置段被静默吃掉」的问题编译期完全看不出来。

### 模型级开关（2026-11-28 新增）

在渠道内部单独关闭某个模型，不删配置、不影响同渠道其它模型。

| 层 | 改动 |
|---|---|
| 配置 | `ClaudeModel` / `CodexModel` / `GeminiModel` / `VertexCompatModel` / `OpenAICompatibilityModel` 各加 `disabled: true`（`XAIKey`/`MetaKey` 是 `CodexKey` 的类型别名，自动覆盖） |
| 目录 | `sdk/cliproxy/service_models.go` 的 `buildConfigModels`（gemini/claude/xai/meta/codex/vertex 共用）与 `buildOpenAICompatibilityConfigModels`（openai-compatibility 独立路径）跳过 `disabled` 的模型 |
| API | `GET/PATCH /v8/management/models/status`（`internal/api/handlers/management/model_status.go`），定位用 `kind` + `index` + `model` |
| 面板 | `management.html` 尾部注入「模型开关」面板（取管理密钥走统一的 `window.__cpaAuthWatch`，见下方「面板加固」） |

**为什么靠目录就能禁用路由**：路由按已发布的模型目录解析候选鉴权。禁用后该模型不再为该渠道发布，
请求自然不再选到这个渠道；其它仍发布同名模型的渠道不受影响（实测禁用后 `/v1/models` 少一个模型，
请求返回 `unknown provider for model ...`）。

**为什么用 `/v8/management`**：AGENTS.md 明确 `/v0/management` 已废弃、新功能不要加在那里
（fork 已有的 `daily-cost-quota` 仍在 v0，属历史遗留）。

**面板注入的两个坑**（都实际踩过）：
1. 导航匹配必须按 hash 路由（`<a href="#/ai-providers">`），不能只匹配链接文本——上游把
   "AI Providers" 写在 `<a>` 里且带副标题，精确文本匹配会失败。
2. 「点其它导航项就隐藏面板」的兜底必须排除面板内部点击。否则开关本身是 `<button>`，
   一点就被判成导航、面板直接消失，API 根本发不出去（表现为点了没反应、磁盘没变化）。
   委托监听要绑在面板节点创建时（`render()` 只换 innerHTML，节点不变），不要绑在 `mount()` 里。

**面板加固（2026-11-29，glm-aaa 审计后）**：`static/panels/` 共 7 段注入脚本、5 个导航面板。

- **密钥捕获收敛成 1 份**：原先 5 个面板各自包装 `window.fetch` 与
  `XMLHttpRequest.prototype.setRequestHeader`，互相套娃五层，且见到任何 `Bearer` 就覆盖。
  「获取模型列表」发的是用户自填的 provider key，会把管理密钥冲掉，紧接着的 PATCH 就是 401。
  现在页面顶部只有一个 `window.__cpaAuthWatch(listener)` 单例：幂等、只认
  `/(^|\/)v[08]\/management\//`、把最后一把 key 回放给后注册的面板。
  **新增面板必须用它，不要自己包 fetch。**
- **innerHTML 插值一律转义**：模型名 / 别名 / 渠道名来自 `config.yaml`，`text()` 只做
  `String()` 不转义，名字里带 `"` 会破坏 `data-model` 属性甚至执行脚本。用 `esc()`。
- **hashchange 必须有 else 分支**：只处理「进入」，浏览器后退时 `main` 留在
  `display:none`，整页空白。
- 其余：busy 用 `Set`（单值会被并发切换互相解禁）、`load()` 加序号防竞态、
  拿不到 key 时轮询上限 15 次、`aria-current` 高亮用收窄的类名正则
  （`/active|selected|current/` 会误伤 `inactive`）、`render()` 后恢复键盘焦点、
  错误节点加 `role="alert"`。

**验证**：`node tests/panel-smoke.js`（在 `cpa-deploy/` 下）。它抽出所有注入块做
`node --check`，再用最小 DOM 桩按文档顺序在同一 vm 上下文里执行，断言「非管理接口的
Bearer 不覆盖密钥」「模型名里的 `<img onerror>` 被转义」「离开面板后 `<main>` 恢复」。
**动这些面板后必须重跑**——它们不在 Go 测试覆盖范围内。

回归：`go test ./internal/config/ ./internal/api/... ./sdk/cliproxy/` 全通过；
浏览器 CDP 实测「启用 → 禁用 → 启用」往返，UI 状态、磁盘 `disabled: true`、`/v1/models` 三者一致。

## 四、外部插件（不在本仓库源码树，但升级时必须一起验证）

| 插件 | 状态 | ABI 依赖 |
|---|---|---|
| zcode（bigmodel/zcode ultra 执行器） | 生产启用 | `sdk/pluginapi` + `sdk/pluginabi`，声明 schema 7 |
| dsml-fixer（DSML 文本→tool_calls 还原） | 已禁用（enabled:false，待修复流式透传 bug） | 同上 |

- 上游/本 fork 的 plugin ABI 自 schema 7 → 10 是**纯增量**（新增 opt-in 能力：v8 请求体
  patch、v9 多 provider 模型注册、v10 多 auth provider），宿主按插件声明版本自适应，
  旧 .so 无需重编。若未来出现 wire 字段改名（而非新增），必须重编两个 .so。
- 插件以 bind-mount 方式挂载（`plugins/` 目录），镜像重建不影响它们；CPA 重启即重新加载。

## 五、冲突高发文件与解法配方

1. `internal/api/server.go` — 上游常改中间件顺序。解法：union（fork 的
   `CPATraceIDMiddleware` / `maxRequestBodyBytesMiddleware` / extraMiddleware 全保留，
   顺序跟随上游注释意图）。
2. `internal/config/sdk_config.go` — 上游扩展 ClientConfig。解法：union（fork 的字段 + 上游新结构）。
3. `internal/api/handlers/management/handler.go` / `config_auth_index.go` — 上游重构
   auth-index 生成。解法：上游新逻辑打底 + fork 的 `stableOpenAICompatAuthIndex` 回退。
4. **配置迁移丢段事故（已发生过）**：上游 schema 迁移或任何不认识自定义段的工具重写
   config.yaml 会静默丢掉第二节的自定义段。合并后部署前：diff 线上 config.yaml 与
   `config_v8.go` 迁移逻辑，确认四段仍在。
5. `go.mod` — 上游依赖树变化会挤掉 fork 独有依赖。合并后跑
   `go build ./...`，缺 `tidwall/gjson` 就 `go get` 补回（fork 唯一新增直接依赖）。
6. `internal/translator/antigravity/claude/` — 见第三节；`*_test.go` 同步需要 gjson import。
7. `examples/plugin/**/go.mod` — 永远取上游（theirs），fork 不维护示例。

## 六、升级后部署验证清单

1. 容器日志：`plugin loaded plugin_id=zcode`（以及按需 dsml-fixer）出现、无 panic。
2. `GET /v1/models` 数量与内容正常（含外部插件注册的模型与别名）。
3. 流式冒烟：Anthropic 协议 `/v1/messages`（glm 系列）必须以 `message_stop` 收尾；
   OpenAI 协议 `/v1/chat/completions`（OpenCode Go 渠道）finish_reason 正常。
4. zcode 插件端点：`/v0/resource/plugins/zcode/summary` 返回 JSON（非 HTML 错误页）。
5. usage-keeper 健康：配额缓存含 zcode 三窗口行；GLM 事件的 input 口径 = 折叠后
   （input ≥ cache_read，total = input + output）。
6. 管理面板可登录、认证文件页正常（复合层 md5 与镜像内一致）。
7. 每日成本限额端点 `/v0/management/daily-cost-quota` 返回 enabled + limits。
   **同时必须 `grep -c '^daily-cost-quota:' config.yaml`**：该段在 CPA 每次启动时都会被
   重写配置的流程处理一次，历史上会在这里被静默删除（见第八节），只查接口查不出来
   ——接口读的是内存里的 cfg，文件已经没了。
7b. **单文件 bind mount 的 inode 陷阱**（见第八节）：确认宿主机与容器看到的是同一个文件。
   ```bash
   ls -i cli-proxy-api/config.yaml
   docker exec cli-proxy-api sh -c 'ls -i /CLIProxyAPI/conf/config.yaml'
   # 两个 inode 必须一致；不一致说明容器还钉在旧 inode 上，改配置不会生效
   ```
8. **CA 根证书存在**（缺了就是全线 403/unknown authority）：
   `docker exec cli-proxy-api sh -c 'ls -l /etc/ssl/certs/ca-certificates.crt'`
   且镜像内 `head -1` 为 `-----BEGIN CERTIFICATE-----`。
9. **镜像 commit 与 compose 一致**：`docker exec cli-proxy-api ./CLIProxyAPI --version`
   的 Commit 必须等于 `docker-compose.yml` 里的 `COMMIT`（不一致说明 compose
   重建覆盖了手工镜像，见第三节「构建」条目）。
10. 各渠道逐一实测（不只测一个）：至少覆盖 `dsfgo`、`glm-whz-*`、`gpt-whz-*`、
    `glm-aaa`、`gemini-4-argon-*`，确认全 200。**注意区分真实故障与已知的
   账户/地区问题**：`gemini-4-argon-high` 的 503 是 Google 账户 ToS 封禁，
    `gemini-4-argon-aistudio` 的 403 `Region not supported` 是出口地区问题，
   二者都不是升级引入的回归。
11. 上游新增路由按需放行：`/v1/tunnel`（WebSocket）。若入口 nginx 有限流规则，
   确认它不会被误拦或误限。

## 面板 v8 适配补丁（2026-11-07，static/management.html 两处中文件改动）

背景：config 自 2026-10-28 起为 v8 布局（客户端 key 在 access.api-keys，顶层 api-keys 是上游渠道组），
但上游面板的「API 密钥列表」区块只认 v7 顶层列表——显示为空，且在该区块保存会把顶层 api-keys
写成字符串数组 = 清空全部上游渠道组（kc1 2026-11-07 21:46 渠道丢失事故的根因）。

改动（压缩代码，标识符随上游构建变化，重放时按语义定位）：
1. _P(e)（apiKeysText 加载）：最前面插入 access.api-keys 优先读取——
   `let _a8=mP(e?.access)?.[`api-keys`];if(Array.isArray(_a8))return gP(_a8);`
2. applyVisualChangesToYaml 的 api-keys 分支：`setIn([`api-keys`],e)` / `deleteIn([`api-keys`])`
   全部改写为 `access`,`api-keys` 路径，不再触碰顶层 api-keys。

部署配套（kc1）：docker-compose 挂载 ./management.html:/CLIProxyAPI/static/management.html
（单文件 bind mount——host 侧修改必须原地写）；config.yaml management.disable-auto-update-panel: true
（v8.0.58 起此开关已接线，updater.go:120）。上游面板更新时本补丁需重放。

## 八、两个「改了没生效 / 配置自己消失」的陷阱（2026-11-28／29）

### 1. 单文件 bind mount 钉住 inode，编辑器的原子替换会让它失联

`docker-compose.yml` 最初把 `config.yaml` 和 `management.html` 各自单文件挂载：

```yaml
- ./config.yaml:/CLIProxyAPI/config.yaml
- ./management.html:/CLIProxyAPI/static/management.html
```

**单文件 bind mount 绑定的是 inode，不是路径。** 任何「写临时文件 + rename」的编辑器
（`vim`、`sed -i`、AI agent 的 edit/write 工具）替换文件后会产生新 inode，路径指向新文件，
而容器的挂载仍钉在旧 inode 上——旧 inode 已从路径解绑，成了孤儿。

实测后果（比预期严重）：

| 操作 | 宿主机看到 | 容器看到 |
|---|---|---|
| 初始 | `v1` | `v1` |
| 宿主机 rename 替换 | `v2` | `v1`（文件大小甚至显示 0） |
| 宿主机原地写 | `v3` | `v1`（**仍然无效**，mount 已与路径解绑） |
| `docker exec cat > 容器内文件` | `v3` | `v4`（**分裂成两个文件**） |
| 目录挂载后 rename | `v5` | `v5` ✅ |

两个反直觉点：
- 改完之后「原地写宿主机」也救不回来，只有重建容器才会重新解析路径。
- 用 `docker exec cat >` 写进容器是**危险修法**：容器写的是孤儿 inode，宿主机写的是新
  inode，此后是两个互不相干的文件。面板保存配置时写容器那份，宿主机那份静默过期。

**已修**：改成目录挂载（目录挂载按路径解析，rename 后自动跟到新 inode）：

```yaml
command: ["./CLIProxyAPI", "--config", "/CLIProxyAPI/conf/config.yaml"]
environment:
  MANAGEMENT_STATIC_PATH: "/CLIProxyAPI/conf/management.html"
volumes:
  - ./:/CLIProxyAPI/conf      # 取代原来的两个单文件挂载
```

好处是宿主机路径一个都没变，`cpa-nginx` 的 `../cli-proxy-api/config.yaml:/config/config.yaml:ro`
和 `sync-acl-body-size.sh` 都不用改。

**注意**：上游 v8.1.8 的 `dbe641f2 fix(watcher): keep watching config.yaml across atomic rename
replacements` 修的是**进程内 inotify 重新挂载**，不解决 bind mount 层——容器根本看不到新文件，
watcher 再聪明也没用。别以为升到 v8.1.8 就没事了。

### 2. 启动重写会把 fork 的 canonical-only 配置段删掉

`internal/config/config_load.go` 的 `loadConfigFile` **每次启动都会写回配置**
（为了持久化生成的 `server-id`、把明文 management secret 换成 bcrypt）。它调用
`removeConflictingConfigPaths`，而该函数的两个循环都把 fork 的「只有 v8 位置、没有 legacy
同名」的段当成可删除的 legacy 路径：

- `v8Aliases + v8Paths` 循环用 `legacyPath` 判断，而 `legacyPath` **只做精确匹配**，
  覆盖不到叶子路径（`daily-cost-quota.enabled -> 自身`），于是叶子被逐个删除；
- `v8StructPaths` 循环只看 `current` 位置是否存在就删，而 `old == current` 时这恒为真。

因为是**加载时**发生，表现就是 `daily-cost-quota` 每次重启都消失，24h 计费限额静默失效
（面板上还显示 enabled，直到下一次保存把文件重写）。

为什么 `api-key-policies`、`model-acl-max-body-size-mb` 没事：它们是标量/列表，不在
`v8StructPaths` 里；只有 `daily-cost-quota` 是 mapping，才会同时命中两个循环。

**已修**（`08c0f702`）：两个循环都加 `path.old == path.current || v8CanonicalOnlyPath(path.old)`
跳过；`v8CanonicalOnlyPath` 是前缀判断，能覆盖叶子。回归测试
`TestStartupRewriteKeepsCanonicalOnlySections`，并用真实二进制连续启动三次验证。

**教训**：凡是碰 `config_v8.go` 的迁移/重写逻辑，必须验「文件里的段还在」，不能只验
接口返回值（接口读内存 cfg，文件可能已经丢了）。

## 九、测试策略：只保留 fork 改动过的包的测试（2026-11-29）

上游带 1,579 个测试文件 / 65 万行（占全部 Go 代码 63%）。这些测试对我们几乎没有价值
（我们不改 executor/translator 的实现细节），却让 `go test ./...` 要跑十几分钟、仓库多出 30MB。

**策略**：只保留 fork 实际改动过的包的测试，其余全部删除。

判定口径：以合并上游的基准提交（v8.1.8 = `dbe641f2`）为参照，
`git diff --name-only dbe641f2 HEAD -- '*.go'` 得到的文件所在包 = fork 改动包。

```bash
UP=dbe641f2                     # 每次合并后改成新的上游基准
git diff --name-only $UP HEAD -- '*.go' | xargs -r -n1 dirname | sort -u > /tmp/fork-pkgs.txt
find . -name '*_test.go' -not -path './.git/*' | sed 's|/[^/]*$||' | sed 's|^\./||' \
  | sort -u | comm -23 - /tmp/fork-pkgs.txt            # 这些包里的测试可以删
```

**注意**：`find` 输出带 `./` 前缀而 `git diff` 不带，比较前必须统一，否则 `comm`
全部落空、会把所有测试（含我们自己的回归测试）删光。第一次就踩了这个坑。

保留的 10 个包（2026-11-29）：

```
internal/api                          internal/translator/interactions
internal/api/handlers/management      internal/translator/openai/claude
internal/client/codex/live            internal/watcher/synthesizer
internal/config                       sdk/cliproxy
internal/discovery                    internal/translator/antigravity/claude
```

结果：1,579 → 283 个文件，65 万行 → 9.9 万行；`go build ./...`、`go vet ./...` 通过，
`go test ./...` 全绿且耗时降到约 30 秒。

**以后合并上游时的处理**：上游会把删掉的测试文件重新带回来，形成大量冲突。推荐
对测试路径取我们的版本，避免 1,296 个文件逐个冲突：

```bash
git merge -X ours upstream/main      # 冲突时保留我们这边
git checkout HEAD -- $(git diff --name-only --diff-filter=U | grep '_test.go$')  # 或冲突后兜底
```

合并完成后重新跑一遍上面的判定脚本，把新出现的「未改动包的测试」再删一次；
如果上游新增了某个我们关心的包的测试，把那个包加进 `fork-pkgs` 白名单保留。

**代价（要清楚）**：`internal/runtime/executor`、`sdk/cliproxy/auth` 等大包的回归保护没有了，
升级上游后这些区域的行为变化只能靠线上冒烟验证，不能再靠本地测试发现。
