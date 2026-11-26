/**
 * E2E: CLI (temp fixture file) + HTTP server (sift pasted content).
 */
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

let n = 0
const pending = []
const test = (name, fn) => {
  pending.push(async () => {
    try { await fn(); console.log(`ok   ${name}`); n++ }
    catch (e) { console.error(`FAIL ${name}\n     ${e.stack}`); process.exitCode = 1 }
  })
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'log-sift-e2e-'))
const fixture = path.join(dir, 'app.log')
fs.writeFileSync(fixture, [
  '2026-11-21 08:00:01 INFO server started on :8790',
  '2026-11-21 08:00:02 DEBUG cache warm 12 items',
  '2026-11-21 08:01:00 WARN disk usage 91%',
  '2026-11-21 08:02:30 ERROR db connection refused',
  '2026-11-21 09:00:00 INFO heartbeat ok',
  'plain line',
  '',
].join('\n'), 'utf8')

// ---- CLI ----
const runCli = (args) => spawnSync(process.execPath, [path.join(ROOT, 'cli.js'), ...args], { encoding: 'utf8' })

test('CLI 无过滤输出全部行,匹配 exit 0', () => {
  const r = runCli([fixture])
  assert.equal(r.status, 0)
  assert.match(r.stdout, /server started/)
  assert.match(r.stdout, /plain line/)
})

test('CLI --level ERROR 只留错误行', () => {
  const r = runCli([fixture, '--level', 'ERROR'])
  assert.equal(r.status, 0)
  assert.match(r.stdout, /db connection refused/)
  assert.ok(!r.stdout.includes('heartbeat'))
})

test('CLI --level >=WARN 阈值', () => {
  const r = runCli([fixture, '--level', '>=WARN'])
  assert.match(r.stdout, /disk usage/)
  assert.match(r.stdout, /db connection/)
  assert.ok(!r.stdout.includes('heartbeat'))
})

test('CLI --grep 子串 + --invert 反选', () => {
  const hit = runCli([fixture, '--grep', 'heartbeat'])
  assert.match(hit.stdout, /heartbeat/)
  assert.equal(hit.status, 0)
  const inv = runCli([fixture, '--grep', 'INFO', '--invert'])
  assert.ok(!inv.stdout.includes('heartbeat'))
  assert.match(inv.stdout, /db connection/)
})

test('CLI --time 范围过滤', () => {
  const r = runCli([fixture, '--from', '2026-11-21 08:01:00', '--to', '2026-11-21 08:03:00'])
  assert.deepEqual(
    r.stdout.trim().split('\n').map((l) => l.trim().slice(0, 19)),
    ['2026-11-21 08:01:00', '2026-11-21 08:02:30'],
  )
})

test('CLI --regex 正则过滤', () => {
  const r = runCli([fixture, '--regex', 'db|disk'])
  assert.match(r.stdout, /disk usage/)
  assert.match(r.stdout, /db connection/)
  assert.ok(!r.stdout.includes('heartbeat'))
})

test('CLI --stats 输出级别分布', () => {
  const r = runCli([fixture, '--stats'])
  assert.match(r.stderr, /INFO:2/)
  assert.match(r.stderr, /ERROR:1/)
})

test('CLI --json 输出结构化结果', () => {
  const r = runCli([fixture, '--level', 'ERROR', '--json', '--stats'])
  assert.equal(r.status, 0)
  const data = JSON.parse(r.stdout)
  assert.equal(data.matchedCount, 1)
  assert.equal(data.levelStats.ERROR, 1)
  assert.ok(Array.isArray(data.keywords))
})

test('CLI --max-lines 截断', () => {
  const r = runCli([fixture, '--max-lines', '2'])
  assert.match(r.stderr, /已达上限/)
})

test('CLI 无匹配 exit 1;文件不存在报错', () => {
  const none = runCli([fixture, '--grep', 'zzz-nope'])
  assert.equal(none.status, 1)
  const missing = runCli([path.join(dir, 'nope.log')])
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /不存在/)
})

// ---- server E2E ----
function freePort() {
  return new Promise((resolve) => {
    const srv = net.createServer()
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)) })
  })
}
function killTree(child) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  else child.kill('SIGKILL')
}

test('server:POST /api/sift 粘贴文本过滤 + 仪表盘', async () => {
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  })
  const logs = []
  child.stdout.on('data', (d) => logs.push(d.toString()))
  child.stderr.on('data', (d) => logs.push(d.toString()))
  try {
    let up = false
    for (let i = 0; i < 40 && !up; i++) {
      try { up = (await fetch(`${base}/api/sift`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).ok || true } catch { await sleep(250) }
    }
    const dash = await fetch(`${base}/`)
    assert.equal(dash.status, 200)
    assert.match(await dash.text(), /log-sift/)

    const res = await fetch(`${base}/api/sift`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: fs.readFileSync(fixture, 'utf8'), level: '>=WARN', grep: 'disk', maxLines: 500 }),
    })
    assert.equal(res.status, 200)
    const d = await res.json()
    assert.equal(d.matchedCount, 1, '级别+grep AND 组合')
    assert.equal(d.matched[0].line.includes('disk'), true)
    assert.equal(d.levelStats.WARN, 1)

    const bad = await fetch(`${base}/api/sift`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'x', grep: '([unclosed', regex: true }),
    })
    assert.equal(bad.status, 400)
    assert.match((await bad.json()).error, /正则表达式无效/)

    const noContent = await fetch(`${base}/api/sift`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    })
    assert.equal(noContent.status, 400)
  } finally {
    killTree(child)
    await sleep(400)
  }
})

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)) }

for (const p of pending) await p()
fs.rmSync(dir, { recursive: true, force: true })
console.log(`\n${n} passed${process.exitCode ? ', some FAILED' : ', 0 failed'}`)
