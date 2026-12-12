/* =====================================================================
   虚拟时钟（只用于宣传片渲染，不属于软件本身）
   ---------------------------------------------------------------------
   由 promo/server.js 在提供 src/ExamClock/Web/*.html 时插入到 <head> 最前面，
   在软件页面自己的脚本运行之前，把这些“时间来源”换成可控的假时钟：
     Date / Date.now / performance.now / setTimeout / setInterval /
     requestAnimationFrame
   以及页面里所有 CSS 动画和过渡（通过 Web Animations API 暂停后按虚拟时间设置 currentTime）。
   这样软件的真实界面可以在任意时刻被“定格”，画面只取决于虚拟时间，不依赖实时播放。
   宣传片主页面（promo/index.html）通过 iframe.contentWindow.__vclock 推进时间。
   ===================================================================== */
(function () {
  "use strict";
  const RealDate = Date;
  const parentClock = (() => { try { return window.parent !== window && window.parent.__vclock ? window.parent.__vclock : null; } catch (e) { return null; } })();
  let initial = RealDate.UTC(2026, 11, 7, 1, 0, 0);
  try {
    if (parentClock) initial = parentClock.now();
    else if (window.frameElement && window.frameElement.dataset.vt) initial = +window.frameElement.dataset.vt;
  } catch (e) { /* ignore */ }

  let vt = initial;                // 当前虚拟时间（毫秒，UTC 纪元）
  const origin = initial;          // performance.now() 的零点
  let seq = 0, nextId = 1;
  const timers = new Map();        // id -> {due, seq, fn, args, every}
  const FRAME = 1000 / 60;

  // ---- Date ----
  class FDate extends RealDate {
    constructor(...a) { if (a.length === 0) super(vt); else super(...a); }
    static now() { return vt; }
  }
  window.Date = FDate;
  // ---- performance.now ----
  try { performance.now = () => vt - origin; } catch (e) { /* ignore */ }

  // ---- 计时器 ----
  function add(fn, ms, args, every) {
    const id = nextId++;
    const d = Math.max(0, +ms || 0);
    timers.set(id, { due: vt + d, seq: seq++, fn, args, every: every ? Math.max(1, d) : 0 });
    return id;
  }
  window.setTimeout = (fn, ms, ...args) => add(fn, ms, args, false);
  window.setInterval = (fn, ms, ...args) => add(fn, ms, args, true);
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  // requestAnimationFrame：按 60Hz 的虚拟帧边界触发
  let rafQ = [], rafId = 1, rafTimer = 0;
  window.requestAnimationFrame = (fn) => {
    const id = rafId++;
    rafQ.push({ id, fn });
    if (!rafTimer) {
      const nextFrame = (Math.floor((vt - origin) / FRAME) + 1) * FRAME + origin;
      rafTimer = add(runRaf, nextFrame - vt, [], false);
    }
    return id;
  };
  window.cancelAnimationFrame = (id) => { rafQ = rafQ.filter(x => x.id !== id); };
  function runRaf() {
    rafTimer = 0;
    const q = rafQ; rafQ = [];
    const ts = vt - origin;
    for (const r of q) { try { r.fn(ts); } catch (e) { console.error(e); } }
  }

  // ---- CSS 动画 / 过渡：暂停后按虚拟时间定位 ----
  const starts = new WeakMap();
  const rates = {};                // animationName -> 播放倍率（宣传片里可让背景色块漂移得更明显）
  function scan() {
    let list;
    try { list = document.getAnimations(); } catch (e) { return; }
    for (const a of list) {
      if (!starts.has(a)) starts.set(a, vt);
      if (a.playState === "running") a.pause();
    }
  }
  function settle() {
    let list;
    try { list = document.getAnimations(); } catch (e) { return; }
    for (const a of list) {
      if (!starts.has(a)) starts.set(a, vt);
      const r = rates[a.animationName] || 1;
      try { a.pause(); a.currentTime = Math.max(0, (vt - starts.get(a)) * r); } catch (e) { /* ignore */ }
    }
  }

  const children = [];
  function earliest(limit) {
    let best = null;
    for (const [id, t] of timers) {
      if (t.due > limit) continue;
      if (!best || t.due < best.t.due || (t.due === best.t.due && t.seq < best.t.seq)) best = { id, t };
    }
    return best;
  }

  const api = {
    now: () => vt,
    /** 推进到虚拟时间 to（毫秒）。按时间顺序执行到期的计时器；每个回调后让微任务跑完。 */
    async advance(to, opts) {
      opts = opts || {};
      if (to < vt) to = vt;
      // 一次跳得很远（宣传片里“时间压缩”）时，只保留最后 maxCatchUp 毫秒内的计时器回调
      if (opts.maxCatchUp && to - vt > opts.maxCatchUp) {
        const shift = (to - opts.maxCatchUp) - vt;
        for (const t of timers.values()) if (t.due < vt + shift) t.due = Math.max(t.due, vt + shift);
        vt += shift;
      }
      for (let guard = 0; guard < 200000; guard++) {
        const n = earliest(to);
        if (!n) break;
        vt = Math.max(vt, n.t.due);
        if (n.t.every) { n.t.due += n.t.every; n.t.seq = seq++; } else timers.delete(n.id);
        try { n.t.fn.apply(window, n.t.args || []); } catch (e) { console.error(e); }
        scan();
        await Promise.resolve();
        for (const c of children) await c.advance(vt, opts);
      }
      vt = to;
      for (const c of children) await c.advance(to, opts);
    },
    /** 让页面里所有 CSS 动画、过渡停在当前虚拟时间对应的位置 */
    settle() { scan(); settle(); for (const c of children) c.settle(); },
    /** 在虚拟时间里执行一段操作（点击、输入），之后记录新产生的动画 */
    async act(fn) { const r = fn(); scan(); await Promise.resolve(); return r; },
    setRate(name, r) { rates[name] = r; },
    get pending() { return timers.size; },
    children,
  };
  window.__vclock = api;
  if (parentClock) parentClock.children.push(api);
})();
