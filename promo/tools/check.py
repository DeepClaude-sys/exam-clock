#!/usr/bin/env python3
"""宣传片自检：预览图、时长、响度、频谱图、闪烁扫描、音画同步抽查。
用法：python3 promo/tools/check.py 中间文件目录（含 land/ port/ 的 states.jsonl）
结果打印到终端，同时写入 promo/check-report.txt。"""
import json
import os
import re
import subprocess
import sys
import wave

import numpy as np

P = "promo"
WORK = sys.argv[1] if len(sys.argv) > 1 else "/tmp/promo-work"
FONT = "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"
out = []


def log(*a):
    s = " ".join(str(x) for x in a)
    print(s)
    out.append(s)


def run(cmd):
    return subprocess.run(cmd, capture_output=True, text=True)


def ffprobe(path):
    r = run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height,duration,bit_rate,r_frame_rate,sample_rate,channels",
             "-show_entries", "format=duration,size", "-of", "json", path])
    return json.loads(r.stdout)


cues = json.load(open(f"{P}/cues.json", encoding="utf-8"))
TL = json.loads(run(["node", "-e", "const T=require('./promo/lib/timeline.js');console.log(JSON.stringify({ACT:T.ACT,K:T.K,amber:T.amberStart,shots:T.SHOTS}))"]).stdout)

# ---------------------------------------------------------------- 1 文件信息
log("== 文件")
for name in ["desktop-clock-promo.mp4", "desktop-clock-promo-vertical.mp4", "desktop-clock-promo-silent.mp4", "sfx.wav"]:
    path = f"{P}/{name}"
    if not os.path.exists(path):
        log(name, "缺失"); continue
    j = ffprobe(path)
    parts = []
    for s in j["streams"]:
        if s["codec_type"] == "video":
            parts.append(f"视频 {s['codec_name']} {s['width']}×{s['height']} {s['r_frame_rate']} 时长 {float(s['duration']):.3f}s")
        else:
            parts.append(f"音频 {s['codec_name']} {s.get('sample_rate')}Hz {s.get('channels')}ch {int(s.get('bit_rate', 0))//1000}kbps 时长 {float(s['duration']):.3f}s")
    log(f"{name}: {int(j['format']['size'])/1e6:.2f} MB；" + "；".join(parts))

