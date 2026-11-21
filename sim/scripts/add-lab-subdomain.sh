#!/bin/zsh
# Adds lab.quantumforge.app -> same Mac mini server (the server shows the Signal Lab on that host).
# Run with: sudo ./scripts/add-lab-subdomain.sh
set -e
[[ $EUID -ne 0 ]] && { echo "Run with sudo"; exit 1; }
USER_NAME="${SUDO_USER:-chandra}"
TID="c7881b73-f351-4601-94bf-98af942c775a"

# DNS record (uses the user's Cloudflare login cert)
sudo -u "$USER_NAME" /opt/homebrew/bin/cloudflared tunnel route dns qf-arena lab.quantumforge.app || true

cat > /etc/cloudflared/config.yml <<EOF
tunnel: $TID
credentials-file: /etc/cloudflared/$TID.json
ingress:
  - hostname: arena.quantumforge.app
    service: http://localhost:8787
  - hostname: lab.quantumforge.app
    service: http://localhost:8787
  - service: http_status:404
EOF
/opt/homebrew/bin/cloudflared tunnel --config /etc/cloudflared/config.yml ingress validate
launchctl kickstart -k system/com.cloudflare.cloudflared
sleep 5
tail -3 /Library/Logs/com.cloudflare.cloudflared.err.log
echo "Done: https://lab.quantumforge.app"
