# 桌面时钟 · 宣传动效视频

这个目录只放宣传片相关的新文件，**没有改动软件本身**（`src/`、`android/`、`dist/` 一个字节都没动）。

## 成品

| 文件 | 说明 |
|---|---|
| `desktop-clock-promo.mp4` | 横屏 1920×1080，30fps，H.264 + AAC 192kbps，50 秒，带音效 |
| `desktop-clock-promo-vertical.mp4` | 竖屏 1080×1920，同内容，按竖屏重新排版（不是裁切），带音效 |
| `desktop-clock-promo-silent.mp4` | 横屏无声版（视频流与带声版完全相同） |
| `sfx.wav` | 只有音效的音轨（48kHz 立体声 16 位），可在剪映里单独调整或垫背景音乐 |
| `beats.json` | 90 BPM 节拍点（每拍 0.6667 秒）+ 每个镜头的起止和切换时刻（切换都落在拍点上） |
| `cues.json` | 动画事件清单（事件名 + 秒数）；音效按它合成 |
| `preview-landscape.jpg`、`preview-vertical.jpg` | 各 12 帧预览 |
| `sfx-spectrogram.png` | 音效频谱图 |
| `check-report.txt` | 自检报告：时长、响度、峰值、闪烁扫描、音画同步抽查 |

## 本次渲染结果（2026-12-13，4 核 CPU、无显卡的云端容器）

| 成品 | 时长 | 分辨率 | 大小 | 渲染 + 后期编码用时 |
|---|---|---|---|---|
| 横屏带声 | 50.000 秒 | 1920×1080 30fps | 31.8 MB | 19.4 分钟 + 2.1 分钟 |
| 竖屏带声 | 50.000 秒 | 1080×1920 30fps | 30.0 MB | 17.7 分钟 + 2.1 分钟 |
| 横屏无声 | 50.000 秒 | 1920×1080 30fps | 30.7 MB | 由横屏带声版直接复制视频流 |

音效：整体 -16.0 LUFS，真峰值 -2.7 dBTP；7 个关键事件音画差都在 1 帧以内（详见 `check-report.txt`）。

## 怎么做的

- **统一时间轴** `lib/timeline.js`：9 个镜头的起止、所有动画事件、设置窗口里的每次点击/输入都写在这里。
  `promo.seek(t)` 之后画面完全确定，不依赖实时播放；同一份时间轴同时生成 `cues.json`、`beats.json`。
- **主角是软件的真实界面**：`tools/serve.js` 直接读 `src/ExamClock/Web/index.html` 和 `settings.html` 送进 iframe，
  只在 `<head>` 注入两段脚本：
  - `lib/vt-shim.js` 虚拟时钟：替换 `Date`、`performance.now`、`setTimeout/setInterval`、`requestAnimationFrame`，
    并把 CSS 动画/过渡暂停后按虚拟时间设定进度。软件页面自己的 JS 原样运行，秒数、倒计时、进度线、琥珀色、
    “考试结束”都是它自己按“现在几点”算出来的。
  - `lib/host-shim.js` 假主程序：回答设置窗口发给 C# 主程序的消息（“已保存”、考试卡片的增删改和撤销），
    规则照抄仓库里的测试替身 `tests/web/settings-host.js`。
- **逐帧渲染** `tools/render.js`：Playwright 无头 Chromium 按帧推进、每帧截 JPEG（不是录屏）。
  快速转场的帧额外截 4 张子帧（180° 快门），后期平均成运动模糊。
- **后期** `tools/post.c`（gcc -O3）：运动模糊平均、转场瞬间的径向红蓝色差、暗角（系数表只算一次）、胶片颗粒。
- **音效** `tools/sfx.py`：numpy + scipy 纯代码合成（滤波噪声扫频、正弦、非谐波“玻璃”泛音、合成混响），
  没有任何现成音频素材、没有音乐。每个音效的起点就是 `cues.json` 里的时刻，整体响度 -16 LUFS，峰值 ≤ -1 dBFS。
- 光晕在四分之一尺寸的画布上绘制再放大；画面只用 Canvas 2D 和 CSS 3D，没有 WebGL。
- 字体：中文 Noto Sans CJK SC（SIL OFL），代码 JetBrains Mono（SIL OFL），时钟数字是软件自带的 Inter 子集（SIL OFL）。

