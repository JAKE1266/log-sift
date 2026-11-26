/** Filter pipeline tests: grep/regex, level enum+threshold, time window, invert, AND. */
import assert from 'node:assert/strict'
import { compileFilters } from '../lib/filters.js'

let n = 0
function test(name, fn) {
  try { fn(); console.log(`ok   ${name}`); n++ }
  catch (e) { console.error(`FAIL ${name}\n     ${e.stack}`); process.exitCode = 1 }
}

const keep = (filters, lines) => lines.filter((l) => filters.test(l) !== null).map((l) => l)

const SAMPLE = [
  '2026-11-21 08:00:01 INFO server started on :8790',
  '2026-11-21 08:00:02 DEBUG cache warm 12 items',
  '2026-11-21 08:01:00 WARN disk 91%',
  '2026-11-21 08:02:30 ERROR db connection refused',
  '2026-11-21 09:00:00 INFO heartbeat',
  'plain line without meta',
]

test('no filters keeps everything', () => {
  const f = compileFilters({})
  assert.equal(keep(f, SAMPLE).length, SAMPLE.length)
})

test('grep substring is case-insensitive', () => {
  const f = compileFilters({ grep: 'DISK' })
  assert.deepEqual(keep(f, SAMPLE), [SAMPLE[2]])
})

test('regex mode enables alternation', () => {
  const f = compileFilters({ grep: 'ERROR|WARN', regex: true })
  assert.deepEqual(keep(f, SAMPLE), [SAMPLE[2], SAMPLE[3]])
})

test('invalid regex throws with 中文 message', () => {
  assert.throws(() => compileFilters({ grep: '([unclosed', regex: true }), /正则表达式无效/)
})

test('level enum filter', () => {
  const f = compileFilters({ level: 'INFO,DEBUG' })
  assert.deepEqual(keep(f, SAMPLE), [SAMPLE[0], SAMPLE[1], SAMPLE[4]])
})

test('level threshold >=WARN excludes INFO/DEBUG and unknown', () => {
  const f = compileFilters({ level: '>=WARN' })
  assert.deepEqual(keep(f, SAMPLE), [SAMPLE[2], SAMPLE[3]], 'plain 无级别行被排除')
})

test('invalid level throws', () => {
  assert.throws(() => compileFilters({ level: 'LOL' }), /无效级别/)
  assert.throws(() => compileFilters({ level: '>=LOL' }), /无效级别/)
})

test('time window keeps in-range lines and drops meta-less lines', () => {
  const f = compileFilters({ from: '2026-11-21 08:01:00', to: '2026-11-21 08:03:00' })
  assert.deepEqual(keep(f, SAMPLE), [SAMPLE[2], SAMPLE[3]])
})

test('from/to as date-only covers the whole day', () => {
  const f = compileFilters({ from: '2026-11-21', to: '2026-11-21' })
  assert.equal(keep(f, SAMPLE).length, 5)
  const f2 = compileFilters({ from: '2026-11-22' })
  assert.equal(keep(f2, SAMPLE).length, 0)
})

test('invalid time throws', () => {
  assert.throws(() => compileFilters({ from: 'yesterday' }), /无效时间/)
})

test('filters AND-combine', () => {
  const f = compileFilters({ level: 'INFO', grep: 'heartbeat' })
  assert.deepEqual(keep(f, SAMPLE), [SAMPLE[4]])
})

test('invert flips the combined verdict', () => {
  const f = compileFilters({ grep: 'db', invert: true })
  // 命中 grep 的只有 ERROR 行;反转后排除它
  assert.ok(!keep(f, SAMPLE).includes(SAMPLE[3]))
  assert.equal(keep(f, SAMPLE).length, SAMPLE.length - 1)
})

test('describe lists active filters', () => {
  const f = compileFilters({ grep: 'db', level: '>=WARN' })
  const d = f.describe()
  assert.equal(d.length, 2)
  assert.match(d[0], /包含/)
  assert.match(d[1], /级别 ≥ WARN/)
})

console.log(`\n${n} passed${process.exitCode ? ', some FAILED' : ', 0 failed'}`)
