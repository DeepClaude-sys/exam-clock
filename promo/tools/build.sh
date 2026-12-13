#!/usr/bin/env bash
# 一键重新生成宣传片的全部产物（在仓库根目录运行：bash promo/tools/build.sh）
# 可选环境变量：WORK=中间文件目录（默认 /tmp/promo-work，逐帧截图约 1～2 GB，不进仓库）
#               ONLY=landscape 或 portrait（只做一种）
set -euo pipefail
cd "$(dirname "$0")/../.."
PROMO=promo
WORK=${WORK:-/tmp/promo-work}
mkdir -p "$WORK"
now() { date +%s.%N; }
since() { echo "$(now) - $1" | bc | xargs printf "%.1f"; }

echo "== 编译后期程序（gcc -O3）"
gcc -O3 -march=native -o "$WORK/post" $PROMO/tools/post.c -lm

echo "== 摘取真实代码行、写出事件清单和节拍"
node $PROMO/tools/codelines.js
node -e "const T=require('./$PROMO/lib/timeline.js'),fs=require('fs');fs.writeFileSync('$PROMO/cues.json',JSON.stringify(T.cues(),null,1)+'\n');fs.writeFileSync('$PROMO/beats.json',JSON.stringify(T.beats(),null,1)+'\n')"

echo "== 合成音效"
T0=$(now)
python3 $PROMO/tools/sfx.py $PROMO/cues.json $PROMO/sfx.wav --dur 50
echo "音效用时 $(since $T0) 秒"

encode() { # $1=宽 $2=高 $3=帧目录 $4=输出（带声音）
  ffmpeg -loglevel error -framerate 30 -i "$3/img/%06d.jpg" -f rawvideo -pix_fmt rgb24 - \
  | "$WORK/post" "$1" "$2" "$3/manifest.txt" 6.0 0.32 \
  | ffmpeg -loglevel error -y -f rawvideo -pix_fmt rgb24 -s "${1}x${2}" -r 30 -i - -i $PROMO/sfx.wav \
      -map 0:v -map 1:a -c:v libx264 -preset slow -crf 18 -maxrate 5200k -bufsize 10400k -pix_fmt yuv420p \
      -color_primaries bt709 -color_trc bt709 -colorspace bt709 -c:a aac -b:a 192k -ar 48000 -t 50 -movflags +faststart "$4"
}

if [ "${ONLY:-}" != "portrait" ]; then
  echo "== 横屏 1920×1080：逐帧渲染"
  T0=$(now)
  node $PROMO/tools/render.js --w 1920 --h 1080 --out "$WORK/land" --sub 4 --q 92
  echo "横屏渲染用时 $(since $T0) 秒"
  T1=$(now)
  encode 1920 1080 "$WORK/land" $PROMO/desktop-clock-promo.mp4
  ffmpeg -loglevel error -y -i $PROMO/desktop-clock-promo.mp4 -map 0:v -c copy -an -movflags +faststart $PROMO/desktop-clock-promo-silent.mp4
  echo "横屏后期与编码用时 $(since $T1) 秒；合计 $(since $T0) 秒"
fi
if [ "${ONLY:-}" != "landscape" ]; then
  echo "== 竖屏 1080×1920：逐帧渲染（重新排版，不是裁切）"
  T0=$(now)
  node $PROMO/tools/render.js --w 1080 --h 1920 --out "$WORK/port" --sub 4 --q 92
  echo "竖屏渲染用时 $(since $T0) 秒"
  T1=$(now)
  encode 1080 1920 "$WORK/port" $PROMO/desktop-clock-promo-vertical.mp4
  echo "竖屏后期与编码用时 $(since $T1) 秒；合计 $(since $T0) 秒"
fi

echo "== 预览图、频谱图、自检"
python3 $PROMO/tools/check.py "$WORK"
