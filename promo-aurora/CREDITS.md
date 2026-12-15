# 素材来源与授权（CREDITS）

本目录（`promo-aurora/`）里的宣传片全部由代码生成：画面是网页（HTML / CSS / Canvas 2D / SVG 滤镜）逐帧截图，声音是代码合成。**没有使用任何网上下载的图片、视频、音乐或音效**，只用了下面列出的东西。

| 用到的东西 | 来源 | 授权 | 怎么用的 |
|---|---|---|---|
| 风格参考、时间轴写法（`renderAt(t)`、cues.json、sine 缓动、贝塞尔漂移、Hermite 关键帧）、渲染脚本思路 | [Vincentwei1021/mg-styles-15](https://github.com/Vincentwei1021/mg-styles-15)，提交 `d3b1e16f0a450c3d265ff8d583aabbeff8cc3908`：`prompts/12-aurora-glass.md`、`demos/12-aurora-glass/`、`harness/render.mjs`、`rubric.md` | MIT（全文见下方） | `film.js` 的时间轴工具函数（`hermite`、`loopBezier`、`eSine` 等）和 `tools/render.mjs` 的逐帧渲染流程改写自参考仓库；画面本身是重新设计的浅色版本，没有复制原片的着色器和画面 |
| 音频工具包 mgaudio | 同上仓库 `lib/audio/mgaudio/` | MIT | `audio.py` 调用它合成全部配乐和音效（`recipes.ambient`、`sfx.*`、`synth.pad`、`fm.bell` 等）并做母带处理 |
| 钢片琴采样 4 个：`glock/glock_medium_G4_01.flac`、`glock_medium_C5_01.flac`、`glock_medium_G5_01.flac`、`glock_medium_C6_01.flac` | 参考仓库 `lib/audio/samples/` 自带的子集，原始出处 [VCSL（Versilian Community Sample Library）](https://github.com/sgossner/VCSL) | CC0 1.0（公有领域，可商用，无需署名） | 配乐里的钢片琴琶音（高音部分） |
| 字体 Noto Sans SC（思源黑体） | [google/fonts](https://github.com/google/fonts/tree/main/ofl/notosanssc) 的 `NotoSansSC[wght].ttf`（Adobe / Google） | SIL Open Font License 1.1（可商用；字体文件不随本仓库提交，`setup.sh` 下载到 `_fonts/`） | 片中所有中文、数字（包括软件界面在宣传片里的显示） |
| 软件界面 | 本仓库 `src/ExamClock/Web/index.html`（桌面时钟自己的时钟页面） | 本仓库自有 | 宣传片用 iframe 直接加载它，假时钟驱动；没有修改 `src` 里的任何文件 |
| 原创几何图标、示意任务栏、装饰玻璃片、液态玻璃透镜的位移贴图、极光、颗粒 | 本目录代码现场生成 | 本仓库自有 | — |

查过的授权说明：参考仓库根目录 `LICENSE`（MIT）、`README.md` 的 “License” 一节（“The instrument samples (VCSL) … are CC0 or public domain”）、`lib/audio/README.md`（“CC0 VCSL samples”）、`lib/audio/mgaudio/samples.py` 文件头（“bundled CC0 VCSL subset”）、`lib/audio/tools/fetch_missing_samples.py`（“CC0, github.com/sgossner/VCSL”）；字体的 `OFL.txt`。以上每一项都允许商用。

参考仓库的字体文件、纹理图片（`assets/`）**没有使用**。

## 参考仓库的 MIT 许可全文

```
MIT License

Copyright (c) 2026 Vincentwei1021

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
