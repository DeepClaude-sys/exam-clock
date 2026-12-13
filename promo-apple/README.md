# 桌面时钟 · 宣传片（浅色、极简）

整条片子只讲一句话：**一眼，就知道还剩多久。**

| 文件 | 说明 |
|---|---|
| `desktop-clock-apple.mp4` | 横屏 1920×1080，30fps，H.264，带音效（AAC 192kbps） |
| `desktop-clock-apple-vertical.mp4` | 竖屏 1080×1920，同样内容重新排版（不是裁切横屏），带音效 |
| `desktop-clock-apple-silent.mp4` | 横屏无声版，方便在剪映里自己配音乐 |
| `sfx.wav` | 只有音效的音轨（48kHz / 24 位 / 立体声，约 -18 LUFS） |
| `cues.json` | 时间轴事件清单（事件名 + 秒数），音效按它对齐 |
| `preview-landscape.jpg`、`preview-vertical.jpg` | 各抽 10 帧的预览拼图 |
| `sfx-spectrogram.png` | 音效频谱图 |
| `index.html` | 动画页面（统一时间轴，给定时间 t 画面完全确定） |
| `tools/render.js` | 无头浏览器逐帧截图 |
| `tools/sfx.py` | 音效合成（numpy） |
| `tools/make_fonts.py` | 生成字幕字体子集 |
| `fonts/` | 思源黑体（Noto Sans CJK SC）子集 + SIL OFL 1.1 许可证 |
| `tools/check.py` | 自检：逐帧亮度（有无深色画面、闪烁）、关键事件的画面时间与音效时间 |
| `build.sh` | 一键重新生成全部产物 |

## 视频简介（可直接使用）

> 桌面时钟：一眼就知道考试还剩多久。大字号时间、彗星进度线、最后几分钟自动变色提醒，还能设为动态桌面壁纸。仅支持 Windows，完全不联网、不收集任何数据，免费、源码公开：https://github.com/DeepClaude-sys/exam-clock

（仓库目前没有 LICENSE 文件，所以简介和片尾都写“源码公开”而不是“开源”。以后加了开源许可证，可以把 `index.html` 里的 `END_SUB` 改回“免费 · 开源 · 不联网”，再重新生成。）

## 分镜（约 35 秒）

| 镜头 | 时间 | 画面 | 字幕 |
|---|---|---|---|
| 1 问与答 | 0–8 秒 | 纯白，两句字依次淡入淡出 | 考试时，最怕的是什么？ / 不知道还剩多久。 |
| 2 一眼 | 8–15 秒 | 真实时钟界面（浅色主题）从白色中浮现，轻微 3D 倾斜、柔和投影，镜头极慢推近；秒数先正常跳 4 下，再平滑加速（时间压缩），进度线前进 | 一眼，就知道还剩多久。 |
| 3 最后几分钟 | 15–21 秒 | 只有进度线：剩余 15:00 时由紫色平滑变成琥珀色（慢动作），镜头沿线极慢平移 | 最后几分钟，它会提醒你。 |
| 4 融入桌面 | 21–26.15 秒 | 示意桌面（浅色渐变 + 几何图标）；时钟落进桌面，铺满桌面、退到图标后面；镜头缓慢拉远 | 它就是你的桌面。 |
| 5 玻璃 | 26.15–30 秒 | 真实设置窗口（浅色、玻璃质感开）缓慢旋转，背后淡彩光斑游走，一道光扫过 | 无 |
| 6 收尾 | 30–35 秒 | 纯白：桌面时钟 / 免费 · 源码公开 · 不联网 / 由 Claude Code 及 DeepClaude 制作 | — |

镜头之间只用白场过渡。

## 哪些是真实界面，哪些是示意

