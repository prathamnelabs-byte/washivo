#!/usr/bin/env bash
# Runs ON the VPS. Points every Washivo hostname at the app running on this server
# (127.0.0.1:4173) instead of the old PC relay on 8794, then restarts and proves it.
set -euo pipefail

SRV=/etc/caddy/Caddyfile
STAMP=$(date +%Y%m%d%H%M%S)

echo "-- backup $SRV.bak-deploy-$STAMP"
sudo cp "$SRV" "$SRV.bak-deploy-$STAMP"

echo "-- rewriting upstreams 8794 -> 4173"
sudo python3 - <<'PY'
p = '/etc/caddy/Caddyfile'
s = open(p).read()
before = s.count('127.0.0.1:8794')
s = s.replace('127.0.0.1:8794', '127.0.0.1:4173')
open(p, 'w').write(s)
print('   replaced', before, 'relay upstream(s)')
PY

echo "-- validating"
sudo caddy validate --config "$SRV" >/dev/null
sudo systemctl reload caddy
echo "   caddy reloaded"

echo "-- app service"
sudo systemctl enable washivo >/dev/null 2>&1 || true
sudo systemctl restart washivo
sleep 3
systemctl is-active --quiet washivo && echo "   washivo: active" || { echo "   washivo FAILED"; sudo journalctl -u washivo -n 25 --no-pager; exit 1; }

echo "-- local probe"
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 http://127.0.0.1:4173/api/health || true)
echo "   /api/health on :4173 -> $code"
[ "$code" = "200" ] || { echo "   app not answering"; exit 1; }

echo "-- brand domain block (added only when it resolves to this box)"
IP=$(curl -s --max-time 5 https://api.ipify.org || echo "")
for HOST in washivo.in www.washivo.in; do
  if [ -n "$IP" ] && getent hosts "$HOST" >/dev/null 2>&1; then
    if ! grep -q "^$HOST" "$SRV" && ! grep -q "$HOST" "$SRV"; then
      echo "   adding block for $HOST"
      sudo tee -a "$SRV" >/dev/null <<CADDY

$HOST {
    encode gzip zstd
    reverse_proxy 127.0.0.1:4173 {
        flush_interval -1
    }
}
CADDY
    fi
  fi
done

sudo caddy validate --config "$SRV" >/dev/null && sudo systemctl reload caddy
echo "-- done"
