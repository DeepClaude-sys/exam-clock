#!/usr/bin/env python3
"""宣传片音效：全部用代码合成（numpy + scipy），不使用任何现成音频素材，不含音乐。
每个音效的触发时刻都直接取自 promo/cues.json（和画面用的是同一条时间轴）。

用法：python3 promo/tools/sfx.py promo/cues.json promo/sfx.wav [--lufs -16] [--peak -1]
响度：先按 ffmpeg 的 ebur128 测量整体响度并调到目标值，再用带前瞻的平滑限幅把峰值压在 -1 dBFS 以下。
"""
import json
import subprocess
import sys
import wave
import re

import numpy as np
from scipy import signal
from scipy.ndimage import minimum_filter1d, uniform_filter1d

SR = 48000
rng = np.random.default_rng(20261214)


# ------------------------------------------------------------------ 基础工具
def tt(dur):
    return np.arange(int(dur * SR)) / SR


def env_ad(n, a, d, curve=4.0):
    """起音 a 秒 + 指数衰减 d 秒的包络"""
    t = np.arange(n) / SR
    att = np.clip(t / max(a, 1e-4), 0, 1)
    dec = np.exp(-np.maximum(t - a, 0) / max(d, 1e-4) * curve / 4)
    return att * dec


def fade(x, fin=0.004, fout=0.02):
    n = len(x)
    a, b = min(int(fin * SR), n // 4), min(int(fout * SR), n // 3)
    if a: x[:a] *= np.linspace(0, 1, a)
    if b: x[-b:] *= np.linspace(1, 0, b)
    return x


def bp(x, lo, hi, order=2):
    sos = signal.butter(order, [lo, hi], btype="band", fs=SR, output="sos")
    return signal.sosfilt(sos, x)


def lp(x, fc, order=2):
    return signal.sosfilt(signal.butter(order, fc, btype="low", fs=SR, output="sos"), x)


def hp(x, fc, order=2):
    return signal.sosfilt(signal.butter(order, fc, btype="high", fs=SR, output="sos"), x)


def noise(n):
    return rng.standard_normal(n)


def sweep_noise(dur, f0, f1, width=0.6, curve=None):
    """频率随时间移动的带通噪声（短时傅里叶分帧处理，按对数频率的高斯带通）"""
    n = int(dur * SR)
    x = noise(n + 2048)
    N, hop = 2048, 512
    win = np.hanning(N)
    out = np.zeros(len(x))
    norm = np.zeros(len(x))
    freqs = np.fft.rfftfreq(N, 1 / SR)
    lf = np.log2(np.maximum(freqs, 1))
    for start in range(0, len(x) - N, hop):
        k = min(1.0, start / max(n, 1))
        if curve is not None:
            k = curve(k)
        fc = f0 * (f1 / f0) ** k
        g = np.exp(-0.5 * ((lf - np.log2(fc)) / width) ** 2)
        seg = np.fft.irfft(np.fft.rfft(x[start:start + N] * win) * g)
        out[start:start + N] += seg * win
        norm[start:start + N] += win ** 2
    out = out / np.maximum(norm, 1e-3)
    out = out[:n]
    return out / (np.max(np.abs(out)) + 1e-9)


def sine_sweep(dur, f0, f1, shape="exp"):
    t = tt(dur)
    if shape == "exp":
        f = f0 * (f1 / f0) ** (t / dur)
    else:
        f = f0 + (f1 - f0) * (t / dur)
    ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph)


def thump(f0=90, f1=42, dur=0.6, decay=0.22):
    """低频冲击：音高下滑的正弦 + 一点点噪声瞬态"""
    t = tt(dur)
    f = f1 + (f0 - f1) * np.exp(-t / 0.06)
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / decay)
    click = lp(noise(len(t)), 1800) * np.exp(-t / 0.008) * 0.25
    return fade(x + click, 0.001, 0.05)


def glass(f=2300, dur=1.4, bright=1.0):
    """玻璃“叮”：非谐波泛音，快速起音，按频率不同的速度衰减"""
    t = tt(dur)
    parts = [(1.0, 1.0, 0.9), (2.76, 0.45 * bright, 0.45), (5.40, 0.22 * bright, 0.22), (8.93, 0.10 * bright, 0.12)]
    x = np.zeros(len(t))
    for ratio, amp, dec in parts:
        if f * ratio > 12000:
            continue
        x += amp * np.sin(2 * np.pi * f * ratio * t + rng.random() * 6.28) * np.exp(-t / (dec * dur / 1.4))
    x *= np.clip(t / 0.002, 0, 1)
    return fade(x, 0.001, 0.08)


