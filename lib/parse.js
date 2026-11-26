/**
 * Line parsing — log level detection and timestamp extraction.
 * Deliberately forgiving: real logs come in every shape, so the parser
 * tries common conventions before giving up (level = 'unknown', ts = null).
 */

const LEVELS = ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL']
const LEVEL_SET = new Set(LEVELS)

export const LEVEL_RANK = Object.fromEntries(LEVELS.map((l, i) => [l, i]))

/** WARN/ERR/FATAL aliases fold into the canonical level. */
function canonical(raw) {
  const s = String(raw ?? '').toUpperCase()
  if (LEVEL_SET.has(s)) return s
  if (s === 'ERR' || s === 'SEVERE' || s === 'CRITICAL') return 'ERROR'
  if (s === 'WARNING') return 'WARN'
  return null
}

/**
 * Extract the log level of a line. Tries, in order:
 *   1. bracketed tag      `[ERROR]` / `[error]`
 *   2. level=… prefix     `level=warn`
 *   3. leading word       `ERROR Connection refused`
 *   4. bare keyword anywhere (as last resort, e.g. `… FATAL …`)
 * Returns { level: 'INFO'|…|'unknown', rest: string }.
 */
export function parseLine(line) {
  const raw = String(line ?? '')
  let m = raw.match(/\[([a-z]+)\]/i)
  if (m) {
    const level = canonical(m[1])
    if (level) return { level, rest: raw.replace(m[0], '').trim() }
  }
  m = raw.match(/\blevel\s*[:=]\s*["']?([a-z]+)["']?/i)
  if (m) {
    const level = canonical(m[1])
    if (level) return { level, rest: raw.replace(m[0], '').trim() }
  }
  m = raw.match(/^\s*([a-z]+)\b/i)
  if (m) {
    const level = canonical(m[1])
    if (level) return { level, rest: raw.replace(m[0], '').trim() }
  }
  for (const candidate of ['FATAL', 'ERROR', 'WARN', 'WARNING', 'DEBUG', 'TRACE', 'INFO']) {
    if (raw.toUpperCase().includes(candidate)) {
      const level = canonical(candidate)
      return { level, rest: raw.trim() }
    }
  }
  return { level: 'unknown', rest: raw.trim() }
}

/**
 * Extract a timestamp (ms since epoch) from common log formats:
 *   2026-11-21T08:00:00.123Z / +08:00
 *   2026-11-21 08:00:00[.123]
 *   2026/11/21 08:00:00
 *   [21/Nov/2026:08:00:00 +0800]  (Apache style)
 * Time-only lines (08:00:00) yield null — no date to anchor to.
 */
export function timestampMs(line) {
  const raw = String(line ?? '')
  let m = raw.match(/\[(\d{2})\/([A-Za-z]{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2})\s*([+-]\d{4})?\]/)
  if (m) {
    const months = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 }
    const month = months[m[2]]
    if (month === undefined) return null
    const ms = Date.UTC(+m[3], month, +m[1], +m[4], +m[5], +m[6])
    if (m[7]) {
      const sign = m[7][0] === '-' ? -1 : 1
      const off = (+m[7].slice(1, 3)) * 60 + (+m[7].slice(3, 5))
      return ms - sign * off * 60000
    }
    return ms
  }
  m = raw.match(/(\d{4}[-/]\d{2}[-/]\d{2})[T\s](\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?)(Z|[+-]\d{2}:?\d{2})?/)
  if (m) {
    const iso = `${m[1].replace(/\//g, '-')}T${m[2]}${m[3] ?? 'Z'}`
    const ms = Date.parse(iso)
    return Number.isNaN(ms) ? null : ms
  }
  return null
}
