/**
 * 共享的小工具：原子写、日期、对话清洗、敏感信息遮盖。
 * 这个子系统只写 STATE_DIR/mind/，不动旧 memories.json / traits.json。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync, chmodSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { dirname } from 'node:path'

const pad2 = (n) => String(n).padStart(2, '0')

export function atomicWrite(file, text) {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`
  writeFileSync(tmp, text, { encoding: 'utf8', mode: 0o600 })
  try {
    renameSync(tmp, file)
  } catch (err) {
    // Windows 上目标被短暂占用时，退回 unlink + rename
    try {
      unlinkSync(file)
    } catch {}
    try {
      renameSync(tmp, file)
    } catch (err2) {
      try {
        unlinkSync(tmp)
      } catch {}
      throw err2
    }
  }
  try {
    chmodSync(file, 0o600)
  } catch {}
}

export function atomicWriteJson(file, value) {
  atomicWrite(file, JSON.stringify(value, null, 2))
}

export function readJson(file, fallback) {
  try {
    if (!existsSync(file)) return fallback
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

export function localParts(ms) {
  const d = new Date(ms)
  return {
    y: d.getFullYear(),
    m: d.getMonth() + 1,
    d: d.getDate(),
    hh: d.getHours(),
    mm: d.getMinutes(),
    ss: d.getSeconds(),
  }
}

/** 逻辑日期：凌晨 boundaryHour 点前仍算前一天。 */
export function dayKey(ms = Date.now(), boundaryHour = 0) {
  const d = new Date(ms - boundaryHour * 3600_000)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

export function addDays(key, delta) {
  const [y, m, d] = String(key).split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + delta))
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`
}

export function isDayKey(key) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(key || ''))
}

/** 逻辑日期对应的本地 [start, end) 毫秒。 */
export function dayBounds(key, boundaryHour = 0) {
  const [y, m, d] = String(key).split('-').map(Number)
  const start = new Date(y, m - 1, d, boundaryHour, 0, 0, 0).getTime()
  const next = addDays(key, 1)
  const [ny, nm, nd] = next.split('-').map(Number)
  const end = new Date(ny, nm - 1, nd, boundaryHour, 0, 0, 0).getTime()
  return { start, end }
}

export function clockLabel(ms) {
  const p = localParts(ms)
  return `${pad2(p.hh)}:${pad2(p.mm)}`
}

export function stampForFile(ms = Date.now()) {
  const p = localParts(ms)
  return `${p.y}${pad2(p.m)}${pad2(p.d)}-${pad2(p.hh)}${pad2(p.mm)}${pad2(p.ss)}`
}

/** 日志里只取给人看的文本；去掉 DSH 注入的提醒块，保留正文。 */
export function sanitizeDialogueText(raw) {
  let s = String(raw ?? '').replace(/\r\n?/g, '\n')
  s = s.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/gi, '\n')
  s = s.replace(/<system-reminder>[\s\S]*$/i, '\n')
  // <acp ...>正文</acp>：只脱标签，不吞正文
  s = s.replace(/<\/?acp\b[^>]*>/gi, '')
  s = s.replace(/<acp-result\b[^>]*>[\s\S]*?<\/acp-result>/gi, '')
  s = s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  return s
}

export function clip(text, max) {
  const s = String(text ?? '')
  if (s.length <= max) return s
  return s.slice(0, max) + '…[截断]'
}

/** 总结结果里挡一道：明显像凭据/证件号的内容不落进记忆册。 */
export function redactSensitive(text) {
  let s = String(text ?? '')
  s = s.replace(/\b(sk|sk-proj|sk-ant|ghp|gho|xox[baprs])[-_][A-Za-z0-9_-]{12,}\b/g, '[已隐去凭据]')
  s = s.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, '[已隐去凭据]')
  s = s.replace(/(?<!\d)\d{17}[\dXx](?!\d)/g, '[已隐去证件号]')
  s = s.replace(/(?<!\d)\d{16,19}(?!\d)/g, '[已隐去长号码]')
  s = s.replace(/(密码|口令|password|passwd|api[_-]?key|secret|token)\s*(是|为|:|：|=)\s*\S{4,}/gi, '$1$2[已隐去]')
  return s
}

export function normalizeForCompare(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[，。！？、；：,.!?;:'"“”‘’（）()【】\[\]—\-…~～]/g, '')
}

export function htmlEscape(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function fmtLocal(ms) {
  if (!ms) return ''
  const p = localParts(ms)
  return `${p.y}-${pad2(p.m)}-${pad2(p.d)} ${pad2(p.hh)}:${pad2(p.mm)}`
}

export function tokenFromQuery(req) {
  try {
    return new URL(req.url || '/', 'http://localhost').searchParams.get('token') || ''
  } catch {
    return ''
  }
}

export async function readBodyLimited(req, limit = 16384) {
  return await new Promise((resolve, reject) => {
    let raw = ''
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('请求体过大'))
        try {
          req.destroy()
        } catch {}
        return
      }
      raw += chunk.toString('utf8')
    })
    req.on('end', () => resolve(raw))
    req.on('error', reject)
  })
}
