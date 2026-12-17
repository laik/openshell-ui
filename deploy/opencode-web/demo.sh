#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
host=${KUBE_HOST:-root@192.168.5.190}
ns=t-00000-os-gw
gateway=ocb-31161
dir="${XDG_CONFIG_HOME:-$HOME/.config}/openshell/gateways/$gateway"
os() { SSL_CERT_FILE="$dir/issuer.crt" openshell --gateway "$gateway" --workspace default "$@"; }
# Keep the Vault admin token on the management server. KV input travels over stdin.
cluster_vault() {
  ssh -T "$host" "bash -c 'set -eo pipefail
    source <(grep \"^export VAULT_TOKEN=\" /root/ocb-t00000-new/vault-config-ns.sh)
    { echo \"\$VAULT_TOKEN\"; cat; } | kubectl -n $ns exec -i deploy/ocbvault -- sh -c \"read -r VAULT_TOKEN; export VAULT_TOKEN VAULT_ADDR=https://127.0.0.1:8200 VAULT_CACERT=/tmp/vdevtls/vault-ca.pem; exec vault $*\"'"
}
case ${1:-} in
  login)
    mkdir -p "$dir/mtls"
    ssh -T "$host" 'kubectl -n t-00000-os-gw get configmap console-gateway-ca -o json' |
      jq -er '.data["ca.crt"]' > "$dir/mtls/ca.crt"
    ssh -T "$host" 'kubectl -n t-00000-os-gw get configmap oidc-issuer-ca -o json' |
      jq -er '.data["ca.crt"]' > "$dir/issuer.crt"
    export SSL_CERT_FILE="$dir/issuer.crt"
    if [[ ! -f "$dir/metadata.json" ]]; then
      openshell gateway add https://openshell-vm.home.rapa:31161 --name "$gateway" \
        --oidc-issuer https://openshell-vm.home.rapa:31443/realms/aisanbox \
        --oidc-client-id openshell-ocb-cli --oidc-audience openshell-cli
    else
      openshell gateway login "$gateway"
    fi
    ;;
  vault)
    payload=$(python3 - <<'PY'
import json, pathlib
options = json.loads((pathlib.Path.home()/".config/opencode/opencode.json").read_text())["provider"]["local"]["options"]
conf = json.loads(json.load(open("sandbox.json"))["env"]["OPENCODE_CONFIG_CONTENT"])
if options["baseURL"] != conf["provider"]["strata"]["options"]["baseURL"] or not options["apiKey"]:
    raise SystemExit("Check local provider URL and API key")
print(json.dumps(dict(api_key=options["apiKey"], base_url=options["baseURL"], model=conf["model"].split("/",1)[1])))
PY
    )
    printf '%s\n' "$payload" | cluster_vault kv put -cas=0 -mount=secret default/opencode/llm -
    ;;
  vault-status)
    cluster_vault kv metadata get -mount=secret default/opencode/llm </dev/null
    ;;
  provider)
    os profile import -f profile.yaml
    os provider create --name opencode-llm --type strata-opencode \
      --credential 'OPENAI_API_KEY=hcv:secret/data/default/opencode/llm#api_key'
    ;;
  sandbox)
    tmp=$(mktemp -d)
    trap 'rm -f "$tmp/policy.yaml"; rmdir "$tmp"' EXIT
    jq -er .policy sandbox.json > "$tmp/policy.yaml"
    config=$(jq -er .env.OPENCODE_CONFIG_CONTENT sandbox.json)
    os sandbox create --name opencode-web --from openshell-local/opencode-demo:v1 \
      --provider opencode-llm --policy "$tmp/policy.yaml" --env HOME=/sandbox/home \
      --env OPENCODE_DISABLE_MODELS_FETCH=true --env OPENCODE_DISABLE_AUTOUPDATE=true \
      --env "OPENCODE_CONFIG_CONTENT=$config" --restart-policy on-failure --detach \
      -- /usr/local/bin/opencode web --pure --hostname 127.0.0.1 --port 4096
    ;;
  guard)
    digest=$(ssh -T "$host" "bash -eo pipefail -c 'kubectl -n $ns get secret openshell-web-guard -o jsonpath={.data.token} | base64 -d | grep -Ex \"[0-9a-f]{64}\" | tr -d \"\\n\" | sha256sum'" | awk '{print $1}')
    [[ $digest =~ ^[0-9a-f]{64}$ ]]
    tmp=$(mktemp -d)
    trap 'rm -f "$tmp/web-guard"; rmdir "$tmp"' EXIT
    CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags '-s -w' -o "$tmp/web-guard" guard/main.go
    os sandbox upload opencode-web "$tmp/web-guard" /sandbox/ --no-git-ignore
    os sandbox exec opencode-web --no-tty -- sh -c "chmod 700 /sandbox/web-guard && { nohup /sandbox/web-guard $digest </dev/null >/tmp/web-guard.log 2>&1 & sleep 1; test \"\$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:4097/)\" = 401; }"
    ;;
  expose)
    os service expose opencode-web 4097 --authorization-mode bearer-passthrough
    ;;
  status) os service list opencode-web -o json ;;
  unexpose) os service delete opencode-web ;;
  *) echo "Usage: $0 login|vault|vault-status|provider|sandbox|guard|expose|status|unexpose" >&2; exit 2 ;;
esac
