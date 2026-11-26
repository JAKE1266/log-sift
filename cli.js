#!/usr/bin/env node
/**
 * log-sift CLI — zero-dependency log filter/highlighter.
 *
 *   log-sift <file> [选项]
 *     --grep TEXT        子串过滤(大小写不敏感)
 *     --regex RE         正则过滤(优先于 --grep)
 *     --level INFO,WARN  级别枚举,或 >=WARN 阈值
 *     --from / --to      时间范围 YYYY-MM-DD[ HH:MM:SS]
 *     --invert           反选(排除匹配行)
 *     --tail             跟随文件增长(轮询)
 *     --stats            附带级别分布与关键词统计
 *     --max-lines N      输出上限(默认 1000)
 *     --numbers          输出带行号
 *     --json             JSON 输出
 *
 * 退出码:有匹配 0,无匹配 1。
 */
import fs from 'node:fs'
import { compileFilters } from './lib/filters.js'
import { sift } from './lib/sift.js'
import { watchLines } from './lib/reader.js'

function usage() {
  return [
    'log-sift — 零依赖日志过滤/高亮',
    '',
    '用法:',
    '  log-sift <file> [选项]',
    '',
    '选项:',
    '  --grep TEXT      子串过滤(大小写不敏感)',
    '  --regex RE       正则过滤(与 --grep 二选一)',
    '  --level LEVELS   "INFO,WARN" 枚举,或 ">=WARN" 阈值',
    '  --from / --to    时间范围 YYYY-MM-DD[ HH:MM:SS]',
    '  --invert         反选',
    '  --tail           跟随文件增长',
    '  --stats          附带统计',
    '  --max-lines N    输出上限(默认 1000)',
    '  --numbers        输出带行号',
    '  --json           JSON 输出',
    '',
    '退出码:有匹配 0,无匹配 1。',
  ].join('\n')
}

function parseArgv(argv) {
  const pos = []
  const opts = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const key = a.slice(2)
      const next = argv[i + 1]
      if (next !== undefined && !next.startsWith('--')) { opts[key] = next; i++ }
      else opts[key] = true
    } else pos.push(a)
  }
  return { pos, opts }
}

function buildFilters(opts) {
  return compileFilters({
    grep: opts.grep ?? opts.regex,
    regex: opts.regex != null && opts.regex !== true && opts.regex !== '',
    level: opts.level,
    from: opts.from,
    to: opts.to,
    invert: opts.invert === true,
  })
}

export async function main(argv = process.argv.slice(2)) {
  const { pos, opts } = parseArgv(argv)
  const file = pos[0]
  if (!file || opts.help) { console.log(usage()); return file ? 0 : 1 }
  if (!fs.existsSync(file)) throw new Error(`文件不存在: ${file}`)

  const filters = buildFilters(opts)
  const maxLines = Number(opts['max-lines']) || 1000
  const numbers = opts.numbers === true

  const printMatched = (m) => {
    const prefix = numbers ? `${String(m.lineNo).padStart(6, ' ')}  ` : ''
    return prefix + m.line
  }

  if (opts.tail) {
    let matched = 0
    const w = await watchLines(file, (line) => {
      const parsed = filters.test(line)
      if (parsed) {
        matched++
        console.log(printMatched({ lineNo: parsed.lineNo ?? w?.lines, line }))
      }
    }, { pollMs: 500, maxLines: Infinity })
    console.error(`[--tail] 跟随中,Ctrl+C 退出`)
    return 0
  }

  const result = await sift(file, filters, { maxLines, withStats: opts.stats === true })

  if (opts.json) {
    const out = {
      file, total: result.total, matchedCount: result.matched.length, stopped: result.stopped,
      matched: result.matched,
      ...(opts.stats === true ? { levelStats: result.levelStats, keywords: result.keywords } : {}),
    }
    console.log(JSON.stringify(out, null, 2))
  } else {
    for (const m of result.matched) console.log(printMatched(m))
    if (result.stopped) console.error(`(--max-lines ${maxLines} 已达上限,结果截断)`)
    if (opts.stats === true) {
      const ls = Object.entries(result.levelStats ?? {}).map(([k, v]) => `${k}:${v}`).join(' · ')
      console.error(`\n[统计] 总行 ${result.total} · ${ls || '无'}`)
      const kw = (result.keywords ?? []).map(([w, c]) => `${w}×${c}`).slice(0, 10).join(' ')
      if (kw) console.error(`[高频词] ${kw}`)
    }
  }
  return result.matched.length > 0 ? 0 : 1
}

if (process.argv[1] && process.argv[1].endsWith('cli.js')) {
  main().then(
    (code) => { process.exitCode = code },
    (e) => { console.error(`错误: ${e.message}`); process.exitCode = 1 },
  )
}
