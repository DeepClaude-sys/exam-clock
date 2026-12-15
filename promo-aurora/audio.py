#!/usr/bin/env python3
"""桌面时钟 · 极光玻璃宣传片的配乐和音效（30.000 秒，48 kHz 立体声）。

全部用参考仓库的 mgaudio（MIT）代码合成，外加它自带的 CC0 采样（VCSL 的钢片琴 glock 等）。不使用任何网上下载的音乐。
所有时间都从 cues.json 读取（和画面共用一份时间表）。

结构：E 大调、72 bpm（一小节 3.333 秒）的氛围电影感铺底：
  0 – 12.9   玻璃 pad + 空气 pad 慢慢进来，钢片琴琶音很轻
  12.9       “最后几分钟”：曲子的 drop 放在这里——反向膨胀 + 暖色的闪光绽开（画面同时转琥珀）
  12.9 – 26.9 琶音和柔和脉冲展开；20.0 透镜最近时一阵玻璃气流 + 闪光
  26.9 – 30  片尾和弦 + 四个音的声音标志，余音收尾
音效：卡片浮起（空气声 + 玻璃“叮”）、转琥珀（柔和提示音）、透镜滑过（气流 + 闪光）、图标（极轻的点击）、片尾名字（声音标志）。
响度：-16 LUFS（整合），真峰值 ≤ -1 dBTP。

用法（在 promo-aurora 目录）：python3 audio.py   → audio.wav
"""
import sys, os, json
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '_ref', 'lib', 'audio'))
import numpy as np
import mgaudio as mg
from mgaudio import recipes, sfx, synth, fm, theory
from mgaudio import filters as F

cues = json.load(open(os.path.join(HERE, 'cues.json')))
DUR = cues['duration']
AMBER, TITLE = cues['amber'], cues['title']

m = recipes.ambient(duration=DUR, bpm=cues['bpm'], key='E', mode='major', prog='Imaj9 vi9 IVmaj9 V6/9',
                    drop=AMBER, outro=TITLE, flavor='glass', final='Imaj9')
f = m.form
print(f.summary())

# ---- 混音：玻璃要听起来像玻璃（清掉中低频的浑浊，打开高频），一切都轻
m['pad'].hp = 220          # 和参考片第二轮一样：pad 高通 220 Hz，减少中低频浑浊
m['pad'].insert(lambda a: F.eq(a, [('pk', 350, -4.5, 0.8), ('pk', 750, -4.0, 0.7), ('pk', 1300, -2.0, 0.8)]))
m['air'].insert(lambda a: F.eq(a, [('pk', 350, -3.0, 0.8), ('pk', 800, -2.5, 0.7), ('hs', 6000, 2.0)]))
HI = [('pk', 700, -2.0, 0.7), ('hs', 3000, 2.0), ('hs', 8000, 2.5)]
for name in ('bells', 'sparkle'):
    m[name].insert(lambda a: F.eq(a, HI))
# 开场 13 秒琶音很轻，转琥珀后展开，片尾收
m['bells'].automate('gain', [(0, -10), (5.0, -8), (cues['card_land'], -6), (AMBER - 0.2, -5), (AMBER + 0.3, -2.5), (TITLE, -3), (DUR, -6)])
m['pulse'].gain = -3
m['boom'].gain = -8          # 转琥珀时只要一点重量，不要“砰”
m.group('music').automate('gain', [(0, -4.0), (2.5, -2.0), (cues['card_land'], -1.5), (AMBER - 0.1, -1.5), (AMBER + 0.4, 0.5),
                                   (cues['lens_mid'], 1.0), (cues['pull'][0], 0.0), (TITLE, 0.5), (DUR, 0.0)])
m['pad'].automate('lpf', [(0, 2200), (cues['card_land'], 3800), (AMBER - 0.1, 5000), (AMBER + 0.4, 12000), (DUR, 12000)])

# ---- 转琥珀：一团暖色的高音 pad（0.4 秒起音）在 drop 上绽开
warm = m.track('warm', level=-28, sends={'shimmer': -5, 'hall': -8}, pan=0.08, fx=[lambda a: F.eq(a, [('hp', 800), ('hs', 8000, 2.0)])])
warm.add(synth.pad([theory.midi('G#5'), theory.midi('C#6'), theory.midi('E6')], 3.2, 0.5, 'glass', attack=0.45, release=1.6), AMBER)

