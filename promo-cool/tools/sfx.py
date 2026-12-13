"""宣传片音效（卡点版）：全部用 numpy 合成（正弦、滤波噪声、合成混响），不使用任何现成素材，没有背景音乐。

读取 promo-cool/cues.json，在带 "sfx" 字段的事件时刻放置对应音效（起点对齐到采样点，误差远小于 1 帧），
再做响度和峰值控制：整体约 -16 LUFS，真峰值不超过 -1 dBFS。

用法：
  python3 promo-cool/tools/sfx.py cues.json sfx.wav [增益dB]      # 合成音效（增益由 build.sh 测量响度后给出）
  python3 promo-cool/tools/sfx.py --click click.wav               # 120 BPM 节拍参考轨（每小节第一拍略重）
"""
import json
import sys
import wave

import numpy as np

SR = 48000
DUR = 32.0
rng = np.random.default_rng(20261213)


def t_axis(dur):
    return np.arange(int(round(dur * SR))) / SR


def noise(dur):
    return rng.standard_normal(int(round(dur * SR)))


def band(x, lo=None, hi=None, slope=12.0):
    """频域滤波：lo～hi 之外平滑滚降（slope 约为每倍频程 dB）"""
    n = len(x)
    X = np.fft.rfft(x)
    f = np.maximum(np.fft.rfftfreq(n, 1 / SR), 1.0)
    g = np.ones_like(f)
    if lo:
        g *= 1 / np.sqrt(1 + (lo / f) ** (slope / 3))
    if hi:
        g *= 1 / np.sqrt(1 + (f / hi) ** (slope / 3))
    return np.fft.irfft(X * g, n)


def sweep_band(x, f0, f1, q=1.2, frames=64):
    """中心频率随时间从 f0 滑到 f1 的带通（分段做 FFT 滤波再交叉淡化）"""
    n = len(x)
    out = np.zeros(n)
    seg = n // frames + 1
    win_len = seg * 2
    w = np.hanning(win_len)
    for i in range(frames + 1):
        a = i * seg - seg // 2
        lo_i, hi_i = max(0, a), min(n, a + win_len)
        if hi_i <= lo_i:
            continue
        k = min(1.0, max(0.0, i / frames))
        fc = f0 * (f1 / f0) ** k
        part = band(x[lo_i:hi_i] * w[lo_i - a:hi_i - a], fc / (1 + q), fc * (1 + q))
        out[lo_i:hi_i] += part
    return out


def env_exp(n, tau):
    return np.exp(-np.arange(n) / SR / tau)


def fade_edges(x, fin=0.002, fout=0.01):
    x = x.copy()
    a, b = int(fin * SR), int(fout * SR)
    if a > 1:
        x[:a] *= np.linspace(0, 1, a)
    if b > 1:
        x[-b:] *= np.cos(np.linspace(0, np.pi / 2, b))
    return x


def norm(x, peak=1.0):
    m = np.max(np.abs(x)) + 1e-12
    return x / m * peak


def pitch_drop(dur, f0, f1, tau_f, tau_a):
    """音高从 f0 指数滑到 f1 的正弦（“嘭”的主体）"""
    t = t_axis(dur)
    f = f1 + (f0 - f1) * np.exp(-t / tau_f)
    ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph) * np.exp(-t / tau_a)


def soft_sat(x, drive=1.5):
    return np.tanh(x * drive) / np.tanh(drive)


def reverb(x, decay=1.6, mix=0.3, predelay=0.015, bright=6000, seed=0):
    """合成混响：指数衰减的滤波噪声脉冲响应（左右声道不同），FFT 卷积。返回 (L, R)"""
    r = np.random.default_rng(seed)
    n = int(decay * 1.5 * SR)
    t = np.arange(n) / SR
    out = []
    for ch in range(2):
        ir = band(r.standard_normal(n), lo=180, hi=bright) * np.exp(-6.9 * t / decay)
        ir[: int(predelay * SR)] = 0
        ir /= np.sqrt(np.sum(ir ** 2)) + 1e-12
        m = len(x) + n
        N = 1 << (m - 1).bit_length()
        wet = np.fft.irfft(np.fft.rfft(x, N) * np.fft.rfft(ir, N), N)[:m]
        dry = np.concatenate([x, np.zeros(n)])
        out.append(dry * (1 - mix) + wet * mix)
    return out[0], out[1]


