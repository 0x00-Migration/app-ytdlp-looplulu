import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const assets = ['../web/', '../../web/', '../public/']
  .map((path) => new URL(path, import.meta.url))
  .find((path) => existsSync(new URL('vendor/yt-dlp', path)))
  ?? new URL('../public/', import.meta.url)
const executable = fileURLToPath(new URL('vendor/yt-dlp', assets))
const ffprobe = fileURLToPath(new URL('vendor/ffprobe', assets))
const ffmpegDir = dirname(executable)
const library = join(process.env.ACDE_APP_DATA || join(homedir(), '.local', 'share', 'ytdlp-looplulu'), 'downloads')
const common = ['--ignore-config', '--no-playlist', '--playlist-items', '1', '--no-cache-dir', '--socket-timeout', '15']
const sample = 'http://acde.local/sample.mp4'
const progressSample = 'http://acde.local/sample-progress.mp4'
const filePattern = /^media\.([a-z0-9]{1,12})$/i
export const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
export const formatSelectionPattern = /^[\w.-]{1,128}(?:\+[\w.-]{1,128})?$/

let latestJob

function sourceArgs(url) {
  if (url === sample || url === progressSample) {
    return ['--enable-file-urls', '--', new URL('sample.mp4', assets).href]
  }
  return ['--', url]
}

export function parseUrl(input) {
  if (typeof input !== 'string' || input.length > 4096) throw new Error('请输入有效的视频链接。')
  const url = new URL(input)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('请输入有效的视频链接。')
  }
  return url.href
}

export async function inspect(url) {
  const { stdout } = await run(executable, [
    ...common, '--dump-single-json', ...sourceArgs(url),
  ], { timeout: 45_000, maxBuffer: 8 * 1024 * 1024 })
  const video = JSON.parse(stdout)
  const available = (video.formats ?? [])
    .filter((format) => format.format_id && format.ext && format.protocol !== 'mhtml' && !format.has_drm)
  const audio = available.findLast((format) => format.vcodec === 'none' && format.ext === 'm4a')
    ?? available.findLast((format) => format.vcodec === 'none' && format.ext === 'mp4')
  const withSound = audio ? available
    .filter((format) => format.ext === 'mp4' && format.vcodec && format.vcodec !== 'none' && format.acodec === 'none')
    .map((format) => {
      const id = format.format_id + '+' + audio.format_id
      const resolution = format.height ? format.height + 'p' : format.resolution
      return { id, label: ['MP4', resolution, '含声音', id].filter(Boolean).join(' · ') }
    })
    .filter((format) => formatSelectionPattern.test(format.id)) : []
  const formats = available
    .map((format) => ({
      id: format.format_id,
      label: [
        format.ext.toUpperCase(),
        format.height ? format.height + 'p' : format.resolution,
        format.vcodec === 'none' ? '仅音频' : format.acodec === 'none' ? '仅画面' : null,
        format.format_note,
        format.format_id,
      ].filter(Boolean).join(' · '),
    }))
  const title = url === sample ? '内置示例视频' : url === progressSample ? '下载进度示例' : video.title
  return { title, formats: [...withSound, ...formats] }
}

function downloadProcess(args, onLine) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { stdio: ['ignore', 'pipe', 'ignore'] })
    const lines = createInterface({ input: child.stdout })
    lines.on('line', onLine)
    child.once('error', reject)
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error('yt-dlp exited with code ' + code)))
  })
}

async function finishDownload(job, { url, title, format, audio }) {
  const folder = join(library, job.id)
  const tracks = audio ? [] : format.split('+')
  const mode = audio
    ? ['-f', 'bestaudio/best', '--extract-audio', '--audio-format', 'mp3']
    : ['-f', format]
  if (tracks.length === 2) mode.push('--merge-output-format', 'mp4')
  let name = ''
  try {
    await mkdir(folder, { recursive: true })
    await downloadProcess([
      ...common, '--ffmpeg-location', ffmpegDir, '--no-simulate', '--newline', '--progress',
      ...(url === progressSample ? ['--limit-rate', '64K'] : []),
      '--progress-delta', '0.2',
      '--progress-template', 'download:PROGRESS|%(info.format_id)s|%(progress.downloaded_bytes)s|%(progress.total_bytes,progress.total_bytes_estimate)s',
      '--print', 'after_move:RESULT|%(filepath)s',
      '-o', join(folder, 'media.%(ext)s'), ...mode, ...sourceArgs(url),
    ], (line) => {
      if (line.startsWith('PROGRESS|')) {
        const [, formatId, receivedText, totalText] = line.split('|')
        const received = Number(receivedText)
        const total = Number(totalText)
        if (Number.isFinite(received)) job.received = Math.max(job.received, received)
        const track = tracks.length === 2 ? tracks.indexOf(formatId) : 0
        if (track >= 0 && total > 0 && Number.isFinite(received)) {
          const fraction = (track + Math.min(1, received / total)) / Math.max(1, tracks.length)
          job.percent = Math.max(job.percent ?? 0, Math.min(99, Math.floor(fraction * 100)))
        }
      } else if (line.startsWith('RESULT|')) {
        name = basename(line.slice(7).trim())
      }
    })
    if (!filePattern.test(name) || (audio && name !== 'media.mp3') || (tracks.length === 2 && name !== 'media.mp4')) {
      throw new Error('Missing output')
    }
    const output = await stat(join(folder, name))
    if (!output.isFile() || output.size === 0) throw new Error('Empty output')
    const item = { id: job.id, title, name, bytes: output.size, createdAt: new Date().toISOString() }
    await writeFile(join(folder, 'info.tmp'), JSON.stringify(item), { flag: 'wx' })
    await rename(join(folder, 'info.tmp'), join(folder, 'info.json'))
    Object.assign(job, { state: 'done', percent: 100 })
  } catch (error) {
    await rm(folder, { recursive: true, force: true }).catch(() => {})
    job.state = 'error'
    job.error = error.code === 'ENOENT' ? '下载组件未就绪。' : '下载失败，请检查链接、格式和可用空间后重试。'
  }
}

