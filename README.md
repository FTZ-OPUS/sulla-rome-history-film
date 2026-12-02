# 《苏拉：埋葬共和国的拯救者》—— 3D 历史战线纪录片完整源码 · 素材 · 成品包

> **100% 纯代码逐帧渲染 + FFmpeg 合成的历史战线 3D 纪录片工程（`7 分 40.5 秒` · `1920×1080` · `30 fps` · `13,815` 帧）**  
> 本仓库已做好**去硬编码、去隐私脱敏与全素材离线打包**：克隆或下载本仓库后，无需购买版权配乐、无需额外下载地形瓦片、甚至**完全断网**即可直接在本地一键复刻出与原片一模一样的 `1080p` 母片，或直接改词二创！

> [!NOTE]
> - 仓库内直接包含 `93 MB` 高清分享版成片：[`01_成品视频/苏拉_埋葬共和国的拯救者_分享版.mp4`](01_成品视频/%E8%8B%8F%E6%8B%89_%E5%9F%8B%E8%91%AC%E5%85%B1%E5%92%8C%E5%9B%BD%E7%9A%84%E6%8B%AF%E6%95%91%E8%80%85_%E5%88%86%E4%BA%AB%E7%89%88.mp4)
> - 原版 `778 MB` 无损感高码率 `1080p` 母片因超出 GitHub 单文件 `100 MiB` 上限未推送到远程，本地运行 `bash 03_完整可复刻工程/run_all.sh` 即可 100% 原样生成（`out/sulla_full.mp4`）。

---

## 成片实拍预览

| 第一幕：毛里塔尼亚王帐对决 | 第三幕：同盟者战争（半岛撕裂） |
| :---: | :---: |
| ![毛里塔尼亚王帐对决](01_成品视频/关键帧预览/01_毛里塔尼亚王帐对决.jpg) | ![同盟者战争半岛撕裂](01_成品视频/关键帧预览/02_同盟者战争半岛撕裂.jpg) |

| 第四幕：迦太基废墟哀歌 | 第五幕：柯林门子夜绝地翻盘 |
| :---: | :---: |
| ![迦太基废墟哀歌](01_成品视频/关键帧预览/03_迦太基废墟哀歌.jpg) | ![柯林门子夜翻盘](01_成品视频/关键帧预览/04_柯林门子夜翻盘.jpg) |

### 全片 48 格抽帧联系表（`00:00 – 07:40.5`）
![全片48格抽帧联系表](01_成品视频/全片48格抽帧联系表.jpg)

---

## 一、 仓库目录结构总览

```text
sulla-rome-history-film/
├── README.md                                  # 本说明书
├── 01_成品视频/                               # 最终成品视频（分享版 93MB）与抽帧预览图
│   ├── 苏拉_埋葬共和国的拯救者_分享版.mp4    # 93MB · <100MB 分享版（两遍编码 + 降噪）
│   ├── 全片48格抽帧联系表.jpg                 # 全片 48 帧节奏与构图一览
│   └── 关键帧预览/                            # 王帐对决 / 南北战争 / 迦太基废墟 / 柯林门翻盘
├── 02_文档与剧本考据/                         # 史料考据、分镜时间轴与 QA 验收单
│   ├── 史料考据与地理简报_research.md         # 时间线、人物外貌考据卡、12 块领地定义
│   ├── 七幕分镜与EDL切点表_script.md          # 13 段 EDL 剪辑表与对应渲染器
│   ├── 配音时间轴_layout.json                 # 45 句旁白精确毫秒起止时间
│   ├── 全片验收报告_walkthrough.md            # 量化 QA 验收指标实测记录
│   └── 渲染进度记录_PROGRESS.md               # 原片渲染调度日志
└── 03_完整可复刻工程/                         # 独立自洽的可运行工程（全相对路径）
    ├── run_all.sh                             # 一键环境检查 + 全片渲染 + 编码出片
    ├── check_env.py                           # 一键自检依赖、浏览器、FFmpeg、字体与离线素材
    ├── requirements.txt                       # Python 依赖清单
    ├── package.json / node_modules/           # Three.js + puppeteer-core（已内置，免翻墙免装）
    ├── lines.py                               # 45 句旁白剧本（含锚点秒与情绪）
    ├── tts_minimax.py                         # 语音合成与排程（内置离线复用 / MiniMax / edge-tts 兜底）
    ├── prep_map.py                            # 3D 地形、阴影、12 势力遮罩与罗马城近景烘焙脚本
    ├── gen_art.py                             # 生图提示词清单 + rembg 自动抠图 + 地图圆章裁剪
    ├── mix_audio.py                           # 配乐延展 + 音效合成 + 闪避混音 + ≤17 字字幕生成
    ├── stream_subs.py                         # Pillow 跨平台字幕压制器（不依赖 ffmpeg libass）
    ├── render.mjs                             # 跨平台无头 Chrome 确定性逐帧截图器（支持断点续跑）
    ├── orchestrate.py                         # 多进程并发调度器（自动跳过已有帧）
    ├── assemble.sh                            # 帧序列校验 + FFmpeg 原片/分享版编码 + 联系表生成
    ├── film.html / film.js                    # 核心引擎 1：环地中海 3D 浅浮雕战线、动态统帅圆章、防重叠标注
    ├── colline.html / colline.js              # 核心引擎 2：罗马柯林门夜战 3D 微缩专场（带心跳搏动）
    ├── panels.html / panels.js                # 核心引擎 3：2.5D 景深戏剧对决与电影插页引擎
    ├── assets/                                # 已烘焙好的 3D 地形贴图、12 遮罩、罗马城近景、纯音乐 bgm_orig.mp3
    ├── data/                                  # 全部离线地理源文件（210 张 Terrarium DEM 瓦片 + 3 份 1:10m Natural Earth 矢量）
    ├── img/                                   # 8 套人物原画 + _cut2.png 透明抠图 + _pin.jpg 头像 + 7 张 16:9 背景 + prompts.json
    └── tts/                                   # 45 句已合成好的配音原始 MP3 与去静音 48kHz WAV
```

