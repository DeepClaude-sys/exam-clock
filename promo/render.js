// 逐帧渲染宣传片：无头浏览器按帧推进（promo.seek(t)）→ JPEG 截图 → 少数帧做运动模糊/色差合成 → ffmpeg 合成 H.264
//
// 用法（在仓库根目录）：
//   node promo/render.js                         横屏全片 → promo/desktop-clock-promo.mp4
//   node promo/render.js --layout v              竖屏全片 → promo/desktop-clock-promo-vertical.mp4
//   node promo/render.js --from 5 --to 8 --out promo/sample.mp4     只渲染 5～8 秒的样片
//   选项：--workers N（并行页面数，默认 2）--frames 目录（保留逐帧 JPEG）--keep（不删除逐帧）--crf N
// 依赖：Node.js、Playwright（自带 Chromium）、ffmpeg。
const { chromium } = require('playwright');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { start } = require('./server');

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : d; };
const layout = opt('layout', 'h') === 'v' ? 'v' : 'h';
const W = layout === 'v' ? 1080 : 1920, H = layout === 'v' ? 1920 : 1080, FPS = 30;
const from = +opt('from', 0), to = +opt('to', 32);
const out = path.resolve(opt('out', path.join(__dirname, layout === 'v' ? 'desktop-clock-promo-vertical.mp4' : 'desktop-clock-promo.mp4')));
const workers = Math.max(1, +opt('workers', 2));
const framesDir = path.resolve(opt('frames', path.join(os.tmpdir(), 'promo-frames-' + layout + '-' + process.pid)));
const keep = !!opt('keep', false) || !!opt('frames', false);
const crf = +opt('crf', 20);
const QUALITY = 92;

async function openPromo(browser, url) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, timezoneId: 'Asia/Shanghai', locale: 'zh-CN' });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.error('[页面]', m.text()); });
  page.on('pageerror', (e) => console.error('[页面错误]', e.message));
  await page.goto(url + '/promo/index.html?layout=' + layout);
  await page.waitForFunction(() => (window.promo && window.promo.ready) || window.promoError, null, { timeout: 60000 });
  const err = await page.evaluate(() => window.promoError);
  if (err) throw new Error(err);
  return page;
}

// 合成页：多张采样平均（运动模糊）+ 色差（红、蓝通道按中心缩放错开）
async function openCompositor(browser) {
  const page = await (await browser.newContext({ viewport: { width: 64, height: 64 } })).newPage();
  await page.setContent('<canvas id=c></canvas>');
  await page.evaluate(([W, H]) => {
    const c = document.getElementById('c'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    const tmp = (() => { const x = document.createElement('canvas'); x.width = W; x.height = H; return x; })();
    const load = (b64) => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = 'data:image/jpeg;base64,' + b64; });
    window.compose = async (list, ca, q) => {
      const ims = await Promise.all(list.map(load));
      g.globalCompositeOperation = 'source-over';
      ims.forEach((im, i) => { g.globalAlpha = 1 / (i + 1); g.drawImage(im, 0, 0); }); // 依次按 1/(i+1) 叠加 = 精确平均
      g.globalAlpha = 1;
      if (ca > 0.3) {
        const t = tmp.getContext('2d');
        t.globalCompositeOperation = 'source-over'; t.drawImage(c, 0, 0);
        const chan = (color, scale) => {
          const x = document.createElement('canvas'); x.width = W; x.height = H; const xg = x.getContext('2d');
          xg.translate(W / 2, H / 2); xg.scale(scale, scale); xg.translate(-W / 2, -H / 2);
          xg.drawImage(tmp, 0, 0); xg.setTransform(1, 0, 0, 1, 0, 0);
          xg.globalCompositeOperation = 'multiply'; xg.fillStyle = color; xg.fillRect(0, 0, W, H);
          return x;
        };
        const k = ca / (W / 2);
        const r = chan('#f00', 1 + 2 * k), gg = chan('#0f0', 1 + k), b = chan('#00f', 1); // 只向外放大，画面边缘不会露出缺色的边
        g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
        g.globalCompositeOperation = 'lighter'; g.drawImage(r, 0, 0); g.drawImage(gg, 0, 0); g.drawImage(b, 0, 0);
        g.globalCompositeOperation = 'source-over';
      }
      return c.toDataURL('image/jpeg', q).split(',')[1];
    };
  }, [W, H]);
  return page;
}

