#!/usr/bin/env python3
"""检查关键事件的声音起点：在只含音效（+ 片尾声音标志）的分轨上，找每个提示点附近 RMS 突然升高的位置。
用法：STEMS=<目录> python3 audio.py 之后，python3 tools/check_sync.py <目录>"""
import sys, json, os
import numpy as np, soundfile as sf
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
c = json.load(open(os.path.join(HERE, 'cues.json')))
D = sys.argv[1]
def mono(p):
    x, sr = sf.read(p); return (x.mean(1) if x.ndim > 1 else x), sr
x, sr = mono(os.path.join(D, 'group.sfx.wav')); lg, _ = mono(os.path.join(D, 'logo.wav')); wm, _ = mono(os.path.join(D, 'warm.wav'))
events = [('界面浮起 card_land', c['card_land'], x), ('变成琥珀色 amber', c['amber'], x + wm), ('透镜滑过 lens_mid', c['lens_mid'], x), ('片尾名字 title', c['title'], x + lg)]
out = []
for name, t, sig in events:
    h, w, pw = int(sr * 0.0005), int(sr * 0.002), int(sr * 0.02)
    rms = lambda a, b: np.sqrt(np.mean(sig[a:b] ** 2)) + 1e-9
    best, jump = None, 0
    for i in range(int((t - 0.1) * sr), int((t + 0.1) * sr), h):
        j = 20 * np.log10(rms(i, i + w) / rms(i - pw, i))
        if j > jump: jump, best = j, i / sr
    out.append({'event': name, 'picture_s': t, 'sound_onset_s': round(best, 4), 'err_ms': round((best - t) * 1000, 1), 'jump_db': round(jump, 1)})
for o in out: print(o)
print('max |err| ms =', max(abs(o['err_ms']) for o in out), '(1 frame = 33.3 ms)')
