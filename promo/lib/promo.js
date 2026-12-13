/* 桌面时钟 · 宣传动效（主逻辑）
 * 一切由 seek(t) 决定：给定时间轴上的 t（秒），所有元素的位置、透明度、画布内容都只由 t 算出；
 * 真实软件界面（iframe）的时间由虚拟时钟推进到 TL.G(t)，界面上的点击、输入按 TL.ACT 的时刻执行。
 */
(function () {
  "use strict";
  const TL = window.TL;
  const Q = new URLSearchParams(location.search);
  const W = +Q.get("w") || 1920, H = +Q.get("h") || 1080, PORT = H > W;
  const U = Math.min(W, H) / 1080;
  const S = TL.S, ACT = TL.ACT, TERM = TL.TERM, b = TL.b;
  document.documentElement.style.setProperty("--W", W + "px");
  document.documentElement.style.setProperty("--H", H + "px");
  const $ = (id) => document.getElementById(id);

  // ---------------------------------------------------------------- 工具
  const clamp = (x, a = 0, z = 1) => Math.min(z, Math.max(a, x));
  const lerp = (a, z, k) => a + (z - a) * k;
  const seg = (t, a, z) => clamp((t - a) / (z - a));
  const E = {
    outCubic: k => 1 - Math.pow(1 - k, 3), inCubic: k => k * k * k, inOutCubic: k => k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2,
    outQuint: k => 1 - Math.pow(1 - k, 5), outExpo: k => k >= 1 ? 1 : 1 - Math.pow(2, -10 * k), inExpo: k => k <= 0 ? 0 : Math.pow(2, 10 * k - 10),
    inOutSine: k => -(Math.cos(Math.PI * k) - 1) / 2, outSine: k => Math.sin(k * Math.PI / 2), inQuad: k => k * k,
    outBack: (k, s = 1.70158) => 1 + (s + 1) * Math.pow(k - 1, 3) + s * Math.pow(k - 1, 2),
    inBack: (k, s = 1.70158) => (s + 1) * k * k * k - s * k * k,
  };
  /** 阻尼弹簧：x 秒后从 0 走向 1（z 阻尼比，w 角频率） */
  function spring(x, z = 0.5, w = 10) {
    if (x <= 0) return 0;
    const wd = w * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w * x) * (Math.cos(wd * x) + z * w / wd * Math.sin(wd * x));
  }
  const rad = (d) => d * Math.PI / 180;
  function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  const px = (v) => (Math.round(v * 100) / 100) + "px";

  // ---------------------------------------------------------------- 画布
  const bg = $("bg"), fx = $("fx");
  for (const c of [bg, fx]) { c.width = W; c.height = H; }
  const bctx = bg.getContext("2d"), fctx = fx.getContext("2d");
  // 光晕：四分之一尺寸绘制再放大（省 CPU）
  const QW = Math.ceil(W / 4), QH = Math.ceil(H / 4);
  const mkQ = () => { const c = document.createElement("canvas"); c.width = QW; c.height = QH; return c; };
  const gB = mkQ(), gF = mkQ(), gTmp = mkQ();
  const gbx = gB.getContext("2d"), gfx = gF.getContext("2d"), gtx = gTmp.getContext("2d");
  // 不变的图层只画一次：底色 + 暗角式的底部渐变
  const base = document.createElement("canvas"); base.width = W; base.height = H;
  (() => {
    const c = base.getContext("2d");
    c.fillStyle = "#0E0E10"; c.fillRect(0, 0, W, H);
    const g = c.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, Math.max(W, H) * 0.75);
    g.addColorStop(0, "rgba(40,32,62,0.55)"); g.addColorStop(0.55, "rgba(18,16,26,0.25)"); g.addColorStop(1, "rgba(0,0,0,0.6)");
    c.fillStyle = g; c.fillRect(0, 0, W, H);
  })();
  function qGlow(ctx, x, y, r, color, a) {
    if (a <= 0.003 || r <= 0) return;
    x /= 4; y /= 4; r /= 4;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color.replace("A", a.toFixed(3))); g.addColorStop(0.4, color.replace("A", (a * 0.45).toFixed(3))); g.addColorStop(1, color.replace("A", "0"));
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const PUR = "rgba(157,107,255,A)", BLU = "rgba(70,110,255,A)", TEAL = "rgba(40,190,170,A)", AMB = "rgba(227,166,75,A)", WHITE = "rgba(255,255,255,A)";

  // 漂浮微尘（确定的伪随机）
  const dust = (() => { const r = rng(7); return Array.from({ length: 150 }, () => ({ x: r(), y: r(), z: 0.25 + r() * 0.75, s: 0.6 + r() * 1.6, ph: r() * 6.28, vx: (r() - 0.5) * 0.006, vy: -0.004 - r() * 0.008 })); })();

  // ---------------------------------------------------------------- 3D 物体
  const PERSP = 1700, PO = { x: W / 2, y: H * 0.46 };
  const objs = {};
  function defObj(id, w, h) { const el = $(id); el.style.width = w + "px"; el.style.height = h + "px"; objs[id] = { el, w, h, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, s: 1, vis: false }; return objs[id]; }
  function pose(o, p) {
    Object.assign(o, { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, s: 1, op: 1 }, p, { vis: true });
    o.el.style.visibility = "visible";
    o.el.style.transform = `translate(-50%,-50%) translate3d(${px(o.x)},${px(o.y)},${px(o.z)}) rotateX(${o.rx.toFixed(3)}deg) rotateY(${o.ry.toFixed(3)}deg) rotateZ(${o.rz.toFixed(3)}deg) scale(${o.s.toFixed(5)})`;
    o.el.style.opacity = o.op >= 0.999 ? "" : o.op.toFixed(3);
  }
  function hide(o) { if (o.vis) { o.vis = false; o.el.style.visibility = "hidden"; } }
  /** 物体本地坐标（像素）→ 屏幕坐标，与 CSS 的 transform 顺序完全一致 */
  function project(o, lx, ly) {
    let X = (lx - o.w / 2) * o.s, Y = (ly - o.h / 2) * o.s, Z = 0, c, s;
    c = Math.cos(rad(o.rz)); s = Math.sin(rad(o.rz)); [X, Y] = [X * c - Y * s, X * s + Y * c];
    c = Math.cos(rad(o.ry)); s = Math.sin(rad(o.ry)); [X, Z] = [X * c + Z * s, -X * s + Z * c];
    c = Math.cos(rad(o.rx)); s = Math.sin(rad(o.rx)); [Y, Z] = [Y * c - Z * s, Y * s + Z * c];
    X += o.x; Y += o.y; Z += o.z;
    const f = PERSP / (PERSP - Z), sx = W / 2 + X, sy = H / 2 + Y;
    return { x: PO.x + (sx - PO.x) * f, y: PO.y + (sy - PO.y) * f, f };
  }

  const HERO = defObj("hero", W, H);           // 主角时钟窗口：与画面同样大小的真实时钟页面，按比例缩小显示
  const DESK = defObj("desk", W, H);
  const SET = defObj("setwin", 760, 520);
  const TW = PORT ? 980 : 1300, THh = PORT ? 1100 : 720, TF = 24, CF = 19;
  const TERMO = defObj("term", TW, THh);
  $("clock").width = W; $("clock").height = H; $("wall").width = W; $("wall").height = H;
  $("clock").style.width = W + "px"; $("clock").style.height = H + "px"; $("wall").style.width = W + "px"; $("wall").style.height = H + "px";

  // ---------------------------------------------------------------- 文字
  const texts = $("texts");
  const backTexts = document.createElement("div"); backTexts.id = "backtexts";
  backTexts.style.cssText = "position:absolute;inset:0;z-index:5;pointer-events:none;overflow:hidden";
  document.body.insertBefore(backTexts, $("stage"));
  /** parts: [[文字, 类名]]；返回带逐字 span 的元素 */
  function mkText(parts, cls, size, parent) {
    const el = document.createElement("div");
    el.className = "txt " + cls; el.style.fontSize = size + "px";
    for (const [str, c] of parts) {
      const wrap = document.createElement("span"); if (c) wrap.className = c;
      for (const ch of str) { const s = document.createElement("span"); s.className = "ch"; s.textContent = ch === " " ? " " : ch; wrap.appendChild(s); }
      el.appendChild(wrap);
    }
    (parent || texts).appendChild(el);
    el.chars = [...el.querySelectorAll(".ch")];
    el.vis = false;
    return el;
  }
  function placeText(el, cx, cy) {
    el.cx = cx; el.cy = cy;
    el.w = el.offsetWidth; el.h = el.offsetHeight;
    el.style.left = px(cx - el.w / 2); el.style.top = px(cy - el.h / 2);
    el.chars.forEach(c => { c.ox = c.offsetLeft + c.offsetWidth / 2 - el.w / 2; c.oy = c.offsetTop + c.offsetHeight / 2 - el.h / 2; });
  }
  function showText(el, on) { if (el.vis !== on) { el.vis = on; el.style.visibility = on ? "visible" : "hidden"; } }
  function setChar(c, x, y, s, op, blur, rot, z) {
    const tr = `translate3d(${px(x)},${px(y)},${px(z || 0)}) rotate(${(rot || 0).toFixed(2)}deg) scale(${s.toFixed(4)})`;
    if (c._t !== tr) { c._t = tr; c.style.transform = tr; }
    const o = clamp(op).toFixed(3); if (c._o !== o) { c._o = o; c.style.opacity = o; }
    const f = blur > 0.25 ? `blur(${blur.toFixed(1)}px)` : "none"; if (c._f !== f) { c._f = f; c.style.filter = f; }
  }
  /** 逐字弹入 + 退场（向上飞走），返回是否可见 */
  function animPop(el, t, t0, t1, o) {
    o = o || {};
    const st = o.stagger ?? 0.04, dur = o.dur ?? 0.42, out = o.out ?? 0.22, outSt = o.outStagger ?? 0.015;
    const n = el.chars.length;
    if (t < t0 || t > t1 + out + outSt * n) { showText(el, false); return false; }
    showText(el, true);
    el.chars.forEach((c, i) => {
      const k = seg(t, t0 + i * st, t0 + i * st + dur);
      const kk = E.outBack(k, o.back ?? 2.2);
      let y = (1 - E.outCubic(k)) * (o.rise ?? 0.55) * el.h, s = lerp(o.from ?? 0.35, 1, kk), op = clamp(k * 2.6), bl = (1 - E.outCubic(k)) * 10;
      const ko = seg(t, t1 + i * outSt, t1 + i * outSt + out);
      if (ko > 0) { const e = E.inCubic(ko); y -= e * el.h * 0.9; op *= 1 - e; bl += e * 8; s *= 1 + e * 0.15; }
      setChar(c, 0, y, s, op, bl);
    });
    return true;
  }
  /** 拆字飞入：每个字从景深里不同方向飞来 */
  function animShatterIn(el, t, t0, t1, seed) {
    const r = rng(seed), n = el.chars.length;
    if (!el.rs) el.rs = el.chars.map(() => ({ x: (r() - 0.5) * W * 0.9, y: (r() - 0.5) * H * 0.7, z: -900 - r() * 900, rot: (r() - 0.5) * 120 }));
    if (t < t0 || t > t1 + 0.4) { showText(el, false); return false; }
    showText(el, true);
    el.chars.forEach((c, i) => {
      const q = el.rs[i];
      const k = E.outQuint(seg(t, t0 + i * 0.045, t0 + i * 0.045 + 0.75));
      let x = q.x * (1 - k), y = q.y * (1 - k), z = q.z * (1 - k), rot = q.rot * (1 - k), op = clamp(k * 2), bl = (1 - k) * 14;
      const ko = seg(t, t1 + i * 0.012, t1 + i * 0.012 + 0.25);
      if (ko > 0) { const e = E.inCubic(ko); y -= e * 120; z += e * 300; op *= 1 - e; bl += e * 10; }
      setChar(c, x, y, 1, op, bl, rot, z);
    });
    return true;
  }

  // ---------------------------------------------------------------- 状态与数据
  let INFO = null, CODE = [], ready = false;
  const HERO_CFG = {
    theme: "dark", hour12: false, showSeconds: true, fontScale: 1, examEnabled: true, examTitle: "期末模拟考试", roomNo: "7",
    warnMinutes: 15, sound: false, nextLeadMinutes: 30, endHoldMinutes: 30, showUpcoming: true, showCountdown: true, effects: true, fullscreen: false,
    exams: [{ date: TL.DAY, subject: "数学", start: "09:00", end: "11:00" }, { date: TL.DAY, subject: "英语", start: "14:00", end: "16:00" }],
  };
  // 设置窗口的初始设置（字段名与 settings.html / SettingsPatch.cs 一致）
  const SET_STATE = {
    examTitle: "期末模拟考试", roomNo: "7", examEnabled: true,
    theme: "dark", hour12: false, showSeconds: true, fontScale: 1, opacity: 1, topMost: false, effects: true, glassEffect: true,
    warnMinutes: 15, sound: false, showUpcoming: true, showCountdown: true, autoDeleteExpired: false, nextLeadMinutes: 30, endHoldMinutes: 30,
    wallpaperMode: false, wallpaperMonitor: "", autoStart: false,
    exams: [{ date: TL.DAY, subject: "数学", start: "09:00", end: "11:00" }, { date: TL.DAY, subject: "英语", start: "14:00", end: "16:00" },
      { date: TL.DAY, subject: "物理", start: "16:30", end: "18:00" }],
  };

  // ---------------------------------------------------------------- 初始化
  const frames = {};
  function loadFrame(id, src) {
    return new Promise((ok, bad) => {
      const f = $(id);
      const to = setTimeout(() => bad(new Error("加载超时：" + src)), 20000);
      f.addEventListener("load", () => { clearTimeout(to); ok(f); }, { once: true });
      f.src = src;
    });
  }
  async function waitFor(fn, ms = 15000) { const t0 = performance.now(); while (!fn()) { if (performance.now() - t0 > ms) throw new Error("等待超时"); await new Promise(r => setTimeout(r, 30)); } }

  const T = {}; // 文字元素
  async function init() {
    INFO = await (await fetch("/data/appinfo.json")).json();
    CODE = await (await fetch("data/codelines.json")).json();
    window.__vtStarts = { hero: TL.G(0), wall: TL.G(0), settings: TL.G(S[5].start) };
    window.__hostConfig = {
      state: SET_STATE, page: "exam",
      info: { about: INFO, version: INFO.version, settingsPath: "%AppData%\\ExamClock\\settings.json", logPath: "%LocalAppData%\\ExamClock",
        monitors: [{ key: "", name: "主显示器（默认）" }], wallpaperActive: false, winRadius: 8 },
    };
    await Promise.all([document.fonts.load("700 40px 'Noto Sans CJK SC'"), document.fonts.load("400 40px 'Noto Sans CJK SC'"), document.fonts.load("400 20px 'JetBrains Mono'")]);
    await Promise.all([loadFrame("clock", "/app/index.html"), loadFrame("wall", "/app/index.html"), loadFrame("settings", "/app/settings.html")]);
    frames.hero = $("clock").contentWindow; frames.wall = $("wall").contentWindow; frames.set = $("settings").contentWindow;
    await waitFor(() => frames.hero.examClock && frames.wall.examClock && frames.set.settingsUI);
    const pf = frames.set.document.getElementById("preview-frame");
    await waitFor(() => pf.contentWindow && pf.contentWindow.examClock);
    for (const w of [frames.hero, frames.wall]) { w.examClock.setTzOffset(480); w.examClock.applyConfig(HERO_CFG); }
    try { pf.contentWindow.examClock.setTzOffset(480); } catch (e) { }
    // 宣传片自己的样式（只影响画面呈现，不改软件逻辑）：撤销后卡片在“倒带”画面结束前先藏起来
    const st = frames.set.document.createElement("style"); st.id = "promo-style"; st.textContent = "";
    frames.set.document.head.appendChild(st);
    buildStatic();
    await document.fonts.ready;
    layoutTexts();
    ready = true;
  }

  // ---------------------------------------------------------------- 静态内容
  function buildStatic() {
    // 示意桌面：原创的简单图标 + 任务栏（不仿任何真实系统）
    const icons = $("icons");
    const defs = [["文档", "#5B8CFF", "folder"], ["复习资料", "#E3A64B", "folder"], ["课程表", "#2FB99A", "sheet"], ["错题本", "#9D6BFF", "note"], ["照片", "#FF7A8A", "photo"], ["下载", "#6E7B91", "folder"]];
    const col = PORT ? 3 : 1;
    defs.forEach(([name, color, kind], i) => {
      const d = document.createElement("div"); d.className = "dicon";
      const cx = PORT ? 40 + (i % col) * 120 : 36, cy = PORT ? 70 + Math.floor(i / col) * 120 : 40 + i * 118;
      d.style.left = cx + "px"; d.style.top = cy + "px";
      const g = document.createElement("div"); g.className = "g";
      if (kind === "folder") g.style.background = `linear-gradient(180deg, ${color}, ${shade(color, -0.25)})`;
      else g.style.background = `linear-gradient(180deg, #f4f4f7, #d9dae2)`;
      if (kind !== "folder") { const m = document.createElement("div"); m.style.cssText = `position:absolute;left:12px;right:12px;top:12px;height:8px;border-radius:3px;background:${color};box-shadow:0 14px 0 -1px ${color}55,0 26px 0 -1px ${color}44`; g.appendChild(m); }
      else { const tab = document.createElement("div"); tab.style.cssText = `position:absolute;left:6px;top:-6px;width:26px;height:10px;border-radius:4px 4px 0 0;background:${color}`; g.appendChild(tab); }
      const s = document.createElement("span"); s.textContent = name;
      d.append(g, s); icons.appendChild(d); d.i = i;
    });
    const tb = $("taskbar");
    tb.innerHTML = '<div class="app" style="background:rgba(157,107,255,0.35)"></div><div class="app"></div><div class="app"></div><div class="app"></div>' +
      '<div class="tray"><svg class="ti" viewBox="0 0 24 24">' + iconSVG(24) + '</svg><div id="traytime">14:25<br>2026/12/14</div></div>';
    // 遮暗层（第 5、6 镜桌面退到背景）
    const dim = document.createElement("div"); dim.id = "deskdim"; dim.style.cssText = "position:absolute;inset:0;background:#07070a;opacity:0;pointer-events:none";
    $("desk").appendChild(dim);
    // 终端内容
    $("tbody").innerHTML = '<div class="ln" id="t1"><span class="p">›</span> <span class="cn" id="t1txt"></span><span class="caret" id="caret1"></span></div>' +
      '<div class="ln" id="t2"></div><div class="ln" id="t3"></div><div id="code"></div><div class="ln" id="t4"></div><div class="ln" id="t5"></div>';
    const code = $("code");
    code.style.top = (22 + TF * 1.6 * 3 + 10) + "px";
    code.style.height = (CF * 1.55 * (PORT ? 22 : 9)) + "px";
    const inner = document.createElement("div"); inner.id = "codein"; code.appendChild(inner);
    for (const l of CODE) { const d = document.createElement("div"); d.className = "cl"; d.innerHTML = '<span class="no">' + l.line + "</span>" + hl(l.text); inner.appendChild(d); }
    const after = 22 + TF * 1.6 * 3 + 10 + CF * 1.55 * (PORT ? 22 : 9) + 8;
    $("t4").style.cssText = `position:absolute;left:30px;top:${after}px`; $("t5").style.cssText = `position:absolute;left:30px;top:${after + TF * 1.6}px`;
  }
  function shade(hex, k) { const n = parseInt(hex.slice(1), 16); const f = (v) => Math.round(clamp(v * (1 + k), 0, 255)); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; }
  function esc(s) { return s.replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c])); }
  function hl(src) { // 极简语法着色
    const re = /(\/\/.*$|\/\*.*?\*\/|"[^"]*"|'[^']*'|\b(?:const|let|function|return|if|else|for|of|new|public|static|class|string|using|namespace|var|null|true|false|this)\b|\b\d+(?:\.\d+)?\b)/g;
    let out = "", last = 0, m;
    while ((m = re.exec(src))) {
      out += esc(src.slice(last, m.index));
      const v = m[0], cls = v.startsWith("//") || v.startsWith("/*") ? "c" : /^["']/.test(v) ? "s" : /^\d/.test(v) ? "n" : "k";
      out += `<span class="${cls}">${esc(v)}</span>`; last = m.index + v.length;
    }
    return out + esc(src.slice(last));
  }
  /** 桌面时钟图标（按 src/ExamClock/Assets/app.ico 的样子用矢量重画） */
  function iconSVG(size) {
    return `<rect x="1" y="1" width="22" height="22" rx="5.5" fill="#15181C"/><circle cx="12" cy="12" r="7" fill="none" stroke="#F2F3F5" stroke-width="1.4"/>` +
      `<path d="M12 12 V7.2" stroke="#F2F3F5" stroke-width="1.4" stroke-linecap="round"/><path d="M12 12 L15.2 13.9" stroke="#9FB2D3" stroke-width="1.4" stroke-linecap="round"/><circle cx="12" cy="12" r="1.1" fill="#F2F3F5"/>`;
  }

  // 各镜头的文字（版式分横竖屏）
  function layoutTexts() {
    const L = (l, p) => PORT ? p : l;
    // 1 钩子
    const q1 = PORT ? [["考试时，", ""]] : [["考试时，你盯着哪块表？", ""]];
    T.q1 = mkText(q1, "big", L(100, 112) * U);
    if (PORT) T.q2 = mkText([["你盯着哪块表？", ""]], "big", 112 * U);
    // 2 主角
    T.cap2 = PORT ? mkText([["桌面时钟", "b"]], "cap", 76 * U) : mkText([["桌面时钟", "b"], [" · ", "sep"], ["一眼看清考试还剩多久", ""]], "cap", 56 * U);
    if (PORT) T.cap2b = mkText([["一眼看清考试还剩多久", ""]], "cap", 54 * U);
    T.out2 = mkText([["桌面时钟 · 桌面时钟 · 桌面时钟", ""]], "outline", L(300, 340) * U, backTexts);
    // 3 进度
    T.lab3 = PORT ? mkText([["考试进度，", ""]], "big", 104 * U) : mkText([["考试进度，一条线看懂", ""]], "big", 80 * U);
    if (PORT) T.lab3b = mkText([["一条线看懂", ""]], "big", 104 * U);
    T.amb3 = mkText([["最后 15 分钟", "b"], [" · ", "sep"], ["进度线变琥珀色", ""]], "cap", L(46, 50) * U);
    T.amb3.querySelector(".b").style.color = "#F2C27A";
    T.speed = mkText([["▶▶ 时间加速演示：2 小时约 6 秒", ""]], "chip", 26 * U);
    // 4 壁纸
    T.cap4 = PORT ? mkText([["动态壁纸模式", "b"]], "cap", 70 * U) : mkText([["动态壁纸模式", "b"], [" · ", "sep"], ["时钟显示在桌面图标后面", ""]], "cap", 46 * U);
    if (PORT) T.cap4b = mkText([["时钟显示在桌面图标后面", ""]], "cap", 50 * U);
    // 5 设置
    T.cap5 = PORT ? mkText([["液态玻璃设置窗口", "b"]], "cap", 66 * U) : mkText([["液态玻璃设置窗口", "b"], [" · ", "sep"], ["每一项改完自动保存", ""]], "cap", 44 * U);
    if (PORT) T.cap5b = mkText([["每一项改完自动保存", ""]], "cap", 50 * U);
    // 6 撤销
    T.lab6 = mkText([["改错了？一键撤销", ""]], "big", L(78, 96) * U);
    T.rew = mkText([["◀◀ 撤销", ""]], "chip", 26 * U);
    // 7 终端
    if (PORT) { T.cap7 = mkText([["由 ", ""], ["DeepClaude", "b"], [" 与", ""]], "cap", 56 * U); T.cap7b = mkText([["Claude Code", "b"], [" 共同制作", ""]], "cap", 56 * U); }
    else T.cap7 = mkText([["由 ", ""], ["DeepClaude", "b"], [" 与 ", ""], ["Claude Code", "b"], [" 共同制作", ""]], "cap", 44 * U);
    // 8 标签
    const pills = [["无联网", "wifi"], ["无遥测", "chart"], ["免费开源", "code"]];
    T.pills = pills.map(([s, ic]) => {
      const el = document.createElement("div"); el.className = "txt"; el.style.fontSize = L(56, 66) * U + "px";
      el.innerHTML = `<span class="pill">${pillIcon(ic)}<span>${s}</span></span>`;
      texts.appendChild(el); el.chars = []; return el;
    });
    T.small8 = mkText([["不收集任何数据", ""]], "cap", L(34, 40) * U);
    T.out8 = mkText([["无联网 · 无遥测 · 免费开源 · 无联网 · 无遥测", ""]], "outline", L(230, 250) * U, backTexts);
    // 9 结尾
    T.end1 = mkText([[INFO.name, ""]], "big", L(112, 132) * U);
    T.end2 = mkText([["v" + INFO.version, ""], [" · ", "sep"], ["免费", ""], [" · ", "sep"], ["开源", ""], [" · ", "sep"], ["Windows", ""]], "cap", L(38, 44) * U);
    T.end3 = mkText([["作者  ", ""], [INFO.author, "b"]], "cap", L(32, 40) * U);
    T.end4 = mkText([[INFO.repoUrl, ""]], "cap", L(29, 32) * U);
    T.end4.style.fontFamily = "var(--mono)"; T.end4.style.letterSpacing = "0.01em"; T.end4.style.color = "#C9B3FF";

    // 摆放
    const pos = {
      q1: L([W / 2, H * 0.70], [W / 2, H * 0.62]), q2: [W / 2, H * 0.62 + 132 * U],
      cap2: L([W / 2, H * 0.905], [W / 2, H * 0.835]), cap2b: [W / 2, H * 0.835 + 96 * U],
      lab3: L([W / 2, H * 0.115], [W / 2, H * 0.105]), lab3b: [W / 2, H * 0.105 + 132 * U],
      amb3: L([W / 2, H * 0.115], [W / 2, H * 0.135]), speed: L([W / 2, H * 0.94], [W / 2, H * 0.915]),
      cap4: L([W / 2, H * 0.94], [W / 2, H * 0.84]), cap4b: [W / 2, H * 0.84 + 84 * U],
      cap5: L([W / 2, H * 0.935], [W / 2, H * 0.80]), cap5b: [W / 2, H * 0.80 + 84 * U],
      lab6: L([W / 2, H * 0.095], [W / 2, H * 0.13]), rew: L([W / 2, H * 0.2], [W / 2, H * 0.2]),
      cap7: L([W / 2, H * 0.92], [W / 2, H * 0.855]), cap7b: [W / 2, H * 0.855 + 84 * U],
      small8: L([W / 2, H * 0.66], [W / 2, H * 0.74]),
      end1: L([W / 2, H * 0.615], [W / 2, H * 0.535]), end2: L([W / 2, H * 0.715], [W / 2, H * 0.62]),
      end3: L([W / 2, H * 0.785], [W / 2, H * 0.675]), end4: L([W / 2, H * 0.845], [W / 2, H * 0.725]),
    };
    for (const k in pos) if (T[k]) placeText(T[k], pos[k][0], pos[k][1]);
    placeText(T.out2, W / 2, L(H * 0.47, H * 0.40));
    placeText(T.out8, W / 2, L(H * 0.47, H * 0.5));
    // 三个标签
    const pw = T.pills.map(p => p.offsetWidth), gap = 44 * U;
    if (PORT) T.pills.forEach((p, i) => placeText(p, W / 2, H * (0.38 + i * 0.105)));
    else { let x = W / 2 - (pw.reduce((a, c) => a + c, 0) + gap * 2) / 2; T.pills.forEach((p, i) => { placeText(p, x + pw[i] / 2, H * 0.47); x += pw[i] + gap; }); }
    // 保险：任何文字都不出画面
    for (const k in T) {
      const list = Array.isArray(T[k]) ? T[k] : [T[k]];
      for (const el of list) if (el.parentNode === texts && (el.w > W * 0.94)) console.warn("文字过宽：", k, el.w);
    }
  }
  function pillIcon(k) {
    if (k === "wifi") return '<svg viewBox="0 0 24 24"><path d="M3 9.5a13 13 0 0 1 18 0"/><path d="M6.5 13a8 8 0 0 1 11 0"/><path d="M10 16.5a3 3 0 0 1 4 0"/><path d="M3.5 3.5l17 17"/></svg>';
    if (k === "chart") return '<svg viewBox="0 0 24 24"><path d="M4 20V11M10 20V6M16 20v-6"/><path d="M3.5 3.5l17 17"/></svg>';
    return '<svg viewBox="0 0 24 24"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 4.5l-3 15"/></svg>';
  }

  // ---------------------------------------------------------------- 真实界面的推进
  const actions = [];
  let actIdx = 0;
  function sdoc() { return frames.set.document; }
  function sq(sel) { return sdoc().querySelector(sel); }
  function addAction(t, fn, label) { actions.push({ t, fn, label }); }
  function setupActions() {
    const click = (sel) => () => { const e = sq(sel); if (e) e.click(); else console.warn("找不到元素", sel); };
    const ptr = (sel, type) => () => { const e = sq(sel); if (e) e.dispatchEvent(new frames.set.PointerEvent(type, { bubbles: true, button: 0, pointerId: 1 })); };
    addAction(ACT.tabAppearance, click("#tab-appearance"), "外观");
    addAction(ACT.topMost, click('[data-key="topMost"] .toggle'), "窗口置顶");
    addAction(ACT.tabRemind, click("#tab-remind"), "提醒");
    addAction(ACT.warnPlus, ptr('[data-key="warnMinutes"] button[title="增加"]', "pointerdown"), "+1 分钟");
    addAction(ACT.warnPlus + 0.12, ptr('[data-key="warnMinutes"] button[title="增加"]', "pointerup"), "松开");
    addAction(ACT.tabWallpaper, click("#tab-wallpaper"), "壁纸");
    addAction(ACT.tabGeneral, click("#tab-general"), "通用");
    addAction(ACT.autoStart, click('[data-key="autoStart"] .toggle'), "开机自启");
    addAction(S[6].start, () => frames.set.settingsUI.showPage("exam"), "回到考试页");
    addAction(ACT.cardClick, () => { const c = physCard(); if (c) c.querySelector(".card-main").click(); }, "点开卡片");
    addAction(ACT.selectAll, () => { const i = sq("#ed-subj"); i.focus(); i.select(); }, "全选科目");
    const type = (v) => () => { const i = sq("#ed-subj"); i.value = v; i.dispatchEvent(new frames.set.Event("input", { bubbles: true })); };
    addAction(ACT.type1, type("化"), "输入");
    addAction(ACT.type2, type("化学"), "输入");
    addAction(ACT.enter, () => { const i = sq("#ed-subj"); i.dispatchEvent(new frames.set.KeyboardEvent("keydown", { key: "Enter", bubbles: true })); }, "回车保存");
    addAction(ACT.del, () => { const box = sq(".card.editing"); if (box) shatterFrom(box); click(".ed-del")(); }, "删除");
    addAction(ACT.undo, () => { $("settings").contentDocument.getElementById("promo-style").textContent = '.card:has(> .card-main[aria-label^="化学 "]) { visibility: hidden !important; }'; click("#undo-btn")(); }, "撤销");
    addAction(ACT.restoreShow, () => { sdoc().getElementById("promo-style").textContent = ""; }, "卡片复原");
    actions.sort((a, b) => a.t - b.t);
  }
  function physCard() { return [...sdoc().querySelectorAll(".card")].find(c => (c.querySelector(".subj") || {}).textContent === "物理"); }

  let lastT = -1;
  const inR = (t, a, z) => t >= a && t <= z;
  function advanceApps(t) {
    // 主角时钟：出现时才推进（虚拟时间单调增加）
    if (inR(t, S[2].start - 0.1, TL.K.jumpEnd + 0.05) || inR(t, TERM.assemble, S[8].start + 0.4)) frames.hero.__vt.advanceTo(TL.G(t));
    if (inR(t, S[4].start, S[6].end)) frames.wall.__vt.advanceTo(TL.G(t));
    if (inR(t, S[5].start, S[6].end)) {
      while (actIdx < actions.length && actions[actIdx].t <= t + 1e-6) {
        const a = actions[actIdx++];
        frames.set.__vt.advanceTo(TL.G(a.t));
        frames.set.__vt.act(a.fn);
      }
      frames.set.__vt.advanceTo(TL.G(t));
    }
  }

  // ---------------------------------------------------------------- 卡片碎裂（宣传片特效）
  let shards = null;
  function shatterFrom(box) {
    const r = box.getBoundingClientRect(); // 设置页面内的坐标 = 设置窗口本地坐标
    const rnd = rng(42), cols = 12, rows = 5, list = [];
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const P = (i, j) => ({ x: r.left + r.width * i / cols + (i > 0 && i < cols ? (rnd() - 0.5) * r.width / cols * 0.5 : 0), y: r.top + r.height * j / rows + (j > 0 && j < rows ? (rnd() - 0.5) * r.height / rows * 0.5 : 0) });
    const grid = []; for (let j = 0; j <= rows; j++) { grid.push([]); for (let i = 0; i <= cols; i++) grid[j].push(P(i, j)); }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const a = grid[j][i], b2 = grid[j][i + 1], c = grid[j + 1][i + 1], d = grid[j + 1][i];
      for (const tri of [[a, b2, c], [a, c, d]]) {
        const mx = (tri[0].x + tri[1].x + tri[2].x) / 3, my = (tri[0].y + tri[1].y + tri[2].y) / 3;
        const dx = mx - cx, dy = my - cy, dl = Math.hypot(dx, dy) || 1;
        list.push({ pts: tri.map(p => ({ x: p.x - mx, y: p.y - my })), mx, my,
          vx: dx / dl * (260 + rnd() * 520) + (rnd() - 0.5) * 160, vy: dy / dl * (160 + rnd() * 320) - 200 - rnd() * 180, vr: (rnd() - 0.5) * 12, tint: rnd(), sc: 0.55 + rnd() * 0.3 });
      }
    }
    shards = { list, t0: ACT.del };
  }
  /** 碎片在设置窗口本地坐标里运动；age 为碎裂后经过的秒数 */
  function drawShards(ctx, age, alpha) {
    if (!shards) return;
    for (const s of shards.list) {
      const x = s.mx + s.vx * age, y = s.my + s.vy * age + 900 * age * age, r = s.vr * age;
      const c = Math.cos(r), sn = Math.sin(r);
      const pts = s.pts.map(p => project(SET, x + (p.x * c - p.y * sn) * s.sc, y + (p.x * sn + p.y * c) * s.sc));
      ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath();
      ctx.fillStyle = `rgba(${Math.round(70 + s.tint * 40)},${Math.round(60 + s.tint * 30)},${Math.round(110 + s.tint * 50)},${(0.42 * alpha).toFixed(3)})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(230,220,255,${(0.7 * alpha).toFixed(3)})`; ctx.lineWidth = 1.1; ctx.stroke();
    }
  }

  // ---------------------------------------------------------------- 主角窗口的姿态（各镜头）
  function heroPose(t) {
    const L = (l, p) => PORT ? p : l;
    const restS = L(0.6, 0.62);
    if (t < S[3].start) {
      const x = t - (S[2].start + 0.03);
      const k = spring(x, 0.62, 6.5), kk = clamp(k);
      const sway = seg(t, S[2].start + 1.2, S[2].start + 2.2);
      return { x: 0, y: L(-40, -150) * U * k, z: lerp(-3600, 0, k), rx: lerp(16, 5, kk) + sway * 1.0 * Math.sin(0.7 * x + 1), ry: lerp(-40, -8, k) + sway * 1.8 * Math.sin(0.9 * x),
        rz: lerp(-5, 0, kk), s: restS * (1 + 0.04 * E.inOutSine(seg(t, S[2].start + 1.4, S[3].start))) };
    }
    if (t < S[4].start) {
      const x = t - S[3].start, k = E.outExpo(seg(x, 0, 0.6));
      let s = lerp(restS * 1.55, L(0.62, 0.66), k), ry = lerp(-14, 0, k) + 3.5 * E.inOutSine(seg(t, S[3].start + 0.6, S[4].start)) - 1.5;
      // 琥珀色阶段：每次呼吸，镜头轻轻推一下（数字放大跳动）
      let punch = 0;
      for (const c of CUES) if ((c.name === "amber_pulse" || c.name === "amber_enter") && t >= c.t) punch = Math.max(punch, Math.exp(-(t - c.t) / 0.16));
      for (const c of CUES) if (c.name === "tick" && c.where === "最后一秒" && t >= c.t) punch = Math.max(punch, 1.2 * Math.exp(-(t - c.t) / 0.16));
      s *= 1 + 0.035 * punch;
      const calm = seg(t, TL.K.examEnd, TL.K.examEnd + 1.2);
      return { x: 0, y: L(70, 150) * U, z: 0, rx: lerp(0, 9, k) - 3 * E.inOutSine(calm), ry, rz: 0, s: s * (1 - 0.02 * E.inOutSine(calm)) };
    }
    if (t < TL.K.jumpEnd + 0.04) { // 飞进壁纸：与桌面完全重合
      const k = E.inOutCubic(seg(t, S[4].start, TL.K.jumpEnd));
      const d = deskPose(t);
      const from = { x: 0, y: L(70, 150) * U, z: 260, rx: 9, ry: 2, rz: 0, s: L(0.62, 0.66) * 0.62 };
      return { x: lerp(from.x, d.x, k), y: lerp(from.y, d.y, k), z: lerp(from.z, d.z, k), rx: lerp(from.rx, d.rx, k), ry: lerp(from.ry, d.ry, k), rz: 0, s: lerp(from.s, d.s, k) };
    }
    // 第 7 镜结尾：代码线条重组后出现
    const k = spring(t - TERM.materialize, 0.7, 7);
    const exit = E.inCubic(seg(t, S[8].start - 0.05, S[8].start + 0.35));
    return { x: 0, y: L(-10, -60) * U, z: lerp(-200, 0, clamp(k)) - exit * 2400, rx: 4, ry: -6 + 3 * seg(t, TERM.materialize, S[8].start), rz: 0, s: L(0.56, 0.62) };
  }
  function deskPose(t) {
    const L = (l, p) => PORT ? p : l;
    const k = E.inOutCubic(seg(t, S[4].start, TL.K.jumpEnd));
    const drift = E.inOutSine(seg(t, TL.K.jumpEnd, S[5].start));
    let p = { x: 0, y: L(-24, -60) * U, z: lerp(-500, 0, k), rx: lerp(8, 3, k) - 1.5 * drift, ry: lerp(14, 7, k) - 11 * drift, rz: 0, s: L(0.74, 0.78) + 0.12 * drift };
    if (t >= S[5].start) { // 退到背景
      const r = E.outCubic(seg(t, S[5].start, S[5].start + 0.9));
      p = Object.assign(p, { z: -320 * r, ry: lerp(p.ry, 8, r), s: p.s * lerp(1, 1.05, r) });
    }
    return p;
  }
  function setPose(t) {
    const L = (l, p) => PORT ? p : l;
    const x = t - S[5].start;
    const k = spring(x, 0.66, 7.5);
    const restS = L(1.42, 1.26);
    let p = { x: lerp(W * 0.9, L(24, 0) * U, k), y: L(-12, -70) * U, z: lerp(-300, 0, clamp(k)), rx: 2 + 1.0 * Math.sin(x * 0.8), ry: lerp(32, -4, k) + 1.4 * Math.sin(x * 0.6), rz: lerp(4, 0, clamp(k)), s: restS };
    if (t >= S[6].start) { // 推近到考试卡片
      const z = E.outExpo(seg(t, S[6].start, S[6].start + 0.65));
      const target = cardsFocus();
      const zs = L(1.9, 1.86);
      // 让 target 点落在画面中下部
      const tx = -(target.x - 380) * zs, ty = -(target.y - 260) * zs + L(90, 140) * U;
      p = { x: lerp(p.x, tx, z), y: lerp(p.y, ty, z), z: 0, rx: lerp(p.rx, 1.5, z), ry: lerp(p.ry, -2.5, z) + 1.2 * Math.sin((t - S[6].start) * 0.7), rz: 0, s: lerp(restS, zs, z) };
    }
    return p;
  }
  let cardsFocusCache = null;
  function cardsFocus() {
    if (!cardsFocusCache) { const r = sdoc().getElementById("cards").getBoundingClientRect(); cardsFocusCache = { x: r.left + r.width / 2, y: r.top + 130 }; }
    return cardsFocusCache;
  }

  // ---------------------------------------------------------------- 光标
  function cursorPath() {
    // [时刻, 目标选择器或函数]：光标在点击前移动到目标
    return [
      [ACT.tabAppearance, "#tab-appearance"], [ACT.topMost, '[data-key="topMost"] .toggle'], [ACT.tabRemind, "#tab-remind"],
      [ACT.warnPlus, '[data-key="warnMinutes"] button[title="增加"]'], [ACT.tabWallpaper, "#tab-wallpaper"], [ACT.tabGeneral, "#tab-general"],
      [ACT.autoStart, '[data-key="autoStart"] .toggle'],
      [ACT.cardClick, () => { const c = physCard() || sq(".card.editing"); return c ? c.querySelector(".card-main, .ed-head") : null; }],
      [ACT.enter - 0.05, "#ed-subj"], [ACT.del, ".ed-del"], [ACT.undo, "#undo-btn"],
    ];
  }
  const cursorPts = new Map(); // 每个目标在点击时刻的本地坐标（第一次用到时记录，之后不变）
  function targetLocal(i, sel) {
    if (cursorPts.has(i)) return cursorPts.get(i);
    const e = typeof sel === "function" ? sel() : sq(sel);
    if (!e) return null;
    const r = e.getBoundingClientRect();
    const p = { x: r.left + r.width * (typeof sel === "string" && sel.includes("toggle") ? 0.5 : 0.5), y: r.top + r.height * 0.55 };
    return p;
  }
  function cursorState(t) {
    if (t < ACT.tabAppearance - 0.75 || t > ACT.restoreShow + 0.6) return null;
    const path = cursorPath();
    // 记录到达时刻的位置（点击时刻的布局）
    for (let i = 0; i < path.length; i++) if (!cursorPts.has(i) && t >= path[i][0] - 0.0001) { const p = targetLocal(i, path[i][1]); if (p) cursorPts.set(i, p); }
    let idx = path.findIndex(p => p[0] >= t);
    const live = (i) => cursorPts.get(i) || targetLocal(i, path[i][1]) || { x: 600, y: 400 };
    let pos;
    if (idx === 0) {
      const k = E.inOutCubic(seg(t, path[0][0] - 0.7, path[0][0]));
      const tgt = project(SET, live(0).x, live(0).y);
      pos = { x: lerp(W * 0.86, tgt.x, k), y: lerp(H * 1.05, tgt.y, k) };
    } else if (idx < 0) {
      const last = path.length - 1; pos = project(SET, live(last).x, live(last).y);
      const k = E.inCubic(seg(t, ACT.restoreShow, ACT.restoreShow + 0.6)); pos = { x: pos.x + k * W * 0.3, y: pos.y + k * H * 0.4 };
    } else {
      const a = path[idx - 1], z = path[idx];
      const depart = a[0] + 0.18, arrive = z[0] - 0.06;
      const k = E.inOutCubic(seg(t, depart, arrive));
      const pa = project(SET, live(idx - 1).x, live(idx - 1).y), pz = project(SET, live(idx).x, live(idx).y);
      // 微弧线
      const mx = (pa.x + pz.x) / 2, my = (pa.y + pz.y) / 2 - Math.hypot(pz.x - pa.x, pz.y - pa.y) * 0.12;
      const u = k, iu = 1 - u;
      pos = { x: iu * iu * pa.x + 2 * iu * u * mx + u * u * pz.x, y: iu * iu * pa.y + 2 * iu * u * my + u * u * pz.y };
    }
    let press = 0;
    for (const p of path) if (t >= p[0] && t < p[0] + 0.25) press = Math.max(press, Math.sin(seg(t, p[0], p[0] + 0.22) * Math.PI));
    return { x: pos.x, y: pos.y, press };
  }

  // ---------------------------------------------------------------- 绘制
  let CUES = [];
  function render(t) {
    const L = (l, p) => PORT ? p : l;
    // ---- 背景
    bctx.globalCompositeOperation = "source-over";
    bctx.drawImage(base, 0, 0);
    gbx.clearRect(0, 0, QW, QH); gfx.clearRect(0, 0, QW, QH);
    fctx.clearRect(0, 0, W, H);
    const inShot = (n) => t >= S[n].start && t < S[n].end;

    // 背景色块（缓慢游走）
    const wob = (f, p) => Math.sin(t * f + p);
    const bgA = t < S[2].start ? 0.25 * seg(t, 1.6, 4.6) : 1;
    qGlow(gbx, W * (0.30 + 0.06 * wob(0.21, 1)), H * (0.38 + 0.08 * wob(0.17, 2)), Math.max(W, H) * 0.5, PUR, 0.16 * bgA);
    qGlow(gbx, W * (0.74 + 0.06 * wob(0.19, 4)), H * (0.66 + 0.07 * wob(0.23, 0)), Math.max(W, H) * 0.45, BLU, 0.10 * bgA);
    if (t > S[5].start && t < S[7].start) qGlow(gbx, W * (0.55 + 0.2 * wob(0.31, 3)), H * (0.25 + 0.15 * wob(0.27, 1)), Math.max(W, H) * 0.42, TEAL, 0.14);

    // ---- 1 钩子：彗星、圆环、问句
    drawHook(t);

    // ---- 主角窗口
    const heroOn = inR(t, S[2].start, TL.K.jumpEnd + 0.034) || inR(t, TERM.materialize, S[8].start + 0.36);
    if (heroOn) {
      const p = heroPose(t);
      pose(HERO, p);
      // 镜面高光扫过
      HERO.el.querySelector(".sheen").style.backgroundPosition = (100 - ((t * 18) % 300)) + "% 0";
      // 落进壁纸时：边框收起
      const rimOff = t >= S[4].start && t < S[5].start ? E.inCubic(seg(t, TL.K.jumpEnd - 0.35, TL.K.jumpEnd)) : 0;
      for (const sel of [".rim", ".rim2", ".sheen"]) HERO.el.querySelector(sel).style.opacity = (1 - rimOff).toFixed(3);
      // 第 7 镜：扫描线显出
      const scanK = t >= TERM.materialize && t < S[8].start ? E.inOutCubic(seg(t, TERM.materialize, TERM.materialize + 0.42)) : 1;
      HERO.el.style.clipPath = scanK < 1 ? `inset(-30px -30px ${((1 - scanK) * (H + 60)).toFixed(1)}px -30px)` : "";
      const scan = HERO.el.querySelector(".scan");
      scan.style.visibility = scanK > 0 && scanK < 1 ? "inherit" : "hidden"; scan.style.top = (scanK * H) + "px";
      // 窗口后的光
      const c = project(HERO, W / 2, H / 2);
      qGlow(gbx, c.x, c.y + 40 * U, W * HERO.s * 0.8, PUR, 0.20);
    } else hide(HERO);

    // ---- 2 主角：秒数跳动的紫色光脉冲
    if (t >= S[2].start && t < S[3].start + 0.2) {
      let pulse = 0;
      for (const c of CUES) if (c.name === "tick" && c.where === "主角时钟" && t >= c.t) pulse = Math.max(pulse, Math.exp(-(t - c.t) / 0.24));
      const ss = heroLocal("ss");
      if (ss && pulse > 0.01) {
        const p = project(HERO, ss.x, ss.y);
        qGlow(gfx, p.x, p.y, 260 * U, PUR, 0.55 * pulse);
        qGlow(gbx, p.x, p.y, 520 * U, PUR, 0.35 * pulse);
      }
      // 圆环炸开：冲击波 + 粒子 + 闪光
      drawBurst(t);
      // 超宽描边大字缓慢滑过
      const k = seg(t, S[2].start, S[3].start);
      if (k > 0 && k < 1) { showText(T.out2, true); T.out2.style.transform = `translateX(${px(lerp(W * 0.25, -W * 0.25, k))})`; T.out2.style.opacity = (Math.min(1, k * 6, (1 - k) * 10)).toFixed(3); }
      else showText(T.out2, false);
    } else { showText(T.out2, false); drawBurst(t); }
    animPop(T.cap2, t, S[2].start + 1.6, S[3].start - 0.3, { stagger: PORT ? 0.06 : 0.035 });
    if (T.cap2b) animPop(T.cap2b, t, S[2].start + 1.85, S[3].start - 0.3, { stagger: 0.035 });

    // ---- 3 进度线：彗星粒子流、琥珀色呼吸
    if (inShot(3)) drawProgress(t);
    animShatterIn(T.lab3, t, S[3].start + 0.35, TL.amberStart - 0.25, 11);
    if (T.lab3b) animShatterIn(T.lab3b, t, S[3].start + 0.6, TL.amberStart - 0.25, 12);
    animPop(T.amb3, t, TL.amberStart + 0.05, TL.K.examEnd - 0.05, { stagger: 0.03 });
    animPop(T.speed, t, S[3].start + 0.4, TL.K.runEnd - 0.1, { stagger: 0.008, dur: 0.3, rise: 0.3 });

    // ---- 4 桌面
    const deskOn = t >= S[4].start && t < S[7].start;
    if (deskOn) {
      pose(DESK, deskPose(t));
      const wallOn = t >= TL.K.jumpEnd;
      $("wallwrap").style.visibility = wallOn ? "inherit" : "hidden";
      DESK.el.style.background = wallOn ? "#08080a" : "linear-gradient(160deg,#1b1530,#0d1020 60%,#101a26)";
      // 图标：落位后轻轻弹一下，视差
      const pop = t >= TL.K.jumpEnd ? Math.sin(seg(t, TL.K.jumpEnd, TL.K.jumpEnd + 0.4) * Math.PI) : 0;
      const par = DESK.ry;
      [...$("icons").children].forEach((d) => {
        const k = clamp(spring(t - (TL.K.jumpEnd + d.i * 0.05), 0.5, 13));
        const lift = t >= TL.K.jumpEnd ? 1 - k : 0;
        d.style.transform = `translate(${px(-par * 2.2)},${px(-lift * 14 + pop * -4)}) scale(${(1 + 0.06 * pop).toFixed(4)})`;
      });
      $("taskbar").style.transform = `translateX(${px(-par * 1.2)})`;
      const tt = new Date(TL.G(t) + 8 * 3600e3);
      const tray = $("traytime"); const tv = String(tt.getUTCHours()).padStart(2, "0") + ":" + String(tt.getUTCMinutes()).padStart(2, "0") + "<br>2026/12/14";
      if (tray.innerHTML !== tv) tray.innerHTML = tv;
      $("deskdim").style.opacity = (0.62 * E.outCubic(seg(t, S[5].start, S[5].start + 0.8))).toFixed(3);
      if (t < S[5].start) { const c = project(DESK, W / 2, H / 2); qGlow(gbx, c.x, c.y, Math.max(W, H) * 0.7, PUR, 0.25); }
      // 落位的一瞬间：一圈光
      const land = seg(t, TL.K.jumpEnd, TL.K.jumpEnd + 0.5);
      if (land > 0 && land < 1) { const c = project(DESK, W / 2, H / 2); qGlow(gfx, c.x, c.y, Math.max(W, H) * (0.3 + 0.6 * land), PUR, 0.35 * (1 - land)); }
    } else hide(DESK);
    const tagOn = t >= S[4].start && t < S[5].start;
    $("mocktag").style.visibility = tagOn ? "visible" : "hidden";
    if (tagOn) { $("mocktag").style.left = px(W - 190 * U); $("mocktag").style.top = px(30 * U); }
    animPop(T.cap4, t, TL.K.jumpEnd + 0.55, S[5].start - 0.3, { stagger: PORT ? 0.05 : 0.03 });
    if (T.cap4b) animPop(T.cap4b, t, TL.K.jumpEnd + 0.8, S[5].start - 0.3, { stagger: 0.03 });

    // ---- 5、6 设置窗口
    const setOn = t >= S[5].start && t < S[6].end;
    if (setOn) {
      pose(SET, setPose(t));
      const c = project(SET, 380, 260);
      qGlow(gbx, c.x, c.y, 900 * U * SET.s / 1.4, PUR, 0.25);
      drawClicks(t);
    } else hide(SET);
    animPop(T.cap5, t, S[5].start + 0.9, S[6].start - 0.25, { stagger: 0.03 });
    if (T.cap5b) animPop(T.cap5b, t, S[5].start + 1.1, S[6].start - 0.25, { stagger: 0.03 });
    // 第 6 镜的大字压在界面上：顶部加一条柔和的暗带，保证看得清
    const band = Math.min(seg(t, ACT.del + 0.1, ACT.del + 0.4), 1 - seg(t, S[7].start - 0.2, S[7].start));
    if (band > 0) { const g = fctx.createLinearGradient(0, 0, 0, H * 0.24); g.addColorStop(0, `rgba(8,8,12,${(0.86 * band).toFixed(3)})`); g.addColorStop(0.6, `rgba(8,8,12,${(0.6 * band).toFixed(3)})`); g.addColorStop(1, "rgba(8,8,12,0)"); fctx.fillStyle = g; fctx.fillRect(0, 0, W, H * 0.24); }
    animPop(T.lab6, t, ACT.del + 0.2, S[7].start - 0.2, { stagger: 0.05 });
    // 碎裂与倒带
    if (shards && t >= ACT.del && t < ACT.undo) { const age = t - ACT.del; drawShards(fctx, age, clamp(1 - (age - 0.35) / 0.45)); }
    if (shards && t >= ACT.undo && t < ACT.restoreShow) {
      const k = seg(t, ACT.undo, ACT.restoreShow), age = 0.75 * Math.pow(1 - k, 1.6);
      drawShards(fctx, age, clamp(0.25 + k));
      drawRewind(t, k);
    }
    if (t >= ACT.restoreShow && t < ACT.restoreShow + 0.6 && shards) {
      const k = seg(t, ACT.restoreShow, ACT.restoreShow + 0.6), r = shardsRect();
      const p = project(SET, r.x, r.y); qGlow(gfx, p.x, p.y, 380 * U * (0.6 + k), PUR, 0.6 * (1 - k));
    }
    animPop(T.rew, t, ACT.undo + 0.02, ACT.restoreShow - 0.05, { stagger: 0.01, dur: 0.2, out: 0.12 });
    // 光标
    const cs = setOn ? cursorState(t) : null;
    const cur = $("cursor");
    if (cs) { cur.style.visibility = "visible"; cur.style.transform = `translate(${px(cs.x - 3)},${px(cs.y - 3)}) scale(${(1.15 * U * (1 - 0.14 * cs.press)).toFixed(3)})`; }
    else cur.style.visibility = "hidden";

    // ---- 7 终端
    drawTerminal(t);
    animPop(T.cap7, t, TERM.codeStart + 0.15, S[8].start - 0.08, { stagger: 0.03 });
    if (T.cap7b) animPop(T.cap7b, t, TERM.codeStart + 0.35, S[8].start - 0.08, { stagger: 0.03 });

    // ---- 8 标签
    drawTags(t);

    // ---- 9 结尾
    drawEnd(t);

    // ---- 微尘
    const dustA = t < S[2].start ? 0.35 + 0.4 * seg(t, 0, 2) : t >= S[9].start ? 0.8 : 0.55;
    bctx.globalCompositeOperation = "lighter";
    for (const d of dust) {
      const x = ((d.x + d.vx * t * (1 + d.z)) % 1 + 1) % 1, y = ((d.y + d.vy * t * (0.6 + d.z)) % 1 + 1) % 1;
      const a = dustA * (0.25 + 0.35 * d.z) * (0.6 + 0.4 * Math.sin(t * 1.3 + d.ph));
      bctx.fillStyle = `rgba(210,195,255,${a.toFixed(3)})`;
      bctx.fillRect(x * W, y * H, d.s * d.z * U * 1.6, d.s * d.z * U * 1.6);
    }
    // ---- 光晕合成（四分之一尺寸 → 放大，加色混合）
    bctx.imageSmoothingEnabled = true; bctx.imageSmoothingQuality = "high";
    gtx.clearRect(0, 0, QW, QH); gtx.filter = "blur(6px)"; gtx.drawImage(gB, 0, 0); gtx.filter = "none";
    bctx.drawImage(gTmp, 0, 0, W, H);
    bctx.globalCompositeOperation = "source-over";
    fctx.save(); fctx.globalCompositeOperation = "lighter"; fctx.imageSmoothingEnabled = true; fctx.imageSmoothingQuality = "high";
    gtx.clearRect(0, 0, QW, QH); gtx.filter = "blur(4px)"; gtx.drawImage(gF, 0, 0); gtx.filter = "none";
    fctx.drawImage(gTmp, 0, 0, W, H); fctx.restore();
  }

  /** 主角时钟里某个元素的中心（本地坐标） */
  function heroLocal(id) {
    try {
      const e = frames.hero.document.getElementById(id); if (!e) return null;
      const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r };
    } catch (e) { return null; }
  }
  function shardsRect() { const xs = shards.list.map(s => s.mx), ys = shards.list.map(s => s.my); return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }; }

  // ---- 第 1 镜
  const RC = { x: W / 2, y: H * (PORT ? 0.40 : 0.37) }, RR = (PORT ? 165 : 150) * U;
  function cometAt(u) {
    const th0 = rad(118), r0 = RR * 1.35;
    const A3 = { x: RC.x + r0 * Math.cos(th0), y: RC.y + r0 * Math.sin(th0) };
    const tan = { x: Math.sin(th0), y: -Math.cos(th0) };
    const A0 = { x: -W * 0.08, y: H * 0.92 }, A1 = { x: W * 0.18, y: H * 1.02 }, A2 = { x: A3.x - tan.x * RR * 1.6, y: A3.y - tan.y * RR * 1.6 };
    if (u < 0.42) {
      const k = u / 0.42, ik = 1 - k;
      return { x: ik * ik * ik * A0.x + 3 * ik * ik * k * A1.x + 3 * ik * k * k * A2.x + k * k * k * A3.x, y: ik * ik * ik * A0.y + 3 * ik * ik * k * A1.y + 3 * ik * k * k * A2.y + k * k * k * A3.y, ring: -1 };
    }
    const k = (u - 0.42) / 0.58, th = th0 - Math.PI * 2 * k, r = RR * (1 + 0.35 * Math.pow(1 - k, 2));
    return { x: RC.x + r * Math.cos(th), y: RC.y + r * Math.sin(th), ring: k, th };
  }
  const cometU = (t) => E.inOutSine(seg(t, 0.25, 1.65));
  function ringStroke(ctx, r, a, w, from, to) {
    ctx.beginPath();
    if (from === null) ctx.arc(RC.x, RC.y, r, 0, Math.PI * 2); else ctx.arc(RC.x, RC.y, r, from, to, true);
    ctx.strokeStyle = `rgba(214,196,255,${a.toFixed(3)})`; ctx.lineWidth = w; ctx.stroke();
  }
  function drawHook(t) {
    if (t >= S[2].start + 0.02) { showText(T.q1, false); if (T.q2) showText(T.q2, false); return; }
    const u = cometU(t);
    // 彗星尾迹
    if (t > 0.2 && t < 1.95) {
      const fade = 1 - seg(t, 1.65, 1.95);
      const n = 120;
      fctx.lineCap = "round";
      let prev = null;
      for (let j = n; j >= 0; j--) {
        const uu = u - j * 0.0040; if (uu < 0) continue;
        const p = cometAt(uu);
        if (prev) {
          const k = 1 - j / n;
          fctx.strokeStyle = `rgba(${Math.round(lerp(157, 255, k * k))},${Math.round(lerp(107, 250, k * k))},255,${(k * k * 0.9 * fade).toFixed(3)})`;
          fctx.lineWidth = (0.6 + 5.5 * k * k) * U;
          fctx.beginPath(); fctx.moveTo(prev.x, prev.y); fctx.lineTo(p.x, p.y); fctx.stroke();
          if (j % 4 === 0) qGlow(gfx, p.x, p.y, (30 + 60 * k) * U, PUR, 0.20 * k * fade);
        }
        prev = p;
      }
      const h = cometAt(u);
      qGlow(gfx, h.x, h.y, 120 * U, WHITE, 0.55 * fade); qGlow(gfx, h.x, h.y, 280 * U, PUR, 0.5 * fade);
      streak(h.x, h.y, 520 * U, 0.55 * fade);
      fctx.fillStyle = `rgba(255,255,255,${fade.toFixed(3)})`; fctx.beginPath(); fctx.arc(h.x, h.y, 5 * U, 0, Math.PI * 2); fctx.fill();
      // 彗星头甩出的火花
      fctx.save(); fctx.globalCompositeOperation = "lighter";
      for (const q of sparks) {
        const age = t - q.t0; if (age < 0 || age > q.life || q.t0 > 1.62) continue;
        const p0 = cometAt(cometU(q.t0));
        const x = p0.x + q.vx * age * U, y = p0.y + q.vy * age * U + 40 * age * age * U;
        const a = (1 - age / q.life) * fade;
        fctx.fillStyle = `rgba(235,225,255,${a.toFixed(3)})`; fctx.fillRect(x, y, q.s * U, q.s * U);
      }
      fctx.restore();
    }
    // 圆环：彗星绕过的部分逐渐亮起
    const h = cometAt(u);
    if (h.ring >= 0) {
      const th0 = rad(118), done = t >= 1.65;
      const suck = seg(t, b(5.8), S[2].start);
      const r = RR * (1 - 0.22 * E.inCubic(suck));
      const breathe = done ? 0.85 + 0.15 * Math.sin((t - 1.65) * 4.2) : 0.7;
      const a = (0.35 + 0.65 * (done ? 1 : h.ring)) * breathe * (1 + 0.6 * suck);
      if (done) ringStroke(fctx, r, a, (3.2 + 2 * suck) * U, null);
      else ringStroke(fctx, RR, a * 0.8, 2.6 * U, th0, h.th);
      // 环上的光斑
      for (let i = 0; i < 18; i++) { const th = done ? -t * 1.4 - i * 0.35 : 0; if (!done) break; const p = { x: RC.x + r * Math.cos(th), y: RC.y + r * Math.sin(th) }; qGlow(gfx, p.x, p.y, 60 * U, PUR, 0.08); }
      qGlow(gfx, RC.x, RC.y, r * 2.6, PUR, 0.26 * a);
      // 圆环刚闭合：闪一下
      const flash = done ? Math.exp(-(t - 1.65) / 0.18) : 0;
      if (flash > 0.01) { qGlow(gfx, RC.x, RC.y, r * 3.5, WHITE, 0.35 * flash); streak(RC.x, RC.y, W * 0.7, 0.6 * flash); }
      if (suck > 0) streak(RC.x, RC.y, W * 0.35 * suck, 0.35 * suck);
      // 环上绕行的细小光点
      if (done) {
        fctx.save(); fctx.globalCompositeOperation = "lighter";
        for (let i = 0; i < 26; i++) {
          const th = -(t - 1.65) * (0.9 + (i % 5) * 0.22) - i * 0.9, rr = r + Math.sin(i * 7.3 + t * 2) * 7 * U;
          const a = (0.35 + 0.35 * Math.sin(i * 3.1 + t * 5)) * clamp((t - 1.65) / 0.4);
          fctx.fillStyle = `rgba(230,220,255,${a.toFixed(3)})`; fctx.fillRect(RC.x + rr * Math.cos(th), RC.y + rr * Math.sin(th), 2 * U, 2 * U);
        }
        fctx.restore();
      }
    }
    // 问句：逐字亮起，然后被圆环吸进去
    const lines = PORT ? [T.q1, T.q2] : [T.q1];
    let idx = 0;
    const tS = b(5.8);
    for (const el of lines) {
      if (t < 0.85) { showText(el, false); continue; }
      showText(el, true);
      el.chars.forEach((c) => {
        const i = idx++;
        const k = seg(t, 0.9 + i * 0.075, 0.9 + i * 0.075 + 0.4);
        const kk = E.outBack(k, 1.8);
        let x = 0, y = (1 - E.outCubic(k)) * 26 * U, s = lerp(1.35, 1, kk), op = clamp(k * 2.2), bl = (1 - E.outCubic(k)) * 12;
        const ks = seg(t, tS + i * 0.032, tS + i * 0.032 + 0.5);
        if (ks > 0) {
          const e = E.inCubic(ks);
          const sx = el.cx + c.ox, sy = el.cy + c.oy;
          let vx = sx - RC.x, vy = sy - RC.y; const ang = e * 0.55 * (vx > 0 ? 1 : -1);
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const rx = (vx * ca - vy * sa) * (1 - e), ry = (vx * sa + vy * ca) * (1 - e);
          x = RC.x + rx - sx; y += RC.y + ry - sy; s *= 1 - 0.92 * e; op *= 1 - e * e; bl += 7 * e;
        }
        setChar(c, x, y, s, op, bl);
      });
    }
  }
  const sparks = (() => { const r = rng(31); return Array.from({ length: 160 }, (_, i) => ({ t0: 0.3 + i * 0.0085, vx: (r() - 0.5) * 140, vy: (r() - 0.5) * 140, life: 0.3 + r() * 0.5, s: 1 + r() * 1.6 })); })();
  /** 横向的“变形镜头”光条（电影感） */
  function streak(x, y, len, a) {
    if (a <= 0.01) return;
    const g = fctx.createLinearGradient(x - len, y, x + len, y);
    g.addColorStop(0, "rgba(157,107,255,0)"); g.addColorStop(0.5, `rgba(225,210,255,${a.toFixed(3)})`); g.addColorStop(1, "rgba(157,107,255,0)");
    fctx.save(); fctx.globalCompositeOperation = "lighter"; fctx.fillStyle = g; fctx.fillRect(x - len, y - 1.2 * U, len * 2, 2.4 * U);
    fctx.globalAlpha = 0.35; fctx.fillRect(x - len * 0.6, y - 4 * U, len * 1.2, 8 * U); fctx.restore();
  }
  const burstP = (() => { const r = rng(99); return Array.from({ length: 260 }, () => ({ a: r() * Math.PI * 2, v: 300 + r() * 1300, s: 0.8 + r() * 2.4, w: r() })); })();
  function drawBurst(t) {
    const x = t - S[2].start;
    if (x < 0 || x > 1.6) return;
    const R0 = RR * 0.78;
    // 闪光
    qGlow(gfx, RC.x, RC.y, Math.max(W, H) * 0.9, WHITE, 0.55 * Math.exp(-x / 0.09));
    streak(RC.x, RC.y, W * 0.9, 0.8 * Math.exp(-x / 0.2));
    qGlow(gfx, RC.x, RC.y, Math.max(W, H) * 0.6, PUR, 0.45 * Math.exp(-x / 0.18));
    // 冲击波
    const k = E.outExpo(seg(x, 0, 0.9));
    const r = lerp(R0, Math.hypot(W, H) * 0.65, k), a = (1 - seg(x, 0, 0.9)) * 0.9;
    if (a > 0.01) { fctx.beginPath(); fctx.arc(RC.x, RC.y, r, 0, Math.PI * 2); fctx.strokeStyle = `rgba(214,196,255,${a.toFixed(3)})`; fctx.lineWidth = (2 + 10 * (1 - k)) * U; fctx.stroke(); }
    // 粒子
    fctx.save(); fctx.globalCompositeOperation = "lighter";
    for (const p of burstP) {
      const d = p.v * (1 - Math.exp(-x * 2.6)) / 2.6 * U, al = Math.max(0, 1 - x / (0.7 + p.w * 0.9));
      if (al <= 0) continue;
      const px2 = RC.x + Math.cos(p.a) * (R0 + d), py2 = RC.y + Math.sin(p.a) * (R0 + d);
      fctx.fillStyle = `rgba(${p.w > 0.7 ? "255,236,210" : "205,185,255"},${al.toFixed(3)})`;
      fctx.beginPath(); fctx.arc(px2, py2, p.s * U, 0, Math.PI * 2); fctx.fill();
    }
    fctx.restore();
  }

  // ---- 第 3 镜：进度线
  const streamP = (() => { const r = rng(5); return Array.from({ length: 900 }, (_, i) => ({ t0: TL.K.runStart + 0.1 + i * 0.0062, vx: -40 - r() * 160, vy: (r() - 0.5) * 70, life: 0.35 + r() * 0.6, s: 0.6 + r() * 1.8 })); })();
  let railCache = null;
  function rail() {
    if (railCache) return railCache;
    const e = frames.hero.document.getElementById("bar-rail"); if (!e) return null;
    const r = e.getBoundingClientRect(); if (r.width < 10) return null;
    railCache = { x: r.left, y: r.top + r.height / 2, w: r.width }; return railCache;
  }
  function progressAt(t) { const g = TL.G(t); return clamp((g - TL.hms(9, 0, 0)) / 7200e3); }
  function drawProgress(t) {
    const R = rail(); if (!R) return;
    const amber = t >= TL.amberStart && t < TL.K.examEnd;
    const ended = t >= TL.K.examEnd;
    const p = progressAt(t);
    const head = project(HERO, R.x + R.w * p, R.y);
    if (!ended) {
      const col = amber ? AMB : PUR;
      qGlow(gfx, head.x, head.y, 160 * U, col, 0.55);
      qGlow(gfx, head.x, head.y, 60 * U, WHITE, 0.35);
      // 粒子流：从进度线头部向后飘散
      fctx.save(); fctx.globalCompositeOperation = "lighter";
      for (const q of streamP) {
        const age = t - q.t0; if (age < 0 || age > q.life) continue;
        if (q.t0 > TL.K.examEnd) continue;
        const p0 = progressAt(q.t0);
        const lx = R.x + R.w * p0 + q.vx * age, ly = R.y + q.vy * age - 30 * age * age;
        const pt = project(HERO, lx, ly);
        const a = (1 - age / q.life) * 0.9;
        const am = q.t0 >= TL.amberStart;
        fctx.fillStyle = am ? `rgba(255,205,130,${a.toFixed(3)})` : `rgba(215,195,255,${a.toFixed(3)})`;
        fctx.fillRect(pt.x, pt.y, q.s * U * 1.4, q.s * U * 1.4);
      }
      fctx.restore();
    }
    if (amber || (t >= TL.K.examEnd && t < TL.K.examEnd + 0.6)) {
      let br = 0;
      for (const c of CUES) if ((c.name === "amber_pulse" || c.name === "amber_enter") && t >= c.t) br = Math.max(br, Math.exp(-Math.pow((t - c.t - 0.12) / 0.22, 2)));
      const fade = t >= TL.K.examEnd ? 1 - seg(t, TL.K.examEnd, TL.K.examEnd + 0.6) : 1;
      const c = project(HERO, W / 2, H / 2);
      qGlow(gbx, c.x, c.y, W * HERO.s * 0.9, AMB, (0.10 + 0.22 * br) * fade);
      qGlow(gfx, head.x, head.y, 300 * U, AMB, 0.35 * br * fade);
      const v = heroLocal("value"); if (v) { const pv = project(HERO, v.x, v.y); qGlow(gfx, pv.x, pv.y, 360 * U, AMB, 0.22 * br * fade); }
    }
    // 结束：一圈柔和的紫光扩散后归于安静
    const e = seg(t, TL.K.examEnd, TL.K.examEnd + 1.1);
    if (e > 0 && e < 1) { const c = project(HERO, W / 2, H * 0.45); qGlow(gbx, c.x, c.y, W * 0.5 * (0.6 + e), PUR, 0.3 * (1 - e)); }
  }

  // ---- 第 5、6 镜：点击光波
  function drawClicks(t) {
    const path = cursorPath();
    for (const p of path) {
      const x = t - p[0]; if (x < 0 || x > 0.7) continue;
      const cs = cursorState(p[0] + 0.001); if (!cs) continue;
      const k = E.outCubic(x / 0.7);
      fctx.beginPath(); fctx.arc(cs.x, cs.y, (8 + 70 * k) * U, 0, Math.PI * 2);
      fctx.strokeStyle = `rgba(214,196,255,${(0.85 * (1 - k)).toFixed(3)})`; fctx.lineWidth = (3 * (1 - k) + 0.8) * U; fctx.stroke();
      if (x < 0.5) { fctx.beginPath(); fctx.arc(cs.x, cs.y, (4 + 40 * k) * U, 0, Math.PI * 2); fctx.strokeStyle = `rgba(157,107,255,${(0.6 * (1 - k)).toFixed(3)})`; fctx.lineWidth = 2 * U; fctx.stroke(); }
      qGlow(gfx, cs.x, cs.y, 140 * U, PUR, 0.5 * (1 - k));
    }
  }
  function drawRewind(t, k) {
    // 倒带：横向的扫描条纹从下往上掠过
    fctx.save(); fctx.globalCompositeOperation = "lighter";
    const r = rng(Math.floor(t * 30));
    for (let i = 0; i < 26; i++) {
      const y = ((r() + (1 - k) * 1.3) % 1) * H, h = (1 + r() * 3) * U, a = 0.05 + r() * 0.12;
      fctx.fillStyle = `rgba(200,185,255,${a.toFixed(3)})`; fctx.fillRect(0, y, W, h);
    }
    fctx.restore();
    qGlow(gfx, W / 2, H / 2, Math.max(W, H) * 0.7, PUR, 0.12);
  }

  // ---- 第 7 镜：终端
  function drawTerminal(t) {
    if (t < S[7].start || t >= TERM.materialize + 0.25) { hide(TERMO); return; }
    const L = (l, p) => PORT ? p : l;
    const x = t - S[7].start;
    const k = spring(x, 0.6, 9), out = E.inBack(seg(t, TERM.assemble, TERM.assemble + 0.45), 1.4);
    pose(TERMO, { x: 0, y: L(-30, -80) * U, z: lerp(-700, 0, clamp(k)), rx: lerp(22, 5, clamp(k)) + 1.2 * Math.sin(x * 0.7), ry: lerp(-18, -4, k) + 1.5 * Math.sin(x * 0.5), rz: 0,
      s: (PORT ? 1 : 1) * (1 - 0.92 * out), op: 1 - clamp(out * 1.4) * 0 });
    TERMO.el.style.opacity = (1 - out).toFixed(3);
    const c = project(TERMO, TW / 2, THh / 2); qGlow(gbx, c.x, c.y, 900 * U, PUR, 0.3 * (1 - out));
    // 第 1 行：打字
    const n = Math.max(0, Math.min(TERM.prompt.length, Math.floor((t - TERM.typeStart) / TERM.charDt) + 1));
    const typed = t < TERM.typeStart ? "" : TERM.prompt.slice(0, n);
    if ($("t1txt").textContent !== typed) $("t1txt").textContent = typed;
    const entered = TERM.typeStart + TERM.prompt.length * TERM.charDt + 0.12;
    $("caret1").style.visibility = t < entered && (Math.floor(t * 2.2) % 2 === 0 || t > TERM.typeStart - 0.05) ? "visible" : "hidden";
    // 第 2 行：思考中 → 正在修改
    let l2 = "";
    if (t >= TERM.think && t < TERM.codeStart) { const d = Math.floor((t - TERM.think) / 0.18) % 3; l2 = '<span class="p">✻</span> <span class="cn dim">思考中' + ["·", "··", "···"][d] + "</span>"; }
    else if (t >= TERM.codeStart) l2 = '<span class="p">✻</span> <span class="cn dim">正在修改</span> <span class="f">src/ExamClock/Web/index.html</span>';
    if ($("t2").innerHTML !== l2) $("t2").innerHTML = l2;
    // 代码滚动
    const inner = $("codein"); const vis = t >= TERM.codeStart;
    $("code").style.visibility = vis ? "inherit" : "hidden";
    const lh = CF * 1.55, rowsV = PORT ? 22 : 9;
    if (vis) {
      const kk = E.inOutSine(seg(t, TERM.codeStart, TERM.codeEnd));
      const shown = Math.min(CODE.length, Math.floor(kk * CODE.length) + 1);
      const off = Math.max(0, shown - rowsV) * lh;
      inner.style.transform = `translateY(${px(-off)})`;
      [...inner.children].forEach((d, i) => { const o = i < shown ? (i === shown - 1 ? 0.55 : 1) : 0; if (d._o !== o) { d._o = o; d.style.opacity = o; } });
    }
    const l4 = t >= TERM.build ? '<span class="ok">✓</span> <span class="cn">构建成功</span>' : "";
    const l5 = t >= TERM.test ? '<span class="ok">✓</span> <span class="cn">测试通过</span>' : "";
    if ($("t4").innerHTML !== l4) $("t4").innerHTML = l4;
    if ($("t5").innerHTML !== l5) $("t5").innerHTML = l5;
    for (const [id, t0] of [["t4", TERM.build], ["t5", TERM.test]]) {
      const kk = seg(t, t0, t0 + 0.3);
      $(id).style.transform = `translateX(${px((1 - E.outBack(kk, 2)) * -30)})`;
      if (t >= t0 && t < t0 + 0.5) { const yy = id === "t4" ? 0 : 1; const pp = project(TERMO, 120, parseFloat($(id).style.top) + 16 + yy * 0); qGlow(gfx, pp.x, pp.y, 260 * U, "rgba(126,226,168,A)", 0.5 * (1 - seg(t, t0, t0 + 0.5))); }
    }
    const dots = TERMO.el.querySelectorAll(".dot");
    dots.forEach((d, i) => d.classList.toggle("on", t >= TERM.test && i === 0));
    // 代码线条重组成时钟界面
    if (t >= TERM.assemble) drawAssemble(t);
  }
  const ASM = (() => { const r = rng(17); return Array.from({ length: 40 }, (_, i) => ({ i, d: r() * 0.18, w: 0.4 + r() * 0.6, col: r() })); })();
  function drawAssemble(t) {
    const k0 = seg(t, TERM.assemble, TERM.materialize + 0.2);
    if (k0 >= 1) return;
    // 目标：主角窗口在第 7 镜的位置上，时钟界面的几行主要内容
    const hp = heroPose(TERM.materialize + 0.6); const ghost = Object.assign({}, HERO, hp, { w: W, h: H });
    const rows = [];
    const add = (y, x0, x1, n, wgt) => { for (let i = 0; i < n; i++) rows.push({ y: y + (i - (n - 1) / 2) * wgt * 0.35, x0, x1, wgt }); };
    add(H * 0.13, W * 0.36, W * 0.64, 1, 8);    // 考试名称
    add(H * 0.34, W * 0.12, W * 0.88, 9, 22);   // 大时间
    add(H * 0.55, W * 0.12, W * 0.88, 1, 10);   // 进度线
    add(H * 0.63, W * 0.35, W * 0.65, 1, 8);    // 日期
    add(H * 0.80, W * 0.18, W * 0.82, 4, 12);   // 考试卡片
    const tw = TERMO;
    fctx.save(); fctx.globalCompositeOperation = "lighter"; fctx.lineCap = "round";
    ASM.forEach((a, i) => {
      const row = rows[i % rows.length];
      const k = E.inOutCubic(seg(t, TERM.assemble + a.d, TERM.assemble + a.d + 0.48));
      // 起点：终端里第 i 行代码
      const sy = 22 + TF * 1.6 * 3 + 10 + (i % (PORT ? 22 : 9)) * CF * 1.55 + 12, sx0 = 70, sx1 = 70 + 520 * a.w;
      const termPose = Object.assign({}, tw);
      const s0 = project(termPose, sx0, sy), s1 = project(termPose, sx1, sy);
      const e0 = project(ghost, row.x0 + (row.x1 - row.x0) * (a.col * 0.3), row.y), e1 = project(ghost, row.x1 - (row.x1 - row.x0) * ((1 - a.col) * 0.3), row.y);
      const p0 = { x: lerp(s0.x, e0.x, k), y: lerp(s0.y, e0.y, k) - Math.sin(k * Math.PI) * 60 * U }, p1 = { x: lerp(s1.x, e1.x, k), y: lerp(s1.y, e1.y, k) - Math.sin(k * Math.PI) * 60 * U };
      const fade = 1 - seg(t, TERM.materialize + 0.05, TERM.materialize + 0.22);
      fctx.strokeStyle = `rgba(${a.col > 0.6 ? "196,168,255" : a.col > 0.3 ? "143,211,255" : "245,239,230"},${(0.9 * fade).toFixed(3)})`;
      fctx.lineWidth = lerp(2, Math.max(2, row.wgt * 0.35 * ghost.s), k) * U;
      fctx.beginPath(); fctx.moveTo(p0.x, p0.y); fctx.lineTo(p1.x, p1.y); fctx.stroke();
      if (i % 3 === 0) qGlow(gfx, (p0.x + p1.x) / 2, (p0.y + p1.y) / 2, 120 * U, PUR, 0.22 * fade);
    });
    fctx.restore();
  }

  // ---- 第 8 镜
  function drawTags(t) {
    const on = t >= S[8].start - 0.02 && t < b(69.6);
    const suck = seg(t, S[9].start, b(69.3));
    T.pills.forEach((el, i) => {
      const t0 = b(62.5 + i);
      if (!on || t < t0) { showText(el, false); return; }
      showText(el, true);
      const k = seg(t, t0, t0 + 0.5), kk = E.outBack(k, 2.6);
      let x = 0, y = (1 - E.outCubic(k)) * 50 * U, s = lerp(0.2, 1, kk), op = clamp(k * 3), rot = (1 - E.outCubic(k)) * (i - 1) * 8;
      if (suck > 0) { const e = E.inCubic(seg(suck, i * 0.08, 0.75 + i * 0.08)); x = (W / 2 - el.cx) * e; y += (RC2().y - el.cy) * e; s *= 1 - 0.95 * e; rot += e * 140 * (i - 1 || 1); op *= 1 - e * e; }
      el.style.transform = `translate(${px(x)},${px(y)}) rotate(${rot.toFixed(2)}deg) scale(${s.toFixed(4)})`;
      el.style.opacity = op.toFixed(3);
      el.style.filter = (suck > 0 ? `blur(${(4 * suck).toFixed(1)}px)` : "none");
      // 弹入时的一圈光
      const g = seg(t, t0, t0 + 0.6); if (g > 0 && g < 1) qGlow(gfx, el.cx, el.cy, 300 * U * (0.5 + g), PUR, 0.45 * (1 - g));
    });
    // 小字
    if (on && t >= b(64.9)) {
      showText(T.small8, true);
      const k = E.outCubic(seg(t, b(64.9), b(64.9) + 0.5));
      const e = E.inCubic(seg(suck, 0.25, 0.9));
      T.small8.style.transform = `translate(${px((W / 2 - T.small8.cx) * e)},${px((1 - k) * 20 * U + (RC2().y - T.small8.cy) * e)}) scale(${(1 - 0.95 * e).toFixed(4)})`;
      T.small8.style.opacity = (k * (1 - e)).toFixed(3);
      T.small8.style.clipPath = `inset(0 ${((1 - k) * 100).toFixed(1)}% 0 0)`;
      T.small8.chars.forEach(c => setChar(c, 0, 0, 1, 1, 0));
    } else showText(T.small8, false);
    // 描边大字滑过
    const k = seg(t, S[8].start, S[9].start + 0.5);
    if (on && k > 0 && k < 1) {
      showText(T.out8, true);
      const e = E.inCubic(seg(suck, 0, 0.8));
      T.out8.style.transform = `translateX(${px(lerp(W * 0.35, -W * 0.35, k))}) scale(${(1 - 0.9 * e).toFixed(3)})`; T.out8.style.opacity = (Math.min(1, k * 8) * (1 - e)).toFixed(3);
    } else showText(T.out8, false);
    if (t >= S[8].start && t < S[9].start + 0.8) qGlow(gbx, W / 2, H * 0.47, Math.max(W, H) * 0.6, PUR, 0.25 * (1 - suck));
  }
  const RC2 = () => ({ x: W / 2, y: H * (PORT ? 0.32 : 0.34) });

  // ---- 第 9 镜：结尾
  const inP = (() => { const r = rng(123); return Array.from({ length: 220 }, () => ({ a: r() * Math.PI * 2, d: 0.35 + r() * 0.8, s: 0.6 + r() * 2.2, w: r() })); })();
  function drawEnd(t) {
    const ec = $("endcard");
    if (t < S[9].start) { ec.style.visibility = "hidden"; for (const k of ["end1", "end2", "end3", "end4"]) showText(T[k], false); return; }
    const C = RC2();
    const L = (l, p) => PORT ? p : l;
    const ICON = L(250, 300) * U, faceR = ICON * 0.30;
    const tf = b(69.5);
    // 圆环收缩
    const kr = E.inOutCubic(seg(t, S[9].start, tf));
    const r = lerp(Math.max(W, H) * 0.55, faceR, kr);
    const morph = E.outCubic(seg(t, tf, tf + 0.45)); // 紫 → 白
    // 吸入的粒子
    if (t < tf + 0.1) {
      fctx.save(); fctx.globalCompositeOperation = "lighter";
      for (const p of inP) {
        const k = E.inCubic(seg(t, S[9].start + p.w * 0.25, tf));
        const d = lerp(Math.max(W, H) * p.d, faceR * 0.6, k);
        const x = C.x + Math.cos(p.a + k * 1.6) * d, y = C.y + Math.sin(p.a + k * 1.6) * d;
        fctx.fillStyle = `rgba(215,195,255,${(0.8 * (1 - k * k)).toFixed(3)})`; fctx.fillRect(x, y, p.s * U, p.s * U);
      }
      fctx.restore();
    }
    // 图标底板（深色圆角方块，弹性出现）
    const ks = spring(t - tf, 0.5, 11);
    if (t >= tf) {
      const sz = ICON * ks;
      fctx.save();
      fctx.shadowColor = "rgba(157,107,255,0.45)"; fctx.shadowBlur = 50 * U;
      fctx.fillStyle = "#15181C"; roundRect(fctx, C.x - sz / 2, C.y - sz / 2, sz, sz, sz * 0.23); fctx.fill();
      fctx.restore();
      fctx.strokeStyle = "rgba(255,255,255,0.10)"; fctx.lineWidth = 1.5 * U; roundRect(fctx, C.x - sz / 2, C.y - sz / 2, sz, sz, sz * 0.23); fctx.stroke();
    }
    // 圆环本体
    const col = `rgb(${Math.round(lerp(196, 242, morph))},${Math.round(lerp(168, 243, morph))},${Math.round(lerp(255, 245, morph))})`;
    fctx.beginPath(); fctx.arc(C.x, C.y, r, 0, Math.PI * 2); fctx.strokeStyle = col; fctx.lineWidth = lerp(4 * U, ICON * 0.056, kr); fctx.stroke();
    qGlow(gfx, C.x, C.y, r * 2.4 + 80 * U, PUR, 0.35 * (1 - morph * 0.6));
    // 指针
    if (t >= tf) {
      const kh = E.outBack(seg(t, tf + 0.08, tf + 0.55), 2.2);
      fctx.lineCap = "round"; fctx.lineWidth = ICON * 0.056;
      fctx.strokeStyle = "#F2F3F5"; fctx.beginPath(); fctx.moveTo(C.x, C.y); fctx.lineTo(C.x, C.y - faceR * 0.70 * kh); fctx.stroke();
      const ma = rad(lerp(-90, 30, kh));
      fctx.strokeStyle = "#9FB2D3"; fctx.beginPath(); fctx.moveTo(C.x, C.y); fctx.lineTo(C.x + Math.cos(ma) * faceR * 0.52 * clamp(kh), C.y + Math.sin(ma) * faceR * 0.52 * clamp(kh)); fctx.stroke();
      fctx.fillStyle = "#F2F3F5"; fctx.beginPath(); fctx.arc(C.x, C.y, ICON * 0.045 * clamp(kh * 1.5), 0, Math.PI * 2); fctx.fill();
      // 成形瞬间：闪光 + 一圈冲击
      const f = Math.exp(-(t - tf) / 0.16);
      qGlow(gfx, C.x, C.y, ICON * 2.5, WHITE, 0.45 * f);
      const sw = seg(t, tf, tf + 0.7);
      if (sw < 1) { fctx.beginPath(); fctx.arc(C.x, C.y, ICON * (0.5 + 1.6 * E.outCubic(sw)), 0, Math.PI * 2); fctx.strokeStyle = `rgba(214,196,255,${(0.5 * (1 - sw)).toFixed(3)})`; fctx.lineWidth = 2 * U; fctx.stroke(); }
      // 轻微呼吸的光
      qGlow(gbx, C.x, C.y, ICON * 3.2, PUR, 0.30 + 0.05 * Math.sin((t - tf) * 2));
    }
    // 文字
    animPop(T.end1, t, tf + 0.12, 99, { stagger: 0.06, dur: 0.5 });
    for (const [k, t0] of [["end2", tf + 0.28], ["end3", tf + 0.38], ["end4", tf + 0.48]]) {
      const el = T[k];
      if (t < t0) { showText(el, false); continue; }
      showText(el, true);
      const kk = E.outCubic(seg(t, t0, t0 + 0.5));
      el.style.transform = `translateY(${px((1 - kk) * 22 * U)})`; el.style.opacity = kk.toFixed(3);
      el.style.clipPath = `inset(-20% ${((1 - kk) * 50).toFixed(1)}% -20% ${((1 - kk) * 50).toFixed(1)}%)`;
      el.chars.forEach(c => setChar(c, 0, 0, 1, 1, 0));
    }
  }
  function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

  // ---------------------------------------------------------------- 对外接口
  let initP = null;
  async function seek(t, opts) {
    if (!initP) initP = init().then(() => { CUES = TL.cues(); setupActions(); });
    await initP;
    if (t < lastT - 1e-9) throw new Error("只能向前推进（t=" + t + "，上一帧 " + lastT + "）");
    advanceApps(t);
    if (!opts || opts.draw !== false) render(t);
    lastT = t;
    return true;
  }
  window.promo = {
    seek, W, H, PORT,
    cues: () => TL.cues(), beats: () => TL.beats(),
    info: () => INFO,
    /** 当前画面里能读到的真实界面状态（用于自检） */
    probe() {
      const hd = frames.hero && frames.hero.document, sd = frames.set && frames.set.document;
      const tx = (d, id) => { const e = d && d.getElementById(id); return e ? e.textContent : null; };
      const wd = frames.wall && frames.wall.document;
      return { wallTime: wd && (tx(wd, "hh") + ":" + tx(wd, "mm") + ":" + tx(wd, "ss")), hideStyle: !!(sd && sd.getElementById("promo-style") && sd.getElementById("promo-style").textContent),
        heroState: hd && hd.documentElement.dataset.state, heroTime: hd && (tx(hd, "hh") + ":" + tx(hd, "mm") + ":" + tx(hd, "ss")), heroValue: tx(hd, "value"), heroLabel: tx(hd, "label"),
        bar: hd && hd.getElementById("bar").className, barP: hd && hd.getElementById("bar").style.getPropertyValue("--p"),
        toast: sd && sd.getElementById("toast").className + " " + tx(sd, "toast-text"), undo: sd && sd.getElementById("undo").className + " " + tx(sd, "undo-text"),
        page: sd && tx(sd, "page-title"), cards: sd && [...sd.querySelectorAll(".card .subj")].map(e => e.textContent).join(","), hostSent: frames.set && (frames.set.__hostSent || []).length };
    },
  };
  // 浏览器里实时预览：?play=1（从 &from=秒 开始）
  if (Q.get("play")) {
    const from = +Q.get("from") || 0;
    let t0 = null;
    const loop = async (now) => { if (t0 === null) t0 = now - from * 1000; const t = Math.min(TL.DURATION, (now - t0) / 1000); await seek(t); if (t < TL.DURATION) requestAnimationFrame(loop); };
    seek(from).then(() => requestAnimationFrame(loop));
  }
})();
