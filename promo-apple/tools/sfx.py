"""宣传片音效：全部用代码合成（numpy），不使用任何现成素材。

读取 promo-apple/cues.json（时间轴事件清单），在带 "sfx" 字段的事件时刻放置对应音效，
输出 48kHz / 24 位 / 立体声的 WAV。响度由 build.sh 用 ffmpeg 的 ebur128 测量后再统一调整。

用法：python3 promo-apple/tools/sfx.py cues.json out.wav [增益dB]
"""
import json
import sys
import wave

import numpy as np

SR = 48000
rng = np.random.default_rng(20261207)


def t_axis(dur):
    return np.arange(int(round(dur * SR))) / SR


def onepole_lp(x, fc):
    """一阶低通（逐样本，长度很短，速度足够）"""
    a = np.exp(-2 * np.pi * fc / SR)
    y = np.empty_like(x)
    s = 0.0
    for i, v in enumerate(x):
        s = (1 - a) * v + a * s
        y[i] = s
    return y


def fft_filter(x, lo=None, hi=None, slope=6.0):
    """频域带通：在 lo～hi 之外用平滑的滚降衰减（slope：每倍频程 dB 的近似）"""
    n = len(x)
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(n, 1 / SR)
    g = np.ones_like(f)
    f = np.maximum(f, 1.0)
    if lo:
        g *= 1 / np.sqrt(1 + (lo / f) ** (slope / 3))
    if hi:
        g *= 1 / np.sqrt(1 + (f / hi) ** (slope / 3))
    return np.fft.irfft(X * g, n)


def tail_fade(x, frac=0.25):
    """声音结尾的最后一段用余弦曲线淡出，避免截断时的“咔”声"""
    m = int(len(x) * frac)
    if m > 1:
        x = x.copy()
        x[-m:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(m) / (m - 1))
    return x


def reverb(x, decay=1.6, mix=0.3, predelay=0.012, bright=5000, seed=0):
    """合成混响：指数衰减的噪声脉冲响应（左右声道不同），FFT 卷积。返回 (L, R)"""
    r = np.random.default_rng(seed)
    x = tail_fade(x)
    n = int(decay * 1.6 * SR)
    t = np.arange(n) / SR
    out = []
    for ch in range(2):
        # 先滤波噪声，再乘衰减包络（反过来做的话，频域滤波会把开头的能量“绕”到尾部）
        ir = fft_filter(r.standard_normal(n), lo=150, hi=bright) * np.exp(-6.9 * t / decay)   # decay 秒后约 -60 dB
        ir[: int(predelay * SR)] = 0
        ir /= np.sqrt(np.sum(ir ** 2)) + 1e-12
        m = len(x) + n
        N = 1 << (m - 1).bit_length()
        wet = np.fft.irfft(np.fft.rfft(x, N) * np.fft.rfft(ir, N), N)[:m]
        dry = np.concatenate([x, np.zeros(n)])
        out.append(dry * (1 - mix) + wet * mix * 0.9)
    return out[0], out[1]


def db(v):
    return 10 ** (v / 20)


# ------------------------------------------------------------------ 各个音效
def swell():
    """界面浮现：柔和、温暖的低频渐起（G 大调的低音和弦，缓慢升起又消散）"""
    dur = 2.6
    t = t_axis(dur)
    env = np.where(t < 1.15, np.sin(np.pi / 2 * t / 1.15) ** 2, np.cos(np.pi / 2 * np.clip((t - 1.15) / (dur - 1.15), 0, 1)) ** 2)
    x = (np.sin(2 * np.pi * 98 * t) * 1.0 + np.sin(2 * np.pi * 147 * t + 0.3) * 0.55 +
         np.sin(2 * np.pi * 196 * t + 0.7) * 0.35 + np.sin(2 * np.pi * 294 * t + 1.1) * 0.12)
    air = fft_filter(rng.standard_normal(len(t)), lo=200, hi=900) * 0.05
    y = (x + air) * env
    return reverb(y / np.max(np.abs(y)) * db(-13), decay=1.8, mix=0.25, seed=1)


