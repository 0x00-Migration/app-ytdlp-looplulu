import { createReadStream } from 'node:fs'
import { Readable } from 'node:stream'
import { extname } from 'node:path'
import { auditLibrary, findItem, findJob, formatSelectionPattern, idPattern, inspect, listBookmarks, listItems, parseUrl, preferredFormat, saveBookmark, savePreferredFormat, searchBookmarks, startDownload } from './media.js'

const types = {
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac',
  '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.flac': 'audio/flac',
}
const failure = (status, error) => Response.json({ error }, { status })

async function openFile(id, request, save) {
  const found = await findItem(id)
  if (!found) return failure(404, '文件不存在。')
  const { item, path, size } = found
  const extension = extname(item.name).toLowerCase()
  const headers = new Headers({
    'Content-Type': types[extension] ?? 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
  })
  if (save) {
    const label = item.title.replace(/[\\/]/g, '_') + extension
    const encoded = encodeURIComponent(label.toWellFormed()).replace(/'/g, '%27')
    headers.set('Content-Disposition', 'attachment; filename="' + item.name + '"; filename*=UTF-8\'\'' + encoded)
  }

  const length = size
  let start = 0
  let end = length - 1
  const range = request.headers.get('range')
  if (range) {
    const parts = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (parts && (parts[1] || parts[2])) {
      start = parts[1] ? Number(parts[1]) : Math.max(0, length - Number(parts[2]))
      end = parts[1] && parts[2] ? Math.min(end, Number(parts[2])) : end
    }
    if (!parts || (!parts[1] && !parts[2]) || start > end || start >= length) {
      return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + length } })
    }
    headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + length)
  }
  headers.set('Content-Length', String(end - start + 1))
  const body = request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(path, { start, end }))
  return new Response(body, { status: range ? 206 : 200, headers })
}

export default {
  async fetch(request) {
    const address = new URL(request.url)
    const path = address.pathname
    try {
      if (request.method === 'POST' && ['/api/inspect', '/api/download'].includes(path)) {
        if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
          return failure(415, '此操作需要 JSON 请求。')
        }
        let input
        let url
        try {
          input = await request.json()
          url = parseUrl(input.url)
        } catch {
          return failure(400, '请输入有效的 HTTP 或 HTTPS 视频链接。')
        }

        if (path === '/api/inspect') {
          try {
            const data = await inspect(url)
            return data.title && data.formats.length
              ? Response.json(data) : failure(422, '没有找到可用格式，请试一个单条视频链接。')
          } catch (error) {
            if (['ENOENT', 'EACCES'].includes(error.code)) return failure(503, '下载组件未就绪。')
            return failure(422, '未能解析该视频，请检查链接和网络后重试。')
          }
        }

        const audio = input.audio === true
        const format = input.format
        if (!audio && (typeof format !== 'string' || !formatSelectionPattern.test(format))) {
          return failure(400, '请选择有效的视频格式。')
        }
        const title = typeof input.title === 'string' ? input.title.trim().slice(0, 160) : ''
        const job = startDownload({ url, title: title || '下载文件', format, audio })
        return job ? Response.json({ id: job.id }, { status: 202 }) : failure(409, '已有下载正在进行。')
      }
      if (request.method === 'GET' && path === '/api/history') {
        return Response.json({ items: await listItems() })
      }
      if (request.method === 'GET' && path === '/api/bookmark-search') {
        const query = address.searchParams.get('q')?.trim()
        if (!query || query.length > 120) return failure(400, '请输入 120 字以内的书签关键词。')
        return Response.json({ items: await searchBookmarks(query) })
      }
      if (request.method === 'GET' && path === '/api/library-audit') {
        return Response.json({ items: await auditLibrary() })
      }
      if (path === '/api/preferences') {
        if (request.method === 'GET') return Response.json({ format: await preferredFormat() })
        if (request.method === 'POST') {
          if (request.headers.get('content-type') !== 'application/json') return failure(415, '此操作需要 JSON 请求。')
          const input = await request.json().catch(() => null)
          if (!['auto', 'mp4'].includes(input?.format)) return failure(400, '请选择有效的默认格式。')
          await savePreferredFormat(input.format)
          return Response.json({ format: input.format })
        }
      }
      const [, api, resource, id, extra] = path.split('/')
      if (api === 'api' && !extra && idPattern.test(id ?? '')) {
        if (resource === 'bookmarks' && ['GET', 'POST'].includes(request.method)) {
          const found = await findItem(id)
          if (!found || !types[extname(found.item.name).toLowerCase()]?.startsWith('video/')) {
            return failure(404, '没有找到可添加书签的视频。')
          }
          if (request.method === 'GET') return Response.json({ items: await listBookmarks(id) })
          if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
            return failure(415, '此操作需要 JSON 请求。')
          }
          const input = await request.json().catch(() => null)
          const note = typeof input?.note === 'string' ? input.note.trim() : ''
          const seconds = input?.seconds
          if (!Number.isFinite(seconds) || seconds < 0 || !note || note.length > 120) {
            return failure(400, '请输入有效的播放位置和 120 字以内的备注。')
          }
          await saveBookmark(id, { seconds, note })
          return Response.json({ ok: true }, { status: 201 })
        }
        if (resource === 'job' && request.method === 'GET') {
          const job = findJob(id)
          return job ? Response.json(job) : failure(404, '下载任务已结束或应用已重启，请刷新历史记录。')
        }
        if (resource === 'file' && ['GET', 'HEAD'].includes(request.method)) {
          return await openFile(id, request, address.searchParams.has('save'))
        }
      }
      return failure(404, '页面不存在。')
    } catch {
      return failure(500, '无法访问应用数据，请重试。')
    }
  },
}
