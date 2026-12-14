/**
 * 桌宠通道的凭据。
 *
 * 为什么需要：DSH 升级后 WebRoute 的 auth 默认是 required，原来匿名可读的
 * /ivan-pet/state、/ivan-pet/last-done、/ivan-pet/balance 一律 401，
 * 桌宠的余额牌和完成气泡就都空了（余额牌显示「读不到」）。
 *
 * 这里不把路由整体改成 anonymous —— 那等于把余额和任务状态向任意本机进程敞开。
 * 改为：宿主在状态目录写一枚随机令牌（仅当前用户可读），桌宠进程拿同一枚令牌、
 * 带 x-ivan-token 请求头；不匹配就 deny（403），不产生匿名放行。
 * 桌宠由宿主拉起，令牌同时通过 -Token 参数交给它，文件只是第二条路径，
 * 免得宿主某个时刻写不进磁盘就把桌宠整个锁死。
 */
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { STATE_DIR } from './state-dir.js'

const TOKEN_FILE = join(STATE_DIR, 'pet.token')
const HEADER = 'x-ivan-token'

let fallback = null

/** 只读文件：内容必须是 64 位十六进制，否则当作没有。 */
export function readPetToken() {
  try {
    const saved = readFileSync(TOKEN_FILE, 'utf8').trim()
    if (/^[0-9a-f]{64}$/.test(saved)) return saved
  } catch {
    // 文件不存在或读不了，交给调用方决定
  }
  return null
}

/** 读不到就生成并落盘；写盘失败也不抛，把错误交回去让人记日志。 */
export function ensurePetToken() {
  const existing = readPetToken()
  if (existing) {
    fallback = existing
    return { token: existing, error: null }
  }
  // 写不进去时也要保持稳定：每次请求都换一枚新令牌，桌宠永远对不上
  if (!fallback) fallback = randomBytes(32).toString('hex')
  const token = fallback
  try {
    if (!existsSync(STATE_DIR)) mkdirSync(STATE_DIR, { recursive: true })
    writeFileSync(TOKEN_FILE, token + '\n', { mode: 0o600 })
    return { token, error: null }
  } catch (error) {
    return { token, error }
  }
}

/** 当前有效的令牌：以磁盘为准（桌宠重启后读的是文件），没有就临时生成一个。 */
export function petToken() {
  const fromDisk = readPetToken()
  if (fromDisk) {
    fallback = fromDisk
    return fromDisk
  }
  return ensurePetToken().token
}

function headerValue(request) {
  const headers = request?.headers
  if (!headers) return undefined
  const raw = typeof headers.get === 'function' ? headers.get(HEADER) : headers[HEADER]
  return Array.isArray(raw) ? raw[0] : raw
}

/** 同步 auth 选择器：令牌对得上才放行，否则直接拒绝。 */
export function petAuth(request) {
  const value = headerValue(request)
  return typeof value === 'string' && value !== '' && value === petToken() ? 'anonymous' : 'deny'
}

export const PET_TOKEN_FILE = TOKEN_FILE
