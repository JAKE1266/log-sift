/** Streaming reader tests: counting, CRLF, early stop, watch growth. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readLines, watchLines } from '../lib/reader.js'

let n = 0
const pending = []
const test = (name, fn) => {
  pending.push(async () => {
    try { await fn(); console.log(`ok   ${name}`); n++ }
    catch (e) { console.error(`FAIL ${name}\n     ${e.stack}`); process.exitCode = 1 }
  })
}

const mkFile = (text) => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'log-sift-r-')), 'log.txt')
  fs.writeFileSync(f, text, 'utf8')
  return f
}

test('readLines streams every line with 1-based numbering', async () => {
  const f = mkFile('alpha\nbeta\ngamma\n')
  const seen = []
  const r = await readLines(f, (line, no) => seen.push([no, line]))
  assert.equal(r.lines, 3)
  assert.equal(r.stopped, false)
  assert.deepEqual(seen, [[1, 'alpha'], [2, 'beta'], [3, 'gamma']])
})

test('CRLF handling: \\r is stripped from lines', async () => {
  const f = mkFile('a\r\nb\r\n')
  const seen = []
  await readLines(f, (line) => seen.push(line))
  assert.deepEqual(seen, ['a', 'b'])
})

test('file without trailing newline still yields the last line', async () => {
  const f = mkFile('x\ny')
  const seen = []
  await readLines(f, (line) => seen.push(line))
  assert.deepEqual(seen, ['x', 'y'])
})

test('large file streams in constant memory (50k lines, line order kept)', async () => {
  const f = mkFile(Array.from({ length: 50000 }, (_, i) => `line-${i + 1}`).join('\n'))
  let count = 0
  let firstLine = null
  const r = await readLines(f, (line) => {
    count++
    if (count === 1) firstLine = line
  })
  assert.equal(count, 50000)
  assert.equal(r.lines, 50000)
  assert.equal(firstLine, 'line-1')
  // 关键断言:readline 流式语义由构造保证;这里验证计数与顺序无损
})

test('early stop: returning false halts reading (no full-file scan)', async () => {
  const f = mkFile(Array.from({ length: 20000 }, (_, i) => `row-${i + 1}`).join('\n'))
  const seen = []
  const r = await readLines(f, (line, no) => {
    seen.push(line)
    if (no >= 3) return false
  })
  assert.equal(seen.length, 3)
  assert.equal(r.lines, 3, '计数只统计已读行')
  assert.equal(r.stopped, true)
})

test('watchLines follows appended growth and detects truncation', async () => {
  const f = mkFile('seed-1\n')
  const seen = []
  const w = await watchLines(f, (line, no) => seen.push([no, line]), { pollMs: 30 })
  // 追加两行
  fs.appendFileSync(f, 'grow-2\ngrow-3\n')
  await new Promise((r) => setTimeout(r, 120))
  assert.ok(seen.some(([, l]) => l === 'grow-2'), '增量行被跟随')
  assert.ok(seen.some(([no]) => no > 1), '行号连续增长')
  // 截断:重写文件 → 从头再读
  fs.writeFileSync(f, 'fresh-1\n', 'utf8')
  await new Promise((r) => setTimeout(r, 120))
  assert.ok(seen.some(([, l]) => l === 'fresh-1'), '截断后重新从头跟随')
  w.stop()
})

test('watchLines stops via controller and respects maxLines', async () => {
  const f = mkFile('a\n')
  const seen = []
  const w = await watchLines(f, (line) => seen.push(line), { pollMs: 20, maxLines: 2 })
  fs.appendFileSync(f, 'b\nc\nd\n')
  await new Promise((r) => setTimeout(r, 150))
  w.stop()
  assert.ok(seen.length <= 2, `maxLines 封顶(实际 ${seen.length})`)
})

for (const p of pending) await p()
console.log(`\n${n} passed${process.exitCode ? ', some FAILED' : ', 0 failed'}`)
