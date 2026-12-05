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
const ffmpegDir = dirname(executable)
const library = join(process.env.ACDE_APP_DATA || join(homedir(), '.local', 'share', 'ytdlp-looplulu'), 'downloads')
const common = ['--ignore-config', '--no-playlist', '--playlist-items', '1', '--no-cache-dir', '--socket-timeout', '15']
const sample = 'http://acde.local/sample.mp4'
const filePattern = /^media\.([a-z0-9]{1,12})$/i
export const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/

let latestJob

function sourceArgs(url) {
  if (url === sample) {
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
  const formats = (video.formats ?? [])
    .filter((format) => format.format_id && format.ext && format.protocol !== 'mhtml' && !format.has_drm)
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
  return { title: url === sample ? '内置示例视频' : video.title, formats }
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
  const mode = audio
    ? ['-f', 'bestaudio/best', '--extract-audio', '--audio-format', 'mp3']
    : ['-f', format]
  let name = ''
  try {
    await mkdir(folder, { recursive: true })
    await downloadProcess([
      ...common, '--ffmpeg-location', ffmpegDir, '--no-simulate', '--newline', '--progress',
      '--progress-delta', '0.2',
      '--progress-template', 'download:PROGRESS|%(progress.downloaded_bytes)s|%(progress.total_bytes,progress.total_bytes_estimate)s',
      '--print', 'after_move:RESULT|%(filepath)s',
      '-o', join(folder, 'media.%(ext)s'), ...mode, ...sourceArgs(url),
    ], (line) => {
      if (line.startsWith('PROGRESS|')) {
        const [, received, total] = line.split('|').map(Number)
        if (Number.isFinite(received)) job.received = received
        if (total > 0 && Number.isFinite(received)) {
          job.percent = Math.min(99, Math.floor(received / total * 100))
        }
      } else if (line.startsWith('RESULT|')) {
        name = basename(line.slice(7).trim())
      }
    })
    if (!filePattern.test(name) || (audio && name !== 'media.mp3')) throw new Error('Missing output')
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

export async function findItem(id) {
  if (!idPattern.test(id)) return null
  const root = join(library, id)
  try {
    const item = JSON.parse(await readFile(join(root, 'info.json'), 'utf8'))
    if (item.id !== id || !filePattern.test(item.name)) return null
    const path = join(root, item.name)
    const file = await stat(path)
    return file.isFile() ? { item, path } : null
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return null
    throw error
  }
}

export async function listItems() {
  let folders
  try {
    folders = await readdir(library)
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
  const saved = await Promise.all(folders.map(findItem))
  return saved.filter(Boolean).map(({ item }) => item)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}
