// 桌面时钟 · 极光玻璃宣传片
// 每一帧都只由时间 t 决定：window.renderAt(t) 从 cues.json 和封闭的曲线里重新算出全部状态。
// 随机数全部用固定种子；不读真实时钟（软件页面里的 Date.now 也被换成假时钟）。
// 时间轴写法、sine 缓动、贝塞尔漂移、Hermite 关键帧的思路沿用参考仓库 demos/12-aurora-glass/main.js（MIT）。

const Q = new URLSearchParams(location.search);
const VERT = Q.get('v') === '1';
const W = VERT ? 1080 : 1920, H = VERT ? 1920 : 1080, FPS = 30;
document.documentElement.style.setProperty('--W', W + 'px');
document.documentElement.style.setProperty('--H', H + 'px');

const cues = await (await fetch('/promo-aurora/cues.json')).json();

// ------------------------------------------------------------------ 数学
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const inv = (a, b, x) => clamp((x - a) / (b - a));
const eSine = (t) => -(Math.cos(Math.PI * clamp(t)) - 1) / 2;       // 全片唯一的缓动：sine 呼吸曲线
const seg = (t, a, b) => eSine(inv(a, b, t));
const TAU = Math.PI * 2;
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mixc = (a, b, k) => a.map((v, i) => Math.round(lerp(v, b[i], k)));
const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
// 字幕/标题的透明度：[入场开始, 入场完成, 退场开始, 退场完成]；入场 = 透明度 + 8px 上移
function txtState(t, k) {
  const a = seg(t, k[0], k[1]) * (1 - seg(t, k[2], k[3]));
  const dy = 8 * (1 - seg(t, k[0], k[1])) - 4 * seg(t, k[2], k[3]);
  return { a, dy };
}
// 固定种子的随机数
function mulberry(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let x = Math.imul(seed ^ seed >>> 15, 1 | seed); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; }; }
// Hermite 关键帧（Catmull-Rom 切线，两端速度为 0）
function hermite(keys) {
  const n = keys.length;
  keys.forEach((k, i) => {
    if (k.m) return;
    if (i === 0 || i === n - 1) { k.m = k.v.map(() => 0); return; }
    const a = keys[i - 1], b = keys[i + 1];
    k.m = k.v.map((_, j) => (b.v[j] - a.v[j]) / (b.t - a.t));
  });
  return (t) => {
    if (t <= keys[0].t) return keys[0].v.slice();
    if (t >= keys[n - 1].t) return keys[n - 1].v.slice();
    let i = 0; while (t > keys[i + 1].t) i++;
    const a = keys[i], b = keys[i + 1], h = b.t - a.t, s = (t - a.t) / h, s2 = s * s, s3 = s2 * s;
    return a.v.map((_, j) => (2 * s3 - 3 * s2 + 1) * a.v[j] + (s3 - 2 * s2 + s) * h * a.m[j] + (-2 * s3 + 3 * s2) * b.v[j] + (s3 - s2) * h * b.m[j]);
  };
}
// 闭合贝塞尔环路（4 个锚点，Catmull-Rom → Bezier），极光光斑沿它漂移
function loopBezier(pts, period, phase) {
  const n = pts.length;
  return (t) => {
    const u = ((t / period + phase) % 1 + 1) % 1 * n, i = Math.floor(u), s = u - i;
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    const a = 1 - s;
    return [0, 1].map((k) => a * a * a * p1[k] + 3 * a * a * s * c1[k] + 3 * a * s * s * c2[k] + s * s * s * p2[k]);
  };
}

