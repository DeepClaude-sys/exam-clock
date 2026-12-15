# 桌面时钟 · 宣传片（极光玻璃版）

30 秒宣传片，风格是「弥散渐变 / 玻璃拟态（Aurora & Glassmorphism）」的浅色版。整片只讲一句话：**一眼，就知道还剩多久。**

| 文件 | 内容 |
|---|---|
| `desktop-clock-aurora.mp4` | 横屏 1920×1080，30 fps，H.264 + AAC 48 kHz 立体声 |
| `desktop-clock-aurora-vertical.mp4` | 竖屏 1080×1920（重新排版，不是从横屏裁切） |
| `desktop-clock-aurora-silent.mp4` | 横屏无声版 |
| `audio.wav` | 配乐和音效（30.000 秒，48 kHz，-16 LUFS） |
| `cues.json` | 时间表：画面和声音都只读这一份 |
| `preview-landscape.jpg`、`preview-vertical.jpg` | 各抽 10 帧的预览图 |
| `keyframes/` | 8 张关键帧（横屏，取自最终成片 1.5 / 6.2 / 8.5 / 11.5 / 14.5 / 20.0 / 24.8 / 29.2 秒） |
| `TREATMENT.md` | 创意说明：概念、节拍表、每个风格特征出现在哪一刻 |
| `CREDITS.md` | 素材来源与授权（附参考仓库的 MIT 许可全文） |

## 视频简介（可直接复制）

> 桌面时钟是一个给考场用的 Windows 桌面时钟：大字号时间下面一条彗星进度线，最后 15 分钟自动变成琥珀色，一眼就知道还剩多久，还能直接设成动态桌面壁纸。它仅支持 Windows，完全不联网，不收集任何数据，免费使用，源码公开。项目地址：https://github.com/DeepClaude-sys/exam-clock

（仓库目前没有 LICENSE 文件，所以简介和片尾都写“源码公开”，没有写“开源”。）

## 画面里哪些是真的，哪些是示意

- **真实界面**：卡片里的时钟就是软件自己的页面 `src/ExamClock/Web/index.html`，用 iframe 原样加载，浅色主题（软件自带）。时间由宣传片里的假时钟驱动（换掉了页面里的 `Date.now`），所以能在任意时刻渲染出同一帧。时间、进度线、“剩余时间”、最后 15 分钟变色，都是页面自己的逻辑算出来的。
- **宣传片里只改了显示，没改软件**（`src` 一个字都没动）：
  - 字体统一换成 Noto Sans SC（软件里数字是内嵌的 Inter，中文是微软雅黑；这里按要求只用思源黑体）。数字字重从 400 调到 350，让它看起来和 Inter 400 差不多粗。
  - 浅色主题的紫色从 `#7C4DFF` 换成 `#9D6BFF`（软件深色主题用的就是这个紫），琥珀色从 `#9A5C0A` 换成明亮的 `#FF9F1C`。
  - 页面背景改成透明，让玻璃卡片透出后面的极光。
  - 进度线和剩余时间变成琥珀色的过渡：软件里是 0.4 秒，宣传片里放慢到约 1.1 秒（时间是快进的，太快看不清）。
  - 卡片下方“轻轻呼吸”的暖光是宣传片加的环境光，软件里没有。
  - 时钟加速走的那几秒是快进效果。
- **示意画面**：第 5 镜的“桌面”（极光壁纸、左侧几何图标、底部任务栏）是示意画面，右下角标了“示意画面”。图标和任务栏都是原创的几何图形，不模仿任何真实系统或软件；不代表真实截图。
- 不出现任何公司的 logo 和品牌标志。

## 怎么重新生成

需要：Node 18 以上、Playwright 自带的 Chromium、ffmpeg、Python 3。

```bash
cd promo-aurora
./setup.sh                                   # 取参考仓库的一部分（稀疏克隆）和字体，装 Python 依赖
python3 audio.py                             # → audio.wav（约 35 秒）
node tools/render.mjs --stills 1.5,8.5,20    # 先看几张静帧 → out/stills/
node tools/render.mjs --workers 2 --mkv out/landscape.mkv          # 横屏逐帧渲染（约 3 分钟）
node tools/render.mjs --v 1 --workers 2 --mkv out/vertical.mkv     # 竖屏
tools/encode.sh out/landscape.mkv desktop-clock-aurora.mp4 audio.wav
tools/encode.sh out/landscape.mkv desktop-clock-aurora-silent.mp4
tools/encode.sh out/vertical.mkv desktop-clock-aurora-vertical.mp4 audio.wav
tools/preview.sh desktop-clock-aurora.mp4 preview-landscape.jpg h
tools/preview.sh desktop-clock-aurora-vertical.mp4 preview-vertical.jpg v
# 检查声音和画面对齐：
STEMS=out/stems python3 audio.py && python3 tools/check_sync.py out/stems
```

想在浏览器里直接看：`node tools/server.mjs` 后打开 `http://127.0.0.1:8123/promo-aurora/`（竖屏加 `?v=1`），在控制台运行 `renderAt(12.9)` 就能看任意时刻。

## 技术路线

