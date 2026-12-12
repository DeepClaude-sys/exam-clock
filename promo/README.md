# 桌面时钟 · 宣传动效

这个目录是“桌面时钟”的宣传片工程，和软件本身无关：不改 `src/`、不碰 `android/` 和 `dist/`，不参与打包。

| 文件 | 说明 |
| --- | --- |
| `desktop-clock-promo.mp4` | 横屏 1920×1080，30fps，H.264，约 32 秒，无声 |
| `desktop-clock-promo-vertical.mp4` | 竖屏 1080×1920，内容相同，重新排版 |
| `beats.json` | 120 BPM 节拍表（每 0.5 秒一拍）、每个镜头的起止、切换点、重音点，方便在剪映里卡点 |
| `preview-landscape.jpg` / `preview-vertical.jpg` | 从成片里各抽 12 帧拼成的预览图 |
| `index.html`、`js/` | 动画页面：统一时间轴，`promo.seek(t)` 把画面定格到第 t 秒 |
| `server.js` | 本地静态服务器，负责把软件真实界面接上虚拟时钟 |
| `render.js` | 逐帧渲染 + ffmpeg 合成 |
| `fonts/` | 宣传片用的开源字体子集（SIL OFL 1.1，许可证在同目录） |
| `tools/` | 字体子集、节拍表、预览图的生成脚本 |

## 原理

- **主角是软件的真实界面。** `server.js` 提供 `src/ExamClock/Web/index.html`、`settings.html` 时，做和 C# 主程序（`Models/WebAssets.cs`）相同的替换（主题变量、软件名），并在 `<head>` 最前面插入：
  - `js/vclock.js`：虚拟时钟。把页面里的 `Date`、`performance.now`、`setTimeout`/`setInterval`、`requestAnimationFrame` 换成可控的假时钟；页面里所有 CSS 动画和过渡都暂停，按虚拟时间设置播放位置。
  - `js/fakehost.js`（只给设置页）：模拟 WebView2 的消息通道，回答规则与项目自带的页面测试 `tests/web/settings-host.js` 相同。
  - 一条字体映射：软件字体栈里本来就写着的 `"Noto Sans CJK SC"` 指向本目录的 Noto Sans SC 子集（Linux 渲染机上没有微软雅黑）。
  
  所以画面里的秒数滚动、进度线、剩余时间、琥珀色提醒、“考试结束”、设置窗口的翻页、开关、“已保存”、原地编辑、删除和撤销，都是软件自己的代码在虚拟时间里真的在跑，不是图片。
- **画面只取决于 t。** 画布图层每帧整帧重画，随机数都是固定种子；每个“演员”（iframe 里的真实界面）从自己镜头的起点按同样的步骤重放到 t，往回跳时会重新加载，所以顺序渲染和跳着取帧结果一致。
- **性能（2 核、无显卡）。** 只用 Canvas 2D 和 CSS 3D，不用 WebGL；光晕在四分之一尺寸的画布上画好再放大；颗粒噪声预先生成 8 张轮换；阴影图只画一次；截图用 JPEG。运动模糊只在快速转场的帧里做（每帧采样 3～4 次再平均），红蓝色差也只在转场的几帧里做，都由 `js/scenes.js` 末尾的 `P.fxAt(t)` 决定。

## 重新生成

需要 Node.js（18 以上）、Playwright（自带 Chromium）、ffmpeg。在仓库根目录：

```bash
node promo/render.js                    # 横屏 → promo/desktop-clock-promo.mp4
node promo/render.js --layout v         # 竖屏 → promo/desktop-clock-promo-vertical.mp4
node promo/tools/make-beats.js          # → promo/beats.json
node promo/tools/preview.js             # → promo/preview-landscape.jpg、preview-vertical.jpg
```

常用选项：

```bash
node promo/render.js --from 5 --to 8 --out /tmp/sample.mp4   # 只渲染 5～8 秒的样片
node promo/render.js --workers 1        # 并行页面数（默认 2；2 核机器上 2 最合适）
node promo/render.js --frames /tmp/fr   # 保留逐帧 JPEG
node promo/render.js --crf 22           # 画质/体积（默认 20；超过 25MB 会自动加大 CRF 重编码）
```