## 重新生成

需要：Node.js 18+、Playwright 自带的 Chromium、ffmpeg（含 libx264）、gcc、Python 3 + numpy + scipy、
系统里装好 `fonts-noto-cjk`（Noto Sans CJK SC）和 JetBrains Mono 字体。

```bash
# 在仓库根目录
bash promo/tools/build.sh                 # 全部重做（横屏 → 竖屏 → 自检）
ONLY=landscape bash promo/tools/build.sh  # 只做横屏
WORK=/某个目录 bash promo/tools/build.sh   # 指定中间文件目录（逐帧截图约 1～2 GB，默认 /tmp/promo-work）
```

单独的步骤：

```bash
node promo/tools/serve.js 8765            # 然后浏览器打开 http://127.0.0.1:8765/?play=1 实时预览
                                          # 竖屏加 &w=1080&h=1920，从某秒开始加 &from=30
node promo/tools/render.js --w 1920 --h 1080 --out /tmp/f --only 12.5,33.7   # 只渲染几帧看效果
python3 promo/tools/sfx.py promo/cues.json promo/sfx.wav   # 只重做音效
python3 promo/tools/check.py /tmp/promo-work               # 只重做自检和预览图
```

想改文字、时刻：改 `lib/timeline.js`（时刻）和 `lib/promo.js` 里 `layoutTexts()`（文字）。
软件名、作者、网址、版本号不写死，运行时从 `src/ExamClock/Models/AppInfo.cs` 和 `ExamClock.csproj` 读取。

## 每个镜头里什么是真的、什么是示意

| 镜头 | 软件真实界面（真实页面在运行） | 宣传片自己画的（示意/特效） |
|---|---|---|
| 1 钩子 | — | 彗星、圆环、问句 |
| 2 主角登场 | 时钟页面 `index.html`：08:59:57 → 09:00:00 开考，“距开考 1分钟”变成“剩余时间 2:00:00” | 3D 倾斜、玻璃边框、阴影、秒数光脉冲、字幕 |
| 3 进度线 | 时钟页面：进度线走完 2 小时（时间加速，画面上有标注）、最后 15 分钟变琥珀色、“考试结束” | 进度线头部的粒子流、琥珀色呼吸光（软件里的琥珀色进度线是静止的，呼吸是外加的光效）、镜头推动 |
| 4 动态壁纸 | 壁纸里的时钟是真实的时钟页面在运行 | 桌面、图标、任务栏都是示意画面（左上角标注“示意画面”），不是真实截图 |
| 5 设置窗口 | 设置页面 `settings.html`：玻璃、色块、折射、分类切换、开关、加减按钮、“已保存” | 光标、点击光波 |
| 6 编辑与撤销 | 设置页面：点开卡片原地编辑、输入“化学”、回车保存、删除、撤销条、撤销恢复 | 碎裂、倒带特效（恢复后的卡片在倒带结束前先隐藏 0.4 秒） |
| 7 终端 | 终端里滚动的代码是项目真实源码（`data/codelines.json`，带文件名和行号） | 终端窗口、打字、思考中、构建/测试通过的演示，线条重组 |
| 8 轻与安心 | — | 标签（软件确实不联网、不检查更新、没有遥测） |
| 9 结尾 | — | 图标按 `src/ExamClock/Assets/app.ico` 的样子用矢量重画 |

虚构内容：考试名称“期末模拟考试”、第 7 考场、2026 年 12 月 14 日的数学/英语/物理场次（镜头 6 里把物理改成化学）都是虚构的演示数据。

几处如实说明：
- 镜头 3 的两个小时用约 6 秒演完，画面底部一直标着“时间加速演示”；镜头 4 从 11:00 跳到 14:25 用了一个快速转场。
- 镜头 6 的“点开卡片”在软件里是单击（软件就是单击打开编辑），画面里也是单击。
- 镜头 7 的终端是宣传片重新画的，不是软件“关于”页里那个小终端；滚动的代码行是真实源码。
- 镜头 8、9 的“开源”：源码在 GitHub 公开，但仓库目前没有 LICENSE 许可证文件，严格说还不算“开源许可”。
