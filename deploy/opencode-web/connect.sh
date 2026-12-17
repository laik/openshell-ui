#!/bin/sh
# Run from the workstation. Both sockets are loopback-only.
set -eu
host=${KUBE_HOST:-root@192.168.5.190}
port=${LOCAL_PORT:-4096}
remote=${REMOTE_PORT:-24096}
case "$port$remote" in *[!0-9]*) exit 2;; esac
echo "Open http://127.0.0.1:$port/ once kubectl reports Forwarding."
exec ssh -T -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 \
  -L "127.0.0.1:$port:127.0.0.1:$remote" "$host" \
  "exec kubectl -n default port-forward --address=127.0.0.1 pod/opencode-web $remote:4096"
