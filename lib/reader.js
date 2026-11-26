/**
 * Streaming line reader — constant memory by construction (node:readline
 * over a read stream). The consumer sees lines one at a time; nothing
 * accumulates unless the consumer accumulates it.
 *
 *   readLines(file, onLine) → { lines, stopped }
 *     onLine(line, lineNumber) returns:
 *       false / 'stop'  → stop reading early (count reflects what was seen)
 *       anything else   → keep going
 *
 * Tail following (watch mode) lives in tail.js — same line iteration, but
 * re-opens growth from the last byte offset.
 */
import fs from 'node:fs'
import readline from 'node:readline'

export const STOP = Symbol('log-sift.stop')

export async function readLines(file, onLine) {
  const stream = fs.createReadStream(file, { encoding: 'utf8' })
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity })
  let n = 0
  let stopped = false
  try {
    for await (const line of rl) {
      n++
      const verdict = await onLine(line, n)
      if (verdict === false || verdict === STOP) { stopped = true; break }
    }
  } finally {
    rl.close()
    stream.close()
  }
  return { lines: n, stopped }
}

/**
 * Watch a file for growth: polls size every pollMs and streams ONLY the new
 * bytes as lines (position tracked). Handles truncation (size < position →
 * restart from 0). Returns a controller: { stop() }.
 * @param {string} file
 * @param {(line: string, lineNumber: number) => void} onLine
 * @param {object} opts { pollMs = 500, maxLines = Infinity, now/sleep injectable }
 */
export async function watchLines(file, onLine, { pollMs = 500, maxLines = Infinity, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let position = fs.existsSync(file) ? fs.statSync(file).size : 0
  let lineNo = 0
  let stopped = false
  let seenBytes = 0

  const pump = () => {
    if (!fs.existsSync(file)) return
    const size = fs.statSync(file).size
    if (size < position) position = 0 // truncated → restart
    if (size === position) return
    const stream = fs.createReadStream(file, { encoding: 'utf8', start: position })
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity })
    return new Promise((resolve) => {
      rl.on('line', (line) => {
        if (stopped || lineNo >= maxLines) { rl.close(); stream.close(); return resolve() }
        position += Buffer.byteLength(line, 'utf8') + 1 // +1 for the newline
        seenBytes += Buffer.byteLength(line, 'utf8') + 1
        lineNo++
        onLine(line, lineNo)
      })
      rl.on('close', resolve)
      rl.on('error', () => resolve())
    })
  }

  const loop = async () => {
    while (!stopped && lineNo < maxLines) {
      await pump()
      if (stopped || lineNo >= maxLines) break
      await sleep(pollMs)
    }
  }
  const running = loop()
  return {
    stop() { stopped = true },
    get lines() { return lineNo },
    done: running,
  }
}
