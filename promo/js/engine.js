/* =====================================================================
   宣传片引擎：统一时间轴 + 画布图层 + 真实界面 iframe（演员）
   ---------------------------------------------------------------------
   promo.seek(t) 把整个画面定格到时间 t（秒）。画面只取决于 t：
   - 画布图层每帧整帧重画，随机数全部用固定种子；
   - 软件真实界面放在 iframe 里，时间由虚拟时钟（js/vclock.js）提供，
     每个演员从自己镜头的起点按同样的步骤重放到 t（往回跳时重新加载），所以顺序播放和跳着取帧结果一样。
   ===================================================================== */
"use strict";
const P = window.P = {};

// ---------------- 画幅 ----------------
const qs = new URLSearchParams(location.search);
P.layout = qs.get("layout") === "v" ? "v" : "h";
P.W = P.layout === "v" ? 1080 : 1920;
P.H = P.layout === "v" ? 1920 : 1080;
P.FPS = 30;
P.DUR = 32;
P.V = P.layout === "v";

// ---------------- 数学与缓动 ----------------
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, k) => a + (b - a) * k;
const inv = (a, b, x) => clamp((x - a) / (b - a));           // x 在 [a,b] 中的进度 0..1
const E = {
  lin: (k) => k,
  inCubic: (k) => k * k * k,
  outCubic: (k) => 1 - Math.pow(1 - k, 3),
  outQuart: (k) => 1 - Math.pow(1 - k, 4),
  outQuint: (k) => 1 - Math.pow(1 - k, 5),
  outExpo: (k) => (k >= 1 ? 1 : 1 - Math.pow(2, -10 * k)),
  inExpo: (k) => (k <= 0 ? 0 : Math.pow(2, 10 * k - 10)),
  inOutCubic: (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2),
  inOutQuint: (k) => (k < 0.5 ? 16 * k ** 5 : 1 - Math.pow(-2 * k + 2, 5) / 2),
  inOutExpo: (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k < 0.5 ? Math.pow(2, 20 * k - 10) / 2 : (2 - Math.pow(2, -20 * k + 10)) / 2),
  outBack: (k, s = 1.70158) => 1 + (s + 1) * Math.pow(k - 1, 3) + s * Math.pow(k - 1, 2),
  inBack: (k, s = 1.70158) => (s + 1) * k * k * k - s * k * k,
  // 阻尼弹簧：0 → 1，带过冲（zeta 阻尼比，w 角频率，单位为“每单位进度”）
  spring: (k, zeta = 0.42, w = 14) => {
    if (k <= 0) return 0;
    const wd = w * Math.sqrt(1 - zeta * zeta);
    return 1 - Math.exp(-zeta * w * k) * (Math.cos(wd * k) + (zeta * w / wd) * Math.sin(wd * k));
  },
  outElastic: (k) => (k <= 0 ? 0 : k >= 1 ? 1 : Math.pow(2, -10 * k) * Math.sin((k * 10 - 0.75) * (2 * Math.PI) / 3) + 1),
};
// 区间动画：t 在 [a,b] 内按缓动从 v0 走到 v1
const tw = (t, a, b, v0, v1, ease = E.outCubic) => lerp(v0, v1, ease(inv(a, b, t)));
// 固定种子随机数
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let x = s; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}
// 单调三次插值（Fritsch–Carlson），用于“时间压缩”的时间映射
function monotone(xs, ys) {
  const n = xs.length, d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 3 * (d[i - 1] + d[i]) / ((2 * d[i] + d[i - 1]) / d[i - 1] + (d[i] + 2 * d[i - 1]) / d[i]);
  return (x) => {
    if (x <= xs[0]) return ys[0] + (x - xs[0]) * m[0];
    if (x >= xs[n - 1]) return ys[n - 1] + (x - xs[n - 1]) * m[n - 1];
    let i = 0; while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], s = (x - xs[i]) / h;
    const h00 = 2 * s ** 3 - 3 * s * s + 1, h10 = s ** 3 - 2 * s * s + s, h01 = -2 * s ** 3 + 3 * s * s, h11 = s ** 3 - s * s;
    return h00 * ys[i] + h10 * h * m[i] + h01 * ys[i + 1] + h11 * h * m[i + 1];
  };
}
Object.assign(P, { clamp, lerp, inv, E, tw, rng, monotone });

// 北京时间 → UTC 毫秒（渲染时浏览器时区设为 Asia/Shanghai，软件按本地时间显示）
P.bj = (h, m = 0, s = 0, ms = 0) => Date.UTC(2026, 11, 7, h - 8, m, s, ms);

