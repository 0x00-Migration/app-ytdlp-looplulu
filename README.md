# 素材下载器 · Star Hunter

本应用将 [yt-dlp 2026.11.23](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.11.23) 迁移到 Dopame OS。应用界面通过同源接口调用随包的 yt-dlp 和 FFmpeg，在本机下载、提取音频并保留历史。

## 验收步骤

打开窗口，点「填入示例链接」。应用自带一段带声音的 MP4，以下四步可离线使用这个示例完成。

| 核心功能 | 操作 | 可见结果 |
| --- | --- | --- |
| 解析标题和格式 | 点「解析链接」 | 显示「内置示例视频」和可选 MP4 格式 |
| 选格式下载和进度 | 点「下载所选格式」 | 出现进度条，完成后 MP4 加入历史。内置示例很短，进度可能迅速到达 100%。使用较大的、自己有权使用的视频链接可观察中间百分比 |
| 提取音频 | 点「提取 MP3」 | 下载历史新增一条 MP3 |
| 从历史打开文件 | 关闭后重开窗口，在历史里点「打开文件」 | MP4 显示视频播放器，MP3 显示音频播放器。需要取出文件时点「保存副本」 |

外部链接由 yt-dlp 解析，须联网。是否支持特定网站取决于上游版本以及网站的访问条件。

若平台分开提供 MP4 画面和兼容音轨，格式列表会优先提供「含声音」选项。下载完成后，两条轨道合成一个 MP4，历史里只显示成品。仍可选择「仅画面」或「提取 MP3」。此流程可用 B 站的 [Sintel 样例](https://www.bilibili.com/video/BV1iW411j7bn/) 验证。

### 总管 AI 验收任务

> 打开「素材下载器」。用内置示例解析链接，告诉我视频标题和可选格式。选择 MP4 下载，读取进度和完成提示。再提取一份 MP3。关闭并重新打开应用，从「下载历史」分别打开并播放 MP4 和 MP3。

界面会显示下载结果和文件类型。历史中的两个按钮分别叫「打开文件 内置示例视频 · MP4」和「打开文件 内置示例视频 · MP3」；播放开始后，「播放」会变成「暂停」。若列表在首屏下方，向下滚动到「下载历史」。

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

检查和构建使用 `acdev check --platform linux` 与 `acdev build`。安装依赖时会下载、校验并放入当前平台的可执行文件。请在 Linux x86_64 上构建参赛包。下载文件和历史写入 Dopame 提供的应用数据目录。

## 上游与许可证

- yt-dlp 上游源码采用 [Unlicense](https://github.com/yt-dlp/yt-dlp/blob/2026.11.23/LICENSE)，其独立发行件也包含其他组件的许可证。本应用随包保留上游许可和第三方声明。
- FFmpeg 与 FFprobe 使用 [ffmpeg-static b6.1.1](https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1) 提供的 FFmpeg 6.1.1 构建。包内保留各平台上游许可证和构建说明。源码见 [FFmpeg 6.1.1](https://ffmpeg.org/releases/ffmpeg-6.1.1.tar.xz)，构建来源见发行说明和随包的 `ffmpeg.README`。
- 内置样例由 FFmpeg 的测试图案与正弦波生成。开发使用 Codex 辅助。
