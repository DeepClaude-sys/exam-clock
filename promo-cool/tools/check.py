"""宣传片自检（卡点版）：

1. 节拍：cues.json 里每个切镜、文字弹出、白闪、擦除、变色、脉冲、咔嗒，时间是否落在 0.5 秒的整数倍上（误差 ≤ 1 帧）；
   再看渲染出的帧：画面变化最大的那一帧是否就是事件那一帧（±1 帧内）。
2. 音频：每个音效在 sfx.wav 里的实际起音时刻与 cues.json 的差（要求 ≤ 1 帧 = 33ms）。
3. 画面：每帧平均亮度（有无大面积深色）、不在事件上的突变（意外闪烁 / 跳帧）、琥珀色是否干净。

用法：python3 promo-cool/tools/check.py <帧目录> <cues.json> <sfx.wav> [报告输出.txt]
"""
import glob
import json
import sys
import wave

import numpy as np
from PIL import Image

FPS = 30
frames_dir, cues_path, wav_path = sys.argv[1:4]
out_path = sys.argv[4] if len(sys.argv) > 4 else None
cues = json.load(open(cues_path, encoding="utf-8"))
ev = cues["events"]
lines = []


def say(s=""):
    print(s)
    lines.append(s)


# ---------------------------------------------------------------- 1. 节拍
say("== 1. 节拍（120 BPM，一拍 0.5 秒，第一拍在 0.000 秒）==")
visual_kinds = {"cut", "text", "flash", "color", "impact", "pulse", "click", "camera", "light"}
bad = 0
say(f"{'时间(秒)':>8} {'第几拍':>6} {'小节.拍':>7}  事件")
for e in ev:
    if e.get("kind") not in visual_kinds:
        continue
    off = abs(e["t"] / 0.5 - round(e["t"] / 0.5)) * 0.5
    ok = off <= 1 / FPS / 2 + 1e-9
    bad += not ok
    say(f"{e['t']:8.3f} {e['beat']:6g} {e['bar']:>4}.{e['beatInBar']}  {e['name']}{'  ' + e.get('text', '') if e.get('text') else ''}{'' if ok else '  ← 不在拍点上'}")
say(f"不在拍点上的事件：{bad} 个")

# ---------------------------------------------------------------- 帧数据
files = sorted(glob.glob(frames_dir + "/f*.jpg"))
small = []
lum = []
for f in files:
    im = Image.open(f).convert("RGB")
    a = np.asarray(im.resize((192, 108) if im.width > im.height else (108, 192)), dtype=np.float32)
    small.append(a.mean(axis=2))
    g = a.mean(axis=2)
    lum.append((g.mean(), (g < 60).mean()))
small = np.array(small)
diff = np.zeros(len(small))
diff[1:] = np.abs(small[1:] - small[:-1]).mean(axis=(1, 2))

say()
say("== 2. 画面：事件那一帧的变化（切镜 / 擦除 / 变色应是附近 ±2 帧里变化最大的一帧）==")
cut_like = [e for e in ev if e.get("kind") in ("cut", "color") and e["name"] not in ("slam_start",)]
for e in cut_like:
    i = int(round(e["t"] * FPS))
    if i <= 0 or i >= len(diff):
        continue
    lo, hi = max(1, i - 2), min(len(diff), i + 3)
    j = lo + int(np.argmax(diff[lo:hi]))
    say(f"{e['t']:7.3f}s 第{i:4d}帧 变化 {diff[i]:5.1f}  附近最大在第{j}帧（差 {j - i:+d} 帧）  {e['name']}{'' if abs(j - i) <= 1 or e['name'].startswith('wipe') or e['name'].startswith('paper') else '  ← 注意'}")

say()
say("== 3. 文字弹出：事件那一帧文字区域应出现（前一帧没有）==")
for e in ev:
    if e.get("kind") != "text" or e.get("anim") == "fade":
        continue
    i = int(round(e["t"] * FPS))
    if i <= 0 or i >= len(diff):
        continue
    say(f"{e['t']:7.3f}s 第{i:4d}帧 画面变化 {diff[i]:5.1f}（前一帧 {diff[i - 1]:5.1f}）  {e.get('text', '')}")

say()
say("== 4. 意外的突变（变化 > 18，且 ±2 帧内没有任何事件）==")
evf = sorted({int(round(e["t"] * FPS)) for e in ev})
motion = [(int(a * FPS), int(b * FPS)) for a, b in [(4.0, 4.6), (7.5, 8.0), (13.5, 14.1), (17.5, 18.8), (23.0, 23.6), (24.0, 24.6), (26.5, 27.1), (28.0, 28.6)]]
sus = []
for i in range(1, len(diff)):
    if diff[i] > 18 and not any(abs(i - k) <= 2 for k in evf) and not any(a <= i <= b for a, b in motion):
        sus.append(i)
