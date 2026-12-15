#!/usr/bin/env bash
# 准备重新生成宣传片所需的本地文件（都不提交进仓库）：
#   _ref/    参考仓库 mg-styles-15 的一部分（稀疏取出，约 57MB；整仓约 575MB，不要整个下载）
#   _fonts/  Noto Sans SC 可变字体（OFL 1.1）
set -euo pipefail
cd "$(dirname "$0")"
REF_COMMIT=d3b1e16f0a450c3d265ff8d583aabbeff8cc3908
if [ ! -d _ref/lib/audio ]; then
  git clone --filter=blob:none --no-checkout https://github.com/Vincentwei1021/mg-styles-15 _ref
  (cd _ref && git sparse-checkout init --no-cone \
    && printf '%s\n' /prompts/12-aurora-glass.md /demos/12-aurora-glass/ /harness/ /lib/audio/ /rubric.md /LICENSE /README.md /assets/fonts/README.md \
       > .git/info/sparse-checkout \
    && git checkout "$REF_COMMIT")
fi
mkdir -p _fonts
[ -f _fonts/NotoSansSC-VF.ttf ] || curl -fL -o _fonts/NotoSansSC-VF.ttf "https://raw.githubusercontent.com/google/fonts/main/ofl/notosanssc/NotoSansSC%5Bwght%5D.ttf"
[ -f _fonts/OFL.txt ] || curl -fL -o _fonts/OFL.txt "https://raw.githubusercontent.com/google/fonts/main/ofl/notosanssc/OFL.txt"
pip install numpy scipy soundfile numba pedalboard
echo "准备完成"
