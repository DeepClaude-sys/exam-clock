#!/usr/bin/env node
/* 逐帧渲染：无头浏览器按帧推进时间轴（不是实时录屏），每帧截一张 JPEG。
 * 用法：node promo/tools/render.js --w 1920 --h 1080 --out 目录 [--from 秒] [--to 秒] [--sub 4] [--q 90] [--only 1.0,2.5]
 * 输出：目录/img/000001.jpg …（运动模糊的帧会有多张子帧）和 目录/manifest.txt（每行一帧：子帧数 色差强度）
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { start } = require("./serve.js");
const TL = require("../lib/timeline.js");

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf("--" + k); return i >= 0 ? argv[i + 1] : d; };
const W = +arg("w", 1920), H = +arg("h", 1080);
const OUT = path.resolve(arg("out", "frames"));
const FROM = +arg("from", 0), TO = +arg("to", TL.DURATION);
const SUB = +arg("sub", 4), QUAL = +arg("q", 90);
const ONLY = arg("only", "") ? arg("only").split(",").map(Number) : null;

const isBlur = (t) => TL.MOTION_BLUR.some(([a, z]) => t >= a - 1e-6 && t <= z + 1e-6);
function subTimes(f) {
  const t = f / TL.FPS;
  if (SUB <= 1 || !isBlur(t)) return [t];
  return Array.from({ length: SUB }, (_, i) => (f + ((i + 0.5) / SUB) * 0.5 - 0.25) / TL.FPS); // 180° 快门
}

(async () => {
  const t0 = Date.now();
  fs.mkdirSync(path.join(OUT, "img"), { recursive: true });
  const { server, port } = await start(0);
  const browser = await chromium.launch({ env: Object.assign({}, process.env, { TZ: "Asia/Shanghai" }),
    args: ["--force-color-profile=srgb", "--disable-lcd-text", "--font-render-hinting=none", "--hide-scrollbars"] });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log("[page]", m.type(), m.text()); });
  page.on("pageerror", (e) => console.log("[pageerror]", e.message));
  await page.goto(`http://127.0.0.1:${port}/?w=${W}&h=${H}`);
  const cdp = await page.context().newCDPSession(page);
  const seek = (t, draw) => page.evaluate(([t, d]) => window.promo.seek(t, { draw: d }), [t, draw]);
  await seek(0, false);
  // 写出事件清单、节拍（与画面用的是同一份时间轴）
  if (!ONLY && FROM === 0) {
    fs.writeFileSync(path.join(OUT, "cues.json"), JSON.stringify(await page.evaluate(() => window.promo.cues()), null, 1));
  }
  const f0 = Math.round(FROM * TL.FPS), f1 = Math.round(TO * TL.FPS);
  // 追帧：从 0 推进到起点（不截图），保证真实界面的状态和顺序渲染完全一样
  for (let f = 0; f < f0; f++) for (const t of subTimes(f)) await seek(t, false);
  const frameList = ONLY ? ONLY.map(s => Math.round(s * TL.FPS)) : Array.from({ length: f1 - f0 }, (_, i) => f0 + i);
  const manifest = [], states = [];
  let n = 0, shots = 0;
  const tShot = { seek: 0, shot: 0 };
  let lastF = f0 - 1;
  for (const f of frameList) {
    if (ONLY) for (let g = lastF + 1; g < f; g++) for (const t of subTimes(g)) await seek(t, false);
    lastF = f;
    const ts = subTimes(f);
    for (const t of ts) {
      const a = Date.now(); await seek(t, true); const b2 = Date.now();
      const r = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: QUAL, optimizeForSpeed: true });
      fs.writeFileSync(path.join(OUT, "img", String(++shots).padStart(6, "0") + ".jpg"), Buffer.from(r.data, "base64"));
      tShot.seek += b2 - a; tShot.shot += Date.now() - b2;
    }
    states.push(JSON.stringify(Object.assign({ f, t: +(f / TL.FPS).toFixed(4) }, await page.evaluate(() => window.promo.probe()))));
    manifest.push(ts.length + " " + TL.aberration(f / TL.FPS).toFixed(4) + " " + f);
    if (++n % 30 === 0) {
      const el = (Date.now() - t0) / 1000;
      process.stdout.write(`帧 ${f + 1}/${f1}  已用 ${el.toFixed(0)}s  平均每张 seek ${(tShot.seek / shots).toFixed(0)}ms 截图 ${(tShot.shot / shots).toFixed(0)}ms\n`);
    }
  }
  fs.writeFileSync(path.join(OUT, "manifest.txt"), manifest.join("\n") + "\n");
  fs.writeFileSync(path.join(OUT, "states.jsonl"), states.join("\n") + "\n");
  const probe = await page.evaluate(() => window.promo.probe());
  console.log("probe", JSON.stringify(probe));
  await browser.close(); server.close();
  console.log(`完成：${n} 帧、${shots} 张截图，用时 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
})().catch((e) => { console.error(e); process.exit(1); });