export function startDownload(input) {
  if (latestJob?.state === 'running') return null
  latestJob = { id: randomUUID(), state: 'running', percent: null, received: 0 }
  const job = latestJob
  void finishDownload(job, input)
  return job
}

export function findJob(id) {
  return latestJob?.id === id ? latestJob : null
}

async function readRecord(id) {
  if (!idPattern.test(id)) return null
  const root = join(library, id)
  try {
    const item = JSON.parse(await readFile(join(root, 'info.json'), 'utf8'))
    if (item.id !== id || !filePattern.test(item.name)) return null
    return { item, path: join(root, item.name) }
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return null
    throw error
  }
}

export async function findItem(id) {
  const record = await readRecord(id)
  if (!record) return null
  const file = await stat(record.path).catch((error) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  return file?.isFile() && file.size > 0 ? { ...record, size: file.size } : null
}

async function listRecords(read) {
  let folders
  try {
    folders = await readdir(library)
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
  const saved = await Promise.all(folders.map(read))
  return saved.filter(Boolean).sort((a, b) =>
    b.item.createdAt.localeCompare(a.item.createdAt) || a.item.id.localeCompare(b.item.id))
}

export async function listItems() {
  return (await listRecords(findItem)).map(({ item }) => item)
}

async function auditRecord({ item, path }) {
  try {
    const file = await stat(path)
    if (!file.isFile() || file.size === 0) return { item, state: 'unreadable' }
    const { stdout } = await run(ffprobe, [
      '-v', 'error', '-protocol_whitelist', 'file',
      '-format_whitelist', 'mov,matroska,webm,mp3,ogg,wav,aac,flac,mpegts,avi,flv,asf',
      '-show_entries', 'stream=codec_type:stream_disposition=attached_pic', '-of', 'json', path,
    ], { timeout: 5000, maxBuffer: 1024 * 1024 })
    const { streams = [] } = JSON.parse(stdout)
    const video = streams.some((stream) => stream.codec_type === 'video' && !stream.disposition?.attached_pic)
    const audio = streams.some((stream) => stream.codec_type === 'audio')
    return { item, state: video || audio ? 'readable' : 'unreadable', video, audio }
  } catch (error) {
    if (error.code === 'ENOENT' && error.path !== ffprobe) return { item, state: 'missing' }
    if (['ENOENT', 'EACCES'].includes(error.code) && error.path === ffprobe) throw new Error('媒体检查组件未就绪。')
    return { item, state: 'unreadable' }
  }
}

export async function auditLibrary() {
  const records = await listRecords(readRecord)
  const result = []
  for (let index = 0; index < records.length; index += 4) {
    result.push(...await Promise.all(records.slice(index, index + 4).map(auditRecord)))
  }
  return result
}

export async function listBookmarks(id) {
  const folder = join(library, id, 'bookmarks')
  const files = await readdir(folder).catch((error) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  const bookmarks = await Promise.all(files.filter((name) => name.endsWith('.json'))
    .map(async (name) => JSON.parse(await readFile(join(folder, name), 'utf8'))))
  return bookmarks.sort((a, b) => a.seconds - b.seconds)
}

export async function saveBookmark(id, bookmark) {
  const folder = join(library, id, 'bookmarks')
  const name = randomUUID()
  const temp = join(folder, name + '.tmp')
  await mkdir(folder, { recursive: true })
  try {
    await writeFile(temp, JSON.stringify(bookmark), { flag: 'wx' })
    await rename(temp, join(folder, name + '.json'))
  } finally {
    await rm(temp, { force: true }).catch(() => {})
  }
}

export async function searchBookmarks(query) {
  const term = query.normalize('NFKC').toLowerCase()
  const matches = []
  for (const item of await listItems()) {
    for (const bookmark of await listBookmarks(item.id)) {
      if (bookmark.note.normalize('NFKC').toLowerCase().includes(term)) {
        matches.push({ item, ...bookmark })
      }
    }
  }
  return matches
}

export async function preferredFormat() {
  try {
    return await readFile(join(dirname(library), 'preferred-format'), 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return 'auto'
    throw error
  }
}

export async function savePreferredFormat(format) {
  const dataDir = dirname(library)
  const temp = join(dataDir, 'preferred-format-' + randomUUID())
  await mkdir(dataDir, { recursive: true })
  try {
    await writeFile(temp, format, { flag: 'wx' })
    await rename(temp, join(dataDir, 'preferred-format'))
  } finally {
    await rm(temp, { force: true }).catch(() => {})
  }
}