// ------------------------------------------------------------------ 版式（横屏 / 竖屏分别排版，不是裁切）
const L = VERT ? {
  card: { x: 540, y: 840, w: 1000, h: 820, s: 1 },
  desk: { x: 540, y: 860, s: 0.5 },
  cap: 60, capTop: 1500, qTop: 905, titleSize: 120, titleTop: 790, tagSize: 46, tagTop: 980, credSize: 30, credTop: 1700,
  lensR: 210,
  orbs: { A: [170, 400, 300, 300, 0.55], B: [960, 1300, 150, 150, 0.7], C: [930, 300, 84, 84, 1.35] },
  orbsEnd: { A: [210, 620, 280, 280], B: [880, 1260, 150, 150], C: [860, 500, 70, 70] },
} : {
  card: { x: 960, y: 474, w: 1320, h: 742, s: 1 },
  desk: { x: 960, y: 468, s: 0.64 },
  cap: 56, capTop: 934, qTop: 500, titleSize: 128, titleTop: 400, tagSize: 44, tagTop: 588, credSize: 28, credTop: 968,
  lensR: 230,
  orbs: { A: [1640, 175, 340, 340, 0.55], B: [290, 840, 150, 150, 0.7], C: [1700, 905, 84, 84, 1.35] },
  orbsEnd: { A: [1470, 330, 300, 300], B: [470, 750, 150, 150], C: [1520, 800, 70, 70] },
};
const root = document.documentElement.style;
root.setProperty('--cap', L.cap + 'px'); root.setProperty('--titleSize', L.titleSize + 'px');
root.setProperty('--tagSize', L.tagSize + 'px'); root.setProperty('--credSize', L.credSize + 'px');
const $ = (id) => document.getElementById(id);
for (const [id, top] of [['q1', L.qTop], ['q2', L.qTop], ['sGlance', L.capTop], ['sRemind', L.capTop], ['sDesktop', L.capTop],
  ['title', L.titleTop], ['tagline', L.tagTop], ['credit', L.credTop]]) $(id).style.top = top + 'px';

// ------------------------------------------------------------------ 极光（Canvas 2D，四分之一尺寸逐像素计算后平滑放大）
const PAL = {
  base: hex('#F8F7FC'),
  violet: hex('#A98BFF'), peri: hex('#8EA3FF'), sky: hex('#7CC6FF'), aqua: hex('#72DED8'), mag: hex('#E39CF0'), warm: hex('#FFB866'),
};
const SZ = Math.sqrt(W * H);   // 两种画幅用同一个“面积尺度”
// 位置用 0～1 的相对坐标；r 是相对 SZ 的高斯半径（相当于纯色圆 + 100～140px 模糊）
const BLOBS = [
  { c: PAL.violet, r: [0.34, 0.24], ang: 18, i: 1.0, path: loopBezier([[0.22, 0.22], [0.40, 0.16], [0.44, 0.40], [0.18, 0.44]], 30, 0.05) },
  { c: PAL.sky, r: [0.30, 0.22], ang: -24, i: 0.95, path: loopBezier([[0.82, 0.18], [0.90, 0.38], [0.70, 0.36], [0.66, 0.12]], 34, 0.6) },
  { c: PAL.aqua, r: [0.28, 0.20], ang: 30, i: 0.9, path: loopBezier([[0.80, 0.84], [0.66, 0.70], [0.58, 0.64], [0.74, 0.94]], 26, 0.12) },
  { c: PAL.peri, r: [0.36, 0.22], ang: -8, i: 0.95, path: loopBezier([[0.36, 0.84], [0.22, 0.76], [0.30, 0.96], [0.52, 0.90]], 38, 0.5) },
  { c: PAL.mag, r: [0.20, 0.15], ang: 10, i: 0.55, path: loopBezier([[0.60, 0.40], [0.52, 0.52], [0.44, 0.56], [0.58, 0.30]], 22, 0.1) },
];
const WARM = { c: PAL.warm, r: [0.30, 0.17], ang: 0, i: 0, path: loopBezier([[0.50, 0.66], [0.56, 0.70], [0.48, 0.74], [0.42, 0.68]], 24, 0.2) };

// 平滑值噪声（固定种子），用来扭曲光斑边界，融合出网格渐变感
const PERM = (() => { const r = mulberry(7), p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } return p.concat(p); })();
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const h = (a, b) => PERM[(PERM[a & 255] + b) & 255] / 255;
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v) * 2 - 1;
}

const AUR = $('aur'); AUR.width = W; AUR.height = H;
const ag = AUR.getContext('2d');
const QW = Math.round(W / 4), QH = Math.round(H / 4);
const qc = document.createElement('canvas'); qc.width = QW; qc.height = QH;
const qg = qc.getContext('2d'), qimg = qg.createImageData(QW, QH);

