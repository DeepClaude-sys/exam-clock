// 生成 promo/beats.json：120 BPM（每拍 0.5 秒）的节拍点、每个镜头的起止和切换时刻、镜头里的重音点。
// 镜头表直接从宣传片页面（js/scenes.js 的 P.SHOTS / P.ACCENTS）读取，和画面保持一致。
// 用法：node promo/tools/make-beats.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { start } = require('../server');

(async () => {
  const { server, url } = await start();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(url + '/promo/index.html');
  await page.waitForFunction(() => window.promo && window.promo.ready, null, { timeout: 60000 });
  const { shots, accents, dur, fps } = await page.evaluate(() => ({ shots: window.promo.shots, accents: window.promo.accents, dur: window.promo.dur, fps: window.promo.fps }));
  await browser.close(); server.close();

  const BPM = 120, beat = 60 / BPM;
  const cuts = new Set(shots.map(s => s.a).filter(a => a > 0));
  const beats = [];
  for (let i = 0; i * beat <= dur + 1e-9; i++) {
    const t = +(i * beat).toFixed(3);
    beats.push({ index: i, time: t, frame: Math.round(t * fps), bar: Math.floor(i / 4) + 1, beatInBar: (i % 4) + 1, cut: cuts.has(t) });
  }
  const out = {
    description: '桌面时钟宣传片节拍表：120 BPM，每 0.5 秒一拍（4 拍一小节）。镜头切换全部落在拍点上；剪映里把音乐的重拍对齐 cut=true 的拍点即可卡点。',
    bpm: BPM, beatSeconds: beat, fps, duration: dur,
    shots: shots.map(s => ({ shot: s.n, name: s.name, start: s.a, end: s.b, startFrame: Math.round(s.a * fps), endFrame: Math.round(s.b * fps), beats: Math.round((s.b - s.a) / beat) })),
    cuts: [...cuts].sort((a, b) => a - b).map(t => ({ time: t, frame: Math.round(t * fps), beatIndex: Math.round(t / beat) })),
    accents: accents.map(([t, name]) => ({ time: t, frame: Math.round(t * fps), onBeat: Math.abs(t / beat - Math.round(t / beat)) < 1e-6, name })),
    beats,
  };
  const file = path.join(__dirname, '..', 'beats.json');
  fs.writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
  console.log('已写入 ' + file + '：' + beats.length + ' 个拍点，' + out.cuts.length + ' 个切换点');
})().catch((e) => { console.error(e); process.exit(1); });
