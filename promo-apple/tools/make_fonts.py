"""从系统安装的 Noto Sans CJK SC（思源黑体，SIL OFL 1.1）生成宣传片用的字形子集。

只收录 promo-apple/index.html 里出现的字符，输出到 promo-apple/fonts/*.woff2。
需要：Ubuntu/Debian 的 fonts-noto-cjk 和 fonts-noto-cjk-extra 包，以及 pip install fonttools brotli
用法：python3 promo-apple/tools/make_fonts.py
"""
import pathlib
from fontTools import subset
from fontTools.ttLib import TTCollection

HERE = pathlib.Path(__file__).resolve().parent.parent
SRC = pathlib.Path('/usr/share/fonts/opentype/noto')
WEIGHTS = {'Light': 300, 'DemiLight': 350, 'Regular': 400}

text = (HERE / 'index.html').read_text(encoding='utf-8')
chars = {c for c in text if ord(c) >= 0x20 and ord(c) != 0x7f}
chars |= {chr(c) for c in range(0x20, 0x7f)}  # 全部 ASCII

for name in WEIGHTS:
    coll = TTCollection(str(SRC / f'NotoSansCJK-{name}.ttc'))
    font = next(f for f in coll.fonts if 'CJK SC' in f['name'].getDebugName(1))
    opts = subset.Options()
    opts.flavor = 'woff2'
    opts.layout_features = ['*']
    opts.name_IDs = ['*']
    opts.name_languages = ['*']
    opts.notdef_outline = True
    sub = subset.Subsetter(opts)
    sub.populate(text=''.join(sorted(chars)))
    sub.subset(font)
    out = HERE / 'fonts' / f'NotoSansSC-{name}-subset.woff2'
    font.flavor = 'woff2'
    font.save(str(out))
    print(out.name, out.stat().st_size, 'bytes')
