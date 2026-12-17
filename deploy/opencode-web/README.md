# OpenCode Web、Vault 和 OpenShell Service

在 [控制台](https://openshell-vm.home.rapa:31879/) 切换到 `default`，打开 `opencode-web` 的 Services 链接，或直接访问 [OpenCode Web](https://192.168.5.221:31880/)。浏览器需信任集群 CA，并能解析 `openshell-vm.home.rapa` 到 `192.168.5.221`。该入口仅接受 aisanbox 中映射为 `openshell-admin` 的账号。所有登录者共享同一个工作目录、会话和终端。

## 查看已有实例

在项目根目录执行。需要 Bash、jq、Python 3、OpenShell CLI、SSH 到管理机，编译 guard 另需 Go。以下环境变量把样例 CLI 登录信息放在独立目录，避免切换其他项目的默认网关。后续终端也要设置相同的变量。

```bash
export XDG_CONFIG_HOME="$HOME/.config/openshell-ocb"
demo=./deploy/opencode-web/demo.sh
"$demo" login
"$demo" status
"$demo" vault-status
```

`login` 从管理机读取网关与 Keycloak 的公开 CA，注册 `ocb-31161` 并在浏览器登录。Keycloak 客户端 `openshell-ocb-cli` 使用 PKCE S256、回调 `http://127.0.0.1:*`，受众为 `openshell-cli`，沿用控制台的角色映射。原有 `openshell-cli` 客户端没有这组映射。

## 从零创建样例

以下命令针对本集群已有的 OCB、Vault 和控制台部署，节点需预载 `openshell-local/opencode-demo:v1`。当前已创建，无需重跑。先执行上一节的登录步骤。

```bash
"$demo" vault
"$demo" provider
"$demo" sandbox
# 等待 opencode-web 就绪
"$demo" guard
"$demo" expose
"$demo" status
```

- `vault` 读取 Mac 上 `~/.config/opencode/opencode.json` 中的 `provider.local.options`，校验 API 地址，并把 `api_key`、`base_url`、`model` 通过 SSH 标准输入传给管理机上的 Vault CLI。管理机默认是 `root@192.168.5.190`，使用已有的 `/root/ocb-t00000-new/vault-config-ns.sh` 和 `ocbvault`。请勿启用 shell 命令跟踪。CAS 为 0 时拒绝覆盖已有记录。
- `provider` 导入 profile 并创建凭据引用。OpenCode 配置仅包含占位符。地址和模型同时写在应用配置中，变更地址需要同步更新 profile、网络策略和配置。
- `sandbox` 从 [sandbox.json](sandbox.json) 读取策略和模型配置。文件系统的 `/dev/pts` 权限用于网页终端。运行中的 Landlock 进程需要重启才能使用新权限。
- `guard` 编译 Linux amd64 二进制并通过 `openshell sandbox upload` 上传至持久工作区，仅传入 K8s Secret 的 SHA-256 摘要。已有实例正常运行时不要覆盖二进制。沙箱重启后，登录访问首页会自动拉起 guard。

## 对应的原生命令

若在已登录 Vault 的终端执行，可直接使用以下命令。标准输入需为含上述三个字段的 JSON，避免在命令行参数中写入 token。

```bash
vault kv put -cas=0 -mount=secret default/opencode/llm - < "$PRIVATE_JSON_FILE"
```

使用上面的 CLI 登录目录。以下命令与脚本等价，二者择一执行。

```bash
export OPENSHELL_GATEWAY=ocb-31161
export SSL_CERT_FILE="$XDG_CONFIG_HOME/openshell/gateways/$OPENSHELL_GATEWAY/issuer.crt"
d=deploy/opencode-web
openshell --workspace default profile import -f "$d/profile.yaml"
openshell --workspace default provider create --name opencode-llm --type strata-opencode \
  --credential 'OPENAI_API_KEY=hcv:secret/data/default/opencode/llm#api_key'

policy=$(mktemp)
jq -er .policy "$d/sandbox.json" > "$policy"
openshell --workspace default sandbox create --name opencode-web \
  --from openshell-local/opencode-demo:v1 --provider opencode-llm --policy "$policy" \
  --env HOME=/sandbox/home --env OPENCODE_DISABLE_MODELS_FETCH=true \
  --env OPENCODE_DISABLE_AUTOUPDATE=true \
  --env "OPENCODE_CONFIG_CONTENT=$(jq -er .env.OPENCODE_CONFIG_CONTENT "$d/sandbox.json")" \
  --restart-policy on-failure --detach -- \
  /usr/local/bin/opencode web --pure --hostname 127.0.0.1 --port 4096
rm -f "$policy"

# Ready 后安装 guard
"$d/demo.sh" guard
openshell --workspace default service expose opencode-web 4097 --authorization-mode bearer-passthrough
openshell --workspace default service list opencode-web -o json
```

取消发布会使 Web 入口不可用，但保留工作区和 Vault 记录。

```bash
openshell --workspace default service delete opencode-web
```

## 集群配置和限制

- Vault KV v2 路径为 `secret/data/default/opencode/llm`。开发模式 Vault 重启会丢失数据、授权角色和策略。推理端点为内网 HTTP，生产环境请使用持久化 Vault 和 HTTPS。
- Vault 策略 `openshell-default-opencode` 只允许 read 这一条记录。Kubernetes 认证的同名角色绑定命名空间 `t-00000-os-gw` 中的服务账号 `t-00000-os-gw-openshell`，audience 为 `https://kubernetes.default.svc.cluster.local`，TTL 为 15m。OCB 的 `vault.auth.roles.default` 指向该角色，在 allowedPrefixes 中保留原条目并增加 mount `secret`、prefix `default/opencode/llm`。
- [控制台部署模板](../keycloak.mjs) 使用 `WEB_ORIGIN=https://192.168.5.221:31880`、`WEB_GATEWAY_URL=https://default--opencode-web.openshell.localhost:8080/`、`WEB_WORKSPACE=default`、`WEB_SANDBOX=opencode-web`。给 Keycloak 的 `openshell-console` 注册精确回调 `https://192.168.5.221:31880/_auth/callback`。TLS 证书需包含该 IP。
- 控制台挂载同命名空间的 Secret `openshell-web-guard`，其 `token` 为 32 字节随机数的 64 位小写十六进制编码，无换行。只在首次部署、Secret 不存在时执行 `openssl rand -hex 32 | tr -d '\n' | kubectl -n t-00000-os-gw create secret generic openshell-web-guard --from-file=token=/dev/stdin`。
- 原生服务 URL 依赖 Host 路由，控制面 OIDC 不会代替应用登录。只发布 4097，直接发布 4096 会绕过鉴权。浏览器登录后由控制台通过网关传递专用 Bearer，guard 校验后移除凭据并转发至 4096。该机制仅用于可信的样例沙箱，控制沙箱的用户也能替换 guard。紧急本地调试可用 [connect.sh](connect.sh)，它在本地回环地址直接访问 4096，无 Keycloak 校验，使用后按 Ctrl+C 关闭。
