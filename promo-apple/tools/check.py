"""宣传片自检：亮度（有没有深色画面）、闪烁/跳变、关键事件的画面时间与音效时间。

用法：python3 promo-apple/tools/check.py <成片.mp4> <帧目录> <cues.json> <sfx.wav>
"""
import json
import subprocess
import sys
import wave

import numpy as np
from PIL import Image

FPS = 30
video, frames_dir, cues_path, wav_path = sys.argv[1:5]
cues = {e['name']: e for e in json.load(open(cues_path, encoding='utf-8'))['events']}


def frame(i):
    return np.asarray(Image.open(f'{frames_dir}/f{i:05d}.jpg').convert('RGB')).astype(np.float32)


# ---------- 1. 亮度：逐帧统计（成片解码） ----------
out = subprocess.run(['ffmpeg', '-nostats', '-hide_banner', '-i', video, '-vf', 'signalstats,metadata=print:file=-', '-f', 'null', '-'],
                     capture_output=True, text=True).stdout
yavg = [float(l.split('=')[1]) for l in out.splitlines() if 'lavfi.signalstats.YAVG' in l]
ymin = [float(l.split('=')[1]) for l in out.splitlines() if 'lavfi.signalstats.YMIN' in l]
yavg = np.array(yavg)
# 有限范围 16～235 换算成 0～255 的近似亮度
lum = (yavg - 16) / 219 * 255
d = np.abs(np.diff(lum))
print(f'帧数 {len(yavg)}；平均亮度最低 {lum.min():.1f}/255（第 {lum.argmin()} 帧，{lum.argmin() / FPS:.2f} 秒）；最高 {lum.max():.1f}')
print(f'相邻两帧平均亮度变化最大 {d.max():.2f}/255（第 {d.argmax()}→{d.argmax() + 1} 帧，{d.argmax() / FPS:.2f} 秒）')
dark = np.where(lum < 180)[0]
print('深色画面（平均亮度 < 180）：', '无' if len(dark) == 0 else f'{len(dark)} 帧，例如 {dark[:10]}')

# ---------- 2. 关键事件：画面时间（从帧里测） ----------
def first_frame(pred, a, b):
    for i in range(a, b):
        if pred(i):
            return i
    return None


def visual_tick():
    """秒数开始滚动的那一帧：秒数区域相邻帧差值突增（排除推镜头带来的小差异）"""
    t = cues['second_tick_1']['t']
    a = round(t * FPS) - 8
    diffs = []
    prev = frame(a - 1)
    for i in range(a, a + 16):
        cur = frame(i)
        h, w = cur.shape[:2]
        reg = (slice(int(h * 0.12), int(h * 0.42)), slice(int(w * 0.55), int(w * 0.80))) if w > h else \
              (slice(int(h * 0.34), int(h * 0.44)), slice(int(w * 0.52), int(w * 0.92)))
        diffs.append((i, float(np.abs(cur[reg] - prev[reg]).mean())))
        prev = cur
    base = np.median([v for _, v in diffs[:6]])
    for i, v in diffs:
        if v > base * 4 + 1:
            return i, diffs
    return None, diffs


def visual_amber():
    """进度线开始离开紫色的那一帧：进度线上色块的 R-B 差值"""
    t = cues['amber']['t']
    a = round(t * FPS) - 10
    vals = []
    for i in range(a, a + 25):
        f = frame(i)
        h, w = f.shape[:2]
        y = int(np.argmax((255 * 3 - f[:, : int(w * 0.3)].sum(axis=2)).sum(axis=1)))   # 画面左侧最“深”的一行就是进度线
        px = f[y - 2:y + 3, int(w * 0.05):int(w * 0.30)].reshape(-1, 3).mean(axis=0)
        vals.append((i, float(px[0] - px[2])))
    v0 = vals[0][1]
    for i, v in vals:
        if v - v0 > 1.0:
            return i, vals
    return None, vals


def visual_end():
    t = cues['end_title']['t']
    a = round(t * FPS) - 6
    for i in range(a, a + 20):
        f = frame(i)
        h, w = f.shape[:2]
        if f[int(h * 0.35):int(h * 0.55) if w > h else int(h * 0.48), int(w * 0.3):int(w * 0.7)].min() < 253:
            return i
    return None


# ---------- 3. 音效时间（从 sfx.wav 测） ----------
with wave.open(wav_path) as wf:
    sr = wf.getframerate()
    raw = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.uint8).reshape(-1, 3)
    s = (raw[:, 0].astype(np.int32) | (raw[:, 1].astype(np.int32) << 8) | (raw[:, 2].astype(np.int32) << 16))
    s = np.where(s >= 1 << 23, s - (1 << 24), s).astype(np.float64) / (1 << 23)
    x = s.reshape(-1, 2).mean(axis=1)


def band(x, lo, hi):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / sr)
    X[(f < lo) | (f > hi)] = 0
    return np.fft.irfft(X, len(x))


def env(y, win=0.002):
    n = int(win * sr)
    e = np.sqrt(np.convolve(y ** 2, np.ones(n) / n, mode='same'))
    return e


def onset(y, t0, t1, rel_db=-20):
    a, b = int(t0 * sr), int(t1 * sr)
    e = env(y[a:b])
    thr = e.max() * 10 ** (rel_db / 20)
    return (a + int(np.argmax(e > thr))) / sr


def sharpest_rise(y, t0, t1):
    """能量上升最陡的时刻（适合很轻、但起音很快的声音，不受前一个声音余音的影响）"""
    a, b = int(t0 * sr), int(t1 * sr)
    e = env(y[a:b], 0.001)
    k = int(0.002 * sr)
    rise = e[k:] - e[:-k]
    return (a + int(np.argmax(rise))) / sr


def peak_time(y, t0, t1):
    a, b = int(t0 * sr), int(t1 * sr)
    e = env(y[a:b], 0.05)
    return (a + int(np.argmax(e))) / sr


rows = []
fi, _ = visual_tick()
rows.append(('秒数跳动（第 1 下）', cues['second_tick_1']['t'], fi, sharpest_rise(band(x, 2500, 9000), cues['second_tick_1']['t'] - 0.2, cues['second_tick_1']['t'] + 0.2)))
fa, _ = visual_amber()
rows.append(('进度线转琥珀色', cues['amber']['t'], fa, onset(x, cues['amber']['t'] - 0.3, cues['amber']['t'] + 0.5)))
lt = cues['land']['t']
rows.append(('落进桌面（落点）', lt, round(lt * FPS), onset(band(x, 30, 160), lt - 0.15, lt + 0.3, -12)))
sw = cues['glass_sweep']
rows.append(('光扫过玻璃（中点）', sw['t'], round(sw['t'] * FPS), peak_time(band(x, 4000, 12000), sw['span'][0], sw['span'][1])))
fe = visual_end()
rows.append(('片尾名字出现', cues['end_title']['t'], fe, onset(x, cues['end_title']['t'] - 0.2, cues['end_title']['t'] + 0.4)))

print('\n| 事件 | 时间轴 | 画面（帧 / 秒） | 音效（秒） | 差 |')
print('|---|---|---|---|---|')
for name, t, f, a in rows:
    ft = f / FPS if f is not None else float('nan')
    print(f'| {name} | {t:.3f} | {f} / {ft:.3f} | {a:.3f} | {(a - ft) * 1000:+.0f} ms |')
print('\n说明：落点和光扫过的画面时间取时间轴上的数值（画面上没有单一的“跳变帧”）；其余三项从帧图片测得。1 帧 = 33.3 ms。')