- **每一帧只由时间 t 决定**：`window.renderAt(t)` 从 `cues.json` 和封闭的曲线算出全部状态；随机数固定种子；不读真实时钟；软件页面里的秒数滚动动画也按“这一秒是什么时候变的”精确定位。
- **没有用 WebGL**：渲染机是 2～4 核、无 GPU。实测无头 Chrome 的软件 WebGL（SwiftShader）画 6 个简单全屏 pass 就要约 0.39 秒/帧，参考原片的管线有十几个更重的 pass，估计每帧 2～4 秒，而且软件真实界面是网页，放不进 WebGL。所以改为：
  - 极光：Canvas 2D，四分之一尺寸逐像素算 5 个高斯光斑（沿闭合贝塞尔路径漂移，再用低频噪声扭曲边界），再平滑放大到全尺寸。
  - 玻璃卡片：CSS `backdrop-filter: blur(32px) saturate(150%)` + 8% 白色填充 + 1px 30% 白色内描边 + 44px 圆角 + 3D 倾斜。
  - 液态玻璃透镜：预先算好的位移贴图（中间放大 1.32 倍，边缘一圈强折射），作为 SVG `feDisplacementMap` 用在 `backdrop-filter: url(#lf)` 上，直接折射背后真实的画面；红、绿、蓝三个通道用不同强度各折射一次再合成，就是边缘的色散；再叠镜面高光和边缘亮线。
  - 颗粒：约 4%，每帧换位置（固定种子），防止浅色渐变出现色带。
- **渲染**：Playwright 逐帧截图（JPEG 质量 95），两个浏览器并行，约 0.2 秒/帧；中间文件直接封装 JPEG 不再压缩，最后 H.264 两遍编码（7.2 Mbps，控制文件大小又保住颗粒）。
- **声音**：`audio.py` 用参考仓库的 mgaudio 合成（E 大调、72 bpm 氛围玻璃铺底 + 音效），母带到 -16 LUFS、真峰值 ≤ -1 dBTP。

## 成片检查（最终版）

| 文件 | 时长 | 分辨率 / 帧率 | 大小 | 逐帧渲染 + 编码耗时 |
|---|---|---|---|---|
| `desktop-clock-aurora.mp4` | 30.000 s（视频 900 帧，音频 30.000 s） | 1920×1080，30 fps，H.264 High，AAC 48 kHz 立体声 256k | 28.1 MB | 3 分 03 秒 + 2 分 09 秒 |
| `desktop-clock-aurora-vertical.mp4` | 30.000 s（视频 900 帧，音频 30.000 s） | 1080×1920，30 fps，同上 | 28.0 MB | 2 分 38 秒 + 2 分 06 秒 |
| `desktop-clock-aurora-silent.mp4` | 30.000 s（900 帧，无音轨） | 1920×1080，30 fps | 27.1 MB | 与横屏共用逐帧画面，编码 2 分 03 秒 |

- 响度（ffmpeg ebur128）：成片和 `audio.wav` 都是 -16.0 LUFS，真峰值 -2.5 dBTP（≤ -1），LRA 4.8 LU。
- 黑帧：blackdetect 横竖屏均 0 处；逐帧平均亮度 190～197（8 位），相邻帧最大变化 0.36，无闪烁。
- 关键事件声画对齐（`tools/check_sync.py`，在音效分轨上找起音）：

| 事件 | 画面 | 声音起音 | 误差 |
|---|---|---|---|
| 界面浮起落定 | 7.400 s | 7.4005 s | 0.5 ms |
| 变成琥珀色 | 12.900 s | 12.9005 s | 0.5 ms |
| 透镜滑过（正中） | 20.000 s | 20.0005 s | 0.5 ms |
| 片尾名字 | 26.900 s | 26.900 s | 0 ms |

## 自评（按参考仓库 `rubric.md`，1～10 分，5 = 合格的学生作品，7 = 扎实的专业水平）

| 维度 | 第一版 | 改后 | 说明 |
|---|---|---|---|
| style_fidelity 风格辨识度 | 7 | 7 | 极光光斑、玻璃卡片、颗粒、液态玻璃透镜都在；浅色底上玻璃靠投影和描边才看得清 |
| concept_wow 创意与记忆点 | 6 | 6 | 第 0 帧就有画面；透镜是主镜头；整体偏安静 |
| motion_craft 运动 | **6** | 7 | 第一版两处最弱：5.0–6.5 s 空玻璃卡片和“不知道还剩多久。”叠在一起像占位；26.0–27.2 s 卡片淡出和片名叠成一团 |
| design_typography 版式与字 | 7 | 7 | 只用思源黑体，无豆腐块；字幕 56px（竖屏 60px） |
| finish_texture 质感 | 7 | 7 | 4% 颗粒，无色带（高通 ×20 放大只见 1 级细纹，被颗粒盖住） |
| sound_sync 声音 | 7 | 7 | 4 个关键事件误差 ≤ 0.5 ms |
| technical 技术规格 | 8 | 8 | 规格全部达标 |

**按最低分项（运动）改的一轮**：
- 两句开场字幕各缩短到正好 2.5 秒完整停留（`q1` 0.1–3.2，`q2` 3.1–6.2）。
- 卡片浮起推迟到 5.4 秒，“不知道还剩多久。”在虚焦的卡片前淡掉，答案（真实界面）接着显出来。
- 收尾时卡片退回景深（虚焦 16px + 缩小 + 淡出），26.8 秒前完全消失，片名出现时画面里只有极光。
- 第一版留在本地 `out/v1/`，不提交。

**仍然最弱的 3 点**：
1. 记忆点不够强（concept_wow 6）：透镜是唯一的“哇”时刻，转琥珀色那一下比较含蓄，整片偏平静。
2. 软件界面里的小字（“10:00 / 11:00”、“剩余时间”）和示意桌面上的任务栏图标在 1080p 下很小，因为保留了真实界面的比例，手机上看不清。
3. 竖屏第 2～4 镜卡片在上半部分，下方约 40% 只有极光和字幕；19 秒透镜从画面左边缘外滑入，进来的那几帧有一小段在画外。
