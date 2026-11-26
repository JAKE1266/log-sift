/**
 * log-sift server — zero dependency. Sift PASTED text (never arbitrary file
 * paths from the client) + single-file dashboard.
 *
 *   node server.js          → http://127.0.0.1:8799
 *   PORT=9000 node server.js
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { compileFilters } from './lib/filters.js'
import { sift } from './lib/sift.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT) || 8799

const json = (res, code, data) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' })
  res.end(JSON.stringify(data))
}
const readBody = (req, limit = 8e6) => new Promise((resolve, reject) => {
  let buf = ''
  req.on('data', (c) => { buf += c; if (buf.length > limit) reject(new Error('body too large')) })
  req.on('end', () => { try { resolve(buf ? JSON.parse(buf) : {}) } catch { reject(new Error('invalid JSON')) } })
  req.on('error', reject)
})

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://${req.headers.host}`)
  try {
    if (u.pathname === '/api/sift' && req.method === 'POST') {
      const body = await readBody(req)
      if (typeof body.content !== 'string') return json(res, 400, { error: '需要 content 字段(日志文本)' })
      let filters
      try {
        filters = compileFilters({
          grep: body.grep, regex: body.regex === true,
          level: body.level, from: body.from, to: body.to,
          invert: body.invert === true,
        })
      } catch (e) {
        return json(res, e.status ?? 400, { error: e.message })
      }
      const result = await sift(body.content.split(/\r?\n/), filters, {
        maxLines: Math.min(Number(body.maxLines) || 1000, 5000),
        withStats: body.stats !== false,
        keywordTop: Number(body.keywordTop) || 10,
      })
      return json(res, 200, {
        total: result.total,
        matchedCount: result.matched.length,
        stopped: result.stopped,
        matched: result.matched,
        levelStats: result.levelStats,
        keywords: result.keywords,
        describe: filters.describe(),
      })
    }
    if (u.pathname === '/' && req.method === 'GET') {
      const p = path.join(__dirname, 'public', 'index.html')
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end(fs.readFileSync(p))
    }
    return json(res, 404, { error: 'Not found' })
  } catch (e) {
    return json(res, 500, { error: e.message })
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`log-sift → http://127.0.0.1:${PORT}`)
})
process.on('SIGINT', () => { server.close(); process.exit(0) })
