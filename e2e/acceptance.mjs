import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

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
  assert.deepEqual((await json('/api/bookmark-search?q=' + encodeURIComponent('转场'))).items.map((match) => match.item.id), [item.id])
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
await json('/api/bookmarks/' + videoId, { seconds: 2, note: reopen ? '开场参考' : '转场参考' })
assert.equal((await request('/api/bookmarks/' + videoId, { seconds: -1, note: '无效' })).status, 400)
const hits = (await json('/api/bookmark-search?q=' + encodeURIComponent('参考'))).items
assert.equal(hits.length, reopen ? 2 : 1)
assert.ok(hits.some(({ item, seconds }) => item.id === videoId && seconds === 2))

const audit = (await json('/api/library-audit')).items
assert.deepEqual(audit.find(({ item }) => item.id === videoId), {
  item: history.find(({ id }) => id === videoId), state: 'readable', video: true, audio: true,
})
assert.equal(audit.find(({ item }) => item.id === audioId).video, false)
assert.equal(audit.find(({ item }) => item.id === audioId).audio, true)

if (reopen) {
  const root = join(process.env.ACDE_APP_DATA, 'downloads')
  const original = join(root, videoId, 'media.mp4')
  const fixtures = Object.fromEntries(await Promise.all(['silent', 'missing', 'unreadable'].map(async (kind) => {
    const id = crypto.randomUUID()
    const folder = join(root, id)
    await mkdir(folder)
    const item = { id, title: kind, name: 'media.mp4', createdAt: new Date().toISOString() }
    await Bun.write(join(folder, 'info.json'), JSON.stringify(item))
    return [kind, join(folder, item.name)]
  })))
  const bin = fileURLToPath(new URL(existsSync(packaged) ? '../.acde/web/vendor/ffmpeg' : '../public/vendor/ffmpeg', import.meta.url))
  const encoded = Bun.spawnSync([bin, '-v', 'error', '-i', original, '-an', '-c:v', 'copy', fixtures.silent])
  assert.equal(encoded.exitCode, 0, encoded.stderr.toString())
  await Bun.write(fixtures.unreadable, 'test fixture without media streams')
  const findings = Object.fromEntries((await json('/api/library-audit')).items.map((result) => [result.item.title, result]))
  assert.equal(findings.silent.video, true)
  assert.equal(findings.silent.audio, false)
  assert.equal(findings.missing.state, 'missing')
  assert.equal(findings.unreadable.state, 'unreadable')
  console.log('Media audit distinguished silent, missing and unreadable files.')
}