// ---------------- 颜色 ----------------
P.C = {
  purple: "#9D6BFF", purpleRGB: "157,107,255", deep: "#7C4DFF",
  ink: "#0E0E10", cream: "#F5EFE6", creamRGB: "245,239,230",
  amber: "#E3A64B", amberRGB: "227,166,75",
  blue: "#2E7BFF", teal: "#22D3C5",
};

// ---------------- 画布 ----------------
function makeCanvas(id, scale, z, extra) {
  const c = document.createElement("canvas");
  c.id = id;
  c.width = Math.round(P.W * scale); c.height = Math.round(P.H * scale);
  c.style.cssText = "position:absolute;left:0;top:0;width:" + P.W + "px;height:" + P.H + "px;z-index:" + z + ";pointer-events:none;" + (extra || "");
  document.getElementById("stage").appendChild(c);
  const ctx = c.getContext("2d");
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  return { c, ctx, scale };
}
P.initCanvases = () => {
  P.bg = makeCanvas("bg", 0.25, 0, "");                       // 背景雾和光斑（四分之一尺寸，放大显示）
  P.back = makeCanvas("back", 1, 1, "");                      // 界面后面的大字、粒子
  P.fx = makeCanvas("fx", 1, 20, "");                         // 界面前面的光点、文字、碎片
  P.glow = makeCanvas("glow", 0.25, 21, "mix-blend-mode:screen;"); // 光晕（四分之一尺寸绘制再放大）
  P.glowRaw = document.createElement("canvas");
  P.glowRaw.width = P.glow.c.width; P.glowRaw.height = P.glow.c.height;
  P.glowRawCtx = P.glowRaw.getContext("2d");
  P.glowRawCtx.setTransform(0.25, 0, 0, 0.25, 0, 0);
  P.grain = makeCanvas("grain", 0.5, 31, "mix-blend-mode:overlay;opacity:0.10;");
  // 胶片颗粒：预先生成 8 张噪声图，每帧按帧号挑一张、错开位置（只生成一次）
  P.grainTiles = [];
  const r = rng(99);
  for (let k = 0; k < 8; k++) {
    const g = document.createElement("canvas"); g.width = 256; g.height = 256;
    const gx = g.getContext("2d"), im = gx.createImageData(256, 256);
    for (let i = 0; i < im.data.length; i += 4) { const v = 128 + (r() + r() + r() - 1.5) * 150; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
    gx.putImageData(im, 0, 0);
    P.grainTiles.push(g);
  }
};
P.clearAll = () => {
  for (const L of [P.back, P.fx]) { L.ctx.setTransform(1, 0, 0, 1, 0, 0); L.ctx.clearRect(0, 0, P.W, P.H); }
  P.glowRawCtx.setTransform(1, 0, 0, 1, 0, 0); P.glowRawCtx.clearRect(0, 0, P.glowRaw.width, P.glowRaw.height);
  P.glowRawCtx.setTransform(0.25, 0, 0, 0.25, 0, 0);
};
P.finishGlow = (radius = 6, strength = 1) => {
  const g = P.glow.ctx;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, P.glow.c.width, P.glow.c.height);
  g.globalAlpha = strength;
  g.filter = "blur(" + radius + "px)";
  g.drawImage(P.glowRaw, 0, 0);
  g.filter = "blur(" + Math.max(1, radius / 3) + "px)";
  g.globalCompositeOperation = "lighter";
  g.drawImage(P.glowRaw, 0, 0);
  g.globalCompositeOperation = "source-over"; g.filter = "none"; g.globalAlpha = 1;
};
P.drawGrain = (frame) => {
  const g = P.grain.ctx;
  g.setTransform(1, 0, 0, 1, 0, 0);
  const tile = P.grainTiles[frame % 8], r = rng(frame * 7 + 3);
  const ox = Math.floor(r() * 256), oy = Math.floor(r() * 256);
  g.fillStyle = g.createPattern(tile, "repeat");
  g.translate(-ox, -oy);
  g.fillRect(ox, oy, P.grain.c.width, P.grain.c.height);
  g.setTransform(1, 0, 0, 1, 0, 0);
};

// ---------------- 文字 ----------------
P.FONT = '"PromoSans", sans-serif';
P.MONO = '"PromoMono", "PromoSans", monospace';
const layoutCache = new Map();
/** 逐字排版：返回每个字的位置（相对行首）和总宽度 */
P.chars = (str, size, weight = 700, spacing = 0, family = P.FONT) => {
  const key = str + "|" + size + "|" + weight + "|" + spacing + "|" + family;
  if (layoutCache.has(key)) return layoutCache.get(key);
  const ctx = P.fx.ctx;
  ctx.font = weight + " " + size + "px " + family;
  const arr = []; let x = 0;
  for (const ch of [...str]) { const w = ctx.measureText(ch).width; arr.push({ ch, x, w }); x += w + spacing; }
  const res = { list: arr, width: x - spacing, size, weight, family };
  layoutCache.set(key, res);
  return res;
};
/**
 * 画一行逐字动画的文字。
 * opts: x, y（基线中心或左端由 align 决定）, size, weight, spacing, color, align('center'|'left'),
 *       each(i, n) → {dx, dy, s, rot, a, color, blur} 每个字的变换
 */
