#!/usr/bin/env bash
# 把构建好的插件三件套装进指定 Obsidian 库并登记到 community-plugins.json。
# 用法：bash scripts/install.sh "<vault 目录>" [--enable]
set -euo pipefail

VAULT="${1:-}"
if [ -z "$VAULT" ] || [ ! -d "$VAULT" ]; then
  echo "用法：bash scripts/install.sh \"<vault 目录>\" [--enable]" >&2
  exit 1
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PLUGIN_ID="mind-outline"
DEST="$VAULT/.obsidian/plugins/$PLUGIN_ID"

if [ ! -f "$ROOT/main.js" ] || [ ! -f "$ROOT/manifest.json" ]; then
  echo "缺构建产物 main.js，先跑 npm run build" >&2
  exit 1
fi

mkdir -p "$DEST"
cp "$ROOT/main.js" "$ROOT/manifest.json" "$ROOT/styles.css" "$DEST/"

python3 - "$VAULT" "$PLUGIN_ID" <<'PY'
import json, os, sys
vault, pid = sys.argv[1], sys.argv[2]
path = os.path.join(vault, ".obsidian", "community-plugins.json")
try:
    ids = json.load(open(path, encoding="utf-8"))
except FileNotFoundError:
    ids = []
if pid not in ids:
    ids.append(pid)
json.dump(ids, open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("community-plugins.json:", ids)
PY

echo "已安装到：$DEST"
if [ "${2:-}" = "--enable" ]; then
  CLI="/Applications/Obsidian.app/Contents/MacOS/obsidian-cli"
  VAULT_NAME="$(basename "$VAULT")"
  "$CLI" vault="$VAULT_NAME" plugin:enable id="$PLUGIN_ID" 2>&1 || true
fi
