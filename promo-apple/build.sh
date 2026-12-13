#!/usr/bin/env bash
# 重新生成宣传片的全部产物（在仓库根目录或任意目录运行均可）：
#   bash promo-apple/build.sh            # 横屏 + 竖屏 + 无声版 + 音效 + 预览图 + 频谱图
#   bash promo-apple/build.sh landscape  # 只做横屏（含无声版、音效）
# 需要：node + playwright（Chromium）、ffmpeg、python3 + numpy、系统字体 Noto Sans CJK SC（见 README）
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
WORK="${WORK:-$HERE/.work}"          # 帧图片等中间文件（不提交）
WHAT="${1:-all}"
mkdir -p "$WORK"
cd "$ROOT"

log() { printf '\n== %s ==\n' "$*"; }

log "事件清单 cues.json"
node "$HERE/tools/render.js" --cues "$HERE/cues.json"

log "音效 sfx.wav（合成 → 测量响度 → 调到 -18 LUFS）"
python3 "$HERE/tools/sfx.py" "$HERE/cues.json" "$WORK/sfx_raw.wav" 0
I=$(ffmpeg -nostats -hide_banner -i "$WORK/sfx_raw.wav" -af ebur128=peak=true -f null - 2>&1 | awk '/Integrated loudness/{f=1} f&&/I:/{print $2; exit}')
GAIN=$(python3 -c "print(round(-18.0 - ($I), 2))")
python3 "$HERE/tools/sfx.py" "$HERE/cues.json" "$HERE/sfx.wav" "$GAIN"
ffmpeg -nostats -hide_banner -i "$HERE/sfx.wav" -af ebur128=peak=true -f null - 2>&1 | sed -n '/Summary/,$p' | tee "$WORK/loudness.txt"

encode() {   # $1 帧目录  $2 输出 mp4（无声）
  ffmpeg -y -loglevel error -framerate 30 -i "$1/f%05d.jpg" \
    -vf "scale=in_range=full:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709,format=yuv420p" \
    -c:v libx264 -preset slow -crf 15 -profile:v high -x264-params aq-mode=3:aq-strength=1.1:deblock=-2,-2:psy-rd=1.0,0.25 \
    -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv \
    -r 30 -movflags +faststart "$2"
}
mux() {      # $1 无声 mp4  $2 输出 mp4
  ffmpeg -y -loglevel error -i "$1" -i "$HERE/sfx.wav" -map 0:v -map 1:a -c:v copy -c:a aac -b:a 192k -ar 48000 -shortest -movflags +faststart "$2"
}
preview() {  # $1 帧目录  $2 输出 jpg  $3 布局（10 帧拼图）
  local tiles="5x2" w=384
  [ "$3" = vertical ] && { tiles="10x1"; w=216; }
  local list=()
  for t in 2.0 6.0 9.8 13.0 16.6 18.5 23.5 27.0 28.2 33.5; do list+=("$(python3 -c "print(round($t*30))")"); done
  local inputs=() i=0
  for f in "${list[@]}"; do inputs+=(-i "$(printf '%s/f%05d.jpg' "$1" "$f")"); done
  local n=${#list[@]} chain=""
  for ((i=0;i<n;i++)); do chain+="[$i:v]scale=$w:-1[s$i];"; done
  for ((i=0;i<n;i++)); do chain+="[s$i]"; done
  if [ "$3" = vertical ]; then chain+="hstack=inputs=$n"; else chain+="xstack=inputs=$n:layout=0_0|w0_0|w0+w1_0|w0+w1+w2_0|w0+w1+w2+w3_0|0_h0|w0_h0|w0+w1_h0|w0+w1+w2_h0|w0+w1+w2+w3_h0"; fi
  ffmpeg -y -loglevel error "${inputs[@]}" -filter_complex "$chain" -q:v 3 "$2"
}

for L in landscape vertical; do
  [ "$WHAT" != all ] && [ "$WHAT" != "$L" ] && continue
  log "渲染 $L（逐帧截图）"
  rm -rf "$WORK/$L"
  T0=$SECONDS
  node "$HERE/tools/render.js" --layout "$L" --out "$WORK/$L" --workers 2
  echo $((SECONDS - T0)) > "$WORK/$L-render-seconds.txt"
  log "编码 $L"
  T0=$SECONDS
  if [ "$L" = landscape ]; then
    encode "$WORK/$L" "$HERE/desktop-clock-apple-silent.mp4"
    mux "$HERE/desktop-clock-apple-silent.mp4" "$HERE/desktop-clock-apple.mp4"
    preview "$WORK/$L" "$HERE/preview-landscape.jpg" landscape
  else
    encode "$WORK/$L" "$WORK/vertical-silent.mp4"
    mux "$WORK/vertical-silent.mp4" "$HERE/desktop-clock-apple-vertical.mp4"
    preview "$WORK/$L" "$HERE/preview-vertical.jpg" vertical
  fi
  echo $((SECONDS - T0)) > "$WORK/$L-encode-seconds.txt"
done

log "频谱图 sfx-spectrogram.png"
ffmpeg -y -loglevel error -i "$HERE/sfx.wav" -lavfi "showspectrumpic=s=1600x600:mode=combined:scale=log:fscale=log:legend=1:color=intensity" "$HERE/sfx-spectrogram.png"

log "完成"
ls -la "$HERE"/*.mp4 "$HERE"/*.wav "$HERE"/*.jpg "$HERE"/*.png 2>/dev/null || true
