import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const packageDir = resolve('.acde')
const backend = ['backend/src/server.js', 'backend/server.js'].map(file => join(packageDir,file)).find(existsSync)
assert.ok(backend)
const { default: app } = await import(pathToFileURL(backend).href)
const mode = process.argv[2]
const offlineUrl = 'http://acde.local/sample.mp4'
const externalUrl = 'https://media.w3.org/2010/05/sintel/trailer.mp4'
const toolsDir = join(packageDir, 'web/vendor')

async function api(path, data) {
  const response = await app.fetch(new Request('http://acde.local' + path, data === undefined ? undefined : {
    method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify(data),
  }))
  assert.ok(response.ok, path + ' ' + response.status + ' ' + await response.clone().text())
  return response.json()
}

async function download(url, title, format, audio = false) {
  const { id } = await api('/api/download', {url, title, format, audio})
  const progress = new Set()
  for (let i = 0; i < 160; i++) {
    const job = await api('/api/job/' + id)
    assert.notEqual(job.state, 'error', job.error)
    if (job.percent !== null) progress.add(job.percent)
    if (job.state === 'done') {
      assert.equal(job.percent, 100)
      console.log('download finished', title, audio ? 'MP3' : 'MP4', 'percentages', [...progress])
      return
    }
    await sleep(250)
  }
  assert.fail('download did not complete')
}

async function verifyHistory() {
  const {items} = await api('/api/history')
  assert.equal(items.length, 2)
  const expected = {'media.mp4':['video','audio'],'media.mp3':['audio']}
  for (const item of items) {
    assert.ok(expected[item.name], item.name)
    const folder = join(process.env.ACDE_APP_DATA,'downloads',item.id)
    assert.deepEqual((await readdir(folder)).sort(), ['info.json',item.name].sort())
    const probe = execFileSync(join(toolsDir,'ffprobe'), ['-v','error','-show_entries','stream=codec_type','-of','json',join(folder,item.name)], {encoding:'utf8'})
    const actual = JSON.parse(probe).streams.map(stream => stream.codec_type)
    assert.deepEqual(actual, expected[item.name])
    const response = await app.fetch(new Request('http://acde.local/api/file/' + item.id, { headers: { range: 'bytes=0-127' } }))
    assert.equal(response.status,206)
    assert.equal((await response.arrayBuffer()).byteLength,128)
    console.log('saved file valid and readable',item.name,actual.join('+'))
    delete expected[item.name]
  }
  assert.deepEqual(expected,{})
}

if (mode === 'reopen') {
  await verifyHistory()
} else {
  const url = mode === 'online' ? externalUrl : offlineUrl
  const data = await api('/api/inspect',{url})
  const format = data.formats.find(f => f.label.startsWith('MP4') && !/仅画面|仅音频/.test(f.label))
  assert.ok(data.title && format)
  console.log('parsed title and format',data.title,format.id)
  await download(url,data.title,format.id)
  await download(url,data.title,format.id,true)
  await verifyHistory()
}