- **真实界面**：第 2、4 镜的时钟、第 3 镜的进度线、第 5 镜的设置窗口，都是直接运行 `src/ExamClock/Web/index.html` 和 `settings.html`（软件里打包的同一份网页，不改一个字），用软件自带的**浅色主题**。页面载入时注入一个“假时钟”（覆盖 `Date`、定时器和 `requestAnimationFrame`），所以时间、剩余时间、进度线、琥珀色变化、秒数滚动、冒号呼吸、设置窗口的色块漂移和边缘折射都是软件自己的代码在算。设置窗口的主题变量按 `Models/WebAssets.cs` 的规则从 index.html 注入，预览小时钟同样是真实页面。
- **虚构的数据**：一场 2026 年 12 月 7 日 09:00–11:00 的“数学”考试（另有英语、物理两场只在设置里出现）。第 2 镜的时间先按真实速度走 4 秒，再加速到 120 倍；第 3 镜在剩余 15:00 前后放慢到 0.5 倍，看清 0.4 秒的颜色过渡（软件里就是 0.4 秒）。
- **示意画面**：第 4 镜的“桌面”（浅色渐变壁纸、四个几何图标和灰色短条）是画出来的示意，不是 Windows 截图。真实的壁纸模式就是把时钟画面铺满桌面、放在图标后面，片中也这样表现。
- **镜头语言，不是软件功能**：窗口的投影、细边高光、彩色折射边、第 5 镜扫过的光带和背后的彩色光斑、第 3 镜琥珀色之后那层缓慢明暗的暖光（“呼吸”），都是宣传片页面加的光影；软件里的进度线本身不会呼吸。
- 第 5 镜的设置窗口按 1.32 倍显示缩放渲染（相当于 Windows 的 125%～150% 缩放），所以文字清晰。

## 如何重新生成

需要（Linux 上测过 Ubuntu 24.04）：

1. Node.js 18+ 和 Playwright（含 Chromium）：`npm i playwright && npx playwright install chromium`
2. ffmpeg（含 libx264）
3. Python 3 + numpy（音效）；改了字幕文字时还需要 `pip install fonttools brotli`
4. 中文字体：`sudo apt install fonts-noto-cjk fonts-noto-cjk-extra`（软件页面在 Linux 上用 Noto Sans CJK SC 代替微软雅黑；字幕用 `fonts/` 里的子集）

然后在仓库根目录运行：

```bash
bash promo-apple/build.sh            # 全部（横屏、竖屏、无声版、音效、预览图、频谱图）
bash promo-apple/build.sh landscape  # 只做横屏
```

- 中间文件（逐帧 JPEG）在 `promo-apple/.work/`，不提交。
- 改了 `index.html` 里的字幕或片尾文字，先运行 `python3 promo-apple/tools/make_fonts.py` 重新生成字体子集。
- 想在浏览器里看动画页面：在仓库根目录运行 `python3 -m http.server 8000`，打开 `http://localhost:8000/promo-apple/index.html`（竖屏加 `?layout=vertical`），在控制台里 `promo.renderAt(秒数)`。
- 只导出事件清单：`node promo-apple/tools/render.js --cues promo-apple/cues.json`
- 只渲染一段：`node promo-apple/tools/render.js --layout landscape --out 某目录 --from 8 --to 11`

## 音效

全部由 `tools/sfx.py` 用 numpy 合成（正弦波、滤波噪声、合成混响），没有用任何现成素材，也没有背景音乐。时间点全部来自 `cues.json`：

| 事件 | 时间 | 声音 |
|---|---|---|
| reveal_swell | 8.1 秒 | 柔和、温暖的低频渐起 |
| reveal_ding | 8.9 秒 | 轻轻的玻璃“叮” |
| second_tick_1～4 | 9.5 / 10.5 / 11.5 / 12.5 秒 | 极轻的“嗒”，与画面秒数跳动同一帧，逐渐变轻 |
| amber | 16.1 秒 | 柔和的低音提示（剩余时间到 15:00 的那一帧） |
| amber_breath_1～2 | 18.0 / 20.0 秒 | 呼吸最亮时的极轻脉冲 |
| land | 22.577 秒 | 轻柔的“落位”声（落进桌面的动作完成 98% 的时刻） |
| glass_sweep | 28.1 秒（27.2–29.0） | 细细的高频“闪光” |
| end_title | 30.5 秒 | 干净的单音，带混响尾音，自然消失 |

第 1 镜无声。整体响度调到约 -18 LUFS，真峰值不超过 -1 dBFS（实测 -18.0 LUFS，-4.3 dBTP）。

自检：`python3 promo-apple/tools/check.py promo-apple/desktop-clock-apple.mp4 promo-apple/.work/landscape promo-apple/cues.json promo-apple/sfx.wav`
