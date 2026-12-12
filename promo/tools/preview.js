// 从成片里按时间抽 12 帧，拼成 4×3（横屏）或 6×2（竖屏）的预览图，用于检查画面。
// 用法：node promo/tools/preview.js            （两个视频都做）
// 输出：promo/preview-landscape.jpg、promo/preview-vertical.jpg
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// 每个镜头至少一帧，重点状态（琥珀色、考试结束、删除、撤销）各一帧
const TIMES = [1.5, 3.7, 5.6, 8.2, 10.3, 11.4, 13.9, 17.7, 22.4, 23.7, 25.9, 31.0];
const DIR = path.join(__dirname, '..');
for (const [video, img, cols, rows, w, h] of [
  ['desktop-clock-promo.mp4', 'preview-landscape.jpg', 4, 3, 640, 360],
  ['desktop-clock-promo-vertical.mp4', 'preview-vertical.jpg', 6, 2, 360, 640],
]) {
  const src = path.join(DIR, video);
  if (!fs.existsSync(src)) { console.log('跳过（没有 ' + video + '）'); continue; }
  const sel = TIMES.map(t => 'eq(n\\,' + Math.round(t * 30) + ')').join('+');
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', src, '-vf', `select='${sel}',scale=${w}:${h},tile=${cols}x${rows}:padding=4:color=0x202024`,
    '-frames:v', '1', '-q:v', '3', path.join(DIR, img)], { stdio: 'inherit' });
  if (r.status === 0) console.log('已生成 ' + img + '（抽帧时间：' + TIMES.join('、') + ' 秒）');
}