def stereo(x, pan=0.0, width=0.0, seed=1):
    """单声道 → 立体声：pan -1 左 ～ 1 右；width>0 时右声道加 1～2ms 延迟增加宽度"""
    l = x * np.sqrt((1 - pan) / 2) * np.sqrt(2)
    r = x * np.sqrt((1 + pan) / 2) * np.sqrt(2)
    if width > 0:
        d = int(0.0012 * SR)
        r = np.concatenate([np.zeros(d), r[:-d]]) * (1 - width) + r * width
    return l, r


# ------------------------------------------------------------------ 各个音效（返回 (L, R, 起点偏移秒)）
def s_pop(gain=1.0):
    """文字弹出“嘭”：短促、有音高的闷响 + 一点点高频起音"""
    body = pitch_drop(0.16, 420, 150, 0.018, 0.045)
    click = band(noise(0.012), 1800, 7000) * env_exp(int(0.012 * SR), 0.002)
    x = body * 0.9 + np.pad(click, (0, len(body) - len(click))) * 0.35
    return (*stereo(fade_edges(soft_sat(x, 1.2)) * gain), 0.0)


def s_slam(gain=1.0):
    """大字砸入：更低更重的“嘭”+ 噪声冲击"""
    body = pitch_drop(0.35, 220, 52, 0.03, 0.11)
    thump = band(noise(0.35), 60, 1400) * env_exp(int(0.35 * SR), 0.035)
    crack = band(noise(0.35), 2500, 9000) * env_exp(int(0.35 * SR), 0.006)
    x = soft_sat(body * 1.0 + thump * 0.5 + crack * 0.25, 1.8)
    return (*stereo(fade_edges(x) * gain, width=0.3), 0.0)


def s_swish(gain=1.0):
    """遮罩划出：短促的“唰”（向上扫频）"""
    d = 0.22
    t = t_axis(d)
    x = sweep_band(noise(d), 1400, 5200, q=0.8) * (1 - np.exp(-t / 0.004)) * np.exp(-t / 0.07)   # 起音快（拍点上就响），随后滑走
    return (*stereo(fade_edges(norm(x, 0.7)) * gain, pan=-0.15, width=0.5), 0.0)


def s_hit(gain=1.0):
    """切镜的短冲击：低频闷响 + 很短的噪声起音"""
    body = pitch_drop(0.18, 150, 55, 0.02, 0.05)
    tr = band(noise(0.18), 2000, 10000) * env_exp(int(0.18 * SR), 0.004)
    x = soft_sat(body + tr * 0.45, 1.4)
    return (*stereo(fade_edges(x) * gain, width=0.4), 0.0)


def s_hit_big(gain=1.0):
    l1, r1, _ = s_slam(1.0)
    sub = pitch_drop(0.5, 90, 38, 0.06, 0.16)
    n = max(len(l1), len(sub))
    l = np.pad(l1, (0, n - len(l1))) + np.pad(sub, (0, n - len(sub))) * 0.7
    r = np.pad(r1, (0, n - len(r1))) + np.pad(sub, (0, n - len(sub))) * 0.7
    return l * gain, r * gain, 0.0


def s_whoosh_in(gain=1.0, d=0.5):
    """“嗖”：越来越快、越来越响地冲过来，在终点（下一拍）戛然而止"""
    n = int(d * SR)
    k = np.linspace(0, 1, n)
    x = sweep_band(noise(d), 350, 4200, q=0.9) * (k ** 2.2)
    tone = np.sin(2 * np.pi * np.cumsum(180 + 520 * k ** 2) / SR) * (k ** 3) * 0.25
    x = norm(x + tone * np.max(np.abs(x)), 0.8)
    x = fade_edges(x, 0.01, 0.006)
    # 左 → 右平移
    l = x * np.sqrt(1 - 0.7 * k)
    r = x * np.sqrt(0.3 + 0.7 * k)
    return l * gain, r * gain, 0.0


def s_whoosh_out(gain=1.0, d=0.75):
    """急速拉远：一开始最响，向下扫频并迅速远去"""
    n = int(d * SR)
    k = np.linspace(0, 1, n)
    x = sweep_band(noise(d), 3800, 300, q=0.9) * (1 - k) ** 2.5
    x = fade_edges(norm(x, 0.8), 0.004, 0.02)
    return (*stereo(x * gain, width=0.6), 0.0)


