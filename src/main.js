const form = document.querySelector('#inspect')
const input = document.querySelector('#video-url')
const submit = form.querySelector('button[type="submit"]')
const sample = document.querySelector('#sample')
const status = document.querySelector('#status')
const result = document.querySelector('#result')
const title = document.querySelector('#video-title')
const formats = document.querySelector('#formats')
const download = document.querySelector('#download')
const audio = document.querySelector('#audio')
const transfer = document.querySelector('#transfer')
const progress = document.querySelector('#progress')
const transferStatus = document.querySelector('#transfer-status')
const history = document.querySelector('#history-items')
const historyStatus = document.querySelector('#history-status')
const preview = document.querySelector('#preview')
const previewTitle = document.querySelector('#preview-title')
const previewStatus = document.querySelector('#preview-status')
const player = document.querySelector('#video-preview')
const playerAudio = document.querySelector('#audio-preview')
const play = document.querySelector('#play-preview')

let inspected
let active = false
let currentPlayer

async function getJson(url, body) {
  const options = body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }
  const response = await fetch(url, options)
  const data = await response.json()
  if (!response.ok) throw new Error(data.error)
  return data
}

function resetResult() {
  inspected = null
  result.hidden = true
  status.textContent = ''
}

sample.addEventListener('click', () => {
  input.value = 'http://acde.local/sample.mp4'
  resetResult()
  input.focus()
})
input.addEventListener('input', resetResult)

form.addEventListener('submit', async (event) => {
  event.preventDefault()
  resetResult()
  const url = input.value.trim()
  status.textContent = '正在解析视频…'
  submit.disabled = input.disabled = sample.disabled = true
  try {
    const data = await getJson('/api/inspect', { url })
    inspected = { url, title: data.title }
    title.textContent = data.title
    formats.replaceChildren(...data.formats.map((format) => new Option(format.label, format.id)))
    result.hidden = false
    status.textContent = '解析完成，共 ' + data.formats.length + ' 种格式。'
  } catch (error) {
    status.textContent = error instanceof TypeError ? '无法连接解析服务，请重开窗口后再试。' : error.message
  } finally {
    submit.disabled = input.disabled = sample.disabled = false
  }
})

async function runDownload(audioOnly) {
  if (!inspected || active) return
  active = download.disabled = audio.disabled = true
  transfer.hidden = false
  progress.hidden = false
  progress.removeAttribute('value')
  transferStatus.textContent = '正在准备下载…'
  try {
    const { id } = await getJson('/api/download', {
      ...inspected, format: formats.value, audio: audioOnly,
    })
    for (;;) {
      const job = await getJson('/api/job/' + id)
      if (job.state === 'error') throw new Error(job.error)
      if (job.state === 'done') {
        progress.value = 100
        transferStatus.textContent = audioOnly ? 'MP3 已保存到下载历史。' : '下载完成，已保存到下载历史。'
        await refreshHistory()
        break
      }
      if (job.percent !== null) progress.value = job.percent
      if (job.percent === 99) {
        transferStatus.textContent = '文件已下载，正在处理…'
      } else if (job.percent !== null) {
        transferStatus.textContent = '已下载 ' + job.percent + '%'
      } else if (job.received > 0) {
        transferStatus.textContent = '已下载 ' + (job.received / 1024).toFixed(0) + ' KB'
      }
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
  } catch (error) {
    progress.hidden = true
    transferStatus.textContent = error instanceof TypeError ? '无法读取进度，请查看下载历史。' : error.message
  } finally {
    active = download.disabled = audio.disabled = false
  }
}
download.addEventListener('click', () => void runDownload(false))
audio.addEventListener('click', () => void runDownload(true))

function openPreview(item) {
  currentPlayer = null
  for (const media of [player, playerAudio]) {
    media.pause()
    media.removeAttribute('src')
    media.load()
    media.hidden = true
  }
  preview.hidden = false
  previewTitle.textContent = item.title
  previewStatus.textContent = ''
  const target = /\.(mp3|m4a|aac|ogg|opus|wav|flac)$/i.test(item.name) ? playerAudio : player
  currentPlayer = target
  target.src = '/api/file/' + item.id
  if (target === player) target.hidden = false
  play.disabled = false
  play.textContent = '播放'
  previewTitle.tabIndex = -1
  previewTitle.focus()
}
play.addEventListener('click', async () => {
  const target = currentPlayer
  if (!target) return
  try {
    await (target.paused ? target.play() : target.pause())
  } catch {
    if (currentPlayer === target) showPlaybackError()
  }
})
function showPlaybackError() {
  play.disabled = true
  previewStatus.textContent = '当前播放器无法播放此格式，可以保存副本后用其他播放器打开。'
}
for (const media of [player, playerAudio]) {
  media.addEventListener('error', () => { if (currentPlayer === media) showPlaybackError() })
  for (const event of ['play', 'pause', 'ended']) {
    media.addEventListener(event, () => {
      if (currentPlayer === media) play.textContent = media.paused || media.ended ? '播放' : '暂停'
    })
  }
}

async function saveCopy(item, url) {
  try {
    const extension = item.name.slice(item.name.lastIndexOf('.'))
    const name = item.title.replace(/[\\/:*?"<>|]/g, '_') + extension
    const target = await window.showSaveFilePicker({ suggestedName: name })
    historyStatus.textContent = '正在保存副本…'
    const response = await fetch(url)
    if (!response.ok || !response.body) throw new Error('无法读取文件。')
    await response.body.pipeTo(await target.createWritable())
    historyStatus.textContent = '副本已保存。'
  } catch (error) {
    if (error.name !== 'AbortError') historyStatus.textContent = '无法保存副本，请重试。'
  }
}

async function refreshHistory() {
  try {
    const data = await getJson('/api/history')
    const entries = data.items.map((item) => {
      const row = document.createElement('li')
      const label = document.createElement('span')
      label.textContent = item.title + ' · ' + item.name.split('.').at(-1).toUpperCase()
      const open = document.createElement('button')
      open.type = 'button'
      open.textContent = '打开文件'
      open.setAttribute('aria-label', '打开文件 ' + label.textContent)
      open.addEventListener('click', () => openPreview(item))
      const save = document.createElement('a')
      save.href = '/api/file/' + item.id + '?save'
      save.download = ''
      save.textContent = '保存副本'
      save.setAttribute('aria-label', '保存副本 ' + label.textContent)
      if (typeof window.showSaveFilePicker === 'function') {
        save.addEventListener('click', (event) => {
          event.preventDefault()
          void saveCopy(item, save.href)
        })
      }
      row.append(label, open, save)
      return row
    })
    history.replaceChildren(...entries)
    historyStatus.textContent = entries.length ? '' : '还没有下载记录。'
  } catch {
    historyStatus.textContent = '无法读取下载历史，请重开窗口后再试。'
  }
}
void refreshHistory()
