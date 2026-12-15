#!/usr/bin/env bash
# 把 render.mjs 生成的无损中间文件（JPEG 序列封装的 mkv）编码成成片：H.264 两遍编码（固定码率，控制文件大小），可选 AAC 48 kHz 立体声。
#   tools/encode.sh <frames.mkv> <out.mp4> [audio.wav] [视频码率，默认 7200k]
set -euo pipefail
IN="$1"; OUT="$2"; AUDIO="${3:-}"; BR="${4:-7200k}"
LOG="$(mktemp -d)/x264"
VF="scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p"
COMMON=(-c:v libx264 -preset slow -b:v "$BR" -profile:v high -x264-params aq-mode=3 -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -r 30)
ffmpeg -hide_banner -loglevel error -y -i "$IN" -vf "$VF" "${COMMON[@]}" -pass 1 -passlogfile "$LOG" -an -f null /dev/null
if [ -n "$AUDIO" ]; then
  ffmpeg -hide_banner -loglevel error -y -i "$IN" -i "$AUDIO" -map 0:v:0 -map 1:a:0 -vf "$VF" "${COMMON[@]}" -pass 2 -passlogfile "$LOG" \
    -c:a aac -b:a 256k -ar 48000 -ac 2 -shortest -movflags +faststart "$OUT"
else
  ffmpeg -hide_banner -loglevel error -y -i "$IN" -map 0:v:0 -vf "$VF" "${COMMON[@]}" -pass 2 -passlogfile "$LOG" -an -movflags +faststart "$OUT"
fi
rm -rf "$(dirname "$LOG")"
echo "→ $OUT ($(stat -c %s "$OUT") bytes)"