def ding():
    """玻璃“叮”：高频、带少量非谐波泛音，短促清亮"""
    dur = 4.0
    t = t_axis(dur)
    f0 = 1567.98  # G6
    parts = [(1.0, 1.0, 1.5), (2.32, 0.32, 0.6), (4.25, 0.12, 0.3), (6.63, 0.05, 0.16)]
    y = sum(a * np.sin(2 * np.pi * f0 * r * t) * np.exp(-t / d) for r, a, d in parts)
    y *= np.clip(t / 0.002, 0, 1)
    return reverb(y / np.max(np.abs(y)) * db(-17), decay=1.6, mix=0.32, bright=9000, seed=2)


def tick(gain=1.0):
    """秒数跳动：非常轻的“嗒”"""
    dur = 0.08
    t = t_axis(dur)
    click = fft_filter(rng.standard_normal(len(t)), lo=2500, hi=9000) * np.exp(-t / 0.0025)
    body = np.sin(2 * np.pi * 3100 * t) * np.exp(-t / 0.010) * 0.5 + np.sin(2 * np.pi * 1150 * t) * np.exp(-t / 0.007) * 0.35
    y = click * 0.6 + body
    y *= np.clip(t / 0.0008, 0, 1)
    return reverb(y / np.max(np.abs(y)) * db(-24) * gain, decay=0.5, mix=0.18, seed=3)


def amber():
    """进度线转为琥珀色：柔和的低音提示"""
    dur = 4.0
    t = t_axis(dur)
    env = np.clip(t / 0.07, 0, 1) ** 2 * np.exp(-t / 0.75)
    y = (np.sin(2 * np.pi * 196 * t) + 0.38 * np.sin(2 * np.pi * 293.66 * t + 0.4) + 0.12 * np.sin(2 * np.pi * 392 * t + 0.8)) * env
    return reverb(y / np.max(np.abs(y)) * db(-14), decay=1.6, mix=0.25, seed=4)


def pulse():
    """呼吸时的极轻脉冲"""
    dur = 1.4
    t = t_axis(dur)
    env = np.sin(np.pi * np.clip(t / 1.1, 0, 1)) ** 2
    y = (np.sin(2 * np.pi * 98 * t) + 0.3 * np.sin(2 * np.pi * 196 * t)) * env
    return reverb(y / np.max(np.abs(y)) * db(-27), decay=1.0, mix=0.2, seed=5)


def land():
    """落进桌面：轻柔的“落位”声（先有一点气流，再落下一声柔和的低音）。声音的“落点”在 0.35 秒处"""
    pre = 0.35
    dur = pre + 0.9
    t = t_axis(dur)
    air = fft_filter(rng.standard_normal(len(t)), lo=250, hi=1600)
    air_env = np.where(t < pre, np.sin(np.pi / 2 * t / pre) ** 3, np.exp(-(t - pre) / 0.05))
    tt = np.clip(t - pre, 0, None)
    freq = 70 + 60 * np.exp(-tt / 0.06)
    phase = 2 * np.pi * np.cumsum(freq) / SR
    thump = np.sin(phase) * np.exp(-tt / 0.16) * (t >= pre) * np.clip(tt / 0.004, 0, 1)
    y = air / np.max(np.abs(air)) * air_env * 0.10 + thump
    return reverb(y / np.max(np.abs(y)) * db(-15), decay=1.0, mix=0.2, seed=6), pre


def sweep(span):
    """光扫过玻璃：细细的高频“闪光”。中心在 span 的中点"""
    dur = span
    t = t_axis(dur)
    u = t / dur
    env = np.sin(np.pi * u) ** 3
    noise = rng.standard_normal(len(t))
    # 中心频率从 5k 滑到 9k：分段带通后按时间交叉淡化
    bands = [fft_filter(noise, lo=f * 0.85, hi=f * 1.15, slope=18) for f in (5000, 6500, 8000, 9500)]
    k = u * 3
    y = np.zeros_like(t)
    for i, b in enumerate(bands):
        w = np.clip(1 - np.abs(k - i), 0, 1)
        y += b / np.max(np.abs(b)) * w
    shimmer = (np.sin(2 * np.pi * 6272 * t) * 0.35 + np.sin(2 * np.pi * 8372 * t) * 0.2) * (0.6 + 0.4 * np.sin(2 * np.pi * 7 * t))
    y = (y * 0.6 + shimmer) * env
    return reverb(y / np.max(np.abs(y)) * db(-27), decay=1.4, mix=0.35, bright=12000, seed=7)