P.drawLine = (ctx, str, o) => {
  const L = P.chars(str, o.size, o.weight || 700, o.spacing || 0, o.family || P.FONT);
  const x0 = o.align === "left" ? o.x : o.align === "right" ? o.x - L.width : o.x - L.width / 2;
  ctx.save();
  ctx.font = L.weight + " " + L.size + "px " + L.family;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "center";
  L.list.forEach((c, i) => {
    const e = o.each ? o.each(i, L.list.length, c) : {};
    if (!e || e.a === 0) return;
    const a = e.a === undefined ? 1 : e.a;
    if (a <= 0.003) return;
    ctx.save();
    ctx.translate(x0 + c.x + c.w / 2 + (e.dx || 0), o.y + (e.dy || 0) - L.size * 0.36);
    if (e.rot) ctx.rotate(e.rot);
    const s = e.s === undefined ? 1 : e.s;
    if (s !== 1) ctx.scale(s, s * (e.sy || 1));
    ctx.globalAlpha = a * (o.alpha === undefined ? 1 : o.alpha);
    if (e.blur > 0.3) ctx.filter = "blur(" + e.blur.toFixed(1) + "px)";
    ctx.fillStyle = e.color || o.color || P.C.cream;
    if (o.stroke) { ctx.lineWidth = o.stroke; ctx.strokeStyle = e.color || o.color; ctx.strokeText(c.ch, 0, L.size * 0.36); }
    else ctx.fillText(c.ch, 0, L.size * 0.36);
    ctx.restore();
  });
  ctx.restore();
  return L;
};
P.text = (ctx, str, x, y, size, weight, color, align = "center", alpha = 1, spacing = 0) => {
  ctx.save();
  ctx.font = weight + " " + size + "px " + P.FONT;
  ctx.textAlign = align; ctx.textBaseline = "alphabetic";
  if (spacing) ctx.letterSpacing = spacing + "px";
  ctx.globalAlpha = alpha; ctx.fillStyle = color;
  ctx.fillText(str, x, y);
  ctx.restore();
};
P.rrect = (ctx, x, y, w, h, r) => {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
};

// ---------------- 尘埃粒子（全片共用，按时间解析计算位置） ----------------
P.dust = (() => {
  const r = rng(7), list = [];
  for (let i = 0; i < 150; i++) list.push({ x: r(), y: r(), z: 0.3 + r() * 0.7, vx: (r() - 0.5) * 0.012, vy: -0.004 - r() * 0.012, ph: r() * 6.28, sz: 0.6 + r() * 1.8 });
  return list;
})();
P.drawDust = (ctx, t, opts = {}) => {
  const alpha = opts.alpha === undefined ? 1 : opts.alpha;
  if (alpha <= 0) return;
  const speed = opts.speed || 1, camX = opts.camX || 0, camY = opts.camY || 0;
  ctx.save();
  for (const p of P.dust) {
    let x = (p.x + p.vx * t * speed + camX * p.z * 0.05) % 1; if (x < 0) x += 1;
    let y = (p.y + p.vy * t * speed + camY * p.z * 0.05) % 1; if (y < 0) y += 1;
    const tw = 0.55 + 0.45 * Math.sin(t * 2.1 + p.ph);
    ctx.globalAlpha = alpha * tw * p.z * 0.75;
    ctx.fillStyle = p.z > 0.8 ? "rgba(" + P.C.purpleRGB + ",1)" : "rgba(" + P.C.creamRGB + ",1)";
    ctx.beginPath(); ctx.arc(x * P.W, y * P.H, p.sz * (P.V ? 1.1 : 1), 0, 6.283); ctx.fill();
  }
  ctx.restore();
};

// ---------------- 背景：近黑底 + 缓慢游走的柔光 ----------------
P.drawBg = (t, o = {}) => {
  const g = P.bg.ctx;
  g.setTransform(0.25, 0, 0, 0.25, 0, 0);
  g.globalCompositeOperation = "source-over";
  g.fillStyle = o.base || P.C.ink;
  g.fillRect(0, 0, P.W, P.H);
  g.globalCompositeOperation = "lighter";
  for (const b of (o.blobs || [])) {
    if (b.a <= 0) continue;
    const grd = g.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
    grd.addColorStop(0, "rgba(" + b.rgb + "," + b.a + ")");
    grd.addColorStop(0.5, "rgba(" + b.rgb + "," + (b.a * 0.35) + ")");
    grd.addColorStop(1, "rgba(" + b.rgb + ",0)");
    g.fillStyle = grd;
    g.fillRect(b.x - b.r, b.y - b.r, b.r * 2, b.r * 2);
  }
  g.globalCompositeOperation = "source-over";
};

