/* =====================================================================
   分镜（9 个镜头）。所有画面都是时间 t 的函数。
   镜头切换点（秒）：0 / 3 / 7 / 12 / 16 / 21 / 24 / 27 / 29 / 32，全部落在 120 BPM 的节拍上（每拍 0.5 秒）。
   ===================================================================== */
"use strict";
(async function () {
  const { W, H, V, C, E, tw, inv, clamp, lerp, rng, bj } = P;
  const stage = document.getElementById("stage");
  stage.style.width = W + "px"; stage.style.height = H + "px";
  const world = document.getElementById("world");
  P.initCanvases();
  document.getElementById("vignette").style.background =
    "radial-gradient(" + (V ? "90% 70%" : "75% 85%") + " at 50% 48%, transparent 55%, rgba(0,0,0,0.38) 85%, rgba(0,0,0,0.62) 100%)";

  // 软件信息：直接取自 src/ExamClock/Models/AppInfo.cs 与 ExamClock.csproj（由 server.js 读出）
  const INFO = await (await fetch("/promo/appinfo.json")).json();
  await Promise.all([
    document.fonts.load('900 100px "PromoSans"', "桌面时钟"), document.fonts.load('400 100px "PromoSans"', "桌面时钟"),
    document.fonts.load('500 30px "PromoMono"', "abc"),
  ]);
  await document.fonts.ready;

  // 真实代码片段（终端镜头里滚动的代码）：运行时直接从项目源文件里截取
  async function snippet(url, marker, n) {
    const txt = await (await fetch(url)).text();
    const lines = txt.split("\n");
    const i = lines.findIndex(l => l.includes(marker));
    if (i < 0) return [];
    const base = lines[i].match(/^\s*/)[0].length;
    return lines.slice(i, i + n).map(l => l.slice(Math.min(base, l.match(/^\s*/)[0].length)).replace(/\t/g, "  "));
  }
  const CODE = [
    { file: "src/ExamClock/Web/index.html", lines: await snippet("/src/ExamClock/Web/index.html", "function computeExam(now, c)", 32) },
    { file: "src/ExamClock/Models/ExamRules.cs", lines: await snippet("/src/ExamClock/Models/ExamRules.cs", "public static string? Validate(", 22) },
    { file: "src/ExamClock/Web/index.html", lines: await snippet("/src/ExamClock/Web/index.html", "function setSeconds(text)", 17) },
  ];

  // 演示用的考试安排（与项目文档截图一致）
  const EXAMS = [
    { date: "2026-12-07", subject: "数学", start: "09:00", end: "11:00" },
    { date: "2026-12-07", subject: "英语", start: "14:30", end: "16:30" },
    { date: "2026-12-07", subject: "物理", start: "16:50", end: "18:20" },
  ];
  // 时钟画面用当天两场（英语是当天最后一场，结束后显示“考试结束”）；设置窗口里多一场物理，用来演示修改和删除
  const CLOCK_EXAMS = EXAMS.slice(0, 2);
  const CLOCK_CFG = { theme: "dark", examTitle: "2026年期末考试", roomNo: "12", examEnabled: true, warnMinutes: 15, showUpcoming: true, effects: true, exams: CLOCK_EXAMS };
  const setupClock = async (win) => { win.examClock.applyConfig(CLOCK_CFG); };

  const fx = P.fx.ctx, back = P.back.ctx, gl = P.glowRawCtx;
  const RAD = Math.PI / 180, TAU = Math.PI * 2;
  const rgba = (rgb, a) => "rgba(" + rgb + "," + a.toFixed(3) + ")";

  // ---------------- 通用：悬浮窗口 ----------------
  function makeWin(w, h, o = {}) {
    const root = P.el("div", "win3d");
    root.style.width = w + "px"; root.style.height = h + "px";
    root.style.marginLeft = (-w / 2) + "px"; root.style.marginTop = (-h / 2) + "px";
    const shadow = P.el("div", "wshadow", root); shadow.style.backgroundImage = "url(" + P.shadowURL() + ")";
    const slab = P.el("div", "wslab", root);
    const body = P.el("div", "wbody", root);
    if (o.radius !== undefined) { body.style.borderRadius = o.radius + "px"; slab.style.borderRadius = (o.radius + 2) + "px"; }
    const k = o.ovScale || 2;
    const ov = P.el("canvas", "ov", body); ov.width = w * k; ov.height = h * k; ov.style.width = w + "px"; ov.style.height = h + "px";
    const sheen = P.el("div", "wsheen", body);
    const dim = P.el("div", "", body); dim.style.cssText = "position:absolute;inset:0;background:#000;opacity:0;pointer-events:none";
    return { root, shadow, slab, body, ov, ovx: ov.getContext("2d"), k, sheen, dim, w, h };
  }
  function place(win, o) {
    const t = "translate3d(" + (o.x || 0).toFixed(2) + "px," + (o.y || 0).toFixed(2) + "px," + (o.z || 0).toFixed(2) + "px) rotateX(" + (o.rx || 0).toFixed(3) + "deg) rotateY(" +
      (o.ry || 0).toFixed(3) + "deg) rotateZ(" + (o.rz || 0).toFixed(3) + "deg) scale(" + (o.s || 1).toFixed(4) + ")";
    P.css(win.root, { transform: t, opacity: String(o.o === undefined ? 1 : o.o) });
  }
  function clearOv(win) { const c = win.ovx; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, win.ov.width, win.ov.height); c.setTransform(win.k, 0, 0, win.k, 0, 0); }
  function sheen(win, a) { P.css(win.sheen, { "--a": a.toFixed(1) + "%" }); win.sheen.style.setProperty("--a", a.toFixed(1) + "%"); }

  // 原创鼠标指针
  function drawCursor(c, x, y, s = 1, press = 0) {
    c.save(); c.translate(x, y); c.scale(s * (1 - press * 0.12), s * (1 - press * 0.12));
    c.beginPath(); c.moveTo(0, 0); c.lineTo(0, 19); c.lineTo(4.6, 14.6); c.lineTo(7.8, 21.6); c.lineTo(10.8, 20.3); c.lineTo(7.7, 13.5); c.lineTo(13.6, 13.5); c.closePath();
    c.shadowColor = "rgba(0,0,0,0.45)"; c.shadowBlur = 6; c.shadowOffsetY = 2;
    c.fillStyle = "#fff"; c.fill(); c.shadowColor = "transparent";
    c.lineWidth = 1.3; c.strokeStyle = "#16161c"; c.stroke();
    c.restore();
  }
  // 点击光波
  function ripple(c, x, y, age, rgb = C.purpleRGB, size = 46) {
    if (age < 0 || age > 0.7) return;
    const k = age / 0.7;
    c.save();
    c.globalCompositeOperation = "lighter";
    const r = 6 + size * E.outCubic(k);
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(rgb, 0.35 * (1 - k))); g.addColorStop(1, rgba(rgb, 0));
    c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    c.lineWidth = 2.2 * (1 - k) + 0.4; c.strokeStyle = rgba(rgb, 0.9 * (1 - k));
    c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke();
    c.lineWidth = 1.2 * (1 - k); c.strokeStyle = rgba("255,255,255", 0.7 * (1 - k));
    c.beginPath(); c.arc(x, y, r * 0.62, 0, TAU); c.stroke();
    c.restore();
  }
  // 自动缩小字号，保证一行文字不超出画面
  function fit(str, size, weight, maxW) {
    const L = P.chars(str, size, weight);
    return L.width > maxW ? Math.floor(size * maxW / L.width) : size;
  }
  // 逐字弹入
  const popEach = (t, t0, stagger, dur = 0.5, rise = 40) => (i) => {
    const s0 = t0 + i * stagger, k = inv(s0, s0 + dur, t);
    if (k <= 0) return { a: 0 };
    return { s: lerp(0.4, 1, E.outBack(k, 2.2)), dy: (1 - E.outCubic(k)) * rise, a: E.outCubic(inv(s0, s0 + dur * 0.35, t)), blur: (1 - E.outCubic(k)) * 8 };
  };
  // 底部字幕背后的暗带
  function band(y0, y1, a = 0.75) {
    const g = fx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, "rgba(8,8,10,0)"); g.addColorStop(0.45, "rgba(8,8,10," + a + ")"); g.addColorStop(1, "rgba(8,8,10," + a + ")");
    fx.fillStyle = g; fx.fillRect(0, y0, W, y1 - y0);
  }
  // 光环（第 1 镜和第 9 镜）
  function drawRing(cx, cy, r, a0, a1, o = {}) {
    const lw = o.lw || 3, bright = o.bright === undefined ? 1 : o.bright, seg = 48;
    const span = a1 - a0;
    if (span <= 0.001) return;
    for (const c of [fx, gl]) {
      c.save(); c.lineCap = "round";
      for (let i = 0; i < seg; i++) {
        const u0 = i / seg, u1 = (i + 1) / seg;
        const fresh = o.fade ? Math.pow(u1, 0.7) : 1;
        c.strokeStyle = o.color || rgba(C.purpleRGB, clamp((0.35 + 0.65 * fresh) * bright));
        c.lineWidth = c === gl ? lw * 3.2 : lw;
        c.beginPath(); c.arc(cx, cy, r, a0 + span * u0, a0 + span * u1 + 0.01); c.stroke();
      }
      c.restore();
    }
  }
  function glowDot(c, x, y, r, rgb, a) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(rgb, a)); g.addColorStop(0.35, rgba(rgb, a * 0.45)); g.addColorStop(1, rgba(rgb, 0));
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // =====================================================================
  // 镜头 1：钩子（0～3 秒）——光点拖出彗星尾迹，绕成光环；问句逐字亮起后被光环吸入
  // =====================================================================
  const R1 = V ? 200 : 170, C1 = { x: W / 2, y: V ? 760 : H * 0.40 };
  const S1 = (() => {
    const S = { x: -0.08 * W, y: V ? 0.30 * H : 0.88 * H };
    const c1 = V ? { x: 0.95 * W, y: 0.08 * H } : { x: 0.30 * W, y: 0.02 * H };
    const c2 = { x: C1.x - 1.6 * R1, y: C1.y - R1 };
    const E0 = { x: C1.x, y: C1.y - R1 };
    const T0 = 0.12, T1 = 1.0, T2 = 1.72;
    const bez = (u) => {
      const m = 1 - u;
      return { x: m * m * m * S.x + 3 * m * m * u * c1.x + 3 * m * u * u * c2.x + u * u * u * E0.x,
               y: m * m * m * S.y + 3 * m * m * u * c1.y + 3 * m * u * u * c2.y + u * u * u * E0.y };
    };
    const ang = (t) => -Math.PI / 2 + TAU * E.outCubic(inv(T1, T2, t));
    const head = (t) => {
      if (t <= T1) return bez(Math.pow(inv(T0, T1, t), 1.45));
      const a = ang(t); return { x: C1.x + R1 * Math.cos(a), y: C1.y + R1 * Math.sin(a) };
    };
    const lines = V ? [{ s: "考试时，", y: 1250, size: 118 }, { s: "你盯着哪块表？", y: 1395, size: 118 }]
                    : [{ s: "考试时，你盯着哪块表？", y: H * 0.80, size: 100 }];
    const HL = new Set(["哪", "块", "表"]);
    const total = lines.reduce((n, l) => n + [...l.s].length, 0);
    return { T0, T1, T2, head, ang, lines, HL, total };
  })();

  function drawHook(t) {
    const { T0, T1, T2, head, lines, HL, total } = S1;
    P.drawDust(back, t, { alpha: tw(t, 0, 0.6, 0, 1) });
    // 尾迹
    if (t > T0 && t < T2 + 0.35) {
      const N = 46, dt = 0.0055;
      const pts = [];
      for (let j = 0; j < N; j++) { const tt = Math.min(t, T2) - j * dt; if (tt < T0) break; pts.push(head(tt)); }
      const fadeOut = 1 - inv(T2, T2 + 0.35, t);
      for (const c of [fx, gl]) {
        c.save(); c.lineCap = "round"; c.globalCompositeOperation = "lighter";
        for (let j = pts.length - 2; j >= 0; j--) {
          const k = 1 - j / N;
          c.strokeStyle = j < 3 ? rgba("255,255,255", 0.95 * fadeOut) : rgba(C.purpleRGB, Math.pow(k, 1.6) * fadeOut);
          c.lineWidth = (c === gl ? 16 : 1.2 + 6 * Math.pow(k, 2));
          c.beginPath(); c.moveTo(pts[j + 1].x, pts[j + 1].y); c.lineTo(pts[j].x, pts[j].y); c.stroke();
        }
        c.restore();
      }
      if (pts.length && t < T2 + 0.05) {
        const h = pts[0];
        glowDot(fx, h.x, h.y, 26, "255,255,255", 0.9 * fadeOut);
        glowDot(gl, h.x, h.y, 90, C.purpleRGB, 1.0 * fadeOut);
      }
      // 溅出的火花
      fx.save(); fx.globalCompositeOperation = "lighter";
      const r = rng(11);
      for (let k = 0; ; k++) {
        const ts = T0 + k / 90; if (ts > Math.min(t, T2)) break;
        const ang = r() * TAU, sp = 20 + r() * 90, life = 0.35 + r() * 0.45, sz = 0.6 + r() * 1.6;
        const age = t - ts; if (age > life) continue;
        const p = head(ts), q = age / life;
        fx.fillStyle = rgba(r() > 0.3 ? C.purpleRGB : C.creamRGB, (1 - q) * 0.9);
        fx.beginPath(); fx.arc(p.x + Math.cos(ang) * sp * age, p.y + Math.sin(ang) * sp * age + 30 * age * age, sz, 0, TAU); fx.fill();
      }
      fx.restore();
    }
    // 光环
    let absorbed = 0;
    let g = 0;
    const charInfo = [];
    for (const L of lines) {
      const lay = P.chars(L.s, L.size, 800, 6);
      const x0 = W / 2 - lay.width / 2;
      lay.list.forEach((c) => { charInfo.push({ x: x0 + c.x + c.w / 2, y: L.y - L.size * 0.36, g: g++ }); });
    }
    const suckStart = (gi) => 2.08 + gi * 0.036;
    for (const ci of charInfo) if (inv(suckStart(ci.g), suckStart(ci.g) + 0.46, t) > 0.92) absorbed++;
    const ab = absorbed / total;
    const pre = inv(2.72, 3.0, t);
    const rr = R1 * (1 + 0.10 * Math.sin(Math.PI * Math.min(1, pre * 1.6)) - 0.22 * E.inCubic(pre));
    if (t > T1) {
      const a1 = t < T2 ? S1.ang(t) : -Math.PI / 2 + TAU;
      const pulse = t > T2 ? 0.08 * Math.sin((t - T2) * 9) : 0;
      drawRing(C1.x, C1.y, rr, -Math.PI / 2, a1, { lw: 3 + 4 * ab + 6 * pre, bright: 0.75 + pulse + 0.25 * ab + pre, fade: t < T2 });
      if (t > T2) { glowDot(gl, C1.x, C1.y, rr * 1.6, C.purpleRGB, 0.10 + 0.3 * ab + 0.6 * pre); }
      if (pre > 0) glowDot(fx, C1.x, C1.y, rr * 0.8, "255,255,255", 0.5 * E.inCubic(pre));
    }
    // 问句：逐字亮起，然后被光环吸入
    fx.save();
    fx.textAlign = "center"; fx.textBaseline = "middle";
    let gi = 0;
    for (const L of lines) {
      fx.font = "800 " + L.size + "px " + P.FONT;
      gl.font = fx.font; gl.textAlign = "center"; gl.textBaseline = "middle";
      for (const ch of [...L.s]) {
        const ci = charInfo[gi];
        const ta = 0.92 + gi * (V ? 0.085 : 0.078);
        const k = inv(ta, ta + 0.5, t);
        const ss = suckStart(gi), u0 = inv(ss, ss + 0.46, t);
        gi++;
        if (k <= 0 || u0 >= 1) continue;
        const col = HL.has(ch) ? C.purple : C.cream;
        const samples = u0 > 0 ? 5 : 1;
        for (let j = 0; j < samples; j++) {
          if (j > 0 && u0 - j * 0.03 <= 0.02) break;
          const u = E.inCubic(clamp(u0 - j * 0.03));
          const vx = ci.x - C1.x, vy = ci.y - C1.y, rot = u * 2.6, m = Math.pow(1 - u, 1.15);
          const px = C1.x + (vx * Math.cos(rot) - vy * Math.sin(rot)) * m;
          const py = C1.y + (vx * Math.sin(rot) + vy * Math.cos(rot)) * m;
          const s = lerp(1.9, 1, E.outCubic(k)) * lerp(1, 0.08, u);
          const a = E.outCubic(inv(ta, ta + 0.22, t)) * (1 - E.inCubic(u)) / (samples > 1 ? (j + 1) * 0.75 : 1);
          const blur = (1 - E.outCubic(k)) * 12;
          fx.save(); fx.translate(px, py + (1 - E.outCubic(k)) * 26); fx.rotate(u * 3.2); fx.scale(s, s);
          fx.globalAlpha = clamp(a); if (blur > 0.4) fx.filter = "blur(" + blur.toFixed(1) + "px)";
          fx.fillStyle = col; fx.fillText(ch, 0, 0); fx.restore();
          if (j === 0) {
            const flash = Math.max(0, 1 - inv(ta, ta + 0.6, t)) * 0.9 + (HL.has(ch) ? 0.35 : 0.12) + u * 0.8;
            gl.save(); gl.translate(px, py); gl.scale(s, s); gl.globalAlpha = clamp(flash * (1 - E.inCubic(u)));
            gl.fillStyle = HL.has(ch) ? C.purple : "#fff"; gl.fillText(ch, 0, 0); gl.restore();
          }
        }
      }
    }
    fx.restore();
  }

  // =====================================================================
  // 镜头 2～3：主角（真实时钟界面）
  // =====================================================================
  const HW = V ? 940 : 1280, HH = V ? 1000 : 720;
  const hero = makeWin(HW, HH);
  // 第 3 镜的时间压缩：14:30 开考的英语（2 小时），约 3.7 秒跑完全程；最后 15 分钟放慢一些
  const MAP3 = P.monotone([7.0, 7.3, 9.0, 9.8, 11.0], [-1.5, 0, 75 * 60, 105 * 60, 7200]);
  const heroTime = (t) => t < 7 ? bj(9, 41, 24, 400) + (t - 3) * 1000
    : t < 11.0 ? bj(14, 30) + MAP3(t) * 1000 : bj(16, 30) + (t - 11.0) * 1000;
  const A_hero = new P.Actor({ src: "/src/ExamClock/Web/index.html", w: HW, h: HH, host: hero.body, start: 3.0, appTime: heroTime, setup: setupClock, catchUp: 2500 });

  function heroPose(t) {
    // 第 2 镜：从景深里推到画面中央，带 3D 倾斜，然后缓慢转动
    const k = inv(3.0, 3.95, t);
    const base = { x: 0, y: V ? -130 : -40, s: V ? 0.92 : 0.98 };
    let p = {
      x: base.x, y: base.y, s: base.s,
      z: lerp(-3400, 0, E.spring(k, 0.55, 11)),
      ry: lerp(-42, -11, E.outCubic(k)), rx: lerp(26, 7, E.outCubic(k)), rz: lerp(-9, 0, E.outCubic(k)),
    };
    if (t > 3.95) { const d = Math.min(t, 7.0) - 3.95; p.ry += d * 1.9; p.rx -= d * 1.0; p.z += d * 22; }
    if (t < 6.9) return p;
    // 第 3 镜：镜头推近进度线，跟着彗星头走；琥珀色阶段对准剩余时间；结束后拉回
    const bar = A_hero.rect("#bar-track"), val = A_hero.rect("#value"), time = A_hero.rect("#time");
    const pv = A_hero.loaded ? parseFloat(A_hero.doc.getElementById("bar").style.getPropertyValue("--p") || "0") : 0;
    const center = { x: HW / 2, y: HH / 2 };
    let F = center, s = p.s, ty = 0;
    const sBar = V ? 1.12 : 1.34;
    if (bar) {
      const Fbar = { x: bar.x + lerp(0.44, 0.56, pv) * bar.w, y: V ? (bar.cy + time.cy) / 2 + 60 : (bar.cy + (val ? val.cy : bar.cy)) / 2 - 30 };
      const kA = E.inOutCubic(inv(6.9, 7.3, t));
      F = { x: lerp(center.x, Fbar.x, kA), y: lerp(center.y, Fbar.y, kA) };
      s = lerp(p.s, sBar + (t - 7.3) * 0.05 * (t > 7.3), kA);
      if (val) {
        const head = { x: bar.x + pv * bar.w, y: bar.cy };
        // 琥珀色阶段：整个窗口都在画面里（时间、进度线、剩余时间同时看得见）
        const Fv = { x: center.x, y: V ? (time.y + val.y + val.h) / 2 : center.y + 10 };
        const sv = V ? Math.min(1.12, (H * 0.6) / Math.max(1, (val.y + val.h) - time.y)) : 1.2;
        const kC = E.outExpo(inv(9.8, 10.1, t)) * (1 - E.inOutCubic(inv(11.0, 11.65, t)));
        F = { x: lerp(F.x, Fv.x, kC), y: lerp(F.y, Fv.y, kC) };
        s = lerp(s, sv, kC);
        // 琥珀色阶段：每拍（0.25 秒）一次放大跳动
        if (t >= 9.8 && t < 11.0) { const ph = ((t - 9.8) % 0.25) / 0.25; s *= 1 + 0.045 * Math.pow(1 - ph, 3); }
      }
      const kD = E.inOutCubic(inv(11.0, 11.65, t));
      F = { x: lerp(F.x, center.x, kD), y: lerp(F.y, center.y, kD) };
      s = lerp(s, base.s, kD);
      ty = 0;
    }
    const kR = E.inOutCubic(inv(6.9, 7.3, t));
    p.ry = lerp(p.ry, -3, kR); p.rx = lerp(p.rx, 2, kR); p.z = lerp(p.z, 0, kR);
    if (t > 11.0) { const kD = E.inOutCubic(inv(11.0, 11.65, t)); p.ry = lerp(-3, -6, kD); p.rx = lerp(2, 4, kD); }
    // 镜头 3 → 4：缩放穿越
    const kZ = E.inExpo(inv(11.75, 12.0, t));
    s *= 1 + 5 * kZ;
    p.s = s;
    const yOff = lerp(lerp(base.y, V ? -60 : 0, E.inOutCubic(inv(6.9, 7.3, t))), base.y, E.inOutCubic(inv(11.0, 11.65, t)));
    p.x = -s * (F.x - center.x);
    p.y = yOff - s * (F.y - center.y) + ty;
    return p;
  }

  function drawHeroOverlay(t) {
    const c = hero.ovx; clearOv(hero);
    if (!A_hero.loaded) return;
    const A = heroTime(t);
    // 秒数跳动时的紫色光脉冲（第 2 镜，实时 1:1）
    if (t < 7.0) {
      const ss = A_hero.rect("#ss");
      const ph = (((A - 8) % 1000) + 1000) % 1000 / 1000;
      if (ss && ph < 0.85) {
        const k = ph / 0.85, x = ss.cx, y = ss.cy;
        c.save(); c.globalCompositeOperation = "lighter";
        glowDot(c, x, y, ss.h * (0.7 + 1.2 * E.outCubic(k)), C.purpleRGB, 0.42 * Math.pow(1 - k, 2));
        c.lineWidth = 2 * (1 - k); c.strokeStyle = rgba(C.purpleRGB, 0.6 * Math.pow(1 - k, 2));
        c.beginPath(); c.ellipse(x, y, ss.w * (0.55 + 0.35 * E.outCubic(k)), ss.h * (0.45 + 0.3 * E.outCubic(k)), 0, 0, TAU); c.stroke();
        c.restore();
      }
    }
    // 第 3 镜：进度线彗星头的光、火花，琥珀色呼吸
    if (t >= 7.0) {
      const bar = A_hero.rect("#bar-track");
      const barEl = A_hero.doc.getElementById("bar");
      if (!bar || !barEl || barEl.hidden) return;
      const pv = parseFloat(barEl.style.getPropertyValue("--p") || "0");
      const warn = barEl.classList.contains("warn"), ended = barEl.classList.contains("end");
      const rgb = warn ? C.amberRGB : C.purpleRGB;
      const hx = bar.x + pv * bar.w, hy = bar.cy;
      const calm = 1 - inv(11.0, 11.5, t);
      c.save(); c.globalCompositeOperation = "lighter";
      if (!ended && pv > 0) {
        const breath = warn ? 0.55 + 0.45 * Math.sin((t - 9.8) * TAU * 2 - Math.PI / 2) : 1;
        glowDot(c, hx, hy, 70 + 30 * breath, rgb, 0.55 * breath + 0.15);
        glowDot(c, hx, hy, 14, "255,255,255", 0.9);
        // 沿着已走过的进度线的光带
        const g = c.createLinearGradient(bar.x, 0, hx, 0);
        g.addColorStop(0, rgba(rgb, 0)); g.addColorStop(1, rgba(rgb, (warn ? 0.18 + 0.3 * breath : 0.22)));
        c.fillStyle = g; c.fillRect(bar.x, hy - 16, Math.max(0, hx - bar.x), 32);
        // 火花
        const r = rng(5);
        for (let k = 0; ; k++) {
          const ts = 7.3 + k / 75; if (ts > Math.min(t, 11.0)) break;
          const life = 0.3 + r() * 0.5, a = -Math.PI + (r() - 0.5) * 1.6, sp = 60 + r() * 220, sz = 0.8 + r() * 1.8, up = r() - 0.5;
          const age = t - ts; if (age > life) continue;
          const pts = clamp(MAP3(ts) / 7200), x0 = bar.x + pts * bar.w;
          const q = age / life, wcol = MAP3(ts) >= 105 * 60 ? C.amberRGB : C.purpleRGB;
          c.fillStyle = rgba(r() > 0.25 ? wcol : "255,255,255", (1 - q) * 0.95);
          c.beginPath(); c.arc(x0 + Math.cos(a) * sp * age * 0.6, hy + up * sp * age * 0.8 + 40 * age * age, sz, 0, TAU); c.fill();
        }
      }
      if (warn && !ended) {
        // 剩余时间背后的琥珀色呼吸光（宣传片加的效果，软件里只是变色）
        const val = A_hero.rect("#value");
        const breath = 0.5 + 0.5 * Math.sin((t - 9.8) * TAU * 2 - Math.PI / 2);
        if (val) glowDot(c, val.cx, val.cy, val.w * 0.75, C.amberRGB, 0.10 + 0.16 * breath);
      }
      c.restore();
      void calm;
    }
  }

  function drawExplosion(t) {
    const k = inv(3.0, 3.75, t);
    if (k <= 0 || k >= 1) return;
    const r = R1 * 0.78 + (V ? 1500 : 1600) * E.outQuart(k);
    for (const c of [fx, gl]) {
      c.save(); c.globalCompositeOperation = "lighter";
      c.lineWidth = (c === gl ? 40 : 14) * (1 - k) + 1;
      c.strokeStyle = rgba(C.purpleRGB, 0.9 * Math.pow(1 - k, 1.4));
      c.beginPath(); c.arc(C1.x, C1.y, r, 0, TAU); c.stroke();
      c.lineWidth = 3 * (1 - k); c.strokeStyle = rgba("255,255,255", 0.8 * Math.pow(1 - k, 2));
      c.beginPath(); c.arc(C1.x, C1.y, r * 0.93, 0, TAU); c.stroke();
      c.restore();
    }
    // 爆散粒子
    const rr = rng(23);
    fx.save(); fx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 260; i++) {
      const a = rr() * TAU, sp = 300 + rr() * 1700, life = 0.6 + rr() * 0.9, sz = 0.8 + rr() * 2.4, col = rr();
      const age = t - 3.0; if (age > life) continue;
      const d = sp * (1 - Math.exp(-3.2 * age)) / 3.2, q = age / life;
      fx.fillStyle = rgba(col < 0.65 ? C.purpleRGB : col < 0.93 ? C.creamRGB : C.amberRGB, Math.pow(1 - q, 1.3));
      fx.beginPath(); fx.arc(C1.x + Math.cos(a) * d, C1.y + Math.sin(a) * d, sz, 0, TAU); fx.fill();
    }
    fx.restore();
    // 闪白
    const f = 1 - inv(3.0, 3.16, t);
    if (f > 0) { fx.save(); fx.globalAlpha = 0.32 * f * f; fx.fillStyle = "#E9DEFF"; fx.fillRect(0, 0, W, H); fx.restore(); }
  }

  function drawHeroCaption(t) {
    const out = E.inCubic(inv(6.75, 7.0, t));
    if (t < 4.1 || out >= 1) return;
    if (!V) {
      const y = H - 70;
      const w1 = P.chars("桌面时钟", 84, 900, 4).width, w2 = P.chars("一眼看清考试还剩多久", 54, 500, 2).width;
      const total = w1 + 70 + w2, x0 = W / 2 - total / 2;
      band(H - 230, H, 0.7 * (1 - out));
      P.drawLine(fx, "桌面时钟", { x: x0, y, size: 84, weight: 900, spacing: 4, align: "left", color: C.cream, alpha: 1 - out, each: popEach(t, 4.1, 0.06, 0.55, 50) });
      const dk = E.outBack(inv(4.4, 4.8, t), 3);
      if (dk > 0) { fx.save(); fx.globalAlpha = 1 - out; fx.fillStyle = C.purple; fx.beginPath(); fx.arc(x0 + w1 + 35, y - 28, 7 * dk, 0, TAU); fx.fill(); fx.restore(); glowDot(gl, x0 + w1 + 35, y - 28, 40, C.purpleRGB, dk * (1 - out)); }
      P.drawLine(fx, "一眼看清考试还剩多久", { x: x0 + w1 + 70, y: y - 4, size: 54, weight: 500, spacing: 2, align: "left", color: C.cream, alpha: 0.92 * (1 - out), each: popEach(t, 4.5, 0.045, 0.5, 30) });
    } else {
      band(H - 420, H, 0.7 * (1 - out));
      P.drawLine(fx, "桌面时钟", { x: W / 2, y: H - 230, size: 136, weight: 900, spacing: 8, color: C.cream, alpha: 1 - out, each: popEach(t, 4.1, 0.06, 0.55, 60) });
      P.drawLine(fx, "一眼看清考试还剩多久", { x: W / 2, y: H - 120, size: 62, weight: 500, spacing: 3, color: C.cream, alpha: 0.92 * (1 - out), each: popEach(t, 4.5, 0.045, 0.5, 30) });
    }
  }

  function drawProgressText(t) {
    // 大字从画面里滑过（比画面还宽），带运动模糊
    const k = inv(7.08, 8.75, t);
    if (k > 0 && k < 1) {
      const str = "考试进度，一条线看懂", size = V ? 330 : 380;
      const L = P.chars(str, size, 900, 10);
      const x0 = W + 40, x1 = -L.width - 40;
      const pos = (kk) => lerp(x0, x1, 0.5 - 0.5 * Math.cos(Math.PI * kk) * 0 + (kk < 0.5 ? 0.5 * Math.pow(2 * kk, 1.35) : 1 - 0.5 * Math.pow(2 - 2 * kk, 1.35)));
      const y = V ? H * 0.53 : H * 0.60;
      const n = 8;
      for (let j = 0; j < n; j++) {
        const x = pos(clamp(k - j * 0.0022));
        P.drawLine(fx, str, { x, y, size, weight: 900, spacing: 10, align: "left", color: "rgba(245,239,230,1)", alpha: 0.42 / (1 + j * 0.9), stroke: 3 });
      }
      P.drawLine(gl, str, { x: pos(k), y, size, weight: 900, spacing: 10, align: "left", color: C.purple, alpha: 0.5, stroke: 6 });
    }
    // 底部字幕
    const out = E.inCubic(inv(10.9, 11.25, t));
    if (t > 8.45 && out < 1) {
      if (!V) {
        band(H - 200, H, 0.8 * (1 - out));
        P.drawLine(fx, "考试进度，一条线看懂", { x: W / 2, y: H - 64, size: 72, weight: 900, spacing: 6, color: C.cream, alpha: 1 - out, each: popEach(t, 8.45, 0.05, 0.5, 46) });
      } else {
        band(H - 420, H, 0.8 * (1 - out));
        P.drawLine(fx, "考试进度，", { x: W / 2, y: H - 230, size: 112, weight: 900, spacing: 6, color: C.cream, alpha: 1 - out, each: popEach(t, 8.45, 0.05, 0.5, 46) });
        P.drawLine(fx, "一条线看懂", { x: W / 2, y: H - 95, size: 112, weight: 900, spacing: 6, color: C.cream, alpha: 1 - out, each: popEach(t, 8.7, 0.05, 0.5, 46) });
      }
    }
    // 琥珀色阶段的小标签（软件默认：结束前 15 分钟变琥珀色）
    const ka = inv(9.82, 10.15, t), ko = inv(10.9, 11.1, t);
    if (ka > 0 && ko < 1) {
      const str = "最后 15 分钟 · 自动变琥珀色", size = V ? 46 : 40;
      const L = P.chars(str, size, 700, 2);
      const y = V ? 150 : 52, pw = L.width + 64, ph = size + 34, x = W / 2;
      const s = E.outBack(ka, 2.4), a = 1 - ko;
      fx.save(); fx.translate(x, y); fx.scale(s, s); fx.globalAlpha = a;
      P.rrect(fx, -pw / 2, -ph / 2, pw, ph, ph / 2);
      fx.fillStyle = "rgba(40,26,8,0.78)"; fx.fill();
      fx.lineWidth = 2; fx.strokeStyle = C.amber; fx.stroke();
      fx.restore();
      glowDot(gl, x, y, pw * 0.6, C.amberRGB, 0.5 * a * (0.6 + 0.4 * Math.sin((t - 9.8) * TAU * 2)));
      P.drawLine(fx, str, { x, y: y + size * 0.36, size, weight: 700, spacing: 2, color: C.amber, alpha: a });
    }
  }

  // =====================================================================
  // 镜头 4：动态壁纸（示意桌面）
  // =====================================================================
  const DW = V ? 1400 : 1920, DH = V ? 1050 : 1080, DS = V ? 0.74 : 1;
  const desk = P.el("div", "desk");
  desk.style.width = DW + "px"; desk.style.height = DH + "px"; desk.style.marginLeft = (-DW / 2) + "px"; desk.style.marginTop = (-DH / 2) + "px";
  const paper = P.el("div", "paper", desk); paper.style.transform = "translateZ(-170px) scale(1.12)";
  const wp = P.el("div", "wp", desk); wp.style.width = DW + "px"; wp.style.height = DH + "px"; wp.style.transformOrigin = "50% 50%";
  wp.style.borderRadius = "14px"; wp.style.background = "#0E0E10";
  const wpOv = P.el("canvas", "", wp); wpOv.width = DW; wpOv.height = DH; wpOv.style.cssText = "position:absolute;left:0;top:0;pointer-events:none";
  const frame = P.el("div", "frame", desk);
  const icons = P.el("div", "icons layer", desk); icons.style.width = DW + "px"; icons.style.height = DH + "px";
  const dtag = P.el("div", "tag", desk, "示意画面");
  const tbar = P.el("div", "bar", desk);
  const dcur = P.el("canvas", "cur", desk); dcur.width = 56; dcur.height = 72; dcur.style.width = "28px"; dcur.style.height = "36px";
  { const c = dcur.getContext("2d"); c.scale(2, 2); drawCursor(c, 3, 2, 1.25); }
  const A_wall = new P.Actor({ src: "/src/ExamClock/Web/index.html", w: DW, h: DH, host: wp, start: 11.9, appTime: (t) => bj(10, 12, 40) + (t - 11.9) * 1000, setup: setupClock });

  // 原创桌面图标（只画一次）
  function iconURL(kind) {
    const c = document.createElement("canvas"); c.width = 144; c.height = 144;
    const g = c.getContext("2d"); g.scale(2, 2);
    const grad = (a, b) => { const x = g.createLinearGradient(0, 8, 0, 64); x.addColorStop(0, a); x.addColorStop(1, b); return x; };
    g.lineJoin = "round"; g.lineCap = "round";
    if (kind === "folder" || kind === "folder2") {
      const [a, b] = kind === "folder" ? ["#F6C76B", "#E0A23C"] : ["#B79BFF", "#8B63F0"];
      g.fillStyle = grad(a, b);
      P.rrect(g, 6, 16, 26, 12, 4); g.fill();
      P.rrect(g, 6, 22, 60, 40, 6); g.fill();
      g.fillStyle = "rgba(255,255,255,0.25)"; P.rrect(g, 6, 22, 60, 6, 3); g.fill();
    } else if (kind === "doc" || kind === "sheet") {
      g.fillStyle = "#F4F5F8"; P.rrect(g, 14, 6, 44, 60, 6); g.fill();
      const col = kind === "doc" ? "#5B8CFF" : "#2FB98A";
      g.fillStyle = col; P.rrect(g, 14, 6, 44, 14, 6); g.fill(); g.fillRect(14, 14, 44, 6);
      g.strokeStyle = kind === "doc" ? "#9AA3B5" : col; g.lineWidth = 2.4;
      if (kind === "doc") for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(21, 30 + i * 8); g.lineTo(i === 3 ? 40 : 51, 30 + i * 8); g.stroke(); }
      else { for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(20, 28 + i * 9); g.lineTo(52, 28 + i * 9); g.stroke(); } g.beginPath(); g.moveTo(36, 26); g.lineTo(36, 58); g.stroke(); }
    } else if (kind === "photo") {
      g.fillStyle = grad("#FF8FB1", "#F05E8A"); P.rrect(g, 6, 12, 60, 48, 8); g.fill();
      g.fillStyle = "rgba(255,255,255,0.9)"; g.beginPath(); g.arc(24, 28, 6, 0, TAU); g.fill();
      g.beginPath(); g.moveTo(10, 56); g.lineTo(30, 38); g.lineTo(42, 48); g.lineTo(50, 40); g.lineTo(62, 56); g.closePath(); g.fill();
    } else if (kind === "app") {
      drawAppIcon(g, 36, 36, 66, 1, 1, 1);
    }
    return c.toDataURL();
  }
  // 软件图标（与 tools/make_icon.py 相同的几何：深色圆角方块 + 白色表盘 + 两根指针）
  function drawAppIcon(g, cx, cy, size, sq = 1, hands = 1, ringK = 1, ringColor) {
    const S = size;
    g.save(); g.translate(cx, cy);
    if (sq > 0) { g.save(); g.scale(sq, sq); g.fillStyle = "rgb(22,24,28)"; P.rrect(g, -S * 0.46, -S * 0.46, S * 0.92, S * 0.92, S * 0.22 * 0.92 / 0.92); g.fill();
      g.lineWidth = Math.max(1, S * 0.006); g.strokeStyle = "rgba(255,255,255,0.10)"; g.stroke(); g.restore(); }
    const r = S * 0.30, w = Math.max(1.5, S * 0.055);
    g.lineWidth = w; g.strokeStyle = ringColor || "rgb(242,243,245)";
    g.beginPath(); g.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + TAU * ringK); g.stroke();
    if (hands > 0) {
      g.lineCap = "round";
      const hand = (deg, len, col) => { const a = (deg - 90) * RAD; g.strokeStyle = col; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * len * hands, Math.sin(a) * len * hands); g.stroke(); };
      hand(0, r * 0.62, "rgb(242,243,245)");
      hand(120, r * 0.48, "rgb(143,166,196)");
      g.fillStyle = "rgb(242,243,245)"; g.beginPath(); g.arc(0, 0, w * 0.8 * Math.min(1, hands * 2), 0, TAU); g.fill();
    }
    g.restore();
  }
  const ICONS = [["folder", "课件"], ["doc", "试卷讲评"], ["sheet", "成绩统计"], ["photo", "班级照片"], ["folder2", "作业"], ["app", "桌面时钟"]];
  const iconEls = ICONS.map(([k, label], i) => {
    const d = P.el("div", "ic", icons, '<div class="sel"></div><img src="' + iconURL(k) + '"><span>' + label + "</span>");
    d.style.left = "30px"; d.style.top = (24 + i * 150) + "px"; d.style.height = "142px";
    return d;
  });
  for (let i = 0; i < 6; i++) { const b = P.el("i", "", tbar); b.style.left = (DW / 2 - 130 + i * 46) + "px"; if (i === 2) b.style.background = "rgba(157,107,255,0.45)"; }
  { const img = P.el("img", "", tbar); img.src = iconURL("app"); img.style.right = "70px"; }

  const WIN = { cx: 0.17 * DW, cy: -0.06 * DH, s: 0.5 };
  const KW = (1800 + 160) / 1800;
  function drawDesk(t) {
    // 镜头：先轻微推近，落地后做视差平移和转动
    const k0 = E.outCubic(inv(12.0, 12.7, t));
    const kp = E.inOutCubic(inv(13.3, 16.0, t));
    const camS = (V ? DS : 1) * (lerp(1.10, 1.0, k0) + 0.06 * kp);
    const ry = lerp(0, V ? -9 : -7, kp), rx = lerp(0, 4, kp), tx = lerp(0, V ? 30 : 70, kp);
    const ty = V ? -190 : 0;
    // 镜头 4 → 5：向左滑出
    const kx = E.inExpo(inv(15.8, 16.0, t));
    P.css(desk, { transform: "translate3d(" + (tx - kx * W * 1.1).toFixed(1) + "px," + ty + "px,0) rotateX(" + rx.toFixed(2) + "deg) rotateY(" + (ry - 25 * kx).toFixed(2) + "deg) scale(" + camS.toFixed(4) + ")" });
    // 时钟：从窗口里飞出，落进桌面图标后面的壁纸层
    const kf = E.inOutCubic(inv(12.55, 13.3, t));
    const arc = Math.sin(Math.PI * kf);
    const x = lerp(WIN.cx, 0, kf), y = lerp(WIN.cy, 0, kf), z = lerp(30, -160, kf) + 300 * arc;
    const s = lerp(WIN.s, KW, kf);
    P.css(wp, { transform: "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px," + z.toFixed(1) + "px) rotateX(" + (-14 * arc).toFixed(2) + "deg) rotateY(" + (10 * arc).toFixed(2) + "deg) scale(" + s.toFixed(4) + ")",
      borderRadius: (14 * (1 - kf) / Math.max(0.5, s)).toFixed(1) + "px", boxShadow: kf < 1 ? "0 40px 90px rgba(0,0,0," + (0.6 * (1 - kf)).toFixed(2) + ")" : "none" });
    // 窗口外框：收起
    const kfr = inv(12.5, 12.8, t);
    P.css(frame, { left: (DW / 2 + WIN.cx - DW * WIN.s / 2) + "px", top: (DH / 2 + WIN.cy - DH * WIN.s / 2) + "px", width: (DW * WIN.s) + "px", height: (DH * WIN.s) + "px",
      transform: "translateZ(29px) scale(" + (1 + 0.08 * kfr).toFixed(3) + ")", opacity: String(1 - E.outCubic(kfr)) });
    // 图标：依次落下；时钟落地时轻轻一震
    iconEls.forEach((el, i) => {
      const ki = inv(12.05 + i * 0.07, 12.6 + i * 0.07, t);
      const bump = Math.sin(Math.PI * inv(13.28 + i * 0.03, 13.62 + i * 0.03, t)) * 10;
      P.css(el, { transform: "translateY(" + ((1 - E.spring(ki, 0.5, 12)) * -60 - bump).toFixed(1) + "px) scale(" + lerp(0.6, 1, E.outBack(ki)).toFixed(3) + ")", opacity: String(E.outCubic(inv(12.05 + i * 0.07, 12.25 + i * 0.07, t))) });
    });
    // 鼠标点一下图标：图标照常能用
    const sel = iconEls[0].querySelector(".sel");
    P.css(sel, { opacity: t >= 14.75 ? "1" : "0" });
    const cur0 = { x: DW * 0.62, y: DH * 0.78 }, ic = { x: 30 + 72, y: 24 + 56 };
    const kc = E.inOutCubic(inv(14.15, 14.7, t)), kc2 = E.inOutCubic(inv(15.05, 15.6, t));
    const cx = lerp(lerp(cur0.x, ic.x, kc), DW * 0.4, kc2), cy = lerp(lerp(cur0.y, ic.y, kc), DH * 0.55, kc2);
    P.css(dcur, { transform: "translate3d(" + cx.toFixed(1) + "px," + cy.toFixed(1) + "px,6px)", opacity: String(inv(14.0, 14.15, t)) });
    // 壁纸层上的落地光波
    const c = wpOv.getContext("2d"); c.clearRect(0, 0, DW, DH);
    const kr = inv(13.3, 14.1, t);
    if (kr > 0 && kr < 1) {
      c.save(); c.globalCompositeOperation = "lighter";
      c.lineWidth = 6 * (1 - kr) + 1; c.strokeStyle = rgba(C.purpleRGB, 0.8 * (1 - kr));
      c.beginPath(); c.ellipse(DW / 2, DH / 2, DW * 0.75 * E.outCubic(kr), DH * 0.75 * E.outCubic(kr), 0, 0, TAU); c.stroke();
      glowDot(c, DW / 2, DH / 2, DW * 0.5 * E.outCubic(kr), C.purpleRGB, 0.25 * (1 - kr));
      c.restore();
    }
    if (t >= 14.7 && t < 15.4) ripple(c, 0, 0, 0); // 占位：保持接口一致
  }
  function drawDeskCaption(t) {
    const out = E.inCubic(inv(15.8, 16.0, t));
    if (t < 13.35 || out >= 1) return;
    if (!V) {
      band(H - 250, H, 0.78);
      P.drawLine(fx, "动态壁纸模式", { x: W / 2 + 60, y: H - 118, size: 88, weight: 900, spacing: 6, color: C.cream, alpha: 1 - out, each: popEach(t, 13.35, 0.05, 0.5, 46) });
      P.drawLine(fx, "时钟显示在桌面图标后面，不影响任何操作", { x: W / 2 + 60, y: H - 46, size: 42, weight: 500, spacing: 2, color: C.cream, alpha: 0.88 * (1 - out), each: popEach(t, 13.7, 0.025, 0.45, 24) });
    } else {
      P.drawLine(fx, "动态壁纸模式", { x: W / 2, y: 1330, size: 120, weight: 900, spacing: 6, color: C.cream, alpha: 1 - out, each: popEach(t, 13.35, 0.05, 0.5, 46) });
      P.drawLine(fx, "时钟显示在桌面图标后面", { x: W / 2, y: 1450, size: 58, weight: 500, spacing: 2, color: C.cream, alpha: 0.88 * (1 - out), each: popEach(t, 13.7, 0.03, 0.45, 24) });
      P.drawLine(fx, "不影响任何操作", { x: W / 2, y: 1530, size: 58, weight: 500, spacing: 2, color: C.cream, alpha: 0.88 * (1 - out), each: popEach(t, 14.0, 0.03, 0.45, 24) });
    }
  }

  // =====================================================================
  // 镜头 5～6：设置窗口（真实 settings.html）
  // =====================================================================
  const SW = 760, SH = 520, SS = V ? 1.3 : 1.5;
  const setw = makeWin(SW, SH, { radius: 10, ovScale: 3 });
  const SET_STATE = { examTitle: "2026年期末考试", roomNo: "12", examEnabled: true, theme: "dark", hour12: false, showSeconds: true, fontScale: 1, opacity: 1, topMost: false,
    effects: true, glassEffect: true, warnMinutes: 15, sound: false, showUpcoming: true, showCountdown: true, autoDeleteExpired: false, nextLeadMinutes: 30, endHoldMinutes: 30,
    wallpaperMode: false, wallpaperMonitor: "", autoStart: false, exams: EXAMS };
  const SET_INFO = { about: INFO, version: INFO.version, settingsPath: "%AppData%\\ExamClock\\settings.json", logPath: "%AppData%\\ExamClock\\logs",
    monitors: [{ key: "", name: "主显示器（默认）" }, { key: "\\\\.\\DISPLAY1", name: "显示器 1（主）  1920×1080" }], wallpaperActive: false, winRadius: 10 };
  const sel = (doc, s) => doc.querySelector(s);
  const cardMain = (doc, subj) => [...doc.querySelectorAll("#cards .card")].find(c => c.querySelector(".subj") && c.querySelector(".subj").textContent === subj);
  function clickAt(actor, t, el, how = "click") {
    if (!el) return;
    const r = el.getBoundingClientRect();
    (actor.mem.clicks = actor.mem.clicks || []).push({ t, x: r.left + r.width / 2, y: r.top + r.height / 2 });
    if (how === "pointer") { el.dispatchEvent(new PointerEvent("pointerdown", { button: 0, bubbles: true })); el.dispatchEvent(new PointerEvent("pointerup", { button: 0, bubbles: true })); }
    else el.click();
  }
  const typeTo = (val) => (w, d) => { const i = d.getElementById("ed-subj"); if (!i) return; i.value = val; i.dispatchEvent(new Event("input", { bubbles: true })); };
  function shatter(w, d, actor) {
    const card = d.querySelector(".card.editing");
    if (!card) return;
    const r = card.getBoundingClientRect();
    const layer = d.createElement("div");
    layer.id = "promo-shards";
    layer.style.cssText = "position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:60";
    const rr = rng(77), cols = 5, rows = 3, pts = [];
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const edge = i === 0 || j === 0 || i === cols || j === rows;
      pts.push([i / cols + (edge ? 0 : (rr() - 0.5) * 0.12), j / rows + (edge ? 0 : (rr() - 0.5) * 0.22)]);
    }
    const P_ = (i, j) => pts[j * (cols + 1) + i];
    const shards = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const a = P_(i, j), b = P_(i + 1, j), c = P_(i + 1, j + 1), e = P_(i, j + 1);
      for (const tri of (rr() > 0.5 ? [[a, b, c], [a, c, e]] : [[a, b, e], [b, c, e]])) shards.push(tri);
    }
    const vals = [...card.querySelectorAll("input")].map(x => x.value);
    actor.mem.shards = shards.map((tri, k) => {
      const wrap = d.createElement("div");
      wrap.style.cssText = "position:absolute;left:" + r.left + "px;top:" + r.top + "px;width:" + r.width + "px;height:" + r.height + "px;clip-path:polygon(" + tri.map(p => (p[0] * 100).toFixed(2) + "% " + (p[1] * 100).toFixed(2) + "%").join(",") + ");will-change:transform";
      const cl = card.cloneNode(true);
      cl.style.animation = "none"; cl.style.margin = "0"; cl.style.width = r.width + "px"; cl.style.height = r.height + "px"; cl.style.boxSizing = "border-box";
      cl.querySelectorAll("input").forEach((x, i) => x.setAttribute("value", vals[i]));
      cl.removeAttribute("role");
      wrap.appendChild(cl); layer.appendChild(wrap);
      const cx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3 - 0.5, cy = (tri[0][1] + tri[1][1] + tri[2][1]) / 3 - 0.5;
      return { el: wrap, ox: cx * r.width, oy: cy * r.height, vx: cx * (240 + rr() * 260) + (rr() - 0.5) * 120, vy: cy * (160 + rr() * 200) + (rr() - 0.5) * 140 + 40, rot: (rr() - 0.5) * 120, rz: (rr() - 0.5) * 60 };
    });
    d.body.appendChild(layer);
    actor.mem.cardRect = { x: r.left, y: r.top, w: r.width, h: r.height };
  }
  const SET_EVENTS = [
    { t: 17.0, fn: (w, d, a) => clickAt(a, 17.0, sel(d, "#tab-appearance")) },
    { t: 17.5, fn: (w, d, a) => clickAt(a, 17.5, sel(d, '[data-key="fontScale"] .stepper button:last-child'), "pointer") },
    { t: 18.0, fn: (w, d, a) => clickAt(a, 18.0, sel(d, "#tab-remind")) },
    { t: 18.5, fn: (w, d, a) => clickAt(a, 18.5, sel(d, '[data-key="sound"] .toggle')) },
    { t: 19.0, fn: (w, d, a) => clickAt(a, 19.0, sel(d, "#tab-wallpaper")) },
    { t: 19.5, fn: (w, d, a) => clickAt(a, 19.5, sel(d, '[data-key="wallpaperMode"] .toggle')) },
    { t: 20.0, fn: (w, d, a) => clickAt(a, 20.0, sel(d, "#tab-general")) },
    { t: 20.5, fn: (w, d, a) => clickAt(a, 20.5, sel(d, '[data-key="autoStart"] .toggle')) },
    { t: 21.0, fn: (w, d, a) => clickAt(a, 21.0, sel(d, "#tab-exam")) },
    { t: 21.5, fn: (w, d, a) => { const c = cardMain(d, "物理"); clickAt(a, 21.5, c && c.querySelector(".card-main")); } },
    { t: 21.72, fn: (w, d) => { const i = d.getElementById("ed-subj"); if (i) { i.focus(); i.select(); } } },
    { t: 21.86, fn: typeTo("化") },
    { t: 22.02, fn: typeTo("化学") },
    { t: 22.28, fn: (w, d) => { const i = d.getElementById("ed-subj"); if (i) i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); } },
    { t: 22.6, fn: (w, d, a) => { shatter(w, d, a); clickAt(a, 22.6, sel(d, ".card.editing .ed-del")); } },
    { t: 23.1, fn: (w, d, a) => { const s = d.createElement("style"); s.id = "promo-hide"; s.textContent = "#cards > .card:nth-child(3){opacity:0 !important}"; d.head.appendChild(s); clickAt(a, 23.1, sel(d, "#undo-btn")); } },
    { t: 23.45, fn: (w, d) => { const s = d.getElementById("promo-hide"); if (s) s.remove(); const l = d.getElementById("promo-shards"); if (l) l.remove(); } },
  ];
  // 鼠标路径：在每次点击前 0.3 秒移动到目标
  const CURSOR_TARGETS = [
    [16.55, "#tab-exam"], [17.0, "#tab-appearance"], [17.5, '[data-key="fontScale"] .stepper button:last-child'], [18.0, "#tab-remind"], [18.5, '[data-key="sound"] .toggle'],
    [19.0, "#tab-wallpaper"], [19.5, '[data-key="wallpaperMode"] .toggle'], [20.0, "#tab-general"], [20.5, '[data-key="autoStart"] .toggle'], [21.0, "#tab-exam"],
    [21.5, "card:物理"], [22.6, ".card.editing .ed-del"], [23.1, "#undo-btn"], [23.7, "#add-exam"],
  ];
  const A_set = new P.Actor({ src: "/src/ExamClock/Web/settings.html", w: SW, h: SH, host: setw.body, start: 15.6,
    appTime: (t) => bj(9, 41, 50) + (t - 15.6) * 1000, events: SET_EVENTS, data: { state: SET_STATE, info: SET_INFO, page: "exam" },
    rates: { drift1: 5, drift2: 5, drift3: 5 } });
  const cursorFixed = new Map();
  function targetPos(spec) {
    if (!A_set.loaded) return null;
    const d = A_set.doc;
    let el = null;
    if (spec.startsWith("card:")) { const c = cardMain(d, spec.slice(5)); el = c && c.querySelector(".card-main"); if (el) { const r = el.getBoundingClientRect(); return { x: r.left + r.width * 0.3, y: r.top + r.height / 2 }; } }
    else el = d.querySelector(spec);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (!r.width) return null;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  function cursorAt(t) {
    let prev = { x: SW * 0.82, y: SH * 1.08 };
    for (let i = 0; i < CURSOR_TARGETS.length; i++) {
      const [tt, spec] = CURSOR_TARGETS[i];
      const key = i;
      let p = targetPos(spec);
      if (p) cursorFixed.set(key, p); else p = cursorFixed.get(key) || prev;
      const t0 = tt - 0.32;
      if (t < t0) return prev;
      if (t < tt) { const k = E.inOutCubic(inv(t0, tt, t)); const arc = Math.sin(Math.PI * k) * 18; return { x: lerp(prev.x, p.x, k), y: lerp(prev.y, p.y, k) - arc }; }
      prev = p;
    }
    return prev;
  }

  function setPose(t) {
    const kin = inv(16.0, 16.7, t);
    const base = { x: V ? 0 : 230, y: V ? 130 : -20 };
    let p = {
      x: base.x + lerp(W * 0.95, 0, E.spring(kin, 0.62, 10)), y: base.y,
      z: lerp(-500, 0, E.outCubic(kin)), ry: lerp(58, -9, E.outCubic(kin)), rx: lerp(-6, 4, E.outCubic(kin)), rz: lerp(5, 0, E.outCubic(kin)), s: SS,
    };
    p.ry += 5 * E.inOutCubic(inv(16.7, 21.0, t));
    // 每次翻页轻轻一晃
    for (const tc of [17.0, 18.0, 19.0, 20.0, 21.0]) { const a = t - tc; if (a > 0 && a < 0.6) { p.ry += 3.2 * Math.sin(a * 16) * Math.exp(-a * 6); p.z += 30 * Math.exp(-a * 8) * (a < 0.05 ? a / 0.05 : 1); } }
    // 第 6 镜：推近考试卡片
    const k6 = E.inOutCubic(inv(21.05, 21.5, t));
    if (k6 > 0) {
      const cards = A_set.loaded ? A_set.rect("#cards") : null;
      const F = cards ? { x: cards.cx, y: Math.min(cards.cy + 20, SH * 0.72) } : { x: SW * 0.62, y: SH * 0.62 };
      const s6 = V ? SS * 1.28 : SS * 1.32;
      const tx = (V ? 0 : 0) - s6 * (F.x - SW / 2), ty = (V ? 40 : -10) - s6 * (F.y - SH / 2);
      p.s = lerp(p.s, s6, k6); p.x = lerp(p.x, tx, k6); p.y = lerp(p.y, ty, k6); p.ry = lerp(p.ry, -2, k6); p.rx = lerp(p.rx, 2, k6);
    }
    // 镜头 6 → 7：向上甩出
    const ko = E.inExpo(inv(23.8, 24.0, t));
    p.y -= ko * H * 1.1; p.rx += ko * 30;
    return p;
  }

  function drawSetOverlay(t) {
    clearOv(setw);
    if (!A_set.loaded) return;
    const c = setw.ovx;
    // 点击光波
    for (const ck of (A_set.mem.clicks || [])) ripple(c, ck.x, ck.y, t - ck.t, C.purpleRGB, 40);
    // 导航项高亮扫光
    for (const [tc, id] of [[17.0, "#tab-appearance"], [18.0, "#tab-remind"], [19.0, "#tab-wallpaper"], [20.0, "#tab-general"], [21.0, "#tab-exam"]]) {
      const k = inv(tc, tc + 0.4, t);
      if (k <= 0 || k >= 1) continue;
      const r = A_set.rect(id); if (!r) continue;
      c.save(); P.rrect(c, r.x, r.y, r.w, r.h, 10); c.clip();
      const x = lerp(r.x - 60, r.x + r.w + 60, E.outCubic(k));
      const g = c.createLinearGradient(x - 50, 0, x + 50, 0);
      g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(0.5, "rgba(255,255,255,0.35)"); g.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = g; c.fillRect(r.x, r.y, r.w, r.h); c.restore();
    }
    // 打字时输入框的光
    for (const tk of [21.86, 22.02]) {
      const k = inv(tk, tk + 0.25, t);
      if (k > 0 && k < 1) { const r = A_set.rect("#ed-subj"); if (r) { c.save(); c.globalCompositeOperation = "lighter"; glowDot(c, r.x + r.w * 0.25, r.cy, 60, C.purpleRGB, 0.4 * (1 - k)); c.restore(); } }
    }
    // 碎片：飞散 → 倒带复原（宣传片特效；删除与撤销本身是软件真实操作）
    const shards = A_set.mem.shards;
    if (shards && A_set.doc.getElementById("promo-shards")) {
      const kOut = E.outCubic(inv(22.6, 23.05, t));
      const kBack = E.inOutCubic(inv(23.1, 23.45, t));
      const m = t < 23.1 ? kOut + 0.06 * inv(23.05, 23.1, t) : (1.06) * (1 - kBack);
      for (const sh of shards) {
        const tr = "translate(" + (sh.vx * m).toFixed(1) + "px," + (sh.vy * m + 60 * m * m).toFixed(1) + "px) rotate(" + (sh.rz * m).toFixed(1) + "deg) perspective(600px) rotateX(" + (sh.rot * m).toFixed(1) + "deg)";
        sh.el.style.transform = tr;
        sh.el.style.opacity = String(t < 23.1 ? 1 - 0.55 * kOut : 0.45 + 0.55 * kBack);
      }
    }
    // 倒带：扫描线 + ◀◀
    const kr = inv(23.1, 23.45, t);
    if (kr > 0 && kr < 1) {
      c.save();
      c.globalAlpha = 0.18 * Math.sin(Math.PI * kr);
      c.fillStyle = "#000";
      for (let y = ((t * 900) % 6); y < SH; y += 6) c.fillRect(0, y, SW, 2);
      c.globalAlpha = 0.9 * Math.sin(Math.PI * kr);
      c.fillStyle = C.cream; c.font = "800 30px " + P.FONT; c.textAlign = "left";
      c.fillText("◀◀", 200, 46);
      c.restore();
    }
    // 复原那一刻的描边闪光
    const kf = inv(23.45, 23.9, t);
    if (kf > 0 && kf < 1 && A_set.mem.cardRect) {
      const r = A_set.mem.cardRect, cr = A_set.rect("#cards > .card:nth-child(3)") || r;
      c.save(); c.globalCompositeOperation = "lighter";
      P.rrect(c, cr.x, cr.y, cr.w, cr.h, 12); c.lineWidth = 2.5; c.strokeStyle = rgba(C.purpleRGB, 1 - kf); c.stroke();
      glowDot(c, cr.x + cr.w / 2, cr.y + cr.h / 2, cr.w * 0.6, C.purpleRGB, 0.25 * (1 - kf));
      c.restore();
    }
    // 鼠标
    if (t > 16.35 && t < 23.95) {
      const p = cursorAt(t);
      let press = 0;
      for (const ck of (A_set.mem.clicks || [])) { const a = t - ck.t; if (a >= -0.05 && a < 0.12) press = Math.max(press, 1 - Math.abs(a - 0.02) / 0.1); }
      drawCursor(c, p.x, p.y, 1.05, clamp(press));
    }
  }

  const PAGE_NAMES = [[16.0, "考试"], [17.0, "外观"], [18.0, "提醒"], [19.0, "壁纸"], [20.0, "通用"], [21.0, "考试"]];
  function drawSetBack(t) {
    // 背景里巨大的分类名，随翻页上下翻动
    const fade = 1 - inv(21.0, 21.3, t);
    if (fade <= 0) return;
    for (let i = 0; i < PAGE_NAMES.length - 1; i++) {
      const [t0, name] = PAGE_NAMES[i], t1 = PAGE_NAMES[i + 1][0];
      const kin = i === 0 ? E.outCubic(inv(16.0, 16.5, t)) : E.outExpo(inv(t0, t0 + 0.35, t));
      const kout = E.inExpo(inv(t1 - 0.05, t1 + 0.12, t));
      if (kin <= 0 || kout >= 1) continue;
      const dy = (1 - kin) * 260 - kout * 260;
      const a = Math.min(kin, 1 - kout) * fade;
      if (!V) {
        const size = 300;
        [...name].forEach((ch, j) => {
          const y = H / 2 - 40 + (j - 0.5) * 320 + dy + 100;
          back.save(); back.font = "900 " + size + "px " + P.FONT; back.textAlign = "center";
          back.globalAlpha = 0.10 * a; back.fillStyle = C.cream; back.fillText(ch, 250, y);
          back.globalAlpha = 0.5 * a; back.lineWidth = 2; back.strokeStyle = "rgba(196,168,255,0.8)"; back.strokeText(ch, 250, y);
          back.restore();
        });
      } else {
        back.save(); back.font = "900 300px " + P.FONT; back.textAlign = "center"; back.letterSpacing = "30px";
        back.globalAlpha = 0.10 * a; back.fillStyle = C.cream; back.fillText(name, W / 2 + 15, 440 + dy);
        back.globalAlpha = 0.5 * a; back.lineWidth = 2; back.strokeStyle = "rgba(196,168,255,0.8)"; back.strokeText(name, W / 2 + 15, 440 + dy);
        back.restore();
      }
    }
  }
  function drawSetCaption(t) {
    const out5 = inv(20.85, 21.05, t);
    if (t > 16.6 && out5 < 1) {
      const y = V ? H - 150 : H - 46;
      if (V) band(H - 330, H, 0.6);
      P.drawLine(fx, "设置窗口 · 每一项改完自动保存", { x: V ? W / 2 : W / 2 + 230, y, size: V ? 54 : 40, weight: 700, spacing: 2, color: C.cream, alpha: 0.92 * (1 - out5), each: popEach(t, 16.6, 0.025, 0.45, 22) });
    }
    const out6 = E.inCubic(inv(23.8, 24.0, t));
    if (t > 21.2 && t < 22.6) {
      if (V) band(H - 330, H, 0.7); else band(H - 170, H, 0.7);
      P.drawLine(fx, "点卡片直接修改，改完自动保存", { x: W / 2, y: V ? H - 150 : H - 50, size: V ? 54 : 44, weight: 700, spacing: 2, color: C.cream, alpha: 0.92 * (1 - inv(22.45, 22.6, t)), each: popEach(t, 21.2, 0.025, 0.45, 22) });
    }
    if (t >= 22.62 && out6 < 1) {
      const size = V ? 140 : 112;
      if (V) band(H - 440, H, 0.8); else band(H - 230, H, 0.8);
      const y = V ? H - 140 : H - 62;
      const w1 = P.chars("改错了？", size, 900, 4).width, w2 = P.chars("一键撤销", size, 900, 4).width;
      if (!V) {
        const x0 = W / 2 - (w1 + 40 + w2) / 2;
        P.drawLine(fx, "改错了？", { x: x0, y, size, weight: 900, spacing: 4, align: "left", color: C.cream, alpha: 1 - out6, each: popEach(t, 22.62, 0.05, 0.5, 50) });
        P.drawLine(fx, "一键撤销", { x: x0 + w1 + 40, y, size, weight: 900, spacing: 4, align: "left", color: C.purple, alpha: 1 - out6, each: popEach(t, 23.1, 0.05, 0.5, 50) });
        P.drawLine(gl, "一键撤销", { x: x0 + w1 + 40, y, size, weight: 900, spacing: 4, align: "left", color: C.purple, alpha: 0.6 * (1 - out6), each: popEach(t, 23.1, 0.05, 0.5, 50) });
      } else {
        P.drawLine(fx, "改错了？", { x: W / 2, y: y - 160, size, weight: 900, spacing: 4, color: C.cream, alpha: 1 - out6, each: popEach(t, 22.62, 0.05, 0.5, 50) });
        P.drawLine(fx, "一键撤销", { x: W / 2, y, size, weight: 900, spacing: 4, color: C.purple, alpha: 1 - out6, each: popEach(t, 23.1, 0.05, 0.5, 50) });
        P.drawLine(gl, "一键撤销", { x: W / 2, y, size, weight: 900, spacing: 4, color: C.purple, alpha: 0.6 * (1 - out6), each: popEach(t, 23.1, 0.05, 0.5, 50) });
      }
    }
  }

  // =====================================================================
  // 镜头 7：终端（原创设计）里写代码 → 代码线条重组成时钟界面
  // =====================================================================
  const TW = V ? 960 : 1240, TH = V ? 1180 : 700;
  const termwin = P.el("div", "termwin");
  termwin.style.width = TW + "px"; termwin.style.height = TH + "px"; termwin.style.marginLeft = (-TW / 2) + "px"; termwin.style.marginTop = (-TH / 2) + "px";
  const tcan = P.el("canvas", "", termwin); tcan.width = TW * 1.5; tcan.height = TH * 1.5; tcan.style.width = TW + "px"; tcan.style.height = TH + "px";
  const tc = tcan.getContext("2d");
  const TY = V ? -150 : -40;
  const mini = makeWin(TW, TH);
  const A_mini = new P.Actor({ src: "/src/ExamClock/Web/index.html", w: TW, h: TH, host: mini.body, start: 26.3, appTime: (t) => bj(9, 58, 6, 300) + (t - 26.3) * 1000, setup: setupClock });

  const KW_RE = /\b(function|const|let|return|if|for|new|public|static|string|int|out|var|foreach|continue|null|true|false|else|of)\b/g;
  function tokens(line) {
    const out = []; let i = 0;
    const re = /(\/\/.*$|\/\/\/.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\$"(?:[^"\\]|\\.)*")|(\b\d+(?:\.\d+)?\b)|(\b(?:function|const|let|return|if|for|new|public|static|string|int|out|var|foreach|continue|null|true|false|else|of|bool)\b)/g;
    let m;
    while ((m = re.exec(line))) {
      if (m.index > i) out.push(["t", line.slice(i, m.index)]);
      out.push([m[1] ? "c" : m[2] ? "s" : m[3] ? "n" : "k", m[0]]);
      i = m.index + m[0].length;
    }
    if (i < line.length) out.push(["t", line.slice(i)]);
    return out;
  }
  void KW_RE;
  const TCOL = { t: "#E4E4EA", k: "#C4A8FF", s: "#F2B27A", n: "#7FD8C9", c: "#8A8A96", h: "#9D6BFF" };
  const STREAM = [];
  for (const blk of CODE) {
    STREAM.push({ head: true, text: "● 修改 " + blk.file });
    blk.lines.forEach((l) => STREAM.push({ toks: tokens(l), raw: l }));
  }
  const FS = V ? 27 : 26, LH = V ? 40 : 37, PADX = 38, HEAD = 64;
  const CW = (() => { tc.font = "500 " + FS + "px " + P.MONO; return tc.measureText("M").width; })();
  function drawTermFrame(c) {
    const g = c.createLinearGradient(0, 0, 0, TH);
    g.addColorStop(0, "#15131C"); g.addColorStop(1, "#0C0C10");
    P.rrect(c, 0.5, 0.5, TW - 1, TH - 1, 18); c.fillStyle = g; c.fill();
    c.lineWidth = 1; c.strokeStyle = "rgba(255,255,255,0.12)"; c.stroke();
    // 顶栏：紫色光环小标 + 标题（原创样式）
    c.save(); P.rrect(c, 0.5, 0.5, TW - 1, HEAD, 18); c.clip();
    const hg = c.createLinearGradient(0, 0, 0, HEAD); hg.addColorStop(0, "rgba(157,107,255,0.16)"); hg.addColorStop(1, "rgba(157,107,255,0.03)");
    c.fillStyle = hg; c.fillRect(0, 0, TW, HEAD); c.restore();
    c.fillStyle = "rgba(255,255,255,0.08)"; c.fillRect(0, HEAD, TW, 1);
    c.lineWidth = 3; c.strokeStyle = C.purple; c.beginPath(); c.arc(32, HEAD / 2, 9, 0, TAU); c.stroke();
    c.fillStyle = C.purple; c.beginPath(); c.arc(32, HEAD / 2, 3, 0, TAU); c.fill();
    c.font = "600 19px " + P.FONT; c.fillStyle = "#E4E4EA"; c.textAlign = "left"; c.fillText("桌面时钟 · 开发终端", 54, HEAD / 2 + 7);
    c.font = "500 17px " + P.MONO; c.fillStyle = "#8A8A96"; c.textAlign = "right"; c.fillText("~/exam-clock", TW - 26, HEAD / 2 + 6);
  }
  function drawTokens(c, toks, x, y, alpha = 1) {
    c.font = "500 " + FS + "px " + P.MONO; c.textAlign = "left";
    let cx = x;
    for (const [k, s] of toks) { c.globalAlpha = alpha; c.fillStyle = TCOL[k]; c.fillText(s, cx, y); cx += c.measureText(s).width; }
    c.globalAlpha = 1;
    return cx - x;
  }
  // 时钟界面的“线框”目标（终端坐标）：重组时代码线条飞向这些位置
  const MORPH = (() => {
    const T = [];
    const cx = TW / 2, ty = TH * (V ? 0.30 : 0.36), dw = TW * (V ? 0.8 : 0.66);
    // 大时间：三组数字块
    for (let g = 0; g < 3; g++) for (let r = 0; r < 4; r++) T.push({ x: cx - dw / 2 + g * dw / 3 + 14, y: ty - 70 + r * 34, w: dw / 3 - 40, h: 22, col: g === 2 ? C.purple : "#F2F2F5" });
    // 进度线
    T.push({ x: cx - dw / 2, y: ty + 90, w: dw * 0.62, h: 7, col: C.purple });
    T.push({ x: cx - dw / 2 + dw * 0.62, y: ty + 90, w: dw * 0.38, h: 7, col: "rgba(255,255,255,0.3)" });
    // 日期
    T.push({ x: cx - dw * 0.22, y: ty + 140, w: dw * 0.44, h: 14, col: "rgba(255,255,255,0.5)" });
    // 考试卡片
    const cy = TH * (V ? 0.62 : 0.70);
    T.push({ x: cx - dw / 2, y: cy, w: dw * 0.24, h: 40, col: "#F2F2F5" });
    T.push({ x: cx - dw / 2, y: cy + 56, w: dw * 0.3, h: 16, col: "rgba(255,255,255,0.5)" });
    T.push({ x: cx + dw / 2 - dw * 0.34, y: cy + 8, w: dw * 0.34, h: 40, col: "#F2F2F5" });
    T.push({ x: cx + dw / 2 - dw * 0.14, y: cy - 22, w: dw * 0.14, h: 14, col: "rgba(255,255,255,0.5)" });
    return T;
  })();
  const hexRGB = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  function drawTerminal(t) {
    const c = tc;
    c.setTransform(1.5, 0, 0, 1.5, 0, 0);
    c.clearRect(0, 0, TW, TH);
    drawTermFrame(c);
    const x0 = PADX, y0 = HEAD + 46;
    // 提示行：打字
    const prompt = "给" + INFO.name + "加一个功能";
    const nType = Math.floor(clamp(inv(24.3, 24.95, t)) * [...prompt].length + 1e-6);
    c.font = "700 " + (FS + 2) + "px " + P.MONO; c.fillStyle = C.purple; c.textAlign = "left"; c.fillText("›", x0, y0);
    c.font = "500 " + (FS + 2) + "px " + P.FONT; c.fillStyle = "#F5EFE6";
    const shown = [...prompt].slice(0, nType).join("");
    c.fillText(shown, x0 + 28, y0);
    const pw = c.measureText(shown).width;
    if (t < 25.0 && Math.floor(t * 4) % 2 === 0 || (t >= 24.3 && t < 24.95)) { c.fillStyle = C.purple; c.fillRect(x0 + 30 + pw, y0 - FS + 2, 11, FS + 4); }
    // 思考中（原创转圈图形）
    if (t >= 25.0) {
      const yt = y0 + LH * 1.4;
      const done = t >= 25.42;
      c.save(); c.translate(x0 + 9, yt - 7);
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * TAU + (done ? 0 : t * 9);
        c.globalAlpha = done ? 0.9 : 0.25 + 0.75 * ((i / 8 + t * 1.4) % 1);
        c.fillStyle = done ? "#7EE0A1" : C.purple; c.beginPath(); c.arc(Math.cos(a) * 7, Math.sin(a) * 7, 2, 0, TAU); c.fill();
      }
      c.restore();
      c.font = "500 " + FS + "px " + P.FONT; c.fillStyle = "#A3A3AE";
      c.fillText(done ? "开始修改，共 3 处" : "思考中" + ".".repeat(1 + Math.floor((t - 25.0) * 8) % 3), x0 + 28, yt);
    }
    // 代码飞快滚动（真实代码片段）
    const top = y0 + LH * 2.4, bottom = TH - LH * 2.9;
    const visN = Math.floor((bottom - top) / LH);
    const kS = inv(25.45, 26.2, t);
    const kM = inv(26.42, 26.92, t);
    if (kS > 0) {
      const revealed = STREAM.length * Math.pow(kS, 1.25);
      const scroll = Math.max(0, revealed - visN) * LH;
      const vel = (STREAM.length * 1.25 * Math.pow(Math.max(kS, 0.01), 0.25) / 0.75) * LH / 30 * (kS < 1 ? 1 : 0);
      c.save(); c.beginPath(); c.rect(0, top - LH, TW - 24, bottom - top + LH * 0.6); c.clip();
      const samples = kM > 0 ? 1 : vel > 20 ? 4 : 1;
      for (let sI = 0; sI < samples; sI++) {
        const off = scroll - (sI / samples) * vel * 0.8;
        const first = Math.max(0, Math.floor(off / LH) - 1);
        for (let i = first; i < Math.min(STREAM.length, Math.ceil(revealed)); i++) {
          const y = top + i * LH - off;
          if (y < top - LH || y > bottom + LH) continue;
          const L = STREAM[i];
          const a = (samples > 1 ? 1 / (sI + 1.2) : 1) * clamp(revealed - i);
          if (kM > 0) {
            // 代码行 → 线条 → 飞向时钟界面的位置
            const txt = L.head ? L.text : L.raw;
            const wText = Math.min(TW - 2 * PADX - 40, Math.max(30, [...txt].length * CW));
            const tg = MORPH[i % MORPH.length];
            const stg = clamp((kM - (i % 9) * 0.03) / 0.73);
            const k1 = E.inOutCubic(clamp(stg * 1.6)), k2 = E.inOutCubic(clamp((stg - 0.25) / 0.75));
            const bx = lerp(x0 + 44, tg.x, k2), by = lerp(y - FS * 0.7, tg.y, k2), bw = lerp(wText, tg.w, k2), bh = lerp(lerp(FS, 6, k1), tg.h, k2);
            if (k1 < 0.5) { c.globalAlpha = a * (1 - k1 * 2); if (L.head) { c.font = "600 " + FS + "px " + P.FONT; c.fillStyle = TCOL.h; c.fillText(L.text, x0, y); } else drawTokens(c, L.toks, x0 + 44, y, a * (1 - k1 * 2)); }
            const base = L.head ? hexRGB(C.purple) : hexRGB(TCOL[(L.toks.find(z => z[0] !== "t") || ["t"])[0]]);
            c.globalAlpha = a * clamp(k1 * 2);
            c.fillStyle = k2 > 0.5 ? tg.col : "rgb(" + base.join(",") + ")";
            P.rrect(c, bx, by, Math.max(2, bw), Math.max(2, bh), Math.min(bh / 2, 8)); c.fill();
            c.globalAlpha = 1;
            continue;
          }
          if (L.head) { c.globalAlpha = a; c.font = "600 " + FS + "px " + P.FONT; c.fillStyle = TCOL.h; c.fillText(L.text, x0, y); c.globalAlpha = 1; }
          else {
            c.globalAlpha = a * 0.55; c.font = "500 " + (FS - 3) + "px " + P.MONO; c.fillStyle = "#6E6E7A"; c.textAlign = "right"; c.fillText(String(i), x0 + 30, y); c.textAlign = "left";
            c.fillStyle = "#7EE0A1"; c.fillText("+", x0 + 34, y); c.globalAlpha = 1;
            drawTokens(c, L.toks, x0 + 54, y, a);
          }
        }
      }
      c.restore();
    }
    // ✓ 构建成功 / ✓ 测试通过
    const okY = TH - LH * 1.9;
    [[26.2, "构建成功"], [26.34, "测试通过"]].forEach(([tt, s], j) => {
      const k = inv(tt, tt + 0.16, t);
      if (k <= 0) return;
      const fade = 1 - inv(26.75, 26.92, t);
      c.globalAlpha = k * fade;
      c.font = "700 " + (FS + 2) + "px " + P.MONO; c.fillStyle = "#7EE0A1"; c.fillText("✓", x0 + j * (V ? 250 : 260), okY + (1 - E.outBack(k)) * 10);
      c.font = "600 " + (FS + 2) + "px " + P.FONT; c.fillStyle = "#F5EFE6"; c.fillText(s, x0 + 32 + j * (V ? 250 : 260), okY + (1 - E.outBack(k)) * 10);
      c.globalAlpha = 1;
    });
  }
  function termPose(t) {
    const k = inv(24.0, 24.55, t);
    return { s: lerp(0.84, 1, E.spring(k, 0.55, 12)), rx: lerp(22, 0, E.outCubic(k)), z: lerp(-600, 0, E.outCubic(k)), ry: lerp(-10, 0, E.outCubic(k)) };
  }
  function drawTermCaption(t) {
    const out = E.inCubic(inv(26.85, 27.0, t));
    if (t < 25.45 || out >= 1) return;
    const str = "由 " + INFO.author + " 与 Claude Code 共同制作";
    const size = fit(str, V ? 60 : 50, 800, W * 0.9);
    const y = V ? 1610 : H - 56;
    band(y - (V ? 140 : 110), H, 0.7 * (1 - out));
    P.drawLine(fx, str, { x: W / 2, y, size, weight: 800, spacing: 2, color: C.cream, alpha: 1 - out, each: popEach(t, 25.45, 0.022, 0.45, 26) });
  }

  // =====================================================================
  // 镜头 8：轻与安心
  // =====================================================================
  function tagIcon(c, kind, x, y, s, col) {
    c.save(); c.translate(x, y); c.scale(s, s);
    c.lineWidth = 3.2; c.strokeStyle = col; c.fillStyle = col; c.lineCap = "round"; c.lineJoin = "round";
    if (kind === 0) { // 无线信号 + 斜线
      for (const r of [8, 15, 22]) { c.beginPath(); c.arc(0, 10, r, -Math.PI * 0.78, -Math.PI * 0.22); c.stroke(); }
      c.beginPath(); c.arc(0, 10, 2.6, 0, TAU); c.fill();
    } else if (kind === 1) { // 柱状图 + 斜线
      c.beginPath(); c.moveTo(-16, 14); c.lineTo(16, 14); c.stroke();
      [[-11, 4], [-1, -6], [9, -14]].forEach(([bx, by]) => { c.beginPath(); c.moveTo(bx, 14); c.lineTo(bx, by); c.stroke(); });
    } else { // </>
      c.beginPath(); c.moveTo(-9, -10); c.lineTo(-19, 0); c.lineTo(-9, 10); c.stroke();
      c.beginPath(); c.moveTo(9, -10); c.lineTo(19, 0); c.lineTo(9, 10); c.stroke();
      c.beginPath(); c.moveTo(4, -14); c.lineTo(-4, 14); c.stroke();
    }
    if (kind < 2) { c.strokeStyle = "#F5EFE6"; c.lineWidth = 3.4; c.beginPath(); c.moveTo(-18, -18); c.lineTo(18, 18); c.stroke(); }
    c.restore();
  }
  const TAGS = ["无联网", "无遥测", "免费开源"];
  const tagLayout = (i) => V ? { x: W / 2, y: 1080 + i * 170, w: 600, h: 130 } : { x: W / 2 + (i - 1) * 520, y: H * 0.66, w: 460, h: 132 };
  function drawTag(i, x, y, s, a, rot = 0) {
    const L = tagLayout(i);
    fx.save(); fx.translate(x, y); fx.rotate(rot); fx.scale(s, s); fx.globalAlpha = a;
    P.rrect(fx, -L.w / 2, -L.h / 2, L.w, L.h, L.h / 2);
    const g = fx.createLinearGradient(0, -L.h / 2, 0, L.h / 2);
    g.addColorStop(0, "rgba(255,255,255,0.13)"); g.addColorStop(1, "rgba(255,255,255,0.04)");
    fx.fillStyle = "rgba(20,18,30,0.72)"; fx.fill(); fx.fillStyle = g; fx.fill();
    const bg = fx.createLinearGradient(-L.w / 2, -L.h / 2, L.w / 2, L.h / 2);
    bg.addColorStop(0, "rgba(255,255,255,0.55)"); bg.addColorStop(0.5, "rgba(157,107,255,0.6)"); bg.addColorStop(1, "rgba(255,255,255,0.15)");
    fx.lineWidth = 2; fx.strokeStyle = bg; fx.stroke();
    const ix = -L.w / 2 + L.h / 2 + 4;
    fx.fillStyle = "rgba(157,107,255,0.22)"; fx.beginPath(); fx.arc(ix, 0, 40, 0, TAU); fx.fill();
    tagIcon(fx, i, ix, 0, 1.25, "#C4A8FF");
    fx.font = "800 " + (V ? 58 : 54) + "px " + P.FONT; fx.fillStyle = C.cream; fx.textAlign = "left"; fx.textBaseline = "middle";
    fx.fillText(TAGS[i], ix + 66, 4);
    fx.restore();
  }
  function drawBadges(t) {
    for (let i = 0; i < 3; i++) {
      const t0 = 27.0 + i * 0.5, k = inv(t0, t0 + 0.55, t);
      if (k <= 0) continue;
      const L = tagLayout(i);
      if (t < 29.0) {
        drawTag(i, L.x, L.y + (1 - E.outCubic(k)) * 40, lerp(0.3, 1, E.outBack(k, 2.6)), E.outCubic(inv(t0, t0 + 0.15, t)));
        // 弹出时的光环
        const kb = inv(t0, t0 + 0.6, t);
        if (kb < 1) {
          for (const c of [fx, gl]) { c.save(); c.globalCompositeOperation = "lighter"; c.lineWidth = (c === gl ? 14 : 3) * (1 - kb); c.strokeStyle = rgba(C.purpleRGB, 1 - kb);
            P.rrect(c, L.x - L.w / 2 - 50 * E.outCubic(kb), L.y - L.h / 2 - 30 * E.outCubic(kb), L.w + 100 * E.outCubic(kb), L.h + 60 * E.outCubic(kb), L.h / 2 + 30); c.stroke(); c.restore(); }
        }
        glowDot(gl, L.x, L.y, L.w * 0.5, C.purpleRGB, 0.18);
      } else {
        // 镜头 9：收缩回光环（带运动模糊）
        const ks = inv(29.0 + i * 0.05, 29.5 + i * 0.05, t);
        if (ks >= 1) continue;
        for (let j = 3; j >= 0; j--) {
          const u = E.inCubic(clamp(ks - j * 0.04));
          const rot = u * 2.2;
          const vx = L.x - C9.x, vy = L.y - C9.y, m = 1 - u;
          const x = C9.x + (vx * Math.cos(rot) - vy * Math.sin(rot)) * m, y = C9.y + (vx * Math.sin(rot) + vy * Math.cos(rot)) * m;
          drawTag(i, x, y, lerp(1, 0.05, u), (1 - u) / (j + 1), rot * 0.6);
        }
      }
    }
    const kt = inv(28.35, 28.8, t), ko = inv(29.0, 29.25, t);
    if (kt > 0 && ko < 1) {
      P.drawLine(fx, "不收集任何数据", { x: W / 2, y: V ? 1610 : H * 0.66 + 150, size: V ? 52 : 44, weight: 500, spacing: 8, color: C.cream, alpha: 0.85 * (1 - ko), each: popEach(t, 28.35, 0.04, 0.45, 20) });
    }
  }

  // =====================================================================
  // 镜头 9：结尾——一切收回紫色光环，光环变成软件图标
  // =====================================================================
  const C9 = { x: W / 2, y: V ? 700 : H * 0.34 }, R9 = V ? 210 : 175, IS = V ? 300 : 250;
  function drawEnd(t) {
    // 粒子汇聚成环
    const kc = inv(29.0, 29.6, t);
    const rr = rng(31);
    if (kc > 0 && kc < 1.2) {
      fx.save(); fx.globalCompositeOperation = "lighter";
      for (let i = 0; i < 140; i++) {
        const sx = rr() * W, sy = rr() * H, a = rr() * TAU, d0 = rr() * 0.25;
        const k = E.inOutCubic(clamp((kc - d0) / 0.75));
        if (k <= 0 || k >= 1) continue;
        const tx = C9.x + Math.cos(a) * R9, ty = C9.y + Math.sin(a) * R9;
        fx.fillStyle = rgba(C.purpleRGB, Math.sin(Math.PI * k));
        fx.beginPath(); fx.arc(lerp(sx, tx, k), lerp(sy, ty, k), 2, 0, TAU); fx.fill();
      }
      fx.restore();
    }
    const kRing = E.outCubic(inv(29.1, 29.6, t));
    const kIcon = E.inOutCubic(inv(29.6, 30.05, t));
    if (kRing > 0) {
      const r = lerp(R9, IS * 0.30, kIcon);
      const lw = lerp(3 + 4 * Math.sin(Math.PI * kRing), IS * 0.055, kIcon);
      const sq = E.spring(inv(29.75, 30.35, t), 0.5, 12);
      if (sq > 0) {
        glowDot(gl, C9.x, C9.y, IS * 1.2, C.purpleRGB, 0.35 * sq * (0.85 + 0.15 * Math.sin(t * 3)));
        drawAppIcon(fx, C9.x, C9.y, IS, sq, 0, 0);
      }
      if (kIcon < 1) drawRing(C9.x, C9.y, r, -Math.PI / 2, -Math.PI / 2 + TAU * kRing, { lw, bright: 1, color: kIcon > 0.5 ? "rgb(242,243,245)" : undefined });
      const hands = E.outBack(inv(29.95, 30.35, t), 2);
      if (kIcon >= 1 || hands > 0) drawAppIcon(fx, C9.x, C9.y, IS, 0, hands, kIcon >= 1 ? 1 : 0);
      if (kIcon < 1 && kIcon > 0) glowDot(gl, C9.x, C9.y, r * 1.5, C.purpleRGB, 0.6 * (1 - kIcon));
      // 外圈慢慢转动的光弧
      const kh = inv(30.1, 30.8, t);
      if (kh > 0) {
        const a0 = t * 1.1;
        for (const c of [fx, gl]) { c.save(); c.globalCompositeOperation = "lighter"; c.lineCap = "round"; c.lineWidth = c === gl ? 10 : 2;
          c.strokeStyle = rgba(C.purpleRGB, 0.65 * E.outCubic(kh)); c.beginPath(); c.arc(C9.x, C9.y, IS * 0.78, a0, a0 + 1.6); c.stroke();
          c.strokeStyle = rgba(C.creamRGB, 0.3 * E.outCubic(kh)); c.beginPath(); c.arc(C9.x, C9.y, IS * 0.78, a0 + Math.PI, a0 + Math.PI + 0.7); c.stroke(); c.restore(); }
      }
      // 图标上的扫光
      const ksh = inv(31.0, 31.6, t);
      if (ksh > 0 && ksh < 1) {
        fx.save(); P.rrect(fx, C9.x - IS * 0.46, C9.y - IS * 0.46, IS * 0.92, IS * 0.92, IS * 0.22); fx.clip();
        const x = lerp(C9.x - IS, C9.x + IS, E.inOutCubic(ksh));
        const g = fx.createLinearGradient(x - 60, C9.y - 60, x + 60, C9.y + 60);
        g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(0.5, "rgba(255,255,255,0.22)"); g.addColorStop(1, "rgba(255,255,255,0)");
        fx.fillStyle = g; fx.fillRect(C9.x - IS, C9.y - IS, IS * 2, IS * 2); fx.restore();
      }
    }
    // 文字：软件名、版本、作者、网址（全部取自 AppInfo.cs / ExamClock.csproj）
    const yN = V ? 1110 : H * 0.62, size = V ? 150 : 112;
    P.drawLine(fx, INFO.name, { x: W / 2, y: yN, size, weight: 900, spacing: 10, color: C.cream, each: popEach(t, 30.05, 0.07, 0.6, 60) });
    P.drawLine(gl, INFO.name, { x: W / 2, y: yN, size, weight: 900, spacing: 10, color: C.purple, alpha: 0.45, each: popEach(t, 30.05, 0.07, 0.6, 60) });
    const line2 = "v" + INFO.version + " · 免费 · 开源 · Windows";
    const s2 = fit(line2, V ? 52 : 44, 600, W * 0.9);
    P.drawLine(fx, line2, { x: W / 2, y: yN + (V ? 120 : 92), size: s2, weight: 600, spacing: 3, color: C.cream, alpha: 0.9, each: popEach(t, 30.4, 0.02, 0.45, 24) });
    P.drawLine(fx, "作者 " + INFO.author, { x: W / 2, y: yN + (V ? 205 : 160), size: V ? 44 : 36, weight: 500, spacing: 3, color: "#C9C3D9", each: popEach(t, 30.65, 0.02, 0.45, 20) });
    const url = INFO.repoUrl, su = fit(url, V ? 38 : 34, 500, W * 0.9);
    P.drawLine(fx, url, { x: W / 2, y: yN + (V ? 280 : 222), size: su, weight: 500, spacing: 0, color: "#C4A8FF", family: P.MONO, each: popEach(t, 30.8, 0.008, 0.4, 14) });
  }

  // =====================================================================
  // 背景氛围（随镜头变化）
  // =====================================================================
  function drawBackground(t) {
    const blobs = [];
    const b = (x, y, r, rgb, a) => blobs.push({ x, y, r, rgb, a });
    if (t < 3) {
      b(C1.x, C1.y, 700, C.purpleRGB, 0.10 * inv(1.0, 2.5, t));
    } else if (t < 12) {
      const warm = t > 9.8 && t < 11.0 ? 0.5 + 0.5 * Math.sin((t - 9.8) * TAU * 2 - Math.PI / 2) : 0;
      const calm = 1 - 0.6 * inv(11.0, 11.6, t);
      b(W * (0.18 + 0.05 * Math.sin(t * 0.6)), H * 0.15, W * 0.6, C.purpleRGB, 0.20 * calm);
      b(W * 0.85, H * (0.85 + 0.04 * Math.cos(t * 0.5)), W * 0.55, C.blue === "#2E7BFF" ? "46,123,255" : "46,123,255", 0.13 * calm);
      if (t > 9.7) b(W * 0.5, H * 0.55, W * 0.7, C.amberRGB, 0.16 * warm * (1 - inv(10.9, 11.1, t)));
    } else if (t < 16) {
      b(W * 0.3, H * 0.2, W * 0.6, C.purpleRGB, 0.12);
    } else if (t < 24) {
      const q = t * 0.55;
      b(W * (0.30 + 0.22 * Math.sin(q * 1.3)), H * (0.35 + 0.25 * Math.cos(q * 0.9)), W * 0.5, "124,77,255", 0.42);
      b(W * (0.72 + 0.18 * Math.cos(q * 1.1)), H * (0.62 + 0.25 * Math.sin(q * 1.4)), W * 0.45, "46,123,255", 0.34);
      b(W * (0.55 + 0.25 * Math.sin(q * 0.8 + 2)), H * (0.5 + 0.3 * Math.sin(q * 1.2 + 1)), W * 0.32, "34,211,197", 0.22);
    } else if (t < 29) {
      b(W * 0.5, H * 0.3, W * 0.7, C.purpleRGB, 0.16);
      b(W * 0.8, H * 0.9, W * 0.5, "46,123,255", 0.08);
    } else {
      b(C9.x, C9.y, W * 0.6, C.purpleRGB, 0.10 + 0.12 * inv(29.5, 30.5, t));
    }
    P.drawBg(t, { blobs });
  }

  // =====================================================================
  // 时间轴：每帧调用
  // =====================================================================
  const ACTORS = [[A_hero, 3.0, 12.0], [A_wall, 11.9, 16.0], [A_set, 15.6, 24.0], [A_mini, 26.3, 29.6]];
  P.seek = async (t) => {
    P.t = t;
    const frame = Math.round(t * P.FPS);
    P.clearAll();
    for (const [a, t0, t1] of ACTORS) if (t >= t0 && t < t1) await a.update(t);
    drawBackground(t);
    // 镜头 1
    if (t < 3.0) drawHook(t);
    // 镜头 2～3：主角窗口
    const heroOn = t >= 3.0 && t < 12.0;
    P.show(hero.root, heroOn);
    if (heroOn) {
      place(hero, heroPose(t));
      sheen(hero, t < 4.6 ? lerp(-40, 140, E.inOutCubic(inv(3.55, 4.45, t))) : t < 7 ? lerp(-40, 140, E.inOutCubic(inv(5.7, 6.5, t))) : lerp(-40, 140, E.inOutCubic(inv(10.85, 11.5, t))));
      P.css(hero.dim, { opacity: String(0.25 * inv(11.0, 11.5, t) * (1 - inv(11.75, 11.9, t))) });
      drawHeroOverlay(t);
      P.drawDust(back, t, { alpha: 1 - 0.6 * inv(11.0, 11.5, t), speed: t > 11 ? 0.3 : 1 });
    }
    if (t >= 3.0 && t < 4.0) drawExplosion(t);
    if (heroOn) { if (t < 7.0) drawHeroCaption(t); else drawProgressText(t); }
    // 镜头 4：桌面
    const deskOn = t >= 12.0 && t < 16.0;
    P.show(desk, deskOn);
    if (deskOn) { drawDesk(t); drawDeskCaption(t); P.drawDust(fx, t, { alpha: 0.5, camX: t }); }
    // 镜头 5～6：设置
    const setOn = t >= 16.0 && t < 24.0;
    P.show(setw.root, setOn);
    if (setOn) { place(setw, setPose(t)); drawSetOverlay(t); drawSetBack(t); drawSetCaption(t); P.drawDust(back, t, { alpha: 0.7 }); }
    // 镜头 7：终端
    const termOn = t >= 24.0 && t < 27.0;
    P.show(termwin, termOn);
    if (termOn) {
      const p = termPose(t);
      P.css(termwin, { transform: "translate3d(0," + TY + "px," + p.z.toFixed(1) + "px) rotateX(" + p.rx.toFixed(2) + "deg) rotateY(" + p.ry.toFixed(2) + "deg) scale(" + p.s.toFixed(4) + ")" });
      drawTerminal(t); drawTermCaption(t);
      P.drawDust(back, t, { alpha: 0.6 });
      glowDot(gl, W / 2, H / 2 + TY, TW * 0.6, C.purpleRGB, 0.10);
    }
    // 镜头 7 结尾～9：真实时钟（小窗）
    const miniOn = t >= 26.8 && t < 29.6;
    P.show(mini.root, miniOn);
    if (miniOn) {
      const kw = inv(26.8, 27.0, t);
      P.css(mini.body, { clipPath: kw < 1 ? "inset(0 0 " + ((1 - E.inOutCubic(kw)) * 100).toFixed(2) + "% 0 round 18px)" : "none" });
      if (kw < 1) { const yy = H / 2 + TY - TH / 2 + TH * E.inOutCubic(kw); glowDot(gl, W / 2, yy, TW * 0.32, C.purpleRGB, 0.45); fx.save(); fx.fillStyle = "rgba(255,255,255,0.85)"; fx.fillRect(W / 2 - TW / 2, yy - 1.5, TW, 3); fx.restore(); }
      const kb = E.inOutCubic(inv(27.0, 27.5, t));
      const kc = E.inExpo(inv(29.0, 29.5, t));
      const s = lerp(1, V ? 0.62 : 0.5, kb) * (1 - kc);
      const y = lerp(TY, V ? -560 : -250, kb);
      place(mini, { x: lerp(0, 0, kb), y: lerp(y, C9.y - H / 2, kc), z: lerp(0, -200, kb), rx: lerp(0, 8, kb), ry: lerp(0, -14, kb) + 300 * kc, s: Math.max(0.001, s) });
      P.css(mini.dim, { opacity: String(0.45 * kb) });
      clearOv(mini);
    }
    if (t >= 27.0 && t < 29.6) drawBadges(t);
    if (t >= 29.0) drawEnd(t);
    // 全局：后期
    P.finishGlow(6, 1);
    P.drawGrain(frame);
  };

  // 后期效果表：哪些帧做运动模糊（多次采样平均）、色差（红蓝错位）
  P.fxAt = (t) => {
    const r = { mb: 1, ca: 0 };
    const win = (a, b) => t >= a && t < b;
    if (win(2.93, 3.2)) r.ca = 9 * (1 - inv(2.93, 3.2, t)) + 2;
    if (win(6.93, 7.3)) { r.mb = 4; r.ca = 7 * Math.sin(Math.PI * inv(6.93, 7.3, t)); }
    if (win(11.78, 12.15)) { r.mb = 4; r.ca = 8 * Math.sin(Math.PI * inv(11.78, 12.15, t)); }
    if (win(12.6, 13.3)) r.mb = 3;
    if (win(15.8, 16.3)) { r.mb = 4; r.ca = 8 * Math.sin(Math.PI * inv(15.8, 16.3, t)); }
    if (win(23.1, 23.45)) r.ca = 6 * Math.sin(Math.PI * inv(23.1, 23.45, t));
    if (win(23.8, 24.2)) { r.mb = 4; r.ca = 6 * Math.sin(Math.PI * inv(23.8, 24.2, t)); }
    if (win(26.8, 27.05)) r.ca = 5 * Math.sin(Math.PI * inv(26.8, 27.05, t));
    if (win(28.95, 29.6)) { r.mb = 4; r.ca = t < 29.2 ? 5 * Math.sin(Math.PI * inv(28.95, 29.2, t)) : 0; }
    return r;
  };
  // 镜头表（写入 beats.json）
  P.SHOTS = [
    { n: 1, a: 0, b: 3, name: "钩子：光点 → 光环 → 问句被吸入" },
    { n: 2, a: 3, b: 7, name: "主角登场：真实时钟界面" },
    { n: 3, a: 7, b: 12, name: "倒计时与进度线（时间压缩）" },
    { n: 4, a: 12, b: 16, name: "动态壁纸（示意桌面）" },
    { n: 5, a: 16, b: 21, name: "玻璃设置窗口" },
    { n: 6, a: 21, b: 24, name: "就地编辑与撤销" },
    { n: 7, a: 24, b: 27, name: "由 Claude Code 编写" },
    { n: 8, a: 27, b: 29, name: "轻与安心" },
    { n: 9, a: 29, b: 32, name: "结尾：图标与信息" },
  ];
  P.ACCENTS = [
    [1.72, "光环闭合"], [3.0, "光环炸开"], [7.0, "推近进度线"], [9.8, "进入最后 15 分钟（琥珀色）"], [11.0, "考试结束"],
    [13.3, "时钟落进壁纸"], [17.0, "翻页：外观"], [18.0, "翻页：提醒"], [19.0, "翻页：壁纸"], [20.0, "翻页：通用"],
    [22.6, "卡片碎裂"], [23.1, "撤销倒带"], [26.2, "构建成功"], [27.0, "标签 1"], [27.5, "标签 2"], [28.0, "标签 3"], [29.0, "收回光环"], [30.0, "图标成形"],
  ];
  window.promo = { seek: P.seek, fx: P.fxAt, ready: true, shots: P.SHOTS, accents: P.ACCENTS, dur: P.DUR, fps: P.FPS, info: INFO };
  // 浏览器预览：?t=秒 定格；&play 从头按帧播放（不是实时）
  if (qsGet("t") !== null) await P.seek(+qsGet("t"));
  if (qsGet("play") !== null) { let f = 0; const step = async () => { await P.seek(f / P.FPS); f = (f + 1) % (P.DUR * P.FPS); setTimeout(step, 0); }; step(); }
  function qsGet(k) { return new URLSearchParams(location.search).get(k); }
})().catch((e) => { console.error(e); window.promoError = String(e && e.stack || e); });