---

## 二、 拿到仓库后如何一键复刻？

### 1. 基础环境要求（macOS / Linux / Windows 均可）
- **Python 3.10+**
- **Node.js 18+**（`node_modules/` 已随仓库附上，无需额外 `npm install`）
- **Google Chrome / Chromium / Edge 任一浏览器**（用于 WebGL 逐帧离屏渲染）
- **FFmpeg + FFprobe**（macOS：`brew install ffmpeg`；Ubuntu：`sudo apt install ffmpeg`；**不依赖** FFmpeg `libass`，字幕由 `stream_subs.py` 跨平台直接叠加）

### 2. 第一步：运行环境与素材自检
```bash
cd 03_完整可复刻工程
python3 check_env.py
```
如果全部显示 `[OK  ]`，说明你的机器和全套离线素材已经 100% 就绪！

### 3. 第二步：直接一键跑通全片复刻（无需任何 API Key）
```bash
cd 03_完整可复刻工程
bash run_all.sh
```
`run_all.sh` 会自动：
1. 创建 `.venv` 并安装 `requirements.txt`；
2. 复用仓库里已经带齐的 `assets/`、`img/`、`tts/`、`mix.wav`、`subs.ass`；
3. 启动多路无头 Chrome 并发渲染全部 `13,815` 帧（**支持断点续跑**：中途 Ctrl+C 停掉后再次运行 `bash run_all.sh` 会自动跳过已渲染帧）；
4. 自动执行 `assemble.sh` 校验 0 缺帧并压出 `out/sulla_full.mp4`（`778 MB` 原片）、`out/sulla_share.mp4`（`93 MB` 分享版）和 `out/contact_sheet.jpg`。

> **提示**：在 M 系列 Mac 上（走 Metal WebGL），4 路并发平均总速度约 `35~40 fps`，渲染全部 13,815 帧约需 **6 分钟**；如果是无独显 Linux 服务器，请加上环境变量 `SWIFTSHADER=1 WORKERS=3 bash run_all.sh`。

---

## 三、 高级二创与改版指南

1. **只改几句台词 / 换配音**：
   - 修改 `lines.py`，删除 `tts/` 下你改动那几句的 `.mp3/.wav`，然后运行：
     - 用官方 MiniMax 语音：`export MINIMAX_API_KEY=... MINIMAX_GROUP_ID=...`
     - 或直接免 Key 使用内置免费男声：`python3 tts_minimax.py && python3 mix_audio.py`
   - 再运行 `bash assemble.sh`（如果帧范围没变，几十秒即可重新出片）。
2. **离线重烘焙 3D 地形贴图 / 调整领地多边形颜色**：
   - `data/` 目录里已经带齐了所有 `z=7`、`z=9` 地形瓦片和 Natural Earth `1:10m` 矢量文件，断网直接执行 `python3 prep_map.py` 即可重新烘焙 `assets/color.jpg`、`height.png` 与 `reg0..3.png`。
3. **只重渲局部某一段画面**：
   - 例如只想微调柯林门夜战（第 `10050 ~ 11112` 帧），只需修改 `colline.js`，然后单跑这一段：
     ```bash
     FORCE=1 ROOT=$PWD PAGE=colline.html node render.mjs 10050 11112 frames_colline 1
     bash assemble.sh
     ```
4. **替换全部人物立绘或换主角做下一集**：
   - 所有人物与场景的完整 AI 提示词已保存在 `img/prompts.json` 与 `gen_art.py`；
   - 删掉需要重画的 `img/*.jpg`，设置 `IMAGE_API_BASE`、`IMAGE_API_KEY`、`IMAGE_MODEL` 后运行 `FORCE_CUTOUT=1 python3 gen_art.py`，脚本会自动生图、用 `rembg (isnet-general-use)` 抠图并裁出 `256×256` 地图统帅圆章头像。