def click(f=3800, body=900, dur=0.03, nz=0.6):
    t = tt(dur)
    x = np.sin(2 * np.pi * f * t) * np.exp(-t / 0.0025) + 0.6 * np.sin(2 * np.pi * body * t) * np.exp(-t / 0.006)
    x += nz * hp(noise(len(t)), 2500) * np.exp(-t / 0.0018)
    return fade(x, 0.0003, 0.005)


def key_tick():
    t = tt(0.035)
    f = 2200 + rng.random() * 1800
    x = bp(noise(len(t)), f * 0.7, min(f * 1.6, 9000)) * np.exp(-t / (0.004 + rng.random() * 0.003))
    x += 0.35 * np.sin(2 * np.pi * (180 + rng.random() * 60) * t) * np.exp(-t / 0.006)
    return fade(x / (np.max(np.abs(x)) + 1e-9), 0.0003, 0.006) * (0.75 + 0.25 * rng.random())


def tone(freqs, dur, a=0.02, d=1.2, harm=0.15):
    t = tt(dur)
    x = np.zeros(len(t))
    for f in freqs:
        x += np.sin(2 * np.pi * f * t) + harm * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t / 0.4)
    return fade(x * env_ad(len(t), a, d) / len(freqs), 0.002, 0.1)


def pop(f):
    """“啵”：短促上扬的气泡音"""
    t = tt(0.22)
    fr = f * (0.55 + 0.45 * (1 - np.exp(-t / 0.012)))
    x = np.sin(2 * np.pi * np.cumsum(fr) / SR) * np.exp(-t / 0.05)
    x += 0.25 * np.sin(2 * np.pi * np.cumsum(fr * 2) / SR) * np.exp(-t / 0.02)
    return fade(x, 0.0005, 0.03)


_ir = {}


def reverb_ir(rt=1.4, seed=3):
    if rt in _ir:
        return _ir[rt]
    r = np.random.default_rng(seed)
    n = int(rt * 1.3 * SR)
    t = np.arange(n) / SR
    envd = np.exp(-6.9 * t / rt)
    L = lp(r.standard_normal(n), 6000) * envd
    R = lp(r.standard_normal(n), 6000) * envd
    pre = int(0.012 * SR)
    L[:pre] = 0; R[:pre] = 0
    L /= np.sqrt(np.sum(L ** 2)); R /= np.sqrt(np.sum(R ** 2))
    _ir[rt] = (L, R)
    return _ir[rt]


def with_reverb(x, wet=0.25, rt=1.4):
    """返回立体声（2, n）：干声 + 混响"""
    L, R = reverb_ir(rt)
    n = len(x) + len(L)
    xl = np.concatenate([x, np.zeros(len(L))])
    wl = np.zeros(n); wr = np.zeros(n)
    cl = signal.fftconvolve(x, L); cr = signal.fftconvolve(x, R)
    wl[:len(cl)] = cl[:n]; wr[:len(cr)] = cr[:n]
    return np.stack([xl + wet * wl * 3, xl + wet * wr * 3])


def pan2(x, p):
    """等功率声像：p=-1 左，0 中，1 右；x 可以是单声道或 (2,n)"""
    th = (p + 1) * np.pi / 4
    gl, gr = np.cos(th) * np.sqrt(2), np.sin(th) * np.sqrt(2)
    if x.ndim == 1:
        return np.stack([x * gl, x * gr])
    return np.stack([x[0] * gl, x[1] * gr])


def pan_moving(x, p0, p1):
    n = len(x)
    p = np.linspace(p0, p1, n)
    th = (p + 1) * np.pi / 4
    return np.stack([x * np.cos(th) * np.sqrt(2), x * np.sin(th) * np.sqrt(2)])


def db(v):
    return 10 ** (v / 20)


# ------------------------------------------------------------------ 各个音效
def s_comet(dur):
    x = sweep_noise(dur, 260, 5200, 0.5, curve=lambda k: k ** 1.3)
    n = len(x); t = np.arange(n) / SR
    e = np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 1.5
    x = x * e * 0.9
    sh = sine_sweep(dur, 400, 1600) * e * 0.06
    return pan_moving(x + sh, -0.75, 0.05) * db(-8)


