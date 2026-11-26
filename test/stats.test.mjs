/** Stats tests: level distribution + top keywords. */
import assert from 'node:assert/strict'
import { levelStats, topKeywords } from '../lib/sift.js'

let n = 0
function test(name, fn) {
  try { fn(); console.log(`ok   ${name}`); n++ }
  catch (e) { console.error(`FAIL ${name}\n     ${e.stack}`); process.exitCode = 1 }
}

const LINES = [
  '[ERROR] db refused',
  'INFO request served',
  'warn careful',
  'plain text',
  'ERROR panic again',
  'INFO another request',
]

test('levelStats counts levels incl. unknown', () => {
  const s = levelStats(LINES)
  assert.equal(s.ERROR, 2)
  assert.equal(s.INFO, 2)
  assert.equal(s.WARN, 1)
  assert.equal(s.unknown, 1)
})

test('levelStats on empty input', () => {
  assert.deepEqual(levelStats([]), {})
})

test('topKeywords ranks by frequency, applies min length', () => {
  const top = topKeywords(LINES, { top: 5 })
  // request ×2 与 error ×2 并列(字母序 error 在前);db/panic/info ×1
  assert.equal(top[0][0], 'error')
  assert.equal(top[0][1], 2)
  assert.ok(top.some(([w]) => w === 'request'))
  assert.ok(top.every(([w]) => w.length >= 4), '短词被过滤')
  assert.ok(!top.some(([w]) => w === 'db'), '2 字母词被过滤')
})

test('topKeywords respects top N', () => {
  const top = topKeywords(LINES, { top: 2 })
  assert.equal(top.length, 2)
})

test('keywords are deterministic on tie (alphabetical)', () => {
  const top = topKeywords(['alpha beta gamma delta'], { top: 10 })
  assert.deepEqual(top.map(([w]) => w), ['alpha', 'beta', 'delta', 'gamma'])
})

console.log(`\n${n} passed${process.exitCode ? ', some FAILED' : ', 0 failed'}`)
