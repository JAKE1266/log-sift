/** parse tests: level detection (4 strategies) + timestamp extraction. */
import assert from 'node:assert/strict'
import { parseLine, timestampMs } from '../lib/parse.js'

let n = 0
function test(name, fn) {
  try { fn(); console.log(`ok   ${name}`); n++ }
  catch (e) { console.error(`FAIL ${name}\n     ${e.stack}`); process.exitCode = 1 }
}

test('bracketed tag detection (any case)', () => {
  assert.equal(parseLine('[ERROR] boom').level, 'ERROR')
  assert.equal(parseLine('[error] boom').level, 'ERROR')
  assert.equal(parseLine('[Warning] careful').level, 'WARN')
  assert.equal(parseLine('[err] short alias').level, 'ERROR')
})

test('level= prefix detection', () => {
  assert.equal(parseLine('level=warn disk almost full').level, 'WARN')
  assert.equal(parseLine('2026-11-21T08:00:00Z level="error" db down').level, 'ERROR')
})

test('leading word detection', () => {
  assert.equal(parseLine('ERROR Connection refused').level, 'ERROR')
  assert.equal(parseLine('info request served').level, 'INFO')
  assert.equal(parseLine('WARN deprecation').level, 'WARN')
  assert.equal(parseLine('FATAL out of memory').level, 'FATAL')
})

test('bare keyword fallback for untagged lines', () => {
  assert.equal(parseLine('2026-11-21 08:00:01 FATAL heap exhausted').level, 'FATAL')
  assert.equal(parseLine('some WARN somewhere deep').level, 'WARN')
})

test('unknown level for plain lines', () => {
  assert.equal(parseLine('plain text line').level, 'unknown')
  assert.equal(parseLine('').level, 'unknown')
})

test('rest strips the matched level marker', () => {
  const p = parseLine('[ERROR] boom happened')
  assert.equal(p.rest.includes('[ERROR]'), false)
  assert.match(p.rest, /boom happened/)
})

test('timestampMs parses ISO / spaced / slash formats', () => {
  assert.equal(timestampMs('2026-11-21T08:00:00Z'), Date.parse('2026-11-21T08:00:00Z'))
  assert.equal(timestampMs('2026-11-21T08:00:00.123+08:00'), Date.parse('2026-11-21T08:00:00.123+08:00'))
  assert.equal(timestampMs('2026-11-21 08:00:00 hello'), Date.parse('2026-11-21T08:00:00Z'))
  assert.equal(timestampMs('2026/11/21 08:00:00'), Date.parse('2026-11-21T08:00:00Z'))
  assert.equal(timestampMs('nothing here'), null)
  assert.equal(timestampMs('08:00:00 only time'), null, '纯时间无日期 → null')
})

test('timestampMs parses Apache bracket format with timezone', () => {
  const ms = timestampMs('[21/Nov/2026:16:00:00 +0800]')
  assert.equal(ms, Date.parse('2026-11-21T08:00:00Z'), '+0800 折算为 UTC')
})

console.log(`\n${n} passed${process.exitCode ? ', some FAILED' : ', 0 failed'}`)
