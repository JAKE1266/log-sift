/**
 * Sift pipeline — reader + filters + stats in one call, for both CLI and API.
 *
 *   sift(fileOrLines, filters, opts) → {
 *     matched: [{ line, lineNo, level, ts }],   capped at maxLines
 *     total: total lines seen,
 *     levelStats: { INFO: n, ERROR: n, unknown: n, … },
 *     keywords: [[word, count], …]  top N by frequency (words ≥ minLen),
 *     stopped: bool   (maxLines reached)
 *   }
 */
import { readLines } from './reader.js'
import { parseLine, timestampMs } from './parse.js'

const KEYWORD_MIN_LEN = 4
const KEYWORD_STOP = new Set(['this', 'that', 'with', 'from', 'http', 'https', 'undefined'])

export function levelStats(lines) {
  const out = {}
  for (const line of lines) {
    const { level } = parseLine(line)
    out[level] = (out[level] ?? 0) + 1
  }
  return out
}

export function topKeywords(lines, { minLen = KEYWORD_MIN_LEN, top = 10 } = {}) {
  const freq = new Map()
  for (const line of lines) {
    for (const word of String(line).toLowerCase().split(/[^a-z0-9\u4e00-\u9fa5]+/)) {
      if (word.length < minLen || KEYWORD_STOP.has(word)) continue
      freq.set(word, (freq.get(word) ?? 0) + 1)
    }
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, top)
}

/**
 * @param {string|Iterable<string>} source — file path (streamed) or iterable of lines
 */
export async function sift(source, filters, { maxLines = 1000, withStats = true, keywordTop = 10 } = {}) {
  const matched = []
  const seen = []
  let total = 0
  let stopped = false

  const consumeLine = (line) => {
    total++
    seen.push(line)
    if (filters && filters.test) {
      const parsed = filters.test(line)
      if (!parsed) return
      if (matched.length < maxLines) matched.push({ line, lineNo: total, level: parsed.level, ts: parsed.ts })
      else if (matched.length === maxLines) stopped = true
    } else if (matched.length < maxLines) {
      matched.push({ line, lineNo: total, level: parseLine(line).level, ts: timestampMs(line) })
    }
  }

  let readResult = { lines: 0, stopped: false }
  if (typeof source === 'string') {
    readResult = await readLines(source, async (line) => {
      consumeLine(line)
      return stopped ? 'stop' : undefined
    })
  } else {
    for (const line of source) {
      consumeLine(line)
      if (stopped) break
    }
    readResult.lines = total
  }

  const statsLines = withStats ? seen : matched.map((m) => m.line)
  return {
    matched,
    total: readResult.lines || total,
    levelStats: withStats ? levelStats(statsLines) : null,
    keywords: withStats ? topKeywords(statsLines, { top: keywordTop }) : null,
    stopped,
  }
}