def s_ring_form():
    x = np.zeros(int(1.2 * SR))
    up = sine_sweep(0.32, 330, 990) * env_ad(int(0.32 * SR), 0.2, 0.08) * 0.5
    x[:len(up)] += up
    th = thump(70, 38, 0.7, 0.18) * 0.7
    st = int(0.30 * SR); x[st:st + len(th)] += th
    g = glass(1750, 0.8, 0.6) * 0.18; x[st:st + len(g)] += g
    return with_reverb(x, 0.22, 1.6) * db(-10)


def s_absorb(dur):
    # 文字被吸入：上升的气流 + 渐强的上滑音
    x = sweep_noise(dur, 500, 4500, 0.55, curve=lambda k: k ** 2)
    n = len(x); t = np.arange(n) / SR
    e = (t / dur) ** 2
    s = sine_sweep(dur, 180, 720) * e * 0.25
    return pan2(x * e * 0.8 + s, 0) * db(-11)


def s_burst():
    th = thump(95, 36, 1.0, 0.28)
    nb = lp(noise(int(0.8 * SR)), 2400) * env_ad(int(0.8 * SR), 0.002, 0.18) * 0.35
    sh = np.zeros(int(1.2 * SR))
    for f in (2640, 3520, 4400, 5280):
        sh += np.sin(2 * np.pi * f * tt(1.2) + rng.random() * 6) * np.exp(-tt(1.2) / 0.35) * 0.05
    n = max(len(th), len(nb), len(sh))
    x = np.zeros(n); x[:len(th)] += th * 0.75; x[:len(nb)] += nb; x[:len(sh)] += sh
    return with_reverb(x, 0.3, 2.0) * db(-9)


def s_window_in(dur):
    x = sweep_noise(dur, 1800, 500, 0.7, curve=lambda k: 1 - (1 - k) ** 2)
    n = len(x); t = np.arange(n) / SR
    e = np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 2
    return pan_moving(x * e, 0.25, -0.05) * db(-15)


def s_glass_ding():
    return with_reverb(glass(2350, 1.1), 0.28, 0.9) * db(-15)


def s_tick(where):
    t = tt(0.03)
    x = hp(noise(len(t)), 3500) * np.exp(-t / 0.0016) * 0.7 + np.sin(2 * np.pi * 3150 * t) * np.exp(-t / 0.004) * 0.6
    x = fade(x, 0.0002, 0.004)
    lvl = {"主角时钟": -25, "壁纸时钟": -28}.get(where, -26)
    return pan2(x, 0.12) * db(lvl)


def s_exam_start():
    """开考：秒数跳到 09:00:00 的那一下，在嗒声下面垫一个短而软的低音（G3+G4），不抢戏"""
    t = tt(0.45)
    x = (np.sin(2 * np.pi * 196 * t) + 0.45 * np.sin(2 * np.pi * 392 * t)) * np.exp(-t / 0.09)
    x = fade(x, 0.003, 0.08)
    return pan2(x, 0.0) * db(-17)


