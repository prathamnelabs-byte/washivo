#!/usr/bin/env bash
# Deploy Washivo from this PC to the VPS, then make the VPS serve it itself
# (so the public link no longer depends on this machine or on any tunnel).
#   bash server/deploy-vps.sh
set -euo pipefail

VPS="ubuntu@92.60.36.177"
KEY="$HOME/.ssh/pa_server_key"
TMP=$(mktemp -d)

echo "== 1/6 package"
tar --exclude='./node_modules' --exclude='./server/data' --exclude='./logs' \
    --exclude='./backups' --exclude='./screenshots' --exclude='./.git' \
    -czf "$TMP/washivo.tgz" -C "$(pwd)" .
ls -lh "$TMP/washivo.tgz" | awk '{print "   bundle:", $5}'

echo "== 2/6 upload"
scp -i "$KEY" -o StrictHostKeyChecking=accept-new "$TMP/washivo.tgz" "$VPS:/tmp/washivo.tgz"
scp -i "$KEY" "$(dirname "$0")/vps-fix.sh" "$VPS:/tmp/vps-fix.sh"

echo "== 3/6 unpack without touching the live database"
ssh -i "$KEY" "$VPS" 'bash -s' <<'REMOTE'
set -e
sudo mkdir -p /home/ubuntu/washivo /home/ubuntu/washivo/server/data /home/ubuntu/washivo/logs
sudo chown -R ubuntu:ubuntu /home/ubuntu/washivo
rm -rf /tmp/washivo-new && mkdir -p /tmp/washivo-new
tar -xzf /tmp/washivo.tgz -C /tmp/washivo-new
rm -rf /tmp/washivo-new/server/data
rsync -a --delete --exclude 'server/data' --exclude 'logs' --exclude 'backups' \
      /tmp/washivo-new/ /home/ubuntu/washivo/
mkdir -p /home/ubuntu/washivo/server/data /home/ubuntu/washivo/logs
echo "   files in place"
REMOTE

echo "== 4/6 dependencies"
ssh -i "$KEY" "$VPS" 'cd /home/ubuntu/washivo && (npm install --omit=dev --no-audit --no-fund >/dev/null 2>&1 && echo "   npm ok") || echo "   npm skipped"'

echo "== 5/6 point caddy at this server, restart the service"
ssh -i "$KEY" "$VPS" 'bash /tmp/vps-fix.sh'

echo "== 6/6 verify by hash and health"
LOCAL=$(sha256sum public/app/customer/app.js | cut -d' ' -f1)
REMOTE=$(ssh -i "$KEY" "$VPS" 'sha256sum /home/ubuntu/washivo/public/app/customer/app.js | cut -d" " -f1')
echo "   local  $LOCAL"
echo "   remote $REMOTE"
if [ "$LOCAL" != "$REMOTE" ]; then echo "   MISMATCH — deploy did not land"; exit 1; fi
echo "   identical — deploy is real"

for U in https://washivo.92.60.36.177.sslip.io/api/health; do
  echo "   $U -> $(curl -s --max-time 12 "$U" | head -c 120)"
done
rm -rf "$TMP"
