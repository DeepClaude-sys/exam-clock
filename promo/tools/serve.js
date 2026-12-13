#!/usr/bin/env node
/* 宣传片的本地静态服务器（只读，不改任何源码文件）
 *   /                 → promo/ 目录（动画页面 index.html 及其脚本）
 *   /app/index.html   → 软件真实的时钟页面 src/ExamClock/Web/index.html，<head> 里注入虚拟时钟垫片
 *   /app/settings.html→ 软件真实的设置页面，按 Models/WebAssets.cs 的规则放入主题变量，注入虚拟时钟和假主程序
 *   /app/img/*        → 软件自带图片
 *   /data/appinfo.json→ 软件名、作者、网址、版本：直接从 Models/AppInfo.cs、ExamClock.csproj 读取
 * 用法：node promo/tools/serve.js [端口]   然后用浏览器打开 http://127.0.0.1:端口/?play=1
 */
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");

const PROMO = path.resolve(__dirname, "..");
const ROOT = path.resolve(PROMO, "..");
const SRC = path.join(ROOT, "src/ExamClock");
const WEB = path.join(SRC, "Web");

function readAppInfo() {
  const cs = fs.readFileSync(path.join(SRC, "Models/AppInfo.cs"), "utf8");
  const c = (n) => { const m = cs.match(new RegExp('const string ' + n + ' = "([^"]*)"')); if (!m) throw new Error("AppInfo.cs 缺少 " + n); return m[1]; };
  const ver = fs.readFileSync(path.join(SRC, "ExamClock.csproj"), "utf8").match(/<Version>([^<]+)<\/Version>/)[1];
  return { name: c("Name"), version: ver, tagline: c("Tagline"), author: c("Author"), credit: c("Credit"), repoUrl: c("RepoUrl") };
}
// 与 Models/WebAssets.cs 的 ExtractThemeVars 相同
function extractThemeVars(indexHtml) {
  const a = indexHtml.indexOf(":root, body.theme-dark {"); if (a < 0) return null;
  const b = indexHtml.indexOf("body.theme-light {", a); if (b < 0) return null;
  const c = indexHtml.indexOf("\n}", b); if (c < 0) return null;
  return indexHtml.substring(a, c + 2);
}
const inject = (html, scripts) => html.replace(/<head>/i, "<head>\n" + scripts.map(s => `<script src="${s}"></script>`).join("\n"));

function appIndex(info) {
  const s = fs.readFileSync(path.join(WEB, "index.html"), "utf8").split("@APP_NAME@").join(info.name);
  return inject(s, ["/lib/vt-shim.js"]);
}
function appSettings(info) {
  const s = fs.readFileSync(path.join(WEB, "settings.html"), "utf8");
  const v = extractThemeVars(fs.readFileSync(path.join(WEB, "index.html"), "utf8"));
  const r = (v ? s.replace("/*@THEME_VARS@*/", "/* 以下变量取自 index.html */\n" + v) : s).split("@APP_NAME@").join(info.name);
  return inject(r, ["/lib/vt-shim.js", "/lib/host-shim.js"]);
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml" };

function start(port) {
  const info = readAppInfo();
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const send = (body, type) => { res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" }); res.end(body); };
    try {
      if (p === "/app/index.html") return send(appIndex(info), TYPES[".html"]);
      if (p === "/app/settings.html") return send(appSettings(info), TYPES[".html"]);
      if (p.startsWith("/app/img/")) { const f = path.join(WEB, "img", path.basename(p)); return send(fs.readFileSync(f), TYPES[path.extname(f)] || "application/octet-stream"); }
      if (p === "/data/appinfo.json") return send(JSON.stringify(info), TYPES[".json"]);
      let f = path.join(PROMO, p === "/" ? "index.html" : p);
      if (!f.startsWith(PROMO) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(""); }
      return send(fs.readFileSync(f), TYPES[path.extname(f)] || "application/octet-stream");
    } catch (e) { res.writeHead(500); res.end(String(e)); }
  });
  return new Promise((ok) => server.listen(port || 0, "127.0.0.1", () => ok({ server, port: server.address().port, info })));
}
module.exports = { start, readAppInfo };
if (require.main === module) start(+process.argv[2] || 8765).then(({ port }) => console.log("http://127.0.0.1:" + port + "/?play=1"));
