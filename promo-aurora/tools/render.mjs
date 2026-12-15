#!/usr/bin/env node
// 逐帧渲染：无头 Chromium 打开宣传片页面，每帧调用 renderAt(t) 后截图（高质量 JPEG），用 ffmpeg 合成。
// 思路沿用参考仓库 harness/render.mjs（MIT），改用本机预装的 Playwright。
//   node tools/render.mjs --stills 0.5,6,9            → out/stills/
//   node tools/render.mjs --out desktop-clock-aurora.mp4 --audio audio.wav [--v 1] [--workers 2] [--from 0 --to 30]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { startServer } from './server.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const HERE = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

const args = {}; const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) { const k = argv[i].replace(/^--/, ''); const n = argv[i + 1]; if (n === undefined || n.startsWith('--')) args[k] = true; else { args[k] = n; i++; } }
const VERT = args.v === '1';
const QUALITY = +(args.q || 95);

const srv = await startServer();
const url = `http://127.0.0.1:${srv.address().port}/promo-aurora/index.html${VERT ? '?v=1' : ''}`;
const W = VERT ? 1080 : 1920, H = VERT ? 1920 : 1080;

async function openPage(browser) {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.text()); });
  page.on('pageerror', (e) => console.log('[page error]', e.message));
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction('window.__ready === true', null, { timeout: 120000, polling: 100 });
  return page;
}
const launch = () => chromium.launch({ args: ['--font-render-hinting=none', '--disable-lcd-text', '--force-color-profile=srgb', '--hide-scrollbars', '--mute-audio'] });
async function shot(page, t) {
  await page.evaluate((t) => window.renderAt(t), t);
  return page.screenshot({ type: 'jpeg', quality: QUALITY, clip: { x: 0, y: 0, width: W, height: H } });
}
function ffmpeg(a) {
  const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a], { stdio: ['pipe', 'inherit', 'inherit'] });
  return { p, done: new Promise((res, rej) => p.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg ' + c))))) };
}
const write = (s, b) => new Promise((res) => { if (!s.write(b)) s.once('drain', res); else res(); });

const t0 = performance.now();
try {
  if (args.stills) {
    const browser = await launch(); const page = await openPage(browser);
    const dir = path.resolve(args.dir || path.join(HERE, 'out', 'stills' + (VERT ? '-v' : '')));
    fs.mkdirSync(dir, { recursive: true });
    for (const t of String(args.stills).split(',').map(Number)) {
      const f = path.join(dir, `t${t.toFixed(2).padStart(5, '0')}.jpg`);
      fs.writeFileSync(f, await shot(page, t)); console.log(f);
    }
    await browser.close();
  } else {
    const FPS = 30, DUR = 30;
    const f0 = Math.round(+(args.from || 0) * FPS), f1 = Math.round(+(args.to || DUR) * FPS);
    const WORKERS = +(args.workers || 2);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'promo-'));
    const chunk = Math.ceil((f1 - f0) / WORKERS); let done = 0; const segs = [];
    console.log(`render ${W}x${H} frames ${f0}-${f1} workers=${WORKERS}`);
    await Promise.all(Array.from({ length: WORKERS }, async (_, w) => {
      const a = f0 + w * chunk, b = Math.min(f1, a + chunk); if (a >= b) return;
      const seg = path.join(tmp, `seg${w}.mkv`); segs[w] = seg;
      const browser = await launch(); const page = await openPage(browser);
      // 中间文件：JPEG 原样封装（不再压一次），最后统一编码
      const ff = ffmpeg(['-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'copy', seg]);
      for (let f = a; f < b; f++) {
        await write(ff.p.stdin, await shot(page, f / FPS));
        if (++done % 30 === 0) { const el = (performance.now() - t0) / 1000; console.log(`  ${done}/${f1 - f0}  ${el.toFixed(0)}s  ${(el / done).toFixed(2)}s/frame`); }
      }
      ff.p.stdin.end(); await ff.done; await browser.close();
    }));
    const list = path.join(tmp, 'list.txt');
    fs.writeFileSync(list, segs.filter(Boolean).map((s) => `file '${s}'`).join('\n'));
    if (args.mkv) {   // 保留无二次压缩的中间文件，方便之后分别合成有声 / 无声版
      await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', path.resolve(args.mkv)]).done;
      console.log('frames →', path.resolve(args.mkv));
    }
    if (args.out) {
      const enc = ['-f', 'concat', '-safe', '0', '-i', list];
      if (args.audio) enc.push('-i', path.resolve(args.audio));
      enc.push('-map', '0:v:0');
      if (args.audio) enc.push('-map', '1:a:0', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-ac', '2');
      enc.push('-vf', 'scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p',
        '-c:v', 'libx264', '-preset', 'slow', '-crf', String(args.crf || 18), '-profile:v', 'high', '-tune', 'grain',
        '-x264-params', 'aq-mode=3', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
        '-r', '30', '-t', String((f1 - f0) / FPS), '-movflags', '+faststart', path.resolve(args.out));
      await ffmpeg(enc).done;
      console.log('done →', path.resolve(args.out));
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
} finally { srv.close(); }
console.log(`elapsed ${((performance.now() - t0) / 1000).toFixed(1)}s`);
