#!/usr/bin/env bash
set -e

NODE_BIN="$(source $HOME/.nvm/nvm.sh >/dev/null 2>&1; which node)"
echo "node: $NODE_BIN"

sudo rm -rf /opt/washivo
sudo mkdir -p /opt/washivo /var/log/washivo
sudo tar -xzf /tmp/washivo-deploy.tgz -C /opt/washivo
sudo mkdir -p /opt/washivo/server/data
sudo chown -R ubuntu:ubuntu /opt/washivo /var/log/washivo

sudo tee /etc/systemd/system/washivo.service >/dev/null <<EOF
[Unit]
Description=Washivo car-wash booking platform
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=ubuntu
WorkingDirectory=/opt/washivo
Environment=NODE_ENV=production
Environment=PORT=8794
Environment=HOST=127.0.0.1
ExecStart=${NODE_BIN} server/index.js
Restart=always
RestartSec=2
StartLimitIntervalSec=0
StandardOutput=append:/var/log/washivo/app.log
StandardError=append:/var/log/washivo/error.log

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable washivo.service >/dev/null
sudo systemctl restart washivo.service
sleep 3
systemctl is-active washivo.service
systemctl is-enabled washivo.service
curl -s -o /dev/null -w 'local app: %{http_code}\n' --max-time 8 http://127.0.0.1:8794/api/health
curl -s -o /dev/null -w 'via caddy: %{http_code}\n' --max-time 15 https://washivo.92.60.36.177.sslip.io/