// 计算一张极光图：opt.sat 饱和度倍数、opt.warm 暖色量、cam 视差（px）、zoom、区域（用于桌面壁纸）
function auroraField(img, w, h, t, opt) {
  const d = img.data, blobs = BLOBS.map((b) => {
    const p = b.path(t), ca = Math.cos(b.ang * Math.PI / 180), sa = Math.sin(b.ang * Math.PI / 180);
    return { x: p[0] * W, y: p[1] * H, rx: b.r[0] * SZ, ry: b.r[1] * SZ, ca, sa, c: b.c, i: b.i };
  });
  if (opt.warm > 0) { const p = WARM.path(t); blobs.push({ x: p[0] * W, y: p[1] * H, rx: WARM.r[0] * SZ, ry: WARM.r[1] * SZ, ca: 1, sa: 0, c: WARM.c, i: 1.05 * opt.warm }); }
  const sat = opt.sat || 1, zx = opt.zoom || 1, ox = opt.ox || 0, oy = opt.oy || 0, sx = opt.sx || W / w, sy = opt.sy || H / h;
  const tw = t * 0.035;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // 画面坐标 → 世界坐标（视差 + 缩放）
      let X = (ox + (x + 0.5) * sx - W / 2) / zx + W / 2 - opt.camx, Y = (oy + (y + 0.5) * sy - H / 2) / zx + H / 2 - opt.camy;
      const nx = X / SZ, ny = Y / SZ;
      X += vnoise(nx * 1.6 + tw, ny * 1.6 - tw) * 0.07 * SZ;
      Y += vnoise(nx * 1.6 + 5.2 - tw, ny * 1.6 + 1.3 + tw * 0.7) * 0.07 * SZ;
      let r = 0, g = 0, b = 0, ws = 0;
      for (let k = 0; k < blobs.length; k++) {
        const B = blobs[k], dx = X - B.x, dy = Y - B.y;
        const u = (B.ca * dx + B.sa * dy) / B.rx, v = (-B.sa * dx + B.ca * dy) / B.ry;
        const e = Math.exp(-(u * u + v * v)) * B.i;
        r += B.c[0] * e; g += B.c[1] * e; b += B.c[2] * e; ws += e;
      }
      const cov = (1 - Math.exp(-ws * 1.25)) * 0.92;
      const iw = 1 / Math.max(ws, 1e-4);
      let R = r * iw, G = g * iw, Bc = b * iw;
      if (sat !== 1) { const l = 0.3 * R + 0.59 * G + 0.11 * Bc; R = l + (R - l) * sat; G = l + (G - l) * sat; Bc = l + (Bc - l) * sat; }
      const i = (y * w + x) * 4;
      d[i] = lerp(PAL.base[0], R, cov) * 0.97 + 255 * 0.03;
      d[i + 1] = lerp(PAL.base[1], G, cov) * 0.97 + 255 * 0.03;
      d[i + 2] = lerp(PAL.base[2], Bc, cov) * 0.97 + 255 * 0.03;
      d[i + 3] = 255;
    }
  }
}
function drawAurora(t, cam, warm) {
  auroraField(qimg, QW, QH, t, { camx: cam.x * 0.25, camy: cam.y * 0.25, zoom: 1 + (cam.z - 1) * 0.35, warm });
  qg.putImageData(qimg, 0, 0);
  ag.imageSmoothingEnabled = true; ag.imageSmoothingQuality = 'high';
  ag.drawImage(qc, 0, 0, W, H);
}

