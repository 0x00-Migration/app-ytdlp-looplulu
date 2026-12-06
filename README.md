# 素材下载器 · Star Hunter

本应用将 [yt-dlp 2026.11.23](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.11.23) 迁移到 Dopame OS。应用界面通过同源接口调用随包的 yt-dlp 和 FFmpeg，在本机下载、提取音频并保留历史。

## 验收步骤

安装参赛应用后，直接打开「素材下载器」。应用自带一段带声音的 MP4。以下四步可以离线完成。

| 核心功能 | 操作 | 可见结果 |
| --- | --- | --- |
| 解析标题和格式 | 填入 `http://acde.local/sample-progress.mp4` 后点「解析链接」 | 显示「下载进度示例」和可选 MP4 格式 |
| 选格式下载和进度 | 选 MP4 后点「下载所选格式」 | 限速的内置样例会显示中间百分比，完成后 MP4 加入历史 |
| 提取音频 | 点「提取 MP3」 | 下载历史新增一条 MP3 |
| 从历史打开文件 | 关闭后重开窗口，在历史里按时间和编号找到刚下载的 MP4 和 MP3，逐条点「打开文件」和「播放」 | 两个播放器都能播放。需要取出文件时点「保存副本」 |

第一轮完成后，展开页面底部的「下载设置」，把「默认视频格式」改为「优先有声音的 MP4」。完全退出再打开，核对设置、原有文件和片段书签。第二轮可继续用同一地址。同名文件会显示下载时间和条目编号，最新一条排在前面。

外部链接由 yt-dlp 解析，须联网。是否支持特定网站取决于上游版本以及网站的访问条件。

若平台分开提供 MP4 画面和兼容音轨，格式列表会优先提供「含声音」选项。下载完成后，两条轨道合成一个 MP4，历史里只显示成品。仍可选择「仅画面」或「提取 MP3」。此流程可用 B 站的 [Sintel 样例](https://www.bilibili.com/video/BV1iW411j7bn/) 验证。

## 新功能 · 片段书签

给已经下载的素材标记有用的画面。书签保存在本地，重开应用后可直接跳回原视频的时间点。

1. 从历史打开内置示例的 MP4，把「播放位置」拖到约 2 秒。
2. 在「片段备注」里输入「转场参考」，点「标记当前位置」。
3. 关闭并重开应用，再从下载历史打开同一 MP4。点「0:02 · 转场参考」，播放位置回到约 2 秒。

该功能为本应用新增的离线素材整理工作流。上游 yt-dlp 提供章节处理与按时段下载，片段书签由本应用在已下载的视频上创建并保存。

## 新功能 · 跨视频搜索书签

下载两份示例视频，在第一份约 1 秒处记「开场」，另一份约 2 秒处记「转场」。重开应用后展开「跨视频搜索书签」，搜索「转场」。结果显示素材、时间点和备注，点结果会打开对应素材并将播放器定位在约 2 秒。

## 新功能 · 素材可用性检查

下载示例 MP4 和 MP3，展开「检查素材是否可用」，点「检查全部下载」。MP4 应显示「有画面和声音」，MP3 应显示「仅音频」。如果历史中有只下载到画面的文件，会标为「仅画面」。文件被移走时，检查仍会列出缺失的那条记录。这项检查读取文件和媒体轨道信息。

### 总管 AI 验收任务

> 打开「素材下载器」，在视频链接栏填入 http://acde.local/sample-progress.mp4 并解析，告诉我标题和可选格式。选择 MP4 下载，读取进度和完成提示。再提取一份 MP3。关闭并重新打开应用，从「下载历史」按格式和编号打开刚才下载的两份文件，各播放一次。

历史的每个「打开文件」按钮带有标题、格式、时间和编号。播放时「播放」按钮会变成「暂停」。

### 总管 AI 直接调用

使用 acdev 1.2.3 或更新版本构建。下列操作使用和界面相同的下载服务，输出文件也出现在「下载历史」。

| 操作 | 输入 | 结果 |
| --- | --- | --- |
| `inspect_video` | 视频链接 | 标题和格式 ID |
| `download_video` | 链接、标题、格式 ID | 下载进度及历史记录 ID |
| `extract_mp3` | 链接、标题 | 下载进度及 MP3 的历史记录 ID |

打开 `acdev dev` 后，可另开终端验证。内置示例支持离线测试。

```sh
acdev action ytdlp-looplulu inspect_video '{"url":"http://acde.local/sample.mp4"}'
acdev action ytdlp-looplulu download_video '{"url":"http://acde.local/sample.mp4","format":"mp4","title":"内置示例视频"}'
acdev action ytdlp-looplulu extract_mp3 '{"url":"http://acde.local/sample.mp4","title":"内置示例视频"}'
```

## 开发与打包

安装 [acdev](https://docs.dopame.ai/zh/start/install/) 后，在项目目录执行：

```sh
bun install --frozen-lockfile
acdev dev
```

检查和构建使用 `acdev check --platform linux` 与 `acdev build`。请在 Linux x86_64 上构建参赛包。构建时需要联网下载经过校验的 yt-dlp、FFmpeg、FFprobe 和许可声明。安装后可离线验收内置样例，现场无需另装 Python 或 FFmpeg。前端经同源 API 与后端通信，后端通过本机子进程调用随包程序。下载文件、历史和书签写入 Dopame 提供的应用数据目录。

验收拿到重新打包生成的应用后，直接在 Dopame 安装并打开「素材下载器」，无需在终端另跑依赖安装。在浏览器外部站点的可用范围随 yt-dlp 和网站状态变化。优先用上述离线链接复验。

## 上游与许可证

- yt-dlp 上游源码采用 [Unlicense](https://github.com/yt-dlp/yt-dlp/blob/2026.11.23/LICENSE)，其独立发行件也包含其他组件的许可证。本应用随包保留上游许可和第三方声明。
- FFmpeg 与 FFprobe 使用 [ffmpeg-static b6.1.1](https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1) 提供的 FFmpeg 6.1.1 构建。包内保留各平台上游许可证和构建说明。源码见 [FFmpeg 6.1.1](https://ffmpeg.org/releases/ffmpeg-6.1.1.tar.xz)，构建来源见发行说明和随包的 `ffmpeg.README`。
- 内置样例由 FFmpeg 的测试图案与正弦波生成。开发使用 Codex 辅助。
