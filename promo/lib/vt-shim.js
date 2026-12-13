/* 虚拟时钟垫片（只用于宣传片渲染，不属于软件本身）
 * ---------------------------------------------------------------------------
 * 由 promo/tools/serve.js 在送出软件真实页面（index.html / settings.html）时，
 * 作为 <head> 里的第一个脚本注入。它把页面里所有“和时间有关的东西”换成一个
 * 由宣传片时间轴控制的虚拟时钟：
 *   Date / Date.now / performance.now / setTimeout / setInterval /
 *   requestAnimationFrame，以及 CSS 动画和过渡（document.getAnimations()）。
 * 这样软件页面里的 JS 完全照原样运行（秒数、倒计时、进度线都是它自己算的），
 * 只是“现在几点”由时间轴决定：给定时间轴上的时刻 t，画面完全确定。
 * 页面源码本身一个字都不改。
 */
(function () {
  "use strict";
  if (window.__vt) return;
  const RealDate = Date;
  let vnow = 0;              // 虚拟“现在”（UTC 毫秒）
  try {                      // 起点：父页面为这个框架指定的时刻，或者父页面（嵌套的预览时钟）当前的虚拟时间
    const P = window.parent;
    if (P && P !== window) vnow = (P.__vtStarts && P.__vtStarts[window.name]) || (P.__vt && P.__vt.now) || 0;
  } catch (e) { }
  let perfOrigin = vnow;     // performance.now() 的零点（虚拟）
  let settleMs = 0;          // 快进时：新出现的 CSS 动画按“已经开始 settleMs 毫秒”处理
  let seq = 1;
  const timers = new Map();  // id → {fn, args, due, every}
  const rafs = new Map();    // id → fn
  const animStart = new WeakMap();

  function VDate(...a) {
    if (!new.target) return new RealDate(vnow).toString();
    return a.length ? new RealDate(...a) : new RealDate(vnow);
  }
  VDate.prototype = RealDate.prototype;
  VDate.now = () => vnow;
  VDate.UTC = RealDate.UTC;
  VDate.parse = RealDate.parse;
  window.Date = VDate;
  try { Object.defineProperty(performance, "now", { configurable: true, value: () => vnow - perfOrigin }); } catch (e) { }

  const call = (fn, args) => { try { if (typeof fn === "function") fn(...(args || [])); else (0, eval)(String(fn)); } catch (e) { console.error("[vt]", e); } };
  window.setTimeout = (fn, ms, ...args) => { const id = seq++; timers.set(id, { fn, args, due: vnow + Math.max(0, +ms || 0), every: 0 }); return id; };
  window.setInterval = (fn, ms, ...args) => { const id = seq++; const every = Math.max(1, +ms || 0); timers.set(id, { fn, args, due: vnow + every, every }); return id; };
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  window.requestAnimationFrame = (fn) => { const id = seq++; rafs.set(id, fn); return id; };
  window.cancelAnimationFrame = (id) => { rafs.delete(id); };

  /** CSS 动画、过渡：全部暂停，进度按虚拟时间设定（第一次见到它的时刻 = 它开始的时刻） */
  function syncAnims() {
    let list;
    try { list = document.getAnimations(); } catch (e) { return; }
    for (const a of list) {
      if (!animStart.has(a)) { animStart.set(a, vnow - settleMs); try { a.pause(); } catch (e) { } }
      try { a.currentTime = Math.max(0, vnow - animStart.get(a)); } catch (e) { }
    }
  }
  function childVts() {
    const out = [];
    for (let i = 0; i < window.frames.length; i++) { try { const w = window.frames[i]; if (w.__vt) out.push(w.__vt); } catch (e) { } }
    return out;
  }

  window.__vt = {
    /** 直接设定虚拟时间（不运行计时器），用于初始化 */
    init(ms) { vnow = ms; perfOrigin = ms; for (const c of childVts()) c.init(ms); },
    get now() { return vnow; },
    /** 推进到 target：按到期顺序运行计时器，最后运行一次 requestAnimationFrame 回调 */
    advanceTo(target, opts) {
      opts = opts || {};
      if (target < vnow) target = vnow;
      // 快进（一次跳过很多秒）：先把时间设到目标，过期的计时器各只运行一次（按时间重新排程的循环不会被重复运行几千次）
      const jump = target - vnow > (opts.jumpOver || 1500);
      if (jump) {
        vnow = target; settleMs = opts.settle == null ? 400 : opts.settle;
        for (const [, t] of timers) if (t.due < target) t.due = target;
        for (const [, t] of timers) if (t.every) t.due = target;
      }
      let guard = 0;
      for (;;) {
        let best = null, bid = 0;
        for (const [id, t] of timers) if (t.due <= target && (!best || t.due < best.due || (t.due === best.due && id < bid))) { best = t; bid = id; }
        if (!best) break;
        if (++guard > 20000) { console.error("[vt] too many timers"); break; }
        vnow = Math.max(vnow, best.due);
        if (best.every) best.due += best.every; else timers.delete(bid);
        call(best.fn, best.args);
        syncAnims();
      }
      vnow = target;
      if (opts.raf !== false) {
        const list = [...rafs.values()]; rafs.clear();
        const ts = vnow - perfOrigin;
        for (const fn of list) call(fn, [ts]);
      }
      syncAnims();
      settleMs = 0;
      for (const c of childVts()) c.advanceTo(target, opts);
    },
    /** 在当前虚拟时刻执行一个操作（点击、输入等），之后同步动画 */
    act(fn) { call(fn); syncAnims(); },
    syncAnims,
    pending() { return timers.size; },
  };
  // 页面加载时自带的 CSS 动画：立刻暂停在开头，等时间轴推进
  document.addEventListener("DOMContentLoaded", syncAnims);
  window.addEventListener("load", syncAnims);
  try { if (window.parent && window.parent !== window && window.parent.__vtRegister) window.parent.__vtRegister(window); } catch (e) { }
})();