def s_wipe(gain=1.0, d=0.5):
    """紫色色块擦过：中间最响的“呼——”"""
    n = int(d * SR)
    k = np.linspace(0, 1, n)
    x = sweep_band(noise(d), 500, 2600, q=1.0) * np.sin(np.pi * k) ** 2
    x = fade_edges(norm(x, 0.75), 0.005, 0.02)
    l = x * np.sqrt(1 - 0.8 * k)
    r = x * np.sqrt(0.2 + 0.8 * k)
    return l * gain, r * gain, 0.0


def s_flash(gain=1.0):
    """白闪“刷”：明亮的高频噪声，快速起音，带一点空间感"""
    d = 0.45
    x = band(noise(d), 2500, 14000) * env_exp(int(d * SR), 0.09)
    x = fade_edges(norm(x, 0.6), 0.001, 0.03)
    l, r = reverb(x, decay=0.8, mix=0.25, seed=3)
    return l * gain, r * gain, 0.0


def s_impact(gain=1.0):
    """砸到位：重的低频撞击"""
    body = pitch_drop(0.6, 140, 42, 0.035, 0.16)
    thump = band(noise(0.6), 50, 900) * env_exp(int(0.6 * SR), 0.05)
    crack = band(noise(0.6), 3000, 10000) * env_exp(int(0.6 * SR), 0.008)
    x = soft_sat(body + thump * 0.6 + crack * 0.3, 2.0)
    l, r = reverb(fade_edges(x), decay=0.9, mix=0.15, seed=4)
    return l * gain, r * gain, 0.0


def s_impact_soft(gain=1.0):
    l, r, o = s_impact(1.0)
    return band(l, hi=2500) * 0.7 * gain, band(r, hi=2500) * 0.7 * gain, o


def s_riser(gain=1.0, d=0.5):
    """推近 / 冲进去之前的上升音"""
    n = int(d * SR)
    k = np.linspace(0, 1, n)
    x = sweep_band(noise(d), 600, 7000, q=0.7) * k ** 2.5
    tone = np.sin(2 * np.pi * np.cumsum(300 * 4 ** k) / SR) * k ** 2 * 0.3
    x = fade_edges(norm(x + tone * np.max(np.abs(x)), 0.6), 0.01, 0.008)
    return (*stereo(x * gain, width=0.6), 0.0)


def s_rush(gain=1.0, d=4.0):
    """彗星飞驰：长长的呼啸，越来越快、越来越亮；终点（变琥珀色）戛然而止"""
    n = int(d * SR)
    k = np.linspace(0, 1, n)
    air = sweep_band(noise(d), 300, 3200, q=0.8, frames=128) * (0.25 + 0.75 * k ** 1.6)
    whistle = np.sin(2 * np.pi * np.cumsum(420 * 3.2 ** k) / SR) * (0.2 + 0.8 * k ** 2)
    wob = 1 + 0.15 * np.sin(2 * np.pi * (2 + 6 * k) * k * d)   # 轻微的气流起伏
    x = norm(air, 1.0) * 0.8 + whistle * 0.18
    x = fade_edges(x * wob, 0.25, 0.012)
    l = x * (0.85 + 0.15 * np.sin(2 * np.pi * 0.7 * k * d))
    r = x * (0.85 - 0.15 * np.sin(2 * np.pi * 0.7 * k * d))
    return l * gain, r * gain, 0.0


def s_boom(gain=1.0):
    """变琥珀色时的低音重击"""
    sub = pitch_drop(1.4, 95, 41, 0.07, 0.42)
    body = pitch_drop(0.4, 260, 80, 0.02, 0.07)
    thump = band(noise(1.4), 40, 600) * env_exp(int(1.4 * SR), 0.08)
    x = soft_sat(sub * 1.0 + np.pad(body, (0, len(sub) - len(body))) * 0.5 + thump * 0.5, 2.2)
    l, r = reverb(fade_edges(x, 0.001, 0.2), decay=1.6, mix=0.18, bright=2500, seed=5)
    return l * gain, r * gain, 0.0


