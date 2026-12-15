#!/usr/bin/env bash
# 从成片抽 10 帧拼成预览图（横屏 5×2，竖屏 10×1）。  tools/preview.sh <video.mp4> <out.jpg> [h|v]
set -euo pipefail
IN="$1"; OUT="$2"; MODE="${3:-h}"
TS=(1.5 4.6 8.8 11.6 15.0 19.0 20.0 24.6 27.0 29.6)
TMP="$(mktemp -d)"
for i in "${!TS[@]}"; do ffmpeg -hide_banner -loglevel error -y -ss "${TS[$i]}" -i "$IN" -frames:v 1 -q:v 2 "$TMP/$(printf %02d "$i").jpg"; done
if [ "$MODE" = v ]; then F="scale=432:-1,tile=5x2:padding=8:margin=8:color=white"; else F="scale=768:-1,tile=2x5:padding=8:margin=8:color=white"; fi
ffmpeg -hide_banner -loglevel error -y -pattern_type glob -i "$TMP/*.jpg" -vf "$F" -frames:v 1 -q:v 3 "$OUT"
rm -rf "$TMP"; echo "→ $OUT  (frames at ${TS[*]} s)"