def s_progress(dur):
    """粒子流：颗粒越来越密、音高随速度升高（与时间轴的 inOutCubic 速度曲线一致），声像随进度线头部从左到右"""
    n = int(dur * SR)
    t = np.arange(n) / SR
    k = t / dur
    speed = np.where(k < 0.5, 12 * k ** 2, 12 * (1 - k) ** 2) / 3.0  # 归一到 0..1
    pos = np.where(k < 0.5, 4 * k ** 3, 1 - (-2 * k + 2) ** 3 / 2)
    out = np.zeros((2, n))
    # 颗粒
    tcur = 0.0
    while tcur < dur:
        kk = tcur / dur
        sp = (12 * kk ** 2 if kk < 0.5 else 12 * (1 - kk) ** 2) / 3.0
        rate = 25 + 360 * sp
        tcur += rng.exponential(1 / rate)
        if tcur >= dur:
            break
        f = (700 + 2600 * sp) * (0.8 + 0.4 * rng.random())
        gd = 0.006 + 0.012 * rng.random()
        g = np.sin(2 * np.pi * f * tt(gd)) * np.hanning(int(gd * SR))
        p = -0.75 + 1.5 * (np.interp(tcur, t, pos)) + (rng.random() - 0.5) * 0.3
        st = int(tcur * SR)
        seg = pan2(g * (0.3 + 0.7 * sp) * (0.5 + 0.5 * rng.random()), float(np.clip(p, -1, 1)))
        e = min(n, st + seg.shape[1])
        out[:, st:e] += seg[:, :e - st]
    # 随速度升高的气流底噪（中心频率按速度平滑移动，不分块，没有接缝）
    spd = lambda kk: (12 * kk ** 2 if kk < 0.5 else 12 * (1 - kk) ** 2) / 3.0
    f0, f1 = 450.0, 5000.0
    bedf = sweep_noise(dur, f0, f1, 0.55, curve=lambda kk: np.log((f0 + (f1 - f0) * spd(kk)) / f0) / np.log(f1 / f0))
    bedf = bedf * (0.12 + 0.5 * speed)
    out += pan_moving(bedf, -0.5, 0.5)
    out *= np.minimum(1, np.minimum(t / 0.25, (dur - t) / 0.3))
    return out * db(-15)


def s_amber_enter():
    t = tt(1.2)
    x = (np.sin(2 * np.pi * 98 * t) + 0.5 * np.sin(2 * np.pi * 103.8 * t) + 0.25 * np.sin(2 * np.pi * 196 * t)) * env_ad(len(t), 0.03, 0.55)
    x *= 1 + 0.25 * np.sin(2 * np.pi * 6 * t)
    x = lp(x, 900)
    x += np.concatenate([glass(1170, 0.6, 0.3) * 0.08, np.zeros(len(t) - int(0.6 * SR))])
    return with_reverb(fade(x, 0.002, 0.1), 0.2, 1.2) * db(-13)


def s_amber_pulse():
    t = tt(0.35)
    x = np.sin(2 * np.pi * 150 * t) * np.exp(-t / 0.07) + 0.3 * lp(noise(len(t)), 900) * np.exp(-t / 0.03)
    return pan2(fade(x, 0.002, 0.03), 0) * db(-17)


def s_end_chord():
    # 干净柔和的和弦（D 大调加九），之后完全安静
    x = tone([293.66, 369.99, 440.0, 659.25], 3.2, a=0.035, d=1.25, harm=0.1)
    g = glass(1760, 2.0, 0.25) * 0.08
    x[:len(g)] += g
    return with_reverb(x, 0.3, 2.2) * db(-12)


def s_fly(dur):
    x = sweep_noise(dur, 700, 2600, 0.6, curve=lambda k: k)
    n = len(x); t = np.arange(n) / SR
    e = np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 1.6
    return pan_moving(x * e, -0.2, 0.2) * db(-14)


def s_settle():
    th = thump(130, 70, 0.4, 0.09) * 0.6
    c = click(1900, 420, 0.04, 0.3) * 0.5
    x = np.zeros(int(0.5 * SR)); x[:len(th)] += th; x[:len(c)] += c
    return with_reverb(x, 0.15, 1.0) * db(-12)


def s_settings_in(dur):
    x = sweep_noise(dur, 420, 1500, 0.7, curve=lambda k: k ** 0.7)
    n = len(x); t = np.arange(n) / SR
    e = np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 2
    return pan_moving(x * e, 0.7, 0.05) * db(-16)


def s_tab():
    t = tt(0.04)
    x = bp(noise(len(t)), 900, 2400) * np.exp(-t / 0.004) + 0.5 * np.sin(2 * np.pi * 1250 * t) * np.exp(-t / 0.006)
    return pan2(fade(x, 0.0003, 0.008), -0.15) * db(-22)


def s_click():
    return pan2(click(), 0.1) * db(-19)


def s_saved():
    a = tone([1318.5], 0.25, a=0.004, d=0.12, harm=0.05)
    b2 = tone([1975.5], 0.4, a=0.004, d=0.18, harm=0.05)
    x = np.zeros(int(0.55 * SR)); x[:len(a)] += a; st = int(0.075 * SR); x[st:st + len(b2)] += b2
    return with_reverb(x, 0.12, 0.9) * db(-23)


def s_key():
    return pan2(key_tick(), (rng.random() - 0.5) * 0.4) * db(-21)


