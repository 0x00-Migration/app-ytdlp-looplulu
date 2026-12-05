import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'

const packaged = new URL('../.acde/backend/src/server.js', import.meta.url)
const { default: app } = await import(existsSync(packaged) ? packaged.href : '../src/server.js')

function request(path, data) {
  const options = data === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  }
  return app.fetch(new Request('http://acde.local' + path, options))
}
async function json(path, data) {
  const response = await request(path, data)
  assert.ok(response.ok, await response.clone().text())
  return response.json()
}

const reopen = process.argv[2] === 'reopen'
if (reopen) {
  assert.deepEqual(await json('/api/preferences'), { format: 'mp4' })
  const { items } = await json('/api/history')
  assert.equal(items.length, 2)
  const item = items.find(({ title, name }) => title === '下载进度示例' && name === 'media.mp4')
  for (const { id } of items) {
    const file = await app.fetch(new Request('http://acde.local/api/file/' + id, { headers: { Range: 'bytes=0-127' } }))
    assert.equal(file.status, 206)
    assert.equal((await file.arrayBuffer()).byteLength, 128)
  }
  assert.deepEqual((await json('/api/bookmarks/' + item.id)).items, [{ seconds: 2, note: '转场参考' }])
  console.log('The setting, files and bookmark survived a backend restart.')
} else {
  assert.deepEqual(await json('/api/preferences'), { format: 'auto' })
  await json('/api/preferences', { format: 'mp4' })
}

async function download({ audio }) {
  const url = 'http://acde.local/sample-progress.mp4'
  const info = await json('/api/inspect', { url })
  assert.equal(info.title, '下载进度示例')
  const { id } = await json('/api/download', { url, title: info.title, format: info.formats[0].id, audio })
  const progress = new Set()
  for (let attempt = 0; attempt < 100; attempt++) {
    const state = await json('/api/job/' + id)
    assert.notEqual(state.state, 'error', state.error)
    if (state.state === 'done') break
    if (state.percent > 0 && state.percent < 100) progress.add(state.percent)
    await Bun.sleep(150)
  }
  assert.equal((await json('/api/job/' + id)).state, 'done')
  assert.ok(progress.size >= 2, 'Expected at least two different intermediate percentages')
  console.log('Intermediate progress:', [...progress].join(', '))
  return id
}
const videoId = await download({ audio: false })
const audioId = await download({ audio: true })
const history = (await json('/api/history')).items
assert.equal(history.length, reopen ? 4 : 2)
assert.equal(history.find(({ id }) => id === videoId).name, 'media.mp4')
assert.equal(history.find(({ id }) => id === audioId).name, 'media.mp3')
await json('/api/bookmarks/' + videoId, { seconds: 2, note: '转场参考' })
assert.equal((await request('/api/bookmarks/' + videoId, { seconds: -1, note: '无效' })).status, 400)