# ---------------------------------------------------------------- 2 响度
log("== 响度与峰值")
for path in [f"{P}/sfx.wav", f"{P}/desktop-clock-promo.mp4", f"{P}/desktop-clock-promo-vertical.mp4"]:
    if not os.path.exists(path):
        continue
    r = run(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-map", "a:0", "-af", "ebur128=peak=true,volumedetect", "-f", "null", "-"])
    I = re.findall(r"I:\s+(-?[\d.]+) LUFS", r.stderr)[-1]
    tp = re.findall(r"Peak:\s+(-?[\d.]+) dBFS", r.stderr)[-1]
    mx = re.findall(r"max_volume: (-?[\d.]+) dB", r.stderr)[-1]
    mean = re.findall(r"mean_volume: (-?[\d.]+) dB", r.stderr)[-1]
    log(f"{os.path.basename(path)}: 整体响度 {I} LUFS，真峰值 {tp} dBTP，volumedetect 最大 {mx} dB / 平均 {mean} dB")

# ---------------------------------------------------------------- 3 频谱图
run(["ffmpeg", "-loglevel", "error", "-y", "-i", f"{P}/sfx.wav", "-lavfi",
     "showspectrumpic=s=1800x640:mode=combined:scale=log:legend=1:fscale=lin:color=fiery", f"{P}/sfx-spectrogram.png"])
log("频谱图：promo/sfx-spectrogram.png")
# 爆音 / 空洞 / 意外噪声：数字检查
with wave.open(f"{P}/sfx.wav") as w:
    a = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").reshape(-1, 2).astype(np.float32) / 32768
clip = int(np.sum(np.abs(a) > 0.999))
env = np.sqrt(np.convolve(np.mean(a ** 2, axis=1), np.ones(480) / 480, mode="same"))
silent_floor = np.percentile(env, 20)
dc = np.abs(np.mean(a, axis=0))
log(f"削波样本 {clip} 个；直流偏移 L {dc[0]:.5f} R {dc[1]:.5f}；最安静的 20% 片段的电平 {20*np.log10(silent_floor+1e-12):.1f} dBFS（越低越干净）")
# 镜头里没有任何事件的地方应当安静：列出无事件却有声音的时段
ev_times = sorted(c["t"] for c in cues if not c.get("silent"))
loud = env > 10 ** (-50 / 20)
idx = np.where(loud)[0]
stray = []
for i in idx[::480]:
    t = i / 48000
    prev = [c for c in cues if not c.get("silent") and c["t"] <= t + 0.01]
    if not prev:
        stray.append(t); continue
    last = max(prev, key=lambda c: c["t"])
    if t - last["t"] > max(4.0, last.get("dur", 0) + 3.5):
        stray.append(t)
log("事件之外的意外声音：" + ("无" if not stray else ", ".join(f"{x:.2f}s" for x in stray[:10])))

# ---------------------------------------------------------------- 4 闪烁扫描
log("== 闪烁/跳变扫描（逐帧平均亮度，跳变超过 14/255 且不在转场附近的帧）")
cut_like = [s["start"] for s in TL["shots"]] + [TL["ACT"]["del"], TL["ACT"]["undo"], TL["ACT"]["restoreShow"], TL["K"]["jumpEnd"], 1.65]
for name in ["desktop-clock-promo.mp4", "desktop-clock-promo-vertical.mp4"]:
    path = f"{P}/{name}"
    if not os.path.exists(path):
        continue
    r = run(["ffmpeg", "-hide_banner", "-i", path, "-vf", "scale=320:-1,signalstats,metadata=print:key=lavfi.signalstats.YAVG", "-an", "-f", "null", "-"])
    y = [float(v) for v in re.findall(r"YAVG=([\d.]+)", r.stderr)]
    bad = []
    for i in range(1, len(y)):
        t = i / 30
        if abs(y[i] - y[i - 1]) > 14 and not any(-0.1 <= t - c <= 0.45 for c in cut_like):
            bad.append(f"{t:.2f}s({y[i-1]:.0f}→{y[i]:.0f})")
    log(f"{name}: {len(y)} 帧，亮度范围 {min(y):.0f}～{max(y):.0f}；可疑跳变：{'无' if not bad else ', '.join(bad[:12])}")

# ---------------------------------------------------------------- 5 音画同步
log("== 音画同步抽查（画面时刻取自渲染时逐帧记录的真实界面状态；声音时刻取自 sfx.wav 的实际起音点）")


def states(kind):
    p = os.path.join(WORK, kind, "states.jsonl")
    if not os.path.exists(p):
        return []
    return [json.loads(l) for l in open(p, encoding="utf-8") if l.strip()]


def onset(t, win=(-0.05, 0.08), lowpass=None):
    """起音点：2 毫秒短窗能量相对前 30 毫秒的上升最大处（能分辨压在别的声音尾巴上的嗒声）。
    低音类事件（琥珀色提示）同时有进度线颗粒声在响，先低通到 lowpass Hz 再找"""
    a0, a1 = int((t + win[0]) * 48000), int((t + win[1]) * 48000)
    src = a
    if lowpass:
        from scipy.signal import butter, sosfiltfilt
        src = sosfiltfilt(butter(4, lowpass, fs=48000, output="sos"), a[a0 - 9600:a1 + 4800], axis=0)
        src = np.concatenate([np.zeros((a0 - 9600, 2)), src])
    e = np.convolve(np.mean(src ** 2, axis=1)[a0 - 1440:a1], np.ones(96) / 96, mode="same") + 1e-12
    ld = 10 * np.log10(e)
    rise = ld[1440:] - np.array([np.median(ld[i:i + 1440]) for i in range(0, len(ld) - 1440)])
    i = int(np.argmax(rise > 0.5 * rise.max()))
    return (a0 + i) / 48000


def first(st, pred, after=0):
    for s in st:
        if s["t"] >= after - 1e-6 and pred(s):
            return s["t"]
    return None


for kind in ["land", "port"]:
    st = states(kind)
    if not st:
        continue
    A = TL["ACT"]
    checks = [
        ("开考：秒数跳到 09:00:00（嗒+低音）", "exam_start", 7.6667, first(st, lambda s: (s.get("heroTime") or "").startswith("09:00:00"), 7)),
        ("进入琥珀色（低音提示）", "amber_enter", TL["amber"], first(st, lambda s: s.get("heroState") == "warning", 12)),
        ("考试结束（和弦）", "exam_end_chord", TL["K"]["examEnd"], first(st, lambda s: s.get("heroState") == "ended", 15)),
        ("壁纸时钟秒数跳动（嗒）", "tick", 19.9, first(st, lambda s: (s.get("wallTime") or "").endswith(":01"), 19.5)),
        ("“已保存”弹出（确认音）", "saved", A["topMost"] + 0.005, first(st, lambda s: (s.get("toast") or "").startswith("show"), A["topMost"])),
        ("卡片删除（碎裂声）", "shatter", A["del"] + 0.02, first(st, lambda s: "化学" not in (s.get("cards") or "化学"), A["del"])),
        ("撤销后卡片复原（咔）", "restore_click", A["restoreShow"], first(st, lambda s: not s.get("hideStyle") and "化学" in (s.get("cards") or ""), A["undo"] + 0.02)),
    ]
    log(f"[{'横屏' if kind == 'land' else '竖屏'}]")
    for label, name, ct, vt in checks:
        c = min((c for c in cues if c["name"] == name), key=lambda c: abs(c["t"] - ct))
        ao = onset(c["t"], lowpass=250 if name == "amber_enter" else None)
        dv = (vt - c["t"]) * 1000 if vt is not None else float("nan")
        da = (ao - c["t"]) * 1000
        ok = vt is not None and abs(vt - ao) * 1000 <= 1000 / 30 + 1
        log(f"  {label}: 事件 {c['t']:.3f}s｜画面 {vt if vt is None else f'{vt:.3f}s'}（{dv:+.0f}ms）｜声音起音 {ao:.3f}s（{da:+.0f}ms）｜音画差 {abs((vt or 0) - ao)*1000:.0f}ms {'✓ ≤1帧' if ok else '✗'}")

# ---------------------------------------------------------------- 6 预览图
log("== 预览图")
LT = [3.2, 8.6, 12.2, 15.6, 17.3, 21.0, 27.6, 32.8, 35.6, 39.2, 43.8, 48.5]


def sheet(src, dst, cols, tw, times):
    if not os.path.exists(src):
        return
    tiles = []
    for i, t in enumerate(times):
        f = f"/tmp/_pv{i}.png"
        run(["ffmpeg", "-loglevel", "error", "-y", "-ss", f"{t}", "-i", src, "-frames:v", "1", "-vf",
             f"scale={tw}:-1,drawbox=x=0:y=0:w=92:h=34:color=black@0.6:t=fill,drawtext=fontfile={FONT}:text='{t:.1f}s':x=10:y=6:fontsize=22:fontcolor=white", f])
        tiles.append(f)
    args = ["ffmpeg", "-loglevel", "error", "-y"]
    for f in tiles:
        args += ["-i", f]
    n = len(tiles)
    rows = (n + cols - 1) // cols
    layout = "|".join((f"{'0' if i % cols == 0 else '+'.join(['w0'] * (i % cols))}_{'0' if i // cols == 0 else '+'.join(['h0'] * (i // cols))}") for i in range(n))
    args += ["-filter_complex", "".join(f"[{i}:v]" for i in range(n)) + f"xstack=inputs={n}:layout={layout}:fill=black", "-q:v", "3", dst]
    r = run(args)
    if r.returncode:
        log("预览图失败：", r.stderr[-400:])
    else:
        log("预览图：", dst)


sheet(f"{P}/desktop-clock-promo.mp4", f"{P}/preview-landscape.jpg", 4, 480, LT)
sheet(f"{P}/desktop-clock-promo-vertical.mp4", f"{P}/preview-vertical.jpg", 6, 300, LT)
open(f"{P}/check-report.txt", "w", encoding="utf-8").write("\n".join(out) + "\n")
