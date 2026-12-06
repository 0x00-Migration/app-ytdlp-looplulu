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
const bookmarks = document.querySelector('#bookmarks')
const position = document.querySelector('#play-position')
const bookmarkForm = document.querySelector('#bookmark-form')
const bookmarkNote = document.querySelector('#bookmark-note')
const bookmarkButton = bookmarkForm.querySelector('button')
const bookmarkStatus = document.querySelector('#bookmark-status')
const bookmarkList = document.querySelector('#bookmark-list')
const preferred = document.querySelector('#preferred-format')
const preferenceStatus = document.querySelector('#preference-status')
const searchForm = document.querySelector('#search-form')
const searchTerm = document.querySelector('#search-term')
const searchStatus = document.querySelector('#search-status')
const searchResults = document.querySelector('#search-results')
const auditStart = document.querySelector('#audit-start')
const auditStatus = document.querySelector('#audit-status')
const auditResults = document.querySelector('#audit-results')

let inspected
let active = false
let currentPlayer
let currentItem
let initialPosition
let preference = 'auto'

async function getJson(url, body, signal) {
  const options = body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }
  const response = await fetch(url, { ...options, signal })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error)
  return data
}

async function downloadFile(request, onProgress, signal) {
  const { id } = await getJson('/api/download', request, signal)
  for (;;) {
    const job = await getJson('/api/job/' + id, undefined, signal)
    if (job.state === 'error') throw new Error(job.error)
    if (job.state === 'done') return { id }
    let text = '正在准备下载…'
    if (job.percent === 99) text = '文件已下载，正在处理…'
    else if (job.percent !== null) text = '已下载 ' + job.percent + '%'
    else if (job.received > 0) text = '已下载 ' + (job.received / 1024).toFixed(0) + ' KB'
    onProgress(job.percent, text)
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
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
    if (preference === 'mp4') {
      const bestMp4 = data.formats.find(({ label }) => label.startsWith('MP4') && !/仅画面|仅音频/.test(label))
      if (bestMp4) formats.value = bestMp4.id
    }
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
    await downloadFile({
      ...inspected, format: formats.value, audio: audioOnly,
    }, (percent, text) => {
      if (percent !== null) progress.value = percent
      transferStatus.textContent = text
    })
    await refreshHistory()
    progress.value = 100
    transferStatus.textContent = audioOnly ? 'MP3 已保存到下载历史。' : '下载完成，已保存到下载历史。'
  } catch (error) {
    progress.hidden = true
    transferStatus.textContent = error instanceof TypeError ? '无法读取进度，请查看下载历史。' : error.message
  } finally {
    active = download.disabled = audio.disabled = false
  }
}
download.addEventListener('click', () => void runDownload(false))
audio.addEventListener('click', () => void runDownload(true))

function actionHandler(required, run) {
  return async (args, call) => {
    if (required.some((name) => typeof args?.[name] !== 'string' || !args[name].trim())) {
      return { error: { code: 'bad_args', message: '请提供 ' + required.join('、') + '。' } }
    }
    try {
      return { ok: true, output: await run(args, call) }
    } catch (error) {
      return { error: { code: 'failed', message: error.message } }
    }
  }
}

async function downloadFromAction(input, call) {
  const output = await downloadFile(input, (percent, text) => {
    call.progress((percent ?? 0) / 100, text)
  }, call.signal)
  await refreshHistory()
  return output
}

// Older runtimes and the browser preview can still use all on-screen controls.
const actionsModule = 'acde:actions'
void import(/* @vite-ignore */ actionsModule).then(({ actions }) => {
  actions.handle('inspect_video', actionHandler(['url'], ({ url }, call) => {
    return getJson('/api/inspect', { url }, call.signal)
  }))
  actions.handle('download_video', actionHandler(['url', 'format', 'title'], ({ url, format, title }, call) => {
    return downloadFromAction({ url, title, format, audio: false }, call)
  }))
  actions.handle('extract_mp3', actionHandler(['url', 'title'], ({ url, title }, call) => {
    return downloadFromAction({ url, title, audio: true }, call)
  }))
}, () => {})

function openPreview(item, seekTo) {
  currentPlayer = null
  currentItem = item
  initialPosition = seekTo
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
  bookmarks.hidden = target !== player
  position.disabled = bookmarkButton.disabled = true
  position.value = 0
  bookmarkNote.value = bookmarkStatus.textContent = ''
  bookmarkList.replaceChildren()
  if (target === player) void refreshBookmarks(item)
  play.disabled = false
  play.textContent = '播放'
  previewTitle.tabIndex = -1
  previewTitle.focus()
}

function timeLabel(seconds) {
  const total = Math.floor(seconds)
  return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0')
}

