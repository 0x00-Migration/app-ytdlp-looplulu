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

if (process.argv[2] !== 'reopen') {
  const url = 'http://acde.local/sample-progress.mp4'
  const info = await json('/api/inspect', { url })
  assert.equal(info.title, '下载进度示例')
  const { id } = await json('/api/download', { url, title: info.title, format: info.formats[0].id })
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
  await json('/api/bookmarks/' + id, { seconds: 2, note: '转场参考' })
  const invalid = await request('/api/bookmarks/' + id, { seconds: -1, note: '无效' })
  assert.equal(invalid.status, 400)
} else {
  const { items } = await json('/api/history')
  const item = items.find(({ title }) => title === '下载进度示例')
  assert.ok(item?.name.endsWith('.mp4'))
  const bookmarks = await json('/api/bookmarks/' + item.id)
  assert.deepEqual(bookmarks.items, [{ seconds: 2, note: '转场参考' }])
  console.log('Bookmark survived a backend restart.')
}
