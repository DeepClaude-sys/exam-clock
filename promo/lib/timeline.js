/* 宣传片的统一时间轴（浏览器和 Node 都能用）
 * - 所有镜头的起止、动画事件、软件界面里的操作都按这里的时刻发生；
 * - cues()：事件清单（写进 promo/cues.json），音效按它合成；
 * - G(t)：画面里“软件看到的现在几点”（虚拟系统时间），所有真实界面共用这一条。
 */
(function (root) {
  "use strict";
  const FPS = 30;
  const BPM = 90, BEAT = 60 / BPM;           // 每拍 0.6667 秒
  const b = (n) => +(n * BEAT).toFixed(6);    // 第 n 拍的时刻
  const DURATION = b(75);                     // 50 秒 = 75 拍

  // 镜头切换全部落在拍点上（与需求里的时刻相差不超过 0.17 秒）
  const SHOTS = [
    { id: 1, name: "钩子", start: 0, end: b(7) },
    { id: 2, name: "主角登场", start: b(7), end: b(16) },
    { id: 3, name: "倒计时与进度线", start: b(16), end: b(27) },
    { id: 4, name: "动态壁纸", start: b(27), end: b(36) },
    { id: 5, name: "玻璃设置窗口", start: b(36), end: b(47) },
    { id: 6, name: "就地编辑与撤销", start: b(47), end: b(54) },
    { id: 7, name: "由 Claude Code 编写", start: b(54), end: b(62) },
    { id: 8, name: "轻与安心", start: b(62), end: b(68) },
    { id: 9, name: "结尾", start: b(68), end: DURATION },
  ];
  const S = Object.fromEntries(SHOTS.map(s => [s.id, s]));

  // ---------------- 虚拟系统时间（北京时间 2026-12-14 星期一，虚构的一天） ----------------
  const DAY = "2026-12-14";
  const T0 = Date.UTC(2026, 11, 14, 0, 0, 0) - 8 * 3600e3;   // 当天 00:00（东八区）的 UTC 毫秒
  const hms = (h, m, s) => T0 + ((h * 60 + m) * 60 + s) * 1000;
  const inOutCubic = (k) => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  // 关键时刻
  const K = {
    examStart: b(11.5),               // 画面里 09:00:00 开考（7.667 秒）
    runStart: S[3].start,              // 进度线开始飞跑（时间压缩）
    runEnd: b(23),                     // 压缩结束，回到 1 倍速（10:59:59）
    examEnd: b(24.5),                  // 11:00:00 考试结束（16.333 秒）
    jumpStart: S[4].start,             // 飞向壁纸时快进到下午
    jumpEnd: b(28.35),                 // 18.9 秒：14:25:00，时钟落进壁纸
  };
  const RUN_FROM = hms(9, 0, 0) + (K.runStart - K.examStart) * 1000;  // 09:00:03
  const RUN_TO = hms(10, 59, 59);
  const JUMP_FROM = hms(10, 59, 59) + (K.jumpStart - K.runEnd) * 1000;
  const JUMP_TO = hms(14, 25, 0);
  /** 时间轴 t（秒）→ 软件里的“现在”（UTC 毫秒）。单调递增。
   * 整体加 10 毫秒：时钟页面在整秒后 8 毫秒刷新，这样秒数变化正好落在整秒所在的那一帧。 */
  const G = (t) => G0(t) + 10;
  function G0(t) {
    if (t < K.runStart) return hms(9, 0, 0) + (t - K.examStart) * 1000;
    if (t < K.runEnd) return RUN_FROM + (RUN_TO - RUN_FROM) * inOutCubic((t - K.runStart) / (K.runEnd - K.runStart));
    if (t < K.jumpStart) return RUN_TO + (t - K.runEnd) * 1000;
    if (t < K.jumpEnd) return JUMP_FROM + (JUMP_TO - JUMP_FROM) * inOutCubic((t - K.jumpStart) / (K.jumpEnd - K.jumpStart));
    return JUMP_TO + (t - K.jumpEnd) * 1000;
  }
  /** 在 [a,b] 内，G(t) 第一次 ≥ target 的时刻（二分），再取到所在帧（画面在这一帧开始变化） */
  function crossing(target, a, bb) {
    let lo = a, hi = bb;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (G(m) >= target) hi = m; else lo = m; }
    return frameCeil(hi);
  }
  const frameCeil = (t) => Math.ceil(t * FPS - 1e-6) / FPS;
  const isRealtime = (t) => (t < K.runStart) || (t >= K.runEnd && t < K.jumpStart) || t >= K.jumpEnd;
  const amberStart = crossing(hms(10, 45, 0), K.runStart, K.runEnd);

  // ---------------- 设置窗口里的操作（真实页面上的点击、输入） ----------------
  const ACT = {
    tabAppearance: b(37.5), topMost: b(39), tabRemind: b(40), warnPlus: b(41), tabWallpaper: b(42), tabGeneral: b(44), autoStart: b(45),
    cardClick: b(47.85), selectAll: b(48.35), type1: b(48.6), type2: b(48.95), enter: b(49.4), del: b(50.4), undo: b(52), restoreShow: b(52.6),
  };
  const HOST_DELAY = 0.005;  // 假主程序回复延迟（与测试替身一致）
  const STEPPER_DELAY = 0.35; // 加减按钮 350ms 后才保存（settings.html 的规则）

  // ---------------- 终端（第 7 镜）时间点 ----------------
  const TERM = {
    open: S[7].start, typeStart: b(54.6), prompt: "给桌面时钟加一个功能", charDt: 0.08,
    think: b(56.2), codeStart: b(57.3), codeEnd: b(59), build: b(59.2), test: b(59.9), assemble: b(60.4), materialize: b(61.2),
  };

  // ---------------- 事件清单 ----------------
  function cues() {
    const c = [];
    const add = (t, name, extra) => c.push(Object.assign({ t: +(+t).toFixed(4), name }, extra || {}));
    // 1 钩子
    add(0.25, "comet_fly", { dur: 1.4 });
    add(1.65, "ring_form");
    add(b(5.8), "text_absorb", { dur: 0.75 });
    add(S[2].start, "ring_burst");
    // 2 主角登场
    add(S[2].start + 0.08, "window_in", { dur: 1.2 });
    add(b(9), "glass_ding");
    // 秒数跳动（只在 1 倍速、时钟清楚可见的镜头里）
    const ticks = (a, z, tag) => {
      for (let t = a; t < z; t += 1 / FPS) {
        const t0 = Math.floor(G(t) / 1000), t1 = Math.floor(G(t + 1 / FPS) / 1000);
        if (t1 !== t0) add(frameCeil(t + 1 / FPS - 1e-9), "tick", { where: tag });
      }
    };
    ticks(b(8), S[3].start - 1 / FPS - 0.01, "主角时钟");
    add(K.examStart, "exam_start", { note: "画面里 09:00:00，开考：嗒声下垫一个轻的低音" });
    // 3 进度线
    add(K.runStart, "progress_run", { dur: K.runEnd - K.runStart });
    add(amberStart, "amber_enter");
    for (const n of [21, 22, 23, 24]) if (b(n) > amberStart + 0.1 && b(n) < K.examEnd) add(b(n), "amber_pulse");
    add(K.examEnd, "exam_end_chord");
    // 4 壁纸
    add(S[4].start, "fly_slide", { dur: K.jumpEnd - S[4].start });
    add(K.jumpEnd, "settle");
    ticks(K.jumpEnd + 0.1, S[4].end - 0.05, "壁纸时钟");
    // 5 设置窗口
    add(S[5].start, "settings_in", { dur: 1.0 });
    add(ACT.tabAppearance, "tab"); add(ACT.topMost, "click"); add(ACT.topMost + HOST_DELAY, "saved");
    add(ACT.tabRemind, "tab"); add(ACT.warnPlus, "click"); add(ACT.warnPlus + STEPPER_DELAY + HOST_DELAY, "saved");
    add(ACT.tabWallpaper, "tab"); add(ACT.tabGeneral, "tab"); add(ACT.autoStart, "click"); add(ACT.autoStart + HOST_DELAY, "saved");
    // 6 编辑与撤销
    add(S[6].start, "zoom_in");
    add(ACT.cardClick, "click");
    add(ACT.type1, "key"); add(ACT.type2, "key"); add(ACT.enter, "key"); add(ACT.enter + HOST_DELAY, "saved");
    add(ACT.del, "click"); add(ACT.del + 0.02, "shatter");
    add(ACT.undo, "click"); add(ACT.undo + 0.03, "rewind", { dur: ACT.restoreShow - ACT.undo });
    add(ACT.restoreShow, "restore_click");
    // 7 终端
    add(S[7].start, "term_open");
    for (let i = 0; i < TERM.prompt.length; i++) add(TERM.typeStart + i * TERM.charDt, "key");
    add(TERM.typeStart + TERM.prompt.length * TERM.charDt + 0.12, "key"); // 回车
    add(TERM.codeStart, "code_scroll", { dur: TERM.codeEnd - TERM.codeStart });
    add(TERM.build, "ding_build"); add(TERM.test, "ding_test");
    add(TERM.assemble, "assemble", { dur: TERM.materialize - TERM.assemble });
    add(TERM.materialize, "materialize");
    // 8 标签
    add(b(62.5), "pop1"); add(b(63.5), "pop2"); add(b(64.5), "pop3");
    // 9 结尾
    add(S[9].start, "suck_in", { dur: b(69.5) - S[9].start });
    add(b(69.5), "icon_form");
    return c.sort((x, y) => x.t - y.t);
  }

  // 转场：做运动模糊（每帧多采样）的时间段
  const MOTION_BLUR = [
    [b(5.85), b(6.95)], [S[2].start, S[2].start + 0.35], [S[3].start - 0.03, S[3].start + 0.4],
    [S[4].start, K.jumpEnd + 0.05], [S[5].start, S[5].start + 0.5], [S[6].start, S[6].start + 0.35],
    [ACT.del, ACT.del + 0.3], [S[7].start, S[7].start + 0.3], [TERM.assemble, TERM.materialize],
    [S[8].start, S[8].start + 0.3], [S[9].start, b(69.6)],
  ];
  // 色差（红蓝分离）强度：转场瞬间最大，很快衰减
  const CUTS = SHOTS.slice(1).map(s => s.start).concat([ACT.del, ACT.undo]);
  function aberration(t) {
    let a = 0;
    for (const c of CUTS) { const d = t - c; if (d > -0.07 && d < 0.3) a = Math.max(a, d < 0 ? (0.07 + d) / 0.07 : Math.exp(-d / 0.08)); }
    // 倒带时持续一点色差
    if (t > ACT.undo && t < ACT.restoreShow) a = Math.max(a, 0.55);
    return a;
  }

  function beats() {
    const list = [];
    for (let n = 0; n * BEAT <= DURATION + 1e-6; n++) list.push({ beat: n, t: b(n), bar: Math.floor(n / 4) + 1, downbeat: n % 4 === 0 });
    return {
      bpm: BPM, beatSeconds: +BEAT.toFixed(6), duration: DURATION, fps: FPS,
      note: "镜头切换都落在拍点上；beat 从 0 开始计数，downbeat 为每小节（4 拍）的第一拍",
      shots: SHOTS.map(s => ({ shot: s.id, name: s.name, start: +s.start.toFixed(4), end: +s.end.toFixed(4), startBeat: Math.round(s.start / BEAT) })),
      cuts: SHOTS.slice(1).map(s => ({ t: +s.start.toFixed(4), beat: Math.round(s.start / BEAT), into: s.id, name: s.name })),
      beats: list,
    };
  }

  const API = { FPS, BPM, BEAT, b, DURATION, SHOTS, S, DAY, T0, hms, G, K, ACT, TERM, HOST_DELAY, STEPPER_DELAY, amberStart, isRealtime,
    cues, beats, MOTION_BLUR, aberration, frameCeil };
  if (typeof module !== "undefined" && module.exports) module.exports = API; else root.TL = API;
})(typeof window !== "undefined" ? window : globalThis);
