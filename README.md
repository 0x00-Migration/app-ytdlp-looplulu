# 素材下载器 · Star Hunter

本应用把 [yt-dlp 2026.11.23](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.11.23) 接入 Dopame OS 的图形界面。初版支持解析单条视频的标题与格式。下载进度、MP3 提取与下载历史待完成。

## 开发

安装 [acdev](https://docs.dopame.ai/zh/start/install/) 后，在项目目录执行：

```sh
bun install --frozen-lockfile
acdev dev
```

打开窗口，点「填入示例链接」，再点「解析链接」。应用应显示视频标题与 MP4 格式。也可以粘贴自己有权使用的视频链接。

依赖安装时会下载并校验当前平台对应的固定版本 yt-dlp，再将它和上游许可证一起放入应用包。上游源代码见 [yt-dlp](https://github.com/yt-dlp/yt-dlp/tree/2026.11.23)。开发使用 Codex 辅助。
