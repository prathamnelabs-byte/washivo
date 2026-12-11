#!/usr/bin/env bash
# Deploy the local Washivo tree to the VPS and restart the service.
#   bash deploy.sh            (uses ~/.ssh/pa_server_key)
#   KEY=~/.ssh/other bash deploy.sh
set -euo pipefail

HOST=${HOST:-92.60.36.177}
USER=${USER_SSH:-ubuntu}
KEY=${KEY:-$HOME/.ssh/pa_server_key}
LOCAL="$(cd "$(dirname "$0")" && pwd)"
SSH="ssh -i $KEY -o StrictHostKeyChecking=no -o ConnectTimeout=15"

echo "== probing $USER@$HOST"
$SSH "$USER@$HOST" 'systemctl is-active washivo; systemctl show -p WorkingDirectory --value washivo; systemctl show -p ExecStart --value washivo | head -c 200; echo' | tee /tmp/wv-probe.txt

REMOTE_DIR=$($SSH "$USER@$HOST" 'systemctl show -p WorkingDirectory --value washivo')
[ -n "$REMOTE_DIR" ] || { echo "no WorkingDirectory for washivo.service"; exit 1; }
echo "== remote dir: $REMOTE_DIR"

echo "== syncing code"
rsync -az --delete \
  -e "ssh -i $KEY -o StrictHostKeyChecking=no" \
  --exclude 'data/' --exclude 'logs/' --exclude 'screenshots/' --exclude 'node_modules/' --exclude '*.bak*' \
  "$LOCAL/server/" "$USER@$HOST:$REMOTE_DIR/server/"
rsync -az --delete \
  -e "ssh -i $KEY -o StrictHostKeyChecking=no" \
  --exclude '*.bak*' \
  "$LOCAL/public/" "$USER@$HOST:$REMOTE_DIR/public/"

echo "== restart"
$SSH "$USER@$HOST" "sudo systemctl restart washivo && sleep 2 && systemctl is-active washivo"

echo "== verify"
curl -s -m 15 https://washivo.92.60.36.177.sslip.io/api/health; echo
echo "== OTP behaviour live"
curl -s -m 15 -X POST https://washivo.92.60.36.177.sslip.io/api/auth/send-otp \
  -H 'content-type: application/json' -d '{"phone":"9000000123"}'; echo
