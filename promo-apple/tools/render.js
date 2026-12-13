// 逐帧渲染宣传片：无头 Chromium 打开 promo-apple/index.html，按帧调用 promo.renderAt(t) 并截图（JPEG）。
// 不是实时录屏：每一帧的画面只由 t 决定。
//
// 用法：node promo-apple/tools/render.js --layout landscape|vertical --out <帧目录> [--from 秒] [--to 秒] [--step N] [--workers 2] [--quality 95]
//       node promo-apple/tools/render.js --cues promo-apple/cues.json     （只导出事件清单）
// 需要：playwright（及其 Chromium）、系统里装有 Noto Sans CJK SC（软件页面的中文字体）
const fs = require('fs');
const path = require('path');
const http = require('http');
let playwright;
try { playwright = require('playwright'); } catch (e) { playwright = require('/opt/node-tools/node_modules/playwright'); }

const ROOT = path.resolve(__dirname, '../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? a.concat([[v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]]) : a), []));
const layout = args.layout || 'landscape';
const quality = +(args.quality || 95);
const workers = +(args.workers || 2);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.json': 'application/json' };
function serve() {
  return new Promise((res) => {
    const srv = http.createServer((req, rsp) => {
      const p = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
      if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { rsp.writeHead(404); return rsp.end(); }
      rsp.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(p).pipe(rsp);
    }).listen(0, '127.0.0.1', () => res(srv));
  });
}

async function openPage(browser, port) {
  const W = layout === 'vertical' ? 1080 : 1920, H = layout === 'vertical' ? 1920 : 1080;
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.error('[页面错误]', e.message));
  await page.goto(`http://127.0.0.1:${port}/promo-apple/index.html?layout=${layout}${args.page ? '&page=' + args.page : ''}`);
  await page.waitForFunction(() => window.promo && (window.promo.ready || window.promo.error), null, { timeout: 60000 });
  const err = await page.evaluate(() => window.promo.error);
  if (err) throw new Error(err);
  return page;
}

(async () => {
  const srv = await serve();
  const port = srv.address().port;
  const browser = await playwright.chromium.launch();
  try {
    if (args.cues) {
      const page = await openPage(browser, port);
      const cues = await page.evaluate(() => ({ fps: promo.FPS, duration: promo.DURATION, events: promo.cues() }));
      fs.writeFileSync(args.cues, JSON.stringify(cues, null, 2) + '\n');
      console.log('已写入', args.cues, cues.events.length, '个事件');
      return;
    }
    const out = path.resolve(args.out);
    fs.mkdirSync(out, { recursive: true });
    const FPS = 30, from = Math.round((+(args.from || 0)) * FPS), to = Math.round((+(args.to || 35)) * FPS), step = +(args.step || 1);
    const frames = []; for (let f = from; f < to; f += step) frames.push(f);
    // 按镜头边界把帧分给多个页面并行（每个页面从自己那段的开头连续渲染，保证动画状态与顺序渲染一致）
    const cut = [0, 21 * FPS, 1e9];
    const groups = workers > 1 ? [frames.filter(f => f < cut[1]), frames.filter(f => f >= cut[1])] : [frames];
    const t0 = Date.now();
    let done = 0;
    await Promise.all(groups.filter(g => g.length).map(async (g) => {
      const page = await openPage(browser, port);
      // 预热：从本段所在镜头的开头连续推进到第一帧（不截图），让一次性动画的状态与顺序渲染一致
      const shotStarts = (await page.evaluate(() => promo.TL.shots.map(s => s.start))).map(s => Math.round(s * FPS));
      const warmFrom = Math.max(...shotStarts.filter(s => s <= g[0]));
      for (let f = warmFrom; f < g[0]; f++) await page.evaluate((t) => promo.renderAt(t), f / FPS);
      for (const f of g) {
        await page.evaluate((t) => promo.renderAt(t), f / FPS);
        await page.screenshot({ path: path.join(out, 'f' + String(f).padStart(5, '0') + '.jpg'), type: 'jpeg', quality });
        if (++done % 30 === 0) process.stdout.write(`\r${done}/${frames.length} 帧  ${((Date.now() - t0) / 1000).toFixed(0)} 秒`);
      }
      await page.close();
    }));
    const sec = (Date.now() - t0) / 1000;
    console.log(`\n完成 ${frames.length} 帧，用时 ${sec.toFixed(1)} 秒（${(sec / frames.length).toFixed(2)} 秒/帧）`);
    fs.writeFileSync(path.join(out, 'render-time.txt'), `${frames.length} frames, ${sec.toFixed(1)} s\n`);
  } finally {
    await browser.close();
    srv.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
