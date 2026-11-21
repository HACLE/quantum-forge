#!/bin/bash
# Deploy worker.js to Cloudflare (Worker "qf") and re-apply settings that `wrangler deploy` resets.
# Use this instead of plain `npx wrangler deploy`.
set -euo pipefail
cd "$(dirname "$0")"
npx wrangler deploy
npx wrangler whoami >/dev/null 2>&1 || true
TOK=$(grep -E '^oauth_token' ~/Library/Preferences/.wrangler/config/default.toml | cut -d'"' -f2)
U=https://api.cloudflare.com/client/v4/accounts/c67baba419981787079b6ceb8cb540b7/workers/scripts/qf
# hide ?k= (user keys) from Workers Logs
curl -s -X PATCH -H "Authorization: Bearer $TOK" -H "content-type: application/json" "$U/script-settings" \
  -d '{"observability":{"enabled":true,"head_sampling_rate":1,"redact_query_string":true,"logs":{"enabled":true,"head_sampling_rate":1,"persist":true,"invocation_logs":true}}}' >/dev/null
R=$(curl -s -H "Authorization: Bearer $TOK" "$U/settings" | python3 -c 'import sys,json;print(json.load(sys.stdin)["result"]["observability"].get("redact_query_string"))')
[ "$R" = "True" ] && echo "✅ log redact ON" || { echo "⚠️ log redact NOT applied"; exit 1; }