async function shot(page, t) {
  await page.evaluate((t) => window.promo.seek(t), t);
  return page.screenshot({ type: 'jpeg', quality: QUALITY });
}

async function renderRange(browser, url, frames, log) {
  const page = await openPromo(browser, url);
  const comp = await openCompositor(browser);
  for (const f of frames) {
    const t = f / FPS;
    const fx = await page.evaluate((t) => window.promo.fx(t), t);
    let buf;
    if (fx.mb > 1 || fx.ca > 0.3) {
      const shots = [];
      if (fx.mb > 1) {
        for (let j = 0; j < fx.mb; j++) shots.push((await shot(page, t + ((j + 0.5) / fx.mb - 0.5) * 0.8 / FPS)).toString('base64')); // 快门 0.8 帧
      } else shots.push((await shot(page, t)).toString('base64'));
      buf = Buffer.from(await comp.evaluate(([l, ca, q]) => window.compose(l, ca, q), [shots, fx.ca, QUALITY / 100]), 'base64');
    } else buf = await shot(page, t);
    fs.writeFileSync(path.join(framesDir, 'f_' + String(f).padStart(5, '0') + '.jpg'), buf);
    log(f);
  }
  await page.context().close();
  await comp.context().close();
}

(async () => {
  fs.mkdirSync(framesDir, { recursive: true });
  const { server, url } = await start();
  const browser = await chromium.launch({ args: ['--force-color-profile=srgb', '--hide-scrollbars', '--disable-lcd-text', '--font-render-hinting=none'] });
  const f0 = Math.round(from * FPS), f1 = Math.round(to * FPS);
  const all = []; for (let f = f0; f < f1; f++) all.push(f);
  const chunks = []; const per = Math.ceil(all.length / workers);
  for (let i = 0; i < workers; i++) chunks.push(all.slice(i * per, (i + 1) * per));
  const t0 = Date.now(); let done = 0;
  const log = () => {
    done++;
    if (done % 15 === 0 || done === all.length) {
      const el = (Date.now() - t0) / 1000;
      process.stdout.write(`\r[${layout}] ${done}/${all.length} 帧  已用 ${el.toFixed(0)} 秒  平均 ${(el / done).toFixed(2)} 秒/帧  预计还要 ${((all.length - done) * el / done).toFixed(0)} 秒   `);
    }
  };
  await Promise.all(chunks.filter(c => c.length).map((c) => renderRange(browser, url, c, log)));
  const renderSec = (Date.now() - t0) / 1000;
  console.log('\n逐帧渲染用时 ' + renderSec.toFixed(1) + ' 秒');
  await browser.close();
  server.close();

  // ffmpeg：H.264（yuv420p，兼容手机和剪映），无声
  const enc = (q) => spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-start_number', String(f0), '-i', path.join(framesDir, 'f_%05d.jpg'),
    '-frames:v', String(all.length), '-c:v', 'libx264', '-preset', 'slow', '-crf', String(q), '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-tune', 'film',
    '-movflags', '+faststart', '-an', out], { stdio: 'inherit' });
  const t1 = Date.now();
  let q = crf;
  enc(q);
  while (fs.statSync(out).size > 25 * 1024 * 1024 && q < 32) { q += 2; console.log('文件超过 25MB，CRF 调到 ' + q + ' 重新编码'); enc(q); }
  const encSec = (Date.now() - t1) / 1000;
  const mb = fs.statSync(out).size / 1024 / 1024;
  console.log(`输出 ${out}  ${W}×${H} ${FPS}fps  ${(all.length / FPS).toFixed(2)} 秒  ${mb.toFixed(2)} MB  CRF ${q}  编码用时 ${encSec.toFixed(1)} 秒`);
  fs.writeFileSync(out.replace(/\.mp4$/, '.render-log.json'), JSON.stringify({ layout, width: W, height: H, fps: FPS, from, to, frames: all.length, workers, renderSeconds: +renderSec.toFixed(1), encodeSeconds: +encSec.toFixed(1), crf: q, sizeMB: +mb.toFixed(2), framesDir }, null, 2));
  if (!keep) fs.rmSync(framesDir, { recursive: true, force: true });
})().catch((e) => { console.error(e); process.exit(1); });
