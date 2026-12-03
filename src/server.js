import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
// acdev 0.1.3 copies the public directory into the built app's web directory.
const builtExecutable = new URL('../web/vendor/yt-dlp', import.meta.url)
const executable = fileURLToPath(existsSync(builtExecutable)
  ? builtExecutable
  : new URL('../public/vendor/yt-dlp', import.meta.url))

export default {
  async fetch(request) {
    if (new URL(request.url).pathname !== '/api/inspect') {
      return new Response('Not found', { status: 404 })
    }
    if (request.method !== 'POST') {
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } })
    }

    let url
    try {
      const input = (await request.json()).url
      if (typeof input !== 'string' || input.length > 4096) throw new Error()
      url = new URL(input)
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error()
    } catch {
      return Response.json({ error: '请输入有效的 HTTP 或 HTTPS 视频链接。' }, { status: 400 })
    }

    try {
      const { stdout } = await run(executable, [
        '--ignore-config', '--no-playlist', '--no-cache-dir', '--socket-timeout', '15',
        '--dump-single-json', '--', url.href,
      ], { timeout: 45_000, maxBuffer: 8 * 1024 * 1024 })
      const video = JSON.parse(stdout)
      const formats = (video.formats ?? [])
        .filter((format) => format.format_id && format.ext && format.protocol !== 'mhtml' && !format.has_drm)
        .map((format) => ({
          id: format.format_id,
          label: [format.ext.toUpperCase(), format.height ? format.height + 'p' : format.resolution,
            format.format_note, format.format_id].filter(Boolean).join(' · '),
        }))
      if (!video.title || !formats.length) {
        return Response.json({ error: '没有找到可用格式，请试一个单条视频链接。' }, { status: 422 })
      }
      return Response.json({ title: video.title, formats })
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'EACCES') {
        return Response.json({ error: '应用的下载组件未就绪。' }, { status: 503 })
      }
      return Response.json({ error: '未能解析该视频，请检查链接和网络后重试。' }, { status: 422 })
    }
  },
}