// ------------------------------------------------------------------ 颗粒（约 4%，每帧换位置，固定种子）
const GR = $('grain'); GR.width = W; GR.height = H;
const grg = GR.getContext('2d');
const GT = 512, gtile = document.createElement('canvas'); gtile.width = gtile.height = GT;
{
  const g = gtile.getContext('2d'), im = g.createImageData(GT, GT), r = mulberry(1234);
  for (let i = 0; i < im.data.length; i += 4) {
    const v = (r() + r() + r() - 1.5) / 1.5;            // 近似高斯，-1..1
    const c = 128 + v * 127;
    im.data[i] = im.data[i + 1] = im.data[i + 2] = c; im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
}
GR.style.opacity = '0.045';
function drawGrain(frame) {
  const r = mulberry(9000 + frame), ox = Math.floor(r() * GT), oy = Math.floor(r() * GT);
  // 颗粒放大 1.5 倍（约 1.5px 一粒）：看起来仍是细颗粒，但编码时不会把码率全耗在像素级噪声上
  const G = GT * 1.5;
  grg.imageSmoothingEnabled = true; grg.imageSmoothingQuality = 'high';
  for (let y = -oy; y < H; y += G) for (let x = -ox; x < W; x += G) grg.drawImage(gtile, x, y, G, G);
}

// ------------------------------------------------------------------ 液态玻璃透镜：预计算位移贴图
const LR = L.lensR, LS = LR * 2;
const LENS = { mag: 1.32, bezel: 0.24, out: 0.36 };
let lensScale = 1;
{
  const c = document.createElement('canvas'); c.width = c.height = LS;
  const g = c.getContext('2d'), im = g.createImageData(LS, LS);
  // 径向偏移 d(r)（px，正 = 向外取样）：中间放大，边缘一圈强折射（把外面的画面压进玻璃边）
  const rb = 1 - LENS.bezel, inward = 1 - 1 / LENS.mag;
  const dr = (r) => {
    let d = -r * LR * inward;
    if (r > rb) { const s = (r - rb) / LENS.bezel; d += LR * LENS.out * Math.pow(s, 2.2); }
    return d;
  };
  let maxd = 0; for (let r = 0; r <= 1; r += 0.001) maxd = Math.max(maxd, Math.abs(dr(r)));
  lensScale = maxd * 2 / 0.92;              // 编码范围留 4% 余量
  for (let y = 0; y < LS; y++) for (let x = 0; x < LS; x++) {
    const px = x + 0.5 - LR, py = y + 0.5 - LR, rr = Math.hypot(px, py) / LR;
    let ox = 0, oy = 0;
    if (rr < 1.0 && rr > 1e-6) { const d = dr(rr); ox = px / (rr * LR) * d; oy = py / (rr * LR) * d; }
    const i = (y * LS + x) * 4;
    im.data[i] = Math.round(clamp(0.5 + ox / lensScale) * 255);
    im.data[i + 1] = Math.round(clamp(0.5 + oy / lensScale) * 255);
    im.data[i + 2] = 128; im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  const map = $('lfMap');
  map.setAttribute('width', LS); map.setAttribute('height', LS);
  map.setAttribute('href', c.toDataURL('image/png'));
  // 色散：红、绿、蓝三个通道用不同的折射强度
  $('dR').setAttribute('scale', (lensScale * 1.045).toFixed(2));
  $('dG').setAttribute('scale', lensScale.toFixed(2));
  $('dB').setAttribute('scale', (lensScale * 0.955).toFixed(2));
}
const lensEl = $('lens'); lensEl.style.width = lensEl.style.height = LS + 'px';

// ------------------------------------------------------------------ 示意桌面：原创几何图标 + 示意任务栏
const ICON_SVG = [
  `<svg width="34" height="34" viewBox="0 0 34 34"><defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#B49BFF"/><stop offset="1" stop-color="#7FC4FF"/></linearGradient></defs><circle cx="17" cy="17" r="13" fill="url(#g1)"/></svg>`,
  `<svg width="34" height="34" viewBox="0 0 34 34"><rect x="5" y="5" width="24" height="24" rx="7" fill="none" stroke="#8E7BEF" stroke-width="3.2"/></svg>`,
  `<svg width="34" height="34" viewBox="0 0 34 34"><path d="M17 5 L30 28 L4 28 Z" fill="#79CFE8" opacity="0.9"/></svg>`,
  `<svg width="34" height="34" viewBox="0 0 34 34"><g fill="#9AA6FF"><rect x="5" y="5" width="10" height="10" rx="3"/><rect x="19" y="5" width="10" height="10" rx="3"/><rect x="5" y="19" width="10" height="10" rx="3"/><rect x="19" y="19" width="10" height="10" rx="3" opacity="0.5"/></g></svg>`,
  `<svg width="34" height="34" viewBox="0 0 34 34"><circle cx="17" cy="17" r="11" fill="none" stroke="#C597F2" stroke-width="3.2"/><circle cx="17" cy="17" r="3.5" fill="#C597F2"/></svg>`,
];
const desk = $('desk');
const deskIcons = [0, 1, 2, 3].map((k) => {
  const d = document.createElement('div'); d.className = 'dicon'; d.innerHTML = ICON_SVG[[3, 1, 2, 4][k]];
  d.style.left = '48px'; d.style.top = (48 + k * 128) + 'px'; desk.appendChild(d); return d;
});
// 示意任务栏：贴底一整条玻璃，中间几个原创几何图标，右侧几个小圆点（不画任何系统时间、品牌标志）
const taskbar = document.createElement('div'); taskbar.id = 'taskbar'; desk.appendChild(taskbar);
const TB_N = 5, TB_STEP = 68;
const tbIcons = [];
for (let k = 0; k < TB_N; k++) { const b = document.createElement('div'); b.className = 'tb'; b.innerHTML = ICON_SVG[k]; taskbar.appendChild(b); tbIcons.push(b); }
const trays = [0, 1, 2].map(() => { const d = document.createElement('div'); d.className = 'tray'; taskbar.appendChild(d); return d; });

// ------------------------------------------------------------------ 软件真实界面（iframe）+ 假时钟
const frame = $('clock');
await new Promise((res) => { if (frame.contentDocument && frame.contentDocument.readyState === 'complete' && frame.contentWindow.examClock) res(); else frame.addEventListener('load', res, { once: true }); });
const CW = frame.contentWindow, CD = frame.contentDocument;
CW.setTimeout = () => 0;            // 停掉页面自己的每秒刷新：每一帧由 renderAt 主动画
let fakeUtc = 0;
CW.Date.now = () => fakeUtc;        // 页面每次都读 Date.now()：换成假时钟
const TZ = 480;                     // 东八区
{
  const st = CD.createElement('style');
  // 只改“宣传片里怎么显示”，不改软件：字体统一为思源黑体（Noto Sans SC）、页面背景透明（让玻璃卡片透出极光）、
  // 浅色主题的紫色 / 琥珀色按宣传片要求换成 #9D6BFF / #FF9F1C；状态切换的颜色过渡改由宣传片逐帧计算（避免依赖真实时间的 CSS 过渡）。
  st.textContent = `
    @font-face { font-family: "NSC"; src: url(/promo-aurora/_fonts/NotoSansSC-VF.ttf) format("truetype"); font-weight: 100 900; font-display: block; }
    :root { --font-num: "NSC"; --font-cn: "NSC"; }
    html, body { background: transparent !important; }
    body.theme-light { --accent: #9D6BFF; --accent-rgb: 157, 107, 255; --warn: #FF9F1C; }
    #bgdrift { display: none !important; }
    #bar, #bar * { transition: none !important; }
    #time { font-weight: 350; }`;
  CD.head.appendChild(st);
}
const ex = cues.exam;
const DATE = ex.date.split('-').map(Number);
CW.examClock.setTzOffset(TZ);
const CFG = { theme: 'light', examEnabled: true, examTitle: '', roomNo: '', warnMinutes: ex.warnMinutes, showUpcoming: false,
  showCountdown: false, effects: true, sound: false, hour12: false, showSeconds: true, fontScale: 1.0,
  exams: [{ date: ex.date, subject: ex.subject, start: ex.start, end: ex.end }] };
const hms = (s) => { const [h, m, x] = s.split(':').map(Number); return h * 3600 + m * 60 + (x || 0); };
const setFake = (secOfDay) => { fakeUtc = Date.UTC(DATE[0], DATE[1] - 1, DATE[2], 0, 0, 0) + secOfDay * 1000 - TZ * 60000; };
await CD.fonts.load('400 100px NSC', '0123456789:数学剩余时间年月日星期一'); await CD.fonts.load('500 100px NSC', '0123456789'); await CD.fonts.load('600 100px NSC', '数学');
await document.fonts.load('300 60px NSC', '考试时，最怕的是什么？不知道还剩多久。一眼就知道还剩多久最后几分钟它会提醒你就是你的桌面桌面时钟免费源码公开不联网');
await document.fonts.load('400 30px NSC', '由 Claude Code 及 DeepClaude 制作示意画面');
await document.fonts.ready;

// 假时钟：先按真实速度走，再用 sine 平滑加速，最后减速回到真实速度；解出最大速度，让 10:45:00 正好落在 cues.amber
const T0 = cues.card_rise - 0.5, C0 = hms(cues.clock_start), TARGET = hms(ex.end) - ex.warnMinutes * 60;
const DT = 1 / 1200;
function speed(t, vmax) {
  const up = seg(t, cues.accel[0], cues.accel[1]), down = seg(t, cues.decel[0], cues.decel[1]);
  return 1 + (vmax - 1) * up * (1 - down);
}
function integrate(vmax) { const tab = [C0]; let c = C0; for (let t = T0; t < cues.end + 1; t += DT) { c += speed(t + DT / 2, vmax) * DT; tab.push(c); } return tab; }
let lo = 1, hi = 2000, TAB;
for (let it = 0; it < 50; it++) {
  const mid = (lo + hi) / 2; TAB = integrate(mid);
  const v = TAB[Math.round((cues.amber - T0) / DT)];
  if (v < TARGET) lo = mid; else hi = mid;
}
TAB = integrate((lo + hi) / 2);
const VMAX = (lo + hi) / 2;
const clockAt = (t) => { const x = (Math.max(t, T0) - T0) / DT, i = Math.floor(x), f = x - i; return lerp(TAB[Math.min(i, TAB.length - 2)], TAB[Math.min(i + 1, TAB.length - 1)], f); };
function clockInv(c) { let a = T0, b = cues.end + 1; for (let k = 0; k < 40; k++) { const m = (a + b) / 2; if (clockAt(m) < c) a = m; else b = m; } return b; }

// 真实页面的一帧：秒数的那一位按真实页面的滚动动画播放，动画进度按“这一秒是什么时候变的”精确计算
function renderClock(t) {
  const c = clockAt(t), cs = Math.floor(c + 1e-6);
  const tc = clockInv(cs);                 // 这一秒开始的画面时间
  const elapsed = Math.max(0, t - tc);
  if (elapsed < 0.25) {
    setFake(cs - 1); CW.examClock.applyConfig(CFG);      // 上一秒（不滚动）
    CD.getAnimations();                                  // 让样式先生效，下一步的类名切换才会重新开始动画
    setFake(c); CW.examClock.render();                   // 这一秒：变化的那一位开始滚动
  } else { setFake(c); CW.examClock.applyConfig(CFG); }
  for (const a of CD.getAnimations()) {
    const name = a.animationName || '';
    a.pause();
    if (name === 'colonBreath') a.currentTime = (t * 1000) % 4000;
    else a.currentTime = Math.min(elapsed * 1000, 199.9);
  }
}

// ------------------------------------------------------------------ 镜头、卡片、透镜的关键帧
const camK = hermite([
  { t: 0, v: [0, 0, 1] }, { t: 5, v: [10, -6, 1] }, { t: 9, v: [-14, 4, 1.01] }, { t: 13, v: [12, -10, 1.025] },
  { t: 17.5, v: [-10, 0, 1.04] }, { t: 22, v: [0, 0, 1.03] }, { t: 24.5, v: [0, 0, 0.99] }, { t: 30, v: [0, 0, 0.96] },
]);
function camera(t) { const v = camK(t); return { x: v[0] + 14 * Math.sin(t * TAU / 19), y: v[1] + 8 * Math.sin(t * TAU / 23 + 1), z: v[2] }; }

let lensPath = null;        // 量过真实页面里时间数字的位置后再定
function measureClock() {
  const tr = CD.getElementById('time').getBoundingClientRect(), br = CD.getElementById('bar').getBoundingClientRect();
  return { cx: tr.left + tr.width / 2, top: tr.top + tr.height * 0.12, bottom: br.bottom, left: tr.left, right: tr.right };
}

const card = $('card'), wall = $('wall'), sheen = $('sheen');
const WALL_W = 240, WALL_H = 135, wallImg = new ImageData(WALL_W, WALL_H);
wall.width = WALL_W; wall.height = WALL_H; const wg = wall.getContext('2d');
let lastSize = '', deskInset = 0;
function setCardSize(w, h) {
  const k = Math.round(w) + 'x' + Math.round(h) + 'x' + Math.round(deskInset);
  if (k === lastSize) return; lastSize = k;
  card.style.width = Math.round(w) + 'px'; card.style.height = Math.round(h) + 'px';
  frame.style.width = Math.round(w) + 'px'; frame.style.height = Math.round(h - deskInset) + 'px';
  CD.documentElement.getBoundingClientRect();
}
const D_W = 1920, D_H = 1080;

function orbAt(id, t, a, cam, alpha) {
  const o = L.orbs[id], e = L.orbsEnd[id], el = $('orb' + id);
  const kEnd = seg(t, 26.6, 28.6);
  const x = lerp(o[0], e[0], kEnd) + 18 * Math.sin(t * TAU / (17 + a)) , y = lerp(o[1], e[1], kEnd) + 14 * Math.sin(t * TAU / (21 - a) + a);
  const w = lerp(o[2], e[2], kEnd), h = lerp(o[3], e[3], kEnd), depth = o[4] || 1;
  el.style.width = w + 'px'; el.style.height = h + 'px';
  el.style.transform = `translate3d(${x - w / 2 + cam.x * depth}px, ${y - h / 2 + cam.y * depth}px, 0) rotate(${(a - 1) * 6 + 3 * Math.sin(t / 5 + a)}deg)`;
  el.style.opacity = alpha.toFixed(4);
}

// ------------------------------------------------------------------ renderAt(t)
window.renderAt = async (t) => {
  const frameNo = Math.round(t * FPS);
  const cam = camera(t);
  // 暖色：转琥珀后进来，透镜之后慢慢退回冷色
  const warm = seg(t, cues.warm_aurora[0], cues.warm_aurora[1]) * (1 - 0.75 * seg(t, 21, 26.5));
  drawAurora(t, cam, warm * 0.85);
  drawGrain(frameNo);

  // ---- 卡片：浮起（景深里的虚焦 → 清晰）、视差、3D 倾斜、拉远成桌面
  const rise = seg(t, cues.card_rise, cues.card_land);
  const pull = seg(t, cues.pull[0], cues.pull[1]);
  const out = seg(t, cues.end_out[0], cues.end_out[1]);
  const cw = lerp(L.card.w, D_W, pull), ch = lerp(L.card.h, D_H, pull);
  deskInset = 76 * pull;          // 桌面上，时钟页面让出任务栏的高度
  setCardSize(cw, ch);
  // 显示比例：浮起时由远到近；拉远时连续变到桌面比例（显示尺寸 = 逻辑尺寸 × 比例）
  const s0 = L.card.s, sD = L.desk.s;
  const sPull = Math.exp(lerp(Math.log(s0 * L.card.w), Math.log(sD * D_W), pull)) / cw;
  let sc = sPull * lerp(0.80, 1, rise) * (1 - 0.14 * out);
  const tiltK = 1 - pull;
  const rx = lerp(15, 5.5 + 1.4 * Math.sin(t * TAU / 14), rise) * tiltK;
  const ry = (-6.5 + 2.2 * Math.sin(t * TAU / 16 + 0.6)) * tiltK;
  const cx = lerp(L.card.x, L.desk.x, pull) + cam.x, cy = lerp(L.card.y, L.desk.y, pull) + cam.y + lerp(L.card.h * 0.16, 0, rise) - 26 * out;
  sc *= cam.z;
  card.style.transform = `translate3d(${cx - cw / 2}px, ${cy - ch / 2}px, 0) scale(${sc.toFixed(5)}) rotateX(${rx.toFixed(3)}deg) rotateY(${ry.toFixed(3)}deg)`;
  card.style.opacity = (seg(t, cues.card_rise, cues.card_rise + 1.5) * (1 - out)).toFixed(4);
  const fa = seg(t, cues.q2[2] + 0.15, cues.card_land + 0.45);
  frame.style.opacity = fa >= 0.9999 ? '' : fa.toFixed(4);
  // 退场与浮起对称：退回景深里虚焦，在片名出现前完全消失
  const blur = 14 * (1 - seg(t, cues.card_rise, cues.card_land - 0.2)) + 16 * out;
  card.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : 'none';
  sheen.style.transform = `translateX(${(-0.6 + 1.2 * seg(t, 6.2, 9.5)) * cw * 0.6 + ry * 10}px)`;

  // ---- 真实时钟页面
  if (t >= cues.card_rise - 0.1 && out < 1) {
    renderClock(t);
    // 转琥珀：进度线颜色、剩余时间文字由紫/黑平滑变成琥珀（真实软件是 0.4 秒；宣传片里放慢到约 1 秒）
    const kA = seg(t, cues.amber, cues.amber + cues.amber_fade);
    const bar = CD.getElementById('bar'), val = CD.getElementById('value'), lab = CD.getElementById('label');
    const A = hex('#9D6BFF'), O = hex('#FF9F1C');
    if (t >= cues.amber) {
      bar.style.setProperty('--bar-c', rgb(mixc(A, O, kA)));
      val.style.color = rgb(mixc(hex('#121216'), O, kA));
      lab.style.color = rgb(mixc([115, 115, 118], O, kA));
    } else { bar.style.removeProperty('--bar-c'); val.style.color = ''; lab.style.color = ''; }
    if (!lensPath && t >= cues.card_land) {
      const m = measureClock();
      lensPath = m;
    }
  }

  // ---- 暖光呼吸（环境光，在卡片后面）
  const warmEl = $('warm');
  const kW = seg(t, cues.amber, cues.amber + 1.6) * (1 - seg(t, 18.0, 19.5));
  const wW = VERT ? 900 : 1300, wH = VERT ? 520 : 460;
  warmEl.style.width = wW + 'px'; warmEl.style.height = wH + 'px';
  warmEl.style.transform = `translate3d(${cx - wW / 2}px, ${cy - wH / 2 + (VERT ? -60 : -40)}px, 0)`;
  const breath = 0.5 - 0.5 * Math.cos((t - cues.amber) * TAU / 3.2);   // sine 呼吸，3.2 秒一次
  warmEl.style.opacity = (kW * (0.55 + 0.45 * breath)).toFixed(4);

  // ---- 装饰玻璃（从第 0 帧就在，拉远时退场，片尾回来托住标题）
  const orbVis = (1 - seg(t, 22.0, 23.2)) + seg(t, 26.8, 28.4);
  orbAt('A', t, 1, cam, clamp(orbVis) * seg(t, -0.2, 0.25));
  orbAt('B', t, 2, cam, clamp(orbVis));
  orbAt('C', t, 3, cam, clamp(orbVis) * (0.35 + 0.65 * seg(t, 4.5, 7.0)));

  // ---- 桌面（示意）
  const wallK = seg(t, 22.4, 23.8);
  wall.style.opacity = wallK.toFixed(4);
  if (wallK > 0) {
    auroraField(wallImg, WALL_W, WALL_H, t * 1.6 + 7, { camx: 0, camy: 0, zoom: 1.0, sat: 1.45, warm: 0, sx: W / WALL_W, sy: H / WALL_H });
    wg.putImageData(wallImg, 0, 0);
  }
  wall.style.width = cw + 'px'; wall.style.height = ch + 'px';
  const tbK = seg(t, cues.taskbar, cues.taskbar + 0.6);
  taskbar.style.left = '0px'; taskbar.style.width = cw + 'px';
  taskbar.style.top = (ch - 76 + 10 * (1 - tbK)) + 'px';
  taskbar.style.opacity = tbK.toFixed(4);
  tbIcons.forEach((b, k) => { b.style.left = (cw / 2 + (k - (TB_N - 1) / 2) * TB_STEP - 26) + 'px'; });
  trays.forEach((d, k) => { d.style.left = (cw - 150 + k * 30) + 'px'; });
  deskIcons.forEach((d, k) => {
    const kk = seg(t, cues.icons[k], cues.icons[k] + 0.55);
    d.style.opacity = kk.toFixed(4); d.style.transform = `translateY(${(8 * (1 - kk)).toFixed(2)}px)`;
  });
  const schem = $('schem'), kS = seg(t, 23.6, 24.2) * (1 - out);
  schem.style.opacity = kS.toFixed(4);
  const scrR = L.desk.x + D_W * L.desk.s / 2, scrB = L.desk.y + D_H * L.desk.s / 2;
  schem.style.left = (scrR - 140) + 'px'; schem.style.top = (scrB + 14) + 'px';

  // ---- 液态玻璃透镜
  const lensOn = seg(t, cues.lens_in, cues.lens_in + 0.9) * (1 - seg(t, cues.lens_out - 0.9, cues.lens_out));
  if (lensOn > 0 && lensPath) {
    const toScreen = (lx, ly) => [L.card.x + cam.x + (lx - L.card.w / 2) * cam.z, L.card.y + cam.y + (ly - L.card.h / 2) * cam.z];
    const yMid = (lensPath.top + lensPath.bottom) / 2;
    const span = VERT ? 0.62 : 0.78;
    const xa = lensPath.cx - (lensPath.right - lensPath.left) * span, xb = lensPath.cx + (lensPath.right - lensPath.left) * span;
    const u = seg(t, cues.lens_in, cues.lens_out);
    // 掠过数字中央时最近（20.00），路径带一点弧度
    const lx = lerp(xa, xb, u), ly = yMid + (VERT ? 70 : 40) * Math.cos(u * Math.PI) - (VERT ? 20 : 10);
    const [px, py] = toScreen(lx, ly);
    const s = lerp(0.35, 1, lensOn);
    lensEl.style.transform = `translate3d(${px - LR}px, ${py - LR}px, 0) scale(${s.toFixed(4)})`;
    lensEl.style.opacity = clamp(lensOn * 1.6).toFixed(4);
  } else lensEl.style.opacity = '0';

  // ---- 文字
  const setTxt = (id, k) => { const s = txtState(t, k), el = $(id); el.style.opacity = s.a.toFixed(4); el.style.transform = `translateY(${s.dy.toFixed(2)}px)`; };
  setTxt('q1', cues.q1); setTxt('q2', cues.q2);
  setTxt('sGlance', cues.s_glance); setTxt('sRemind', cues.s_remind); setTxt('sDesktop', cues.s_desktop);
  setTxt('title', [cues.title, cues.title + 0.8, 99, 100]);
  setTxt('tagline', [cues.tagline, cues.tagline + 0.7, 99, 100]);
  setTxt('credit', [cues.credit, cues.credit + 0.6, 99, 100]);
};

window.DEMO = { width: W, height: H, fps: FPS, duration: cues.duration, vmax: VMAX };
window.debugClock = { clockAt, clockInv, VMAX };
await window.renderAt(8);
await window.renderAt(0);
window.__ready = true;