def end_tone(remaining):
    """片尾名字出现：一声干净、带混响尾音的单音，然后自然消失到静音"""
    dur = min(3.4, remaining - 1.2)
    t = t_axis(dur)
    f0 = 392.0  # G4
    y = (np.sin(2 * np.pi * f0 * t) * np.exp(-t / 0.8) + 0.22 * np.sin(2 * np.pi * 2 * f0 * t) * np.exp(-t / 0.5) +
         0.06 * np.sin(2 * np.pi * 3 * f0 * t) * np.exp(-t / 0.3))
    y *= np.clip(t / 0.006, 0, 1)
    L, R = reverb(y / np.max(np.abs(y)) * db(-11), decay=2.0, mix=0.36, seed=8)
    return L, R


# ------------------------------------------------------------------ 合成
def main():
    cues_path, out_path = sys.argv[1], sys.argv[2]
    gain_db = float(sys.argv[3]) if len(sys.argv) > 3 else 0.0
    cues = json.load(open(cues_path, encoding='utf-8'))
    total = cues['duration']
    n = int(round(total * SR))
    L = np.zeros(n)
    R = np.zeros(n)

    def place(sig, at):
        l, r = sig
        i = int(round(at * SR))
        m = min(len(l), n - i)
        if m > 0:
            L[i:i + m] += l[:m]
            R[i:i + m] += r[:m]

    for e in cues['events']:
        kind = e.get('sfx')
        if not kind:
            continue
        t = e['t']
        if kind == 'swell':
            place(swell(), t)
        elif kind == 'ding':
            place(ding(), t)
        elif kind == 'tick':
            place(tick(e.get('gain', 1.0)), t)
        elif kind == 'amber':
            place(amber(), t)
        elif kind == 'pulse':
            place(pulse(), t - 0.55)          # 脉冲的最强处对准呼吸最亮的时刻
        elif kind == 'land':
            sig, pre = land()
            place(sig, t - pre)               # “落点”对准动作完成
        elif kind == 'sweep':
            a, b = e['span']
            place(sweep(b - a), a)
        elif kind == 'end_tone':
            place(end_tone(total - t), t)

    # 结尾：混响尾音在最后约 1 秒用余弦曲线平滑淡到静音，最后 0.2 秒完全无声（不硬切，不会有“咔”声）
    a, b = int((total - 1.2) * SR), int((total - 0.2) * SR)
    ramp = 0.5 + 0.5 * np.cos(np.pi * np.arange(b - a) / (b - a))
    for ch in (L, R):
        ch[a:b] *= ramp
        ch[b:] = 0
    g = db(gain_db)
    stereo = np.stack([L * g, R * g], axis=1)
    peak = np.max(np.abs(stereo))
    if peak > 0.999:
        raise SystemExit(f'削波：峰值 {20 * np.log10(peak):.2f} dBFS')
    # 24 位 PCM，加三角分布抖动
    dith = (rng.random(stereo.shape) - rng.random(stereo.shape))
    pcm = np.clip(np.round(stereo * (2 ** 23 - 1) + dith), -(2 ** 23), 2 ** 23 - 1).astype('<i4')
    raw = pcm.reshape(-1).view(np.uint8).reshape(-1, 4)[:, :3].tobytes()
    with wave.open(out_path, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(3)
        w.setframerate(SR)
        w.writeframes(raw)
    print(f'{out_path}: {total:.2f} 秒，峰值 {20 * np.log10(peak + 1e-12):.2f} dBFS（增益 {gain_db:+.2f} dB）')


if __name__ == '__main__':
    main()