def s_pulse(gain=1.0):
    """脉冲的轻跳：柔和的低音“咚”+ 很轻的高音"""
    body = pitch_drop(0.22, 210, 120, 0.025, 0.06)
    t = t_axis(0.22)
    ping = np.sin(2 * np.pi * 880 * t) * np.exp(-t / 0.05) * 0.18
    x = fade_edges(body * 0.8 + ping)
    return (*stereo(x * gain, width=0.3), 0.0)


def s_land(gain=1.0):
    """图标落位：轻轻的落地声"""
    l, r, _ = s_pop(0.8)
    l2, r2, _ = s_impact_soft(0.6)
    n = max(len(l), len(l2))
    return (np.pad(l, (0, n - len(l))) + np.pad(l2, (0, n - len(l2)))) * gain, (np.pad(r, (0, n - len(r))) + np.pad(r2, (0, n - len(r2)))) * gain, 0.0


def s_tick(gain=1.0):
    """换背景：很短很轻的“嗒”"""
    t = t_axis(0.05)
    x = np.sin(2 * np.pi * 1900 * t) * np.exp(-t / 0.008) * 0.6 + band(noise(0.05), 3000, 12000) * np.exp(-t / 0.003) * 0.4
    return (*stereo(fade_edges(x) * gain, width=0.5), 0.0)


def s_click(gain=1.0):
    """机械感“咔嗒”：两下紧挨着的金属起音（相隔 14ms）"""
    d = 0.09
    t = t_axis(d)
    def one(f):
        return (band(noise(d), 1500, 9000) * np.exp(-t / 0.0025) * 0.9 + np.sin(2 * np.pi * f * t) * np.exp(-t / 0.012) * 0.5)
    a, b = one(2600), one(3400) * 0.7
    off = int(0.014 * SR)
    x = a + np.concatenate([np.zeros(off), b[:-off]])
    return (*stereo(fade_edges(x, 0.0005, 0.01) * gain, width=0.5), 0.0)


def s_clunk(gain=1.0):
    """合上：咔嗒 + 低音“咚”"""
    l, r, _ = s_click(1.0)
    body = pitch_drop(0.3, 160, 70, 0.02, 0.07)
    n = max(len(l), len(body))
    return (np.pad(l, (0, n - len(l))) + np.pad(body, (0, n - len(body))) * 0.9) * gain, (np.pad(r, (0, n - len(r))) + np.pad(body, (0, n - len(body))) * 0.9) * gain, 0.0


def s_shimmer(gain=1.0, d=0.6):
    """一道光扫过玻璃：细碎的高频闪光（拱形音量）"""
    t = t_axis(d)
    k = t / d
    x = np.zeros_like(t)
    rr = np.random.default_rng(9)
    for i in range(14):
        f = 3000 + rr.random() * 6000
        st = rr.random() * 0.7
        e = np.clip((k - st) * 8, 0, 1) * np.exp(-np.clip(k - st, 0, None) * 6)
        x += np.sin(2 * np.pi * f * t + rr.random() * 6) * e
    x += band(noise(d), 6000, 15000) * 0.3
    x *= np.sin(np.pi * k) ** 1.2
    l, r = reverb(fade_edges(norm(x, 0.5), 0.01, 0.05), decay=1.2, mix=0.35, bright=12000, seed=7)
    return l * gain, r * gain, 0.0


def s_end_tone(gain=1.0):
    """片尾：干净的单音，带长长的混响尾音"""
    d = 2.2
    t = t_axis(d)
    f = 523.25   # C5
    x = (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t / 0.5) + 0.12 * np.sin(2 * np.pi * 3 * f * t) * np.exp(-t / 0.25))
    x *= np.exp(-t / 0.9) * (1 - np.exp(-t / 0.004))
    l, r = reverb(fade_edges(x, 0.002, 0.3), decay=2.8, mix=0.42, bright=7000, seed=11)
    return l * gain, r * gain, 0.0