def s_shatter():
    # 玻璃碎裂：短促、偏轻，不刺耳（高频上限压在 9kHz）
    n = int(0.7 * SR)
    x = np.zeros(n)
    nb = hp(noise(int(0.12 * SR)), 2500) * np.exp(-tt(0.12) / 0.025)
    x[:len(nb)] += nb * 0.5
    for _ in range(40):
        st = int(rng.exponential(0.05) * SR)
        if st >= n - 2000:
            continue
        f = 2600 + rng.random() * 5200
        d = 0.03 + rng.random() * 0.12
        g = glass(f, d * 2, 0.5) * (0.12 + 0.2 * rng.random())
        e = min(n, st + len(g)); x[st:e] += g[:e - st]
    x = lp(x, 9000)
    return with_reverb(x, 0.2, 1.1) * db(-15)


def s_rewind(dur):
    x = sweep_noise(dur, 5000, 350, 0.5, curve=lambda k: k ** 0.8)
    n = len(x); t = np.arange(n) / SR
    e = (t / dur) ** 1.5  # 反向包络：渐强
    s = sine_sweep(dur, 1400, 220) * e * 0.3
    return pan_moving(x * e * 0.8 + s, 0.4, -0.4) * db(-13)


def s_restore():
    c = click(1500, 220, 0.06, 0.4)
    return with_reverb(c, 0.12, 0.8) * db(-15)


def s_whoosh_soft(dur=0.45, f0=900, f1=2200, lvl=-19):
    x = sweep_noise(dur, f0, f1, 0.6)
    n = len(x); t = np.arange(n) / SR
    e = np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 2
    return pan2(x * e, 0) * db(lvl)


def s_code(dur):
    n = int(dur * SR)
    out = np.zeros((2, n))
    tc = 0.0
    while True:
        tc += rng.exponential(1 / 26)
        if tc >= dur - 0.04:
            break
        k = pan2(key_tick(), (rng.random() - 0.5) * 0.5) * 0.8
        st = int(tc * SR); e = min(n, st + k.shape[1]); out[:, st:e] += k[:, :e - st]
    return out * db(-22)


def s_ding(f):
    return with_reverb(glass(f, 1.1, 0.7), 0.25, 1.4) * db(-15)


def s_assemble(dur):
    x = sweep_noise(dur, 1200, 6000, 0.45, curve=lambda k: k ** 1.5)
    n = len(x); t = np.arange(n) / SR
    e = np.sin(np.pi * np.clip(t / dur, 0, 1))
    return pan2(x * e * 0.7, 0) * db(-17)


def s_materialize():
    return with_reverb(glass(3100, 1.0, 0.5) * 0.7, 0.3, 1.5) * db(-18)


def s_pop(i):
    f = [520, 660, 830][i]
    return pan2(pop(f), [-0.35, 0, 0.35][i]) * db(-14)


def s_suck(dur):
    x = sweep_noise(dur, 6000, 300, 0.55, curve=lambda k: k ** 0.6)
    n = len(x); t = np.arange(n) / SR
    e = (t / dur) ** 2.2
    s = sine_sweep(dur, 900, 120) * e * 0.25
    return pan2(x * e * 0.9 + s, 0) * db(-12)


def s_icon():
    th = thump(80, 40, 1.2, 0.3) * 0.55
    g = glass(1960, 3.0, 0.6) * 0.45
    x = np.zeros(int(3.2 * SR)); x[:len(th)] += th; x[:len(g)] += g
    return with_reverb(x, 0.42, 2.6) * db(-10)