async function refreshBookmarks(item) {
  try {
    const { items } = await getJson('/api/bookmarks/' + item.id)
    if (item !== currentItem) return
    bookmarkList.replaceChildren(...items.map(({ seconds, note }) => {
      const row = document.createElement('li')
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = timeLabel(seconds) + ' · ' + note
      button.addEventListener('click', () => {
        if (currentPlayer === player && Number.isFinite(player.duration)) {
          player.currentTime = Math.min(seconds, player.duration)
        }
      })
      row.append(button)
      return row
    }))
  } catch {
    if (item === currentItem) bookmarkStatus.textContent = '无法读取片段书签。'
  }
}

player.addEventListener('loadedmetadata', () => {
  if (currentPlayer !== player || !Number.isFinite(player.duration)) return
  position.max = player.duration
  if (initialPosition !== undefined) {
    player.currentTime = Math.min(initialPosition, player.duration)
    initialPosition = undefined
  }
  position.disabled = bookmarkButton.disabled = false
})
player.addEventListener('timeupdate', () => {
  if (currentPlayer !== player || position.disabled) return
  position.value = player.currentTime
  position.setAttribute('aria-valuetext', timeLabel(player.currentTime))
})
position.addEventListener('input', () => {
  player.currentTime = Number(position.value)
})
bookmarkForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  const item = currentItem
  const note = bookmarkNote.value.trim()
  if (currentPlayer !== player || bookmarkButton.disabled || !note) return
  bookmarkButton.disabled = true
  try {
    await getJson('/api/bookmarks/' + item.id, { seconds: player.currentTime, note })
    if (item !== currentItem) return
    bookmarkNote.value = ''
    bookmarkStatus.textContent = '片段书签已保存。'
    await refreshBookmarks(item)
  } catch (error) {
    if (item === currentItem) bookmarkStatus.textContent = error.message
  } finally {
    if (item === currentItem) bookmarkButton.disabled = false
  }
})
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
    const entries = data.items.map((item, index) => {
      const row = document.createElement('li')
      const label = document.createElement('span')
      label.textContent = historyLabel(item) + ' · 第 ' + (data.items.length - index) + ' 条'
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
function historyLabel(item) {
  return item.title + ' · ' + item.name.split('.').at(-1).toUpperCase()
    + ' · ' + new Date(item.createdAt).toLocaleString('zh-CN', { hour12: false })
}

searchForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  const query = searchTerm.value.trim()
  if (!query) return
  const button = searchForm.querySelector('button')
  button.disabled = searchTerm.disabled = true
  searchStatus.textContent = '正在搜索书签…'
  searchResults.replaceChildren()
  try {
    const { items } = await getJson('/api/bookmark-search?q=' + encodeURIComponent(query))
    searchResults.replaceChildren(...items.map(({ item, seconds, note }) => {
      const row = document.createElement('li')
      const open = document.createElement('button')
      open.type = 'button'
      open.textContent = timeLabel(seconds) + ' · ' + note + ' · ' + historyLabel(item)
      open.addEventListener('click', () => openPreview(item, seconds))
      row.append(open)
      return row
    }))
    searchStatus.textContent = items.length ? '找到 ' + items.length + ' 条书签。' : '没有匹配的书签。'
  } catch (error) {
    searchStatus.textContent = error.message
  } finally {
    button.disabled = searchTerm.disabled = false
  }
})

auditStart.addEventListener('click', async () => {
  auditStart.disabled = true
  auditStatus.textContent = '正在检查本机素材…'
  auditResults.replaceChildren()
  try {
    const { items } = await getJson('/api/library-audit')
    let problems = 0
    auditResults.replaceChildren(...items.map(({ item, state, video, audio }) => {
      const row = document.createElement('li')
      const status = state === 'missing' ? '文件缺失' : state === 'unreadable' ? '无法读取'
        : video && audio ? '有画面和声音' : video ? '仅画面' : '仅音频'
      if (state !== 'readable' || (video && !audio)) problems++
      row.textContent = historyLabel(item) + ' · ' + status
      if (state === 'readable') {
        const open = document.createElement('button')
        open.type = 'button'
        open.textContent = '打开 ' + historyLabel(item)
        open.addEventListener('click', () => openPreview(item))
        row.append(document.createElement('br'), open)
      }
      return row
    }))
    auditStatus.textContent = items.length
      ? '检查了 ' + items.length + ' 份素材，' + problems + ' 份缺失、无法读取或仅有画面。'
      : '没有已下载的素材。'
  } catch {
    auditStatus.textContent = '无法完成素材检查。'
  } finally {
    auditStart.disabled = false
  }
})
async function loadPreferences() {
  try {
    const { format } = await getJson('/api/preferences')
    preference = preferred.value = format
  } catch {
    preferenceStatus.textContent = '无法读取下载设置。'
  } finally {
    preferred.disabled = false
  }
}
preferred.addEventListener('change', async () => {
  preferred.disabled = true
  try {
    const { format } = await getJson('/api/preferences', { format: preferred.value })
    preference = format
    preferenceStatus.textContent = '设置已保存。'
  } catch {
    preferred.value = preference
    preferenceStatus.textContent = '无法保存下载设置。'
  } finally {
    preferred.disabled = false
  }
})
void loadPreferences()
void refreshHistory()
