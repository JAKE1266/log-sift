/**
 * Filter pipeline — composable AND-combined predicates over parsed lines.
 *
 *   compileFilters({
 *     grep:    substring match (case-insensitive)… or a RegExp when regex:true
 *     regex:   treat grep as a regular expression (invalid pattern → throws 中文)
 *     level:   'ERROR,WARN' (enum) or '>=WARN' (threshold: DEBUG<INFO<WARN<ERROR<FATAL)
 *     from/to: 'YYYY-MM-DD[ HH:MM:SS]' — timestamp window (parse.js extracts ms)
 *     invert:  keep lines NOT matching (grep only)
 *   }) → { test(line) → bool, describe() → string[] }
 */

import { parseLine, timestampMs, LEVEL_RANK } from './parse.js'

export function compileFilters(opts = {}) {
  const filters = []

  if (opts.grep != null && opts.grep !== '') {
    if (opts.regex) {
      let re
      try {
        re = new RegExp(opts.grep, 'i')
      } catch (e) {
        const err = new Error(`正则表达式无效: ${e.message}`)
        err.status = 400
        throw err
      }
      filters.push({ name: `正则 /${opts.grep}/i`, test: (parsed) => re.test(parsed.rest) || re.test(parsed.level) })
    } else {
      const needle = String(opts.grep).toLowerCase()
      filters.push({ name: `包含 "${needle}"`, test: (parsed) => parsed.rest.toLowerCase().includes(needle) })
    }
  }

  if (opts.level != null && String(opts.level).trim() !== '') {
    const raw = String(opts.level).trim().toUpperCase()
    const threshold = raw.match(/^>=(\w+)$/)
    if (threshold) {
      const min = LEVEL_RANK[threshold[1]]
      if (min === undefined) throw badLevel(opts.level)
      filters.push({
        name: `级别 ≥ ${threshold[1]}`,
        test: (parsed) => parsed.level !== 'unknown' && LEVEL_RANK[parsed.level] >= min,
      })
    } else {
      const set = new Set(
        raw.split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
          const lv = { ERR: 'ERROR', WARNING: 'WARN' }[s] ?? s
          if (!LEVEL_RANK[lv] && lv !== 'UNKNOWN') throw badLevel(opts.level)
          return lv
        }),
      )
      filters.push({ name: `级别 ∈ ${[...set].join(',')}`, test: (parsed) => set.has(parsed.level) })
    }
  }

  const parseBoundary = (v, endOfDay) => {
    const raw = String(v ?? '').trim()
    if (!raw) return null
    // Date-only is checked FIRST: V8 leniently parses '2026-11-21Z' as
    // midnight instead of NaN, which would silently swallow the endOfDay bump.
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return Date.parse(raw + 'T00:00:00Z') + (endOfDay ? 86_399_999 : 0)
    const ms = Date.parse(raw.replace(' ', 'T') + (/([zZ]|[+-]\d{2}:?\d{2})$/.test(raw) ? '' : 'Z'))
    return Number.isNaN(ms) ? NaN : ms
  }

  const fromMs = parseBoundary(opts.from)
  const toMs = parseBoundary(opts.to, true)
  if (opts.from != null && String(opts.from).trim() !== '' && Number.isNaN(fromMs)) throw badTime(opts.from)
  if (opts.to != null && String(opts.to).trim() !== '' && Number.isNaN(toMs)) throw badTime(opts.to)
  if (fromMs != null && !Number.isNaN(fromMs)) {
    filters.push({ name: `时间 ≥ ${opts.from}`, test: (parsed) => parsed.ts != null && parsed.ts >= fromMs })
  }
  if (toMs != null && !Number.isNaN(toMs)) {
    filters.push({ name: `时间 ≤ ${opts.to}`, test: (parsed) => parsed.ts != null && parsed.ts <= toMs })
  }

  const invert = opts.invert === true
  return {
    describe: () => filters.map((f) => f.name),
    /** Test one RAW line. Filters AND-combine; invert flips the grep outcome. */
    test(line) {
      const parsed = parseLine(line)
      parsed.ts = timestampMs(line)
      let verdict = filters.every((f) => f.test(parsed))
      if (invert && filters.length) verdict = !verdict
      return verdict ? { ...parsed, line } : null
    },
  }
}

function badLevel(v) { const e = new Error(`无效级别: ${v}(可用 INFO,WARN,ERROR,… 或 >=WARN 阈值)`); e.status = 400; return e }
function badTime(v) { const e = new Error(`无效时间: ${v}(格式 YYYY-MM-DD[ HH:MM:SS])`); e.status = 400; return e }
