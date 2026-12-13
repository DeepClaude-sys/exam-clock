#!/usr/bin/env node
/* 从项目源码里摘出真实的代码行，给第 7 镜的终端滚动使用（promo/data/codelines.json）。
 * 每一行都记录文件和行号；运行时会再次核对这一行确实在源文件里。 */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "../..");
const PICKS = [
  // [文件, 从包含这段文字的那一行开始, 取多少行]
  ["src/ExamClock/Web/index.html", "function computeExam(now, c) {", 30],
  ["src/ExamClock/Web/index.html", "function schedule() {", 6],
  ["src/ExamClock/Models/AppInfo.cs", "public static class AppInfo", 14],
  ["src/ExamClock/Web/index.html", "const barCls = { upcoming:", 8],
];
const out = [];
for (const [file, marker, n] of PICKS) {
  const lines = fs.readFileSync(path.join(ROOT, file), "utf8").split(/\r?\n/);
  const i = lines.findIndex(l => l.includes(marker));
  if (i < 0) throw new Error("找不到：" + file + " / " + marker);
  for (let k = i; k < Math.min(lines.length, i + n); k++) {
    let text = lines[k].replace(/\t/g, "  ");
    if (!text.trim()) continue;
    if (text.length > 74) text = text.slice(0, 73) + "…";
    out.push({ file, line: k + 1, text });
  }
}
for (const o of out) {
  const src = fs.readFileSync(path.join(ROOT, o.file), "utf8").split(/\r?\n/)[o.line - 1].replace(/\t/g, "  ");
  if (!src.startsWith(o.text.replace(/…$/, ""))) throw new Error("核对失败：" + o.file + ":" + o.line);
}
fs.mkdirSync(path.join(__dirname, "../data"), { recursive: true });
fs.writeFileSync(path.join(__dirname, "../data/codelines.json"), JSON.stringify(out, null, 1));
console.log("codelines.json:", out.length, "行");
