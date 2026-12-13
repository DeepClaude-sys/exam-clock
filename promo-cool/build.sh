#!/usr/bin/env bash
# 重新生成卡点宣传片的全部产物（在任意目录运行均可）：
#   bash promo-cool/build.sh            # 事件清单 + 音效 + 节拍轨 + 横屏 + 竖屏 + 无声版 + 预览图 + 频谱图
#   bash promo-cool/build.sh landscape  # 只做横屏（含无声版、音效）
#   bash promo-cool/build.sh audio      # 只重做 cues.json、sfx.wav、click.wav、频谱图
# 需要：node + playwright（Chromium）、ffmpeg（libx264）、python3 + numpy、系统字体 Noto Sans CJK SC（见 README）
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
WORK="${WORK:-$HERE/.work}"          # 帧图片等中间文件（不提交）
WHAT="${1:-all}"
WORKERS="${WORKERS:-2}"
mkdir -p "$WORK"
cd "$ROOT"

log() { printf '\n== %s ==\n' "$*"; }
loud() { ffmpeg -nostats -hide_banner -i "$1" -af ebur128=peak=true -f null - 2>&1 | sed -n '/Summary/,$p'; }

log "事件清单 cues.json（120 BPM，第一拍 = 0.000 秒）"
node "$HERE/tools/render.js" --cues "$HERE/cues.json"

log "音效 sfx.wav（合成 → 测量响度 → 调到 -16 LUFS，峰值限制在 -1 dBFS 以下）"
GAIN=0
for pass in 1 2 3; do
  python3 "$HERE/tools/sfx.py" "$HERE/cues.json" "$WORK/sfx_try.wav" "$GAIN" > /dev/null
  I=$(loud "$WORK/sfx_try.wav" | awk '/I:/{print $2; exit}')
  GAIN=$(python3 -c "print(round($GAIN + (-16.0 - ($I)), 2))")
  echo "第 $pass 次：$I LUFS → 增益 $GAIN dB"
done
python3 "$HERE/tools/sfx.py" "$HERE/cues.json" "$HERE/sfx.wav" "$GAIN" > "$WORK/sfx-placement.txt"
loud "$HERE/sfx.wav" | tee "$WORK/loudness.txt"
python3 "$HERE/tools/sfx.py" --click "$HERE/click.wav"
ffmpeg -y -loglevel error -i "$HERE/sfx.wav" -lavfi "showspectrumpic=s=1600x600:mode=combined:scale=log:fscale=log:legend=1:color=intensity" "$HERE/sfx-spectrogram.png"
[ "$WHAT" = audio ] && exit 0

encode() {   # $1 帧目录  $2 输出 mp4（无声）
  ffmpeg -y -loglevel error -framerate 30 -i "$1/f%05d.jpg" \
    -vf "scale=in_range=full:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709,format=yuv420p" \
    -c:v libx264 -preset slow -crf 17 -profile:v high -x264-params aq-mode=3:deblock=-1,-1 \
    -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv \
    -r 30 -movflags +faststart "$2"
}
mux() {      # $1 无声 mp4  $2 输出 mp4
  ffmpeg -y -loglevel error -i "$1" -i "$HERE/sfx.wav" -map 0:v -map 1:a -c:v copy -c:a aac -b:a 192k -ar 48000 -t 32 -movflags +faststart "$2"
}
preview() {  # $1 帧目录  $2 输出 jpg  $3 布局（12 帧拼图）
  local times=(1.0 3.2 4.7 5.7 6.2 9.5 11.5 15.3 21.2 25.7 27.3 30.8)
  local inputs=() chain="" i=0 w=480 rows=3 cols=4
  [ "$3" = vertical ] && { w=270; rows=2; cols=6; }
  for t in "${times[@]}"; do inputs+=(-i "$(printf '%s/f%05d.jpg' "$1" "$(python3 -c "print(round($t*30))")")"); done
  for ((i=0;i<12;i++)); do chain+="[$i:v]scale=$w:-1,drawtext=fontfile=/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc:text='${times[$i]}s':x=8:y=8:fontsize=18:fontcolor=white:box=1:boxcolor=black@0.45[s$i];"; done
  local r c
  for ((r=0;r<rows;r++)); do for ((c=0;c<cols;c++)); do chain+="[s$((r*cols+c))]"; done; chain+="hstack=inputs=$cols[r$r];"; done
  for ((r=0;r<rows;r++)); do chain+="[r$r]"; done; chain+="vstack=inputs=$rows"
  ffmpeg -y -loglevel error "${inputs[@]}" -filter_complex "$chain" -q:v 3 "$2"
}

for L in landscape vertical; do
  [ "$WHAT" != all ] && [ "$WHAT" != "$L" ] && continue
  log "渲染 $L（逐帧截图）"
  rm -rf "$WORK/$L"
  T0=$SECONDS
  node "$HERE/tools/render.js" --layout "$L" --out "$WORK/$L" --workers "$WORKERS"
  echo $((SECONDS - T0)) > "$WORK/$L-render-seconds.txt"
  log "编码 $L"
  T0=$SECONDS
  if [ "$L" = landscape ]; then
    encode "$WORK/$L" "$HERE/desktop-clock-cool-silent.mp4"
    mux "$HERE/desktop-clock-cool-silent.mp4" "$HERE/desktop-clock-cool.mp4"
  else
    encode "$WORK/$L" "$WORK/vertical-silent.mp4"
    mux "$WORK/vertical-silent.mp4" "$HERE/desktop-clock-cool-vertical.mp4"
  fi
  preview "$WORK/$L" "$HERE/preview-$L.jpg" "$L"
  echo $((SECONDS - T0)) > "$WORK/$L-encode-seconds.txt"
done

log "完成"
ls -la "$HERE"/*.mp4 "$HERE"/*.wav "$HERE"/*.jpg "$HERE"/*.png 2>/dev/null || true
