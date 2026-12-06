# 本地运行指南

优先使用项目已批准的模板。下列工具是可独立使用的通用起点。用可信的本地工程，网页源码会执行 JavaScript。私人素材、版本快照和输出放仓库外。

## 环境

选稿不需要渲染依赖。内置工具使用 Node.js 22+、FFmpeg 和 ffprobe（含 libx264、libvpx-vp9、libopus、AAC），导出还需 Playwright 和 Chromium。先检查现有工具。缺 Playwright 时在技能目录执行以下命令。

```sh
npm install --no-save --package-lock=false playwright@1.62.1
npx playwright install chromium
```

可用 FFMPEG、FFPROBE、XS_CHROME 指定可执行文件。审片与导出用同机同字体的 Chrome 或 Chromium，确认宋体和黑体均能显示中文。保留项目 studio.html 和字体版本，跨机不会自动复制字体。

## 从剪辑表到网页

在新的私人目录工作。命令中的 /path/to/xs 换成实际技能路径，带空格时加引号。

1. 按试听结果写 cuts.json。file 相对当前目录或为绝对路径，start/end 为源秒数，左闭右开，数组顺序就是播放顺序。每段需要第一路视频和第一路音频。复杂混音、去噪、画中画可先生成同步底片，再保留分轨和原始剪辑表。大量切点分批处理。

```json
[{"file":"raw.mp4","start":2,"end":3},{"file":"raw.mp4","start":0,"end":1}]
```

2. 执行 `node /path/to/xs/scripts/xs.cjs prepare`。生成高质量有声 base.webm、timeline.json 与 studio.html。按 30 fps 就近取整，等比缩放补黑，不自动裁切。优先使用方形像素 SDR 竖片。HDR、特殊旋转、多声道先单独校正。这个中间文件经过有损编码，要求无损母版时改用原工程渲染。
3. 将 assets/project.json 复制为当前目录的 project.json，替换所有示例字段。用 timeline 的 at + 源秒数 − start 换算成片时间，跨切点重断句。captions 和 cards 分别按成片秒数排序，同轨不能重叠。text 用 \n 断行。word 是该句唯一重点词，beat 是读到它时的成片秒数，不需要高亮就省略这两个字段。无卡写 []。fadeAt 为 null 时名片常驻，填秒数后用 0.55 秒淡出。shade 是 0 到 1 的蒙版强度。
4. 执行 `node /path/to/xs/scripts/xs.cjs serve`。打开输出的本机地址，保留进程。直接双击 HTML 不能保存或加载素材。关掉进程后重跑会得到新地址。字幕、卡片和版式分别改 JSON 或工程内 HTML，修改模板后重启。修改剪点需在新目录重做底片。
5. 点击“保存当前版”，确认显示 12 位版本号。刷新回读前先检查未保存输入。旧页面报冲突时先抄下改动，再刷新比较。服务只监听本机，不把链接转发给他人。只做预览到此结束。

## 确认出片

确认用户要求导出，核对 `node /path/to/xs/scripts/xs.cjs status` 与页面显示的值。用已确认版本号执行下列命令。不要自动代入新版本绕过冲突。

```sh
node /path/to/xs/scripts/xs.cjs render --approved 网页显示的12位版本号 "片名"
```

同名目录拒绝覆盖。导出复用网页画布、时间轴和有声底片。自动校验 1080×1920、30 fps、帧数、H.264、AAC、音频时长和全片解码。输出旁保存参数、时间轴、流信息和模板。保留整个工作目录和原素材才能重新编辑。版本号涵盖已保存参数、时间轴、模板和底片文件属性，不包含未保存输入、字体或原片内容。导出期间不要编辑。技术检查不替代听审或抖音真机预览。

## 两秒自测

在空目录生成测试图和提示音，用上面的剪辑表与原样示例配置走一遍。示例文字仅用来测试显示。

```sh
ffmpeg -f lavfi -i testsrc2=size=360x640:rate=30 -f lavfi -i sine=frequency=440 -t 3 -c:v libx264 -c:a aac raw.mp4
```

开两个标签页，在第一个修改标题并保存。第二个保存应报冲突。第一个刷新后应保留修改。拖动到 1.6 秒检查“收钱”高亮。旧号导出应失败，新号导出应得到 60 帧和提示音。重复导出同名应失败。