SFX = {
    "pop": (s_pop, 0.55), "slam": (s_slam, 0.85), "swish": (s_swish, 0.5), "hit": (s_hit, 0.7), "hit_big": (s_hit_big, 0.85),
    "whoosh_in": (s_whoosh_in, 0.7), "whoosh_out": (s_whoosh_out, 0.65), "wipe": (s_wipe, 0.6), "flash": (s_flash, 0.6),
    "impact": (s_impact, 0.95), "impact_soft": (s_impact_soft, 0.7), "riser": (s_riser, 0.4), "riser_short": (s_riser, 0.35),
    "rush": (s_rush, 0.45), "boom": (s_boom, 1.0), "pulse": (s_pulse, 0.45), "land": (s_land, 0.6), "tick": (s_tick, 0.35),
    "click": (s_click, 0.55), "clunk": (s_clunk, 0.75), "shimmer": (s_shimmer, 0.55), "end_tone": (s_end_tone, 0.6),
}


def render(cues):
    n = int(DUR * SR) + 1
    L = np.zeros(n)
    R = np.zeros(n)
    placed = []
    for e in cues["events"]:
        k = e.get("sfx")
        if not k:
            continue
        fn, g = SFX[k]
        if k == "rush":
            l, r, off = fn(g, d=e["end"] - e["t"])
        elif k == "shimmer":
            l, r, off = fn(g, d=e["end"] - e["t"])
        else:
            l, r, off = fn(g)
        i = int(round((e["t"] + off) * SR))
        j = min(n, i + len(l))
        L[i:j] += l[: j - i]
        R[i:j] += r[: j - i]
        placed.append((e["name"], k, i / SR))
    return L, R, placed


def limiter(L, R, ceiling_db=-1.6, release=0.08, look=0.002):
    """前瞻峰值限制：保证采样峰值不超过 ceiling（真峰值由 ebur128 复核）"""
    c = 10 ** (ceiling_db / 20)
    peak = np.maximum(np.abs(L), np.abs(R))
    need = np.minimum(1.0, c / np.maximum(peak, 1e-9))
    la = int(look * SR)
    # 前瞻：取未来 la 个采样内的最小增益
    from numpy.lib.stride_tricks import sliding_window_view
    padded = np.concatenate([need, np.ones(la)])
    g = sliding_window_view(padded, la + 1).min(axis=1)[: len(need)]
    # 释放：增益只能缓慢回升
    a = np.exp(-1 / (release * SR))
    out = np.empty_like(g)
    s = 1.0
    for i in range(len(g)):   # 32 秒 × 48k，逐点循环约 1 秒
        s = g[i] if g[i] < s else g[i] + (s - g[i]) * a
        out[i] = s
    return L * out, R * out


def write_wav(path, L, R, bits=24):
    x = np.stack([L, R], axis=1)
    x = np.clip(x, -1, 1)
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setframerate(SR)
        if bits == 24:
            w.setsampwidth(3)
            v = np.round(x * (2 ** 23 - 1)).astype(np.int32).reshape(-1)
            b = np.stack([(v & 0xFF), (v >> 8) & 0xFF, (v >> 16) & 0xFF], axis=1).astype(np.uint8)
            w.writeframes(b.tobytes())
        else:
            w.setsampwidth(2)
            w.writeframes(np.round(x * 32767).astype(np.int16).tobytes())


def click_track(path):
    """120 BPM 节拍参考轨：每拍一声轻“嗒”，每小节第一拍高一些、略重"""
    n = int(DUR * SR)
    L = np.zeros(n)
    t = t_axis(0.04)
    for k in range(int(DUR / 0.5)):
        down = k % 4 == 0
        f = 1800 if down else 1200
        x = np.sin(2 * np.pi * f * t) * np.exp(-t / 0.006) * (0.5 if down else 0.3)
        i = int(round(k * 0.5 * SR))
        j = min(n, i + len(x))
        L[i:j] += x[: j - i]
    write_wav(path, L, L, bits=16)


if __name__ == "__main__":
    if sys.argv[1] == "--click":
        click_track(sys.argv[2])
        sys.exit(0)
    cues = json.load(open(sys.argv[1], encoding="utf-8"))
    gain_db = float(sys.argv[3]) if len(sys.argv) > 3 else 0.0
    L, R, placed = render(cues)
    g = 10 ** (gain_db / 20) * 0.25
    L, R = L * g, R * g
    L, R = limiter(L, R)
    write_wav(sys.argv[2], L, R)
    for name, k, t in placed:
        print(f"{t:7.3f}s  {k:12s} {name}")
