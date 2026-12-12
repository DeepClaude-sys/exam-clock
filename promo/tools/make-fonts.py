"""生成宣传片用的字体子集（只含宣传片和软件界面里出现的字，文件很小）。

用法：
  pip install fonttools brotli
  python3 promo/tools/make-fonts.py <NotoSansSC[wght].ttf> <JetBrainsMono[wght].ttf>

两个原始字体都是 SIL Open Font License 1.1 的开源字体，可商用：
  Noto Sans SC   https://github.com/google/fonts/tree/main/ofl/notosanssc
  JetBrains Mono https://github.com/JetBrains/JetBrainsMono
输出：promo/fonts/NotoSansSC-promo.woff2、promo/fonts/JetBrainsMono-promo.woff2
"""
import sys, pathlib
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "promo" / "fonts"
SOURCES = [ROOT / "promo" / "index.html", *sorted((ROOT / "promo" / "js").glob("*.js")),
           *sorted((ROOT / "src" / "ExamClock" / "Web").glob("*.html")),
           ROOT / "src" / "ExamClock" / "Models" / "AppInfo.cs"]

def chars():
    s = set(chr(c) for c in range(0x20, 0x7F))
    s |= set("，。、；：？！“”‘’（）《》【】「」…—–·・‹›❯›✓✗←→↑↓◀▶■□●○◆◇★☆♥＋－×÷％")
    for f in SOURCES:
        s |= set(f.read_text(encoding="utf-8"))
    return "".join(sorted(c for c in s if ord(c) >= 0x20))

def make(src, dst, text):
    opts = subset.Options()
    opts.flavor = "woff2"
    opts.layout_features = ["*"]
    opts.name_IDs = ["*"]
    opts.notdef_outline = True
    f = TTFont(src)
    sub = subset.Subsetter(opts)
    sub.populate(text=text)
    sub.subset(f)
    f.flavor = "woff2"
    f.save(dst)
    have = set(chr(c) for c in TTFont(dst).getBestCmap())
    return have

if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(__doc__); sys.exit(1)
    OUT.mkdir(parents=True, exist_ok=True)
    text = chars()
    have = make(sys.argv[1], OUT / "NotoSansSC-promo.woff2", text)
    cjk_missing = [c for c in text if c not in have and not c.isspace() and ord(c) > 0x2E80]
    make(sys.argv[2], OUT / "JetBrainsMono-promo.woff2", "".join(c for c in text if ord(c) < 0x2E80))
    print("字符数", len(text), "；Noto Sans SC 缺字：", "".join(cjk_missing) or "无")
    for p in OUT.glob("*.woff2"):
        print(p.name, p.stat().st_size // 1024, "KB")
