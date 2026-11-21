#!/bin/zsh
# Make the cloudflared system service actually run the qf-arena tunnel.
# `cloudflared service install` on macOS registers bare `cloudflared` (no args);
# as root it cannot find ~/.cloudflared/config.yml, so it never starts the tunnel.
# Run with: sudo ./scripts/fix-tunnel-service.sh
set -e
[[ $EUID -ne 0 ]] && { echo "Run with sudo"; exit 1; }
USER_HOME="/Users/${SUDO_USER:-chandra}"
TID="c7881b73-f351-4601-94bf-98af942c775a"
PLIST="/Library/LaunchDaemons/com.cloudflare.cloudflared.plist"

mkdir -p /etc/cloudflared
cp "$USER_HOME/.cloudflared/$TID.json" /etc/cloudflared/
chmod 600 /etc/cloudflared/$TID.json
cat > /etc/cloudflared/config.yml <<EOF
tunnel: $TID
credentials-file: /etc/cloudflared/$TID.json
ingress:
  - hostname: arena.quantumforge.app
    service: http://localhost:8787
  - service: http_status:404
EOF

/usr/libexec/PlistBuddy -c "Delete :ProgramArguments" "$PLIST"
/usr/libexec/PlistBuddy -c "Add :ProgramArguments array" \
  -c "Add :ProgramArguments:0 string /opt/homebrew/bin/cloudflared" \
  -c "Add :ProgramArguments:1 string tunnel" \
  -c "Add :ProgramArguments:2 string --config" \
  -c "Add :ProgramArguments:3 string /etc/cloudflared/config.yml" \
  -c "Add :ProgramArguments:4 string run" "$PLIST"
/usr/libexec/PlistBuddy -c "Delete :KeepAlive" "$PLIST" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Add :KeepAlive bool true" "$PLIST"

launchctl bootout system/com.cloudflare.cloudflared 2>/dev/null || true
launchctl bootstrap system "$PLIST"
sleep 5
echo "--- service log ---"
tail -5 /Library/Logs/com.cloudflare.cloudflared.err.log