# ---- 片尾声音标志：E6 G#6 B6 E7 钢片琴琶音（名字出现时）
PRES = HI + [('pk', 3500, 2.0, 1.0)]
logo = m.track('logo', level=-22, sends={'shimmer': -6, 'hall': -8}, fx=[lambda a: F.eq(a, PRES)])
for i, n in enumerate(['E6', 'G#6', 'B6', 'E7']):
    logo.add(fm.bell(theory.midi(n), 2.8 - 0.3 * i, 0.6 - 0.06 * i, 'celesta'), TITLE + 0.09 * i)

def S(snd, at, gain=0.0, pan=None, verb=None):
    m.sfx(snd, at=at, gain=gain, pan=pan, verb=verb)

# 开场两句：几乎听不见的空气
S(sfx.whoosh(1.4, 'air', direction=1, peak=0.5, seed=3), at=cues['q1'][1], gain=-15, pan=-0.1, verb=-12)
S(sfx.whoosh(1.4, 'air', direction=-1, peak=0.5, seed=4), at=cues['q2'][1], gain=-16, pan=0.1, verb=-12)
# 卡片浮起：一口长长的空气声，落定（7.40）时一声玻璃“叮” + 闪光
S(sfx.whoosh(2.6, 'soft', direction=0, peak=0.75, seed=5), at=cues['card_land'] - 0.35, gain=-11, verb=-10)
S(sfx.ding('B6', 'bell', dur=1.2), at=cues['card_land'], gain=-11, pan=0.05, verb=-8)
S(sfx.shimmer_hit(theory.midi('E6')), at=cues['card_land'], gain=-14, verb=-8)
# 加速：一条柔和的上升音，终点 = 转琥珀
S(sfx.riser(AMBER - cues['accel'][0], 'tonal', note='E4'), at=AMBER, gain=-17, verb=-12)
# 转琥珀（12.90）：柔和的提示音（软件里的提示音是两个正弦音，这里用同样音色思路的轻提示）
S(sfx.ui('notify'), at=AMBER, gain=-12, pan=0.1, verb=-10)
S(sfx.blip('C#7', 'sine', dur=0.12, glide=1.0), at=AMBER + 0.35, gain=-18, pan=0.15, verb=-8)
# 字幕 3：一声极轻的滴
S(sfx.tick('hi'), at=cues['s_remind'][0] + 0.1, gain=-22)
# 透镜：从左到右的玻璃气流，20.00 最近；入场一串闪光，最近时一声玻璃闪光
LIN, LMID, LOUT = cues['lens_in'], cues['lens_mid'], cues['lens_out']
S(sfx.whoosh(LOUT - LIN, 'air', direction=1, peak=(LMID - LIN) / (LOUT - LIN), seed=11), at=LMID, gain=-8, verb=-10)
S(sfx.sparkle(1.2, 18, 'E', 'major_pentatonic', shape='fade', seed=7), at=LIN + 0.1, gain=-14, pan=-0.3, verb=-10)
S(sfx.shimmer_hit(theory.midi('B5')), at=LMID, gain=-9, verb=-8)
S(sfx.ding('E7', 'bell', dur=0.8), at=LMID, gain=-17, verb=-8)
# 拉远成桌面：向后退的空气声；任务栏、图标：极轻的 UI 点击，音高依次升高
S(sfx.whoosh(2.0, 'soft', direction=-1, peak=0.5, seed=13), at=cues['pull'][0] + 1.0, gain=-13, verb=-10)
S(sfx.ui('open'), at=cues['taskbar'], gain=-18, verb=-12)
for i, t in enumerate(cues['icons']):
    S(sfx.blip(['E6', 'G#6', 'B6', 'E7'][i], 'sine', dur=0.07, glide=1.0), at=t, gain=-20, pan=-0.4 + 0.1 * i, verb=-10)
# 片尾：名字出现时的闪光
S(sfx.shimmer_hit(theory.midi('E5')), at=TITLE, gain=-7, verb=-8)
S(sfx.tick('hi'), at=cues['credit'] + 0.05, gain=-23)

STEMS = os.environ.get('STEMS')   # 设了这个环境变量就同时导出分轨（用来验证音效对齐）
res = m.export(os.path.join(HERE, 'audio.wav'), lufs=-16, tp=-1.5, stems_dir=STEMS)
print({k: res[k] for k in ('duration', 'lufs', 'true_peak', 'bands', 'warnings', 'stereo_corr') if k in res})
# 对齐检查：铺底很密，整体混音上测不出起音；用 STEMS=<目录> python3 audio.py 导出分轨后运行 tools/check_sync.py <目录>
