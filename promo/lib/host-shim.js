/* 假主程序（只用于宣传片渲染，不属于软件本身）
 * ---------------------------------------------------------------------------
 * 软件的设置窗口 settings.html 运行在 WebView2 里，和 C# 主程序用 chrome.webview 收发消息。
 * 宣传片在浏览器里直接运行真实的 settings.html，所以需要一个“假主程序”回答它：
 * 这里的规则逐条照抄仓库里的测试替身 tests/web/settings-host.js
 * （它又与 Models/ExamEditor.cs、Models/ExamRules.cs 一致，C# 那边有单元测试）。
 * 初始设置、程序信息由宣传片页面通过 parent.__hostConfig 提供。
 * 计时器用的是 vt-shim.js 里的虚拟时钟，所以“已保存”等回复也按时间轴确定地出现。
 */
(function () {
  "use strict";
  if (window.top === window) return;
  let conf = null;
  try { conf = window.parent.__hostConfig; } catch (e) { }
  if (!conf) return;
  const state = JSON.parse(JSON.stringify(conf.state));
  const info = JSON.parse(JSON.stringify(conf.info));
  const startPage = conf.page || "exam";

  const pad = (n) => (n < 10 ? '0' : '') + n;
  const parseT = (s) => { const m = /^(\d+):(\d{2})$/.exec(String(s || '').trim()); if (!m) return null; const h = +m[1], mi = +m[2]; return h <= 23 && mi <= 59 ? h * 60 + mi : null; };
  const normT = (v) => { const raw = String(v || '').trim(); let t = raw.replace(/：/g, ':').replace(/\./g, ':');
    if (/^\d{3,4}$/.test(t)) t = t.slice(0, -2) + ':' + t.slice(-2); else if (/^\d{1,2}$/.test(t)) t += ':00';
    const m = parseT(t); return m === null ? raw : pad(Math.floor(m / 60)) + ':' + pad(m % 60); };
  const norm = (e) => ({ date: String(e.date || '').trim(), subject: String(e.subject || '').trim(), start: normT(e.start), end: normT(e.end) });
  const same = (a, b) => { const x = norm(a), y = norm(b); return x.date === y.date && x.subject === y.subject && x.start === y.start && x.end === y.end; };
  function validate(c, others) {
    if (!c.subject) return ['请选择或输入考试科目。', 'subject'];
    if (c.subject.length > 20) return ['科目名称太长了，请控制在 20 个字以内。', 'subject'];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.date)) return ['考试日期格式不正确。', 'date'];
    const s = parseT(c.start), e = parseT(c.end);
    if (s === null) return ['开始时间格式不正确，应为“时:分”，例如 09:00。', 'time'];
    if (e === null) return ['结束时间格式不正确，应为“时:分”，例如 11:00。', 'time'];
    if (e === s) return ['开始时间和结束时间不能相同。', 'time'];
    if (e < s) return [`结束时间（${c.end}）早于开始时间（${c.start}），请检查。本软件不支持跨越午夜的考试。`, 'time'];
    if (e - s < 5) return ['考试时长不能少于 5 分钟，请检查开始和结束时间。', 'time'];
    for (const o of others) {
      if (o.date !== c.date) continue;
      const os = parseT(o.start), oe = parseT(o.end);
      if (os === null || oe === null) continue;
      if (s < oe && os < e) return [`这场考试（${c.start}–${c.end}）与已有的“${o.subject} ${o.start}–${o.end}”时间重叠，请调整时间。`, 'time'];
    }
    return null;
  }
  const sort = (l) => l.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (parseT(a.start) || 0) - (parseT(b.start) || 0));
  function examApply(list, m) {
    if (m.op === 'add') { const e = norm(m.exam); const v = validate(e, list); if (v) return { error: v[0], field: v[1] };
      list.push(e); sort(list); return { exam: e, count: 1, changed: true, removed: [] }; }
    if (m.op === 'update') { const i = list.findIndex(x => same(x, m.orig));
      if (i < 0) return { error: '找不到这场考试（可能刚被删除或在别处修改过），请重新打开它。', field: 'other' };
      const e = norm(m.exam); if (same(list[i], e)) return { exam: list[i], removed: [] };
      const v = validate(e, list.filter((_, k) => k !== i)); if (v) return { error: v[0], field: v[1] };
      list[i] = e; sort(list); return { exam: e, count: 1, changed: true, removed: [] }; }
    if (m.op === 'delete') { const removed = []; for (const it of m.exams || []) { const i = list.findIndex(x => same(x, it)); if (i >= 0) removed.push(...list.splice(i, 1)); }
      return { removed, count: removed.length, changed: removed.length > 0 }; }
    if (m.op === 'restore') { let n = 0; const failed = [];
      for (const it of m.exams || []) { const e = norm(it); if (list.some(x => same(x, e))) continue; const v = validate(e, list);
        if (v && v[0].includes('重叠')) { failed.push(`“${e.subject} ${e.start}–${e.end}”：${v[0]}`); continue; } list.push(e); n++; }
      if (n) sort(list);
      return { count: n, changed: n > 0, removed: [], error: failed.length ? '有 ' + failed.length + ' 场没能恢复：' + failed.join('；') : null, field: failed.length ? 'other' : null }; }
    return { error: '未知的考试操作：' + m.op, field: 'other' };
  }
  state.exams = sort((state.exams || []).map(e => Object.assign({}, e)));
  const listeners = [];
  const post = (m) => listeners.forEach(f => f({ data: m }));
  window.__hostSent = [];
  window.__hostState = state;
  window.chrome = window.chrome || {};
  window.chrome.webview = {
    postMessage: (m) => {
      window.__hostSent.push(m);
      setTimeout(() => {
        if (m.type === 'ready') post({ type: 'init', state, info, page: startPage });
        else if (m.type === 'set') { state[m.key] = m.value; post({ type: 'saved', key: m.key }); }
        else if (m.type === 'exam') {
          const r = examApply(state.exams, m);
          post(Object.assign({ type: 'examResult', id: m.id, op: m.op }, r));
          if (r.changed) post({ type: 'state', state: Object.assign({}, state, { exams: state.exams.map(e => Object.assign({}, e)) }) });
        }
      }, 5);
    },
    addEventListener: (t, f) => { if (t === 'message') listeners.push(f); },
  };
})();