SYNTH = {
    "comet_fly": lambda c: s_comet(c["dur"]), "ring_form": lambda c: s_ring_form(), "text_absorb": lambda c: s_absorb(c["dur"]),
    "ring_burst": lambda c: s_burst(), "window_in": lambda c: s_window_in(c["dur"]), "glass_ding": lambda c: s_glass_ding(),
    "tick": lambda c: s_tick(c.get("where", "")), "exam_start": lambda c: s_exam_start(), "progress_run": lambda c: s_progress(c["dur"]), "amber_enter": lambda c: s_amber_enter(),
    "amber_pulse": lambda c: s_amber_pulse(), "exam_end_chord": lambda c: s_end_chord(), "fly_slide": lambda c: s_fly(c["dur"]),
    "settle": lambda c: s_settle(), "settings_in": lambda c: s_settings_in(c["dur"]), "tab": lambda c: s_tab(), "click": lambda c: s_click(),
    "saved": lambda c: s_saved(), "zoom_in": lambda c: s_whoosh_soft(0.4, 700, 2000, -19), "key": lambda c: s_key(),
    "shatter": lambda c: s_shatter(), "rewind": lambda c: s_rewind(c["dur"]), "restore_click": lambda c: s_restore(),
    "term_open": lambda c: s_whoosh_soft(0.35, 600, 1600, -20), "code_scroll": lambda c: s_code(c["dur"]),
    "ding_build": lambda c: s_ding(1760), "ding_test": lambda c: s_ding(2217), "assemble": lambda c: s_assemble(c["dur"]),
    "materialize": lambda c: s_materialize(), "pop1": lambda c: s_pop(0), "pop2": lambda c: s_pop(1), "pop3": lambda c: s_pop(2),
    "suck_in": lambda c: s_suck(c["dur"]), "icon_form": lambda c: s_icon(),
}

# 声音的“起音点”相对于事件时刻的偏移：吸入、倒带这类渐强的声音要在事件结束时到达最高点，所以从事件时刻开始播放
# （所有音效都从 cue 的时刻开始，不提前，不延后）


def ebur128(path):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"],
                       capture_output=True, text=True)
    txt = r.stderr
    I = float(re.findall(r"I:\s+(-?[\d.]+) LUFS", txt)[-1])
    tp = re.findall(r"Peak:\s+(-?[\d.]+) dBFS", txt)
    return I, float(tp[-1]) if tp else None


def write_wav(path, x):
    y = np.clip(x, -1, 1)
    pcm = (y.T * 32767).astype("<i2").tobytes()
    with wave.open(path, "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm)


def main():
    args = sys.argv[1:]
    cues_path, out_path = args[0], args[1]
    target = float(args[args.index("--lufs") + 1]) if "--lufs" in args else -16.0
    peak_db = float(args[args.index("--peak") + 1]) if "--peak" in args else -1.0
    dur_total = float(args[args.index("--dur") + 1]) if "--dur" in args else 50.0
    cues = json.load(open(cues_path, encoding="utf-8"))
    n = int(round(dur_total * SR))
    mix = np.zeros((2, n + SR * 4))
    placed = []
    for c in cues:
        if c.get("silent"):
            continue
        fn = SYNTH.get(c["name"])
        if not fn:
            print("没有对应音效：", c["name"]); continue
        s = fn(c)
        st = int(round(c["t"] * SR))
        mix[:, st:st + s.shape[1]] += s
        placed.append((c["t"], c["name"]))
    mix = mix[:, :n]
    # 末尾 1.5 秒内的尾音自然收住（不截断）：最后 40 毫秒淡出到 0
    m = int(0.04 * SR); mix[:, -m:] *= np.linspace(1, 0, m)
    # 响度：先测量，再调整，再限幅
    tmp = out_path + ".tmp.wav"
    peak0 = np.max(np.abs(mix)); mix = mix / peak0 * 0.5
    write_wav(tmp, mix)
    I, _ = ebur128(tmp)
    for it in range(4):
        mix = mix * db(target - I)
        # 前瞻平滑限幅：2 毫秒前瞻、80 毫秒释放
        lim = db(peak_db - 0.4)
        a = np.max(np.abs(mix), axis=0)
        need = np.minimum(1.0, lim / np.maximum(a, 1e-9))
        g = minimum_filter1d(need, size=int(0.16 * SR) + 1)   # 前瞻 80ms + 保持 80ms
        g = uniform_filter1d(g, size=int(0.01 * SR))           # 10ms 平滑，不会高于需要的增益
        mix = mix * g
        write_wav(tmp, mix)
        I, tp = ebur128(tmp)
        if abs(I - target) < 0.3 and (tp is None or tp <= peak_db):
            break
    write_wav(out_path, mix)
    subprocess.run(["rm", "-f", tmp])
    print(f"sfx: {len(placed)} 个音效，整体响度 {I:.1f} LUFS，真峰值 {tp} dBTP，样本峰值 {20*np.log10(np.max(np.abs(mix))+1e-12):.2f} dBFS")


if __name__ == "__main__":
    main()
