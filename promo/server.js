// 宣传片用的本地静态服务器（只在渲染/预览时运行，不属于软件本身）
// - 以仓库根目录为根提供文件；
// - 提供 src/ExamClock/Web/index.html、settings.html 时，做和 C# 主程序（Models/WebAssets.cs）相同的处理：
//   把 index.html 的主题变量放进 settings.html 的 /*@THEME_VARS@*/ 占位符、把 @APP_NAME@ 换成 AppInfo.Name；
//   并在 <head> 最前面插入宣传片用的虚拟时钟（promo/js/vclock.js）、假主程序（settings 用，promo/js/fakehost.js）
//   和一条字体映射（软件字体栈里写着的 "Noto Sans CJK SC" → 宣传片自带的开源 Noto Sans SC 子集）。
//   软件的源文件本身不做任何修改。
// 用法：node promo/server.js [端口]   然后浏览器打开 http://localhost:端口/promo/index.html
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const WEB = path.join(ROOT, 'src/ExamClock/Web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

function readAppInfo() {
  const cs = fs.readFileSync(path.join(ROOT, 'src/ExamClock/Models/AppInfo.cs'), 'utf8');
  const c = (n) => { const m = cs.match(new RegExp('const string ' + n + ' = "([^"]*)"')); if (!m) throw new Error('AppInfo.cs 缺少 ' + n); return m[1]; };
  const ver = fs.readFileSync(path.join(ROOT, 'src/ExamClock/ExamClock.csproj'), 'utf8').match(/<Version>([^<]+)<\/Version>/)[1];
  return { name: c('Name'), version: ver, tagline: c('Tagline'), author: c('Author'), credit: c('Credit'), repoUrl: c('RepoUrl') };
}

// 与 Models/WebAssets.cs 的 ExtractThemeVars 相同的规则
function extractThemeVars(indexHtml) {
  const a = indexHtml.indexOf(':root, body.theme-dark {'); if (a < 0) return null;
  const b = indexHtml.indexOf('body.theme-light {', a); if (b < 0) return null;
  const c = indexHtml.indexOf('\n}', b); if (c < 0) return null;
  return indexHtml.substring(a, c + 2);
}

const FONT_MAP = '<style>@font-face{font-family:"Noto Sans CJK SC";src:url(/promo/fonts/NotoSansSC-promo.woff2) format("woff2");font-weight:100 900;font-display:block}</style>';

function appPage(name) {
  const info = readAppInfo();
  let html = fs.readFileSync(path.join(WEB, name), 'utf8');
  if (name === 'settings.html') {
    const v = extractThemeVars(fs.readFileSync(path.join(WEB, 'index.html'), 'utf8'));
    if (v) html = html.replace('/*@THEME_VARS@*/', '/* 以下变量取自 index.html */\n' + v);
  }
  html = html.split('@APP_NAME@').join(info.name);
  const inject = '<script src="/promo/js/vclock.js"></script>' +
    (name === 'settings.html' ? '<script src="/promo/js/fakehost.js"></script>' : '') + FONT_MAP;
  return html.replace('<head>', '<head>' + inject);
}

function handler(req, res) {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') p = '/promo/index.html';
  if (p === '/promo/appinfo.json') {
    res.writeHead(200, { 'content-type': TYPES['.json'], 'cache-control': 'no-store' });
    return res.end(JSON.stringify(readAppInfo()));
  }
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end(); }
  if (path.dirname(file) === WEB && /\.(html)$/.test(file)) {
    res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' });
    return res.end(appPage(path.basename(file)));
  }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(buf);
  });
}

function start(port = 0) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(port, '127.0.0.1', () => resolve({ server, url: 'http://127.0.0.1:' + server.address().port }));
  });
}

module.exports = { start, readAppInfo };
if (require.main === module) {
  start(+process.argv[2] || 8765).then(({ url }) => console.log('宣传片预览：' + url + '/promo/index.html'));
}
