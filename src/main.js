const form = document.querySelector('#inspect')
const input = document.querySelector('#video-url')
const submit = form.querySelector('button[type="submit"]')
const sample = document.querySelector('#sample')
const status = document.querySelector('#status')
const result = document.querySelector('#result')
const title = document.querySelector('#video-title')
const formats = document.querySelector('#formats')

function resetResult() {
  result.hidden = true
  status.textContent = ''
}
sample.addEventListener('click', () => {
  input.value = 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4'
  resetResult()
  input.focus()
})
input.addEventListener('input', resetResult)

form.addEventListener('submit', async (event) => {
  event.preventDefault()
  result.hidden = true
  status.textContent = '正在解析视频…'
  submit.disabled = input.disabled = sample.disabled = true
  try {
    const response = await fetch('/api/inspect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: input.value.trim() }),
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error)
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
