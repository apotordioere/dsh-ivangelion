/**
 * 状态目录的唯一解析点。
 *
 * 为什么要有这个文件：原来四个文件各写一遍状态目录
 * （index.js / src/life.js / src/memory/db.js / src/memory/proactive.js），
 * 其中 db.js 连 APPDATA 环境变量都没看、直接拼 homedir。后果是搬目录时要改四处，
 * 漏一处就出现「人设在新目录、记忆在旧目录」这种精神分裂。
 *
 * 解析顺序：
 *   1. IVANGELION_HOME 环境变量（显式指定，最高优先）
 *   2. ~/.dsh/ivangelion-home 指针文件，内容一行绝对路径（换机器/换盘只改这一行）
 *   3. 老位置 %APPDATA%\ivangelion（没配过就是它，向后兼容）
 *
 * 现在的值：D:\torso\.ivangelion —— 放在工作区里，为的是让无头定时会话
 * （cwd=D:\torso，跑在 workspace-write 沙箱）能直接读写它，不必为 C 盘开权限。
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, isAbsolute } from 'node:path'

/** 老位置，永远保留：搬走之后它还能被用来找备份、做回滚。 */
export const LEGACY_STATE_DIR = join(
  process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'),
  'ivangelion',
)

const POINTER_FILE = join(homedir(), '.dsh', 'ivangelion-home')

function readPointer() {
  try {
    if (!existsSync(POINTER_FILE)) return null
    const line = readFileSync(POINTER_FILE, 'utf8')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find((s) => s && !s.startsWith('#'))
    if (!line) return null
    return isAbsolute(line) ? line : null
  } catch {
    return null
  }
}

export const STATE_DIR = process.env.IVANGELION_HOME || readPointer() || LEGACY_STATE_DIR

/** 用之前叫一次，省得每个调用点都自己 mkdir。 */
export function ensureStateDir() {
  if (!existsSync(STATE_DIR)) mkdirSync(STATE_DIR, { recursive: true })
  return STATE_DIR
}