每次渲染会在视频旁边写一个 `*.render-log.json`，记录帧数、渲染和编码用时、CRF、文件大小。

在浏览器里预览（不是实时播放，是按帧推进）：

```bash
node promo/server.js 8765
# 打开 http://127.0.0.1:8765/promo/index.html?t=10.3          定格到 10.3 秒
#      http://127.0.0.1:8765/promo/index.html?layout=v&play    竖屏，逐帧播放
```

渲染时浏览器时区固定为 Asia/Shanghai（软件按本地时间显示）。

### 改了文字之后

字体是子集，只含用到的字。改了 `index.html`、`js/*.js` 里的文字后重新生成字体：

```bash
pip install fonttools brotli
# 原始字体（开源，SIL OFL 1.1）：
#   https://github.com/google/fonts/raw/main/ofl/notosanssc/NotoSansSC%5Bwght%5D.ttf
#   https://github.com/JetBrains/JetBrainsMono/raw/master/fonts/variable/JetBrainsMono%5Bwght%5D.ttf
python3 promo/tools/make-fonts.py NotoSansSC[wght].ttf JetBrainsMono[wght].ttf
```

脚本会报告有没有缺字。

## 镜头与“真实 / 示意”

软件名、版本、作者、网址都在运行时从 `src/ExamClock/Models/AppInfo.cs` 和 `ExamClock.csproj` 读出，不在宣传片里另写一份。

| 镜头 | 时间 | 软件真实界面 | 宣传片自己画的（示意 / 特效） |
| --- | --- | --- | --- |
| 1 钩子 | 0–3 | — | 光点、彗星尾、光环、问句（全部画布动画） |
| 2 主角登场 | 3–7 | 时钟窗口 `index.html`（09:41，数学考试中，秒数实时滚动） | 3D 倾斜、玻璃厚度与扫光、悬浮阴影、秒数跳动时的紫色光脉冲、爆散粒子、字幕 |
| 3 倒计时与进度线 | 7–12 | 同一个时钟页面：英语 14:30–16:30 被压缩到约 3.7 秒跑完；最后 15 分钟变琥珀色、16:30 显示“考试结束”都是软件自己的逻辑 | 时间压缩、镜头推拉、进度线头部的光和火花、琥珀色的**呼吸**光晕和每拍一次的放大跳动（软件里只是变色，不会闪烁）、滑过的大字 |
| 4 动态壁纸 | 12–16 | 壁纸上的时钟是真实 `index.html` | 桌面、图标、任务栏、鼠标全是原创示意画面（右上角标“示意画面”）；时钟从窗口飞进壁纸的过程是动画 |
| 5 设置窗口 | 16–21 | 真实 `settings.html`：五个分类依次切换，点“字号 +”、提示音、动态壁纸模式、开机自启，右下角“已保存”都是真实反馈；玻璃、边缘折射、背后色块也是软件自带的 | 窗口滑入和 3D 晃动、背景彩色光斑、巨大的分类名、点击光波、导航扫光、鼠标指针；设置窗口自带色块的漂移速度放快了 5 倍，让它在 5 秒里看得出来 |
| 6 就地编辑与撤销 | 21–24 | 真实操作：点“物理”卡片原地展开编辑（软件里是**单击**），输入“化学”、回车保存，点“删除这场考试”，撤销条出现，点“撤销”恢复 | 卡片碎裂飞散、倒带复原（碎片是卡片的克隆，恢复时先遮住真实卡片约 0.35 秒等碎片归位）、扫描线、色差 |
| 7 由 Claude Code 编写 | 24–27 | 结尾出现的时钟是真实 `index.html` | 终端窗口是原创设计；滚动的代码是运行时从 `index.html`、`ExamRules.cs` 里截取的真实代码，但“打字—思考—构建成功—测试通过”的过程是示意动画 |
| 8 轻与安心 | 27–29 | 背景小窗是真实时钟 | 三个标签和图标 |
| 9 结尾 | 29–32 | — | 光环收回、软件图标（按 `tools/make_icon.py` 的同样几何重画）、文字 |

所有素材都是原创或代码绘制；字体为 Noto Sans SC、JetBrains Mono（SIL OFL 1.1）和软件自带的 Inter 数字子集。