// ---------------- 软阴影图（只画一次） ----------------
P.shadowURL = (() => {
  let url = null;
  return () => {
    if (url) return url;
    const c = document.createElement("canvas"); c.width = 400; c.height = 300;
    const g = c.getContext("2d");
    g.filter = "blur(34px)";
    g.fillStyle = "rgba(0,0,0,0.85)";
    P.rrect(g, 70, 70, 260, 160, 30); g.fill();
    url = c.toDataURL("image/png");
    return url;
  };
})();

// ---------------- 演员：在 iframe 里运行的软件真实界面 ----------------
class Actor {
  /**
   * o.src        软件页面（/src/ExamClock/Web/index.html 或 settings.html）
   * o.w, o.h     iframe 尺寸（CSS 像素，即软件窗口大小）
   * o.host       放 iframe 的元素
   * o.start      镜头起点（秒）：每次重置都从这里开始重放
   * o.appTime(t) 宣传片时间 t → 软件里的虚拟时间（毫秒）；必须单调不减
   * o.setup(win, actor)  页面加载后、在起点时刻做的初始化（例如 applyConfig）
   * o.events     [{t, fn(win, doc, actor)}]：在宣传片时间 t 对界面做的操作（点击、输入）
   * o.data       iframe 的 data-* 属性（设置页面的初始状态）
   * o.catchUp    时间跳得很远时只补最近这段计时器（毫秒）
   */
  constructor(o) {
    Object.assign(this, o);
    this.events = (o.events || []).slice().sort((a, b) => a.t - b.t);
    this.f = document.createElement("iframe");
    this.f.className = "app";
    this.f.style.cssText = "position:absolute;left:0;top:0;border:0;width:" + o.w + "px;height:" + o.h + "px;background:#0E0E10;";
    this.f.setAttribute("scrolling", "no");
    for (const k in (o.data || {})) this.f.dataset[k] = typeof o.data[k] === "string" ? o.data[k] : JSON.stringify(o.data[k]);
    o.host.insertBefore(this.f, o.host.firstChild);
    this.loaded = false;
    this.cur = -1;
    this.mem = {};                 // 事件里记录的数据（点击坐标等），重置时清空
  }
  get win() { return this.f.contentWindow; }
  get doc() { return this.f.contentDocument; }
  async reset() {
    this.f.dataset.vt = String(Math.round(this.appTime(this.start)));
    await new Promise((res) => {
      this.f.onload = res;
      this.f.src = this.src + "?r=" + (Actor.n = (Actor.n || 0) + 1);
    });
    const w = this.win;
    await w.document.fonts.ready;
    // 嵌套的预览 iframe 也要等它加载完
    for (const f of w.document.querySelectorAll("iframe")) {
      if (!f.contentWindow || !f.contentWindow.__vclock || f.contentDocument.readyState !== "complete") await new Promise((r) => f.addEventListener("load", r, { once: true }));
      await f.contentDocument.fonts.ready;
    }
    if (this.rates) for (const k in this.rates) w.__vclock.setRate(k, this.rates[k]);
    this.mem = {};
    this.cur = this.start;
    this.ev = 0;
    if (this.setup) await this.setup(w, this);
    await w.__vclock.advance(this.appTime(this.start));
    this.loaded = true;
  }
  async update(t) {
    if (!this.loaded || t < this.cur) await this.reset();
    const vc = this.win.__vclock;
    while (this.ev < this.events.length && this.events[this.ev].t <= t) {
      const e = this.events[this.ev++];
      await vc.advance(this.appTime(e.t), { maxCatchUp: this.catchUp });
      await vc.act(() => e.fn(this.win, this.doc, this));
    }
    await vc.advance(this.appTime(t), { maxCatchUp: this.catchUp });
    vc.settle();
    this.cur = t;
  }
  /** 软件页面里元素的矩形（iframe 内 CSS 像素） */
  rect(sel) {
    const el = typeof sel === "string" ? this.doc.querySelector(sel) : sel;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return null;
    return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
  }
}
P.Actor = Actor;

// ---------------- 小工具：设置元素样式（只在变化时写） ----------------
P.css = (el, props) => {
  for (const k in props) {
    const v = props[k];
    if (el["_c_" + k] !== v) { el["_c_" + k] = v; el.style[k] = v; }
  }
};
P.show = (el, on) => P.css(el, { visibility: on ? "visible" : "hidden" });
P.el = (tag, cls, parent, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  (parent || document.getElementById("world")).appendChild(e);
  return e;
};