say("无" if not sus else "、".join(f"第{i}帧({i / FPS:.2f}s, {diff[i]:.1f})" for i in sus))

say()
say("== 5. 亮度（整体浅色：平均亮度、深色像素 < 60 的比例）==")
L = np.array(lum)
say(f"全片平均亮度 {L[:, 0].mean():.1f}；最暗一帧 第{int(np.argmin(L[:, 0]))}帧 {L[:, 0].min():.1f}；深色像素比例最大 {L[:, 1].max() * 100:.1f}%（第{int(np.argmax(L[:, 1]))}帧）")

say()
say("== 6. 琥珀色（第 4 镜进度线，按亮度和饱和度取最“橙”的像素）==")
for t in (14.6, 15.5, 16.8):
    i = int(round(t * FPS))
    if i >= len(files):
        continue
    a = np.asarray(Image.open(files[i]).convert("RGB"), dtype=np.float32).reshape(-1, 3)
    r, g, b = a[:, 0], a[:, 1], a[:, 2]
    m = (r > 200) & (r - b > 150) & (g > 120)
    if m.sum() == 0:
        say(f"{t}s：没找到琥珀色像素")
        continue
    sel = a[m]
    med = np.median(sel, axis=0)
    say(f"{t}s：琥珀色像素 {int(m.sum())} 个，中位色 #{int(med[0]):02X}{int(med[1]):02X}{int(med[2]):02X}（目标约 #FF9F1C）")

# ---------------------------------------------------------------- 音频
say()
say("== 7. 音效起音与 cues.json 的偏差（要求 ≤ 33ms）==")
with wave.open(wav_path) as w:
    sr, n, ch, sw = w.getframerate(), w.getnframes(), w.getnchannels(), w.getsampwidth()
    raw = w.readframes(n)
if sw == 3:
    b = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3)
    v = (b[:, 0].astype(np.int32) | (b[:, 1].astype(np.int32) << 8) | (b[:, 2].astype(np.int32) << 16))
    v = np.where(v >= 1 << 23, v - (1 << 24), v) / float(1 << 23)
else:
    v = np.frombuffer(raw, dtype=np.int16) / 32768.0
x = np.abs(v.reshape(-1, ch)).max(axis=1)
worst = 0
GRADUAL = {"riser", "riser_short", "rush", "wipe", "whoosh_in", "whoosh_out", "shimmer"}   # 从静音渐强的声音：起点由合成脚本按采样点放置，不做起音检测
env = np.convolve(x, np.ones(48) / 48, mode="same")   # 1ms 包络
for e in ev:
    if not e.get("sfx"):
        continue
    if e["sfx"] in GRADUAL:
        say(f"{e['t']:7.3f}s {e['sfx']:12s} 渐强型（按采样点放置在 {e['t']:.3f}s）  {e['name']}")
        continue
    i0 = int(e["t"] * sr)
    # 起音 = 窗口内包络上升最陡处（2ms 内的增量最大）之前，增量第一次达到最大值一半的位置；不受上一个声音尾巴的影响
    lag = int(0.002 * sr)
    lo = max(lag, i0 - int(0.033 * sr))
    hi = i0 + int(0.06 * sr)
    rise = env[lo:hi] - env[lo - lag:hi - lag]
    k = int(np.argmax(rise))
    idx = np.nonzero(rise[: k + 1] >= 0.5 * rise[k])[0]
    onset = lo + int(idx[0]) - lag // 2
    # 包络平滑带来约 0.5ms 的提前，忽略
    d = (onset - i0) / sr * 1000
    worst = max(worst, abs(d))
    say(f"{e['t']:7.3f}s {e['sfx']:12s} 起音偏差 {d:+6.1f} ms  {e['name']}")
say(f"最大偏差 {worst:.1f} ms")
import os
pl = os.path.join(os.path.dirname(os.path.abspath(cues_path)), ".work", "sfx-placement.txt")
if os.path.exists(pl):
    exp = {e["name"]: e["t"] for e in ev if e.get("sfx")}
    dev = [abs(float(l.split()[0].rstrip("s")) - exp[l.split()[2]]) for l in open(pl, encoding="utf-8") if l.strip()]
    say(f"合成脚本的放置记录：{len(dev)} 个音效，起点与 cues.json 的最大差 {max(dev) * 1000:.3f} ms")
say(f"音频时长 {n / sr:.3f} 秒")

if out_path:
    open(out_path, "w", encoding="utf-8").write("\n".join(lines) + "\n")
