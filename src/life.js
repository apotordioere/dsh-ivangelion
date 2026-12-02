/**
 * 他一个人的时候在干什么。
 *
 * 桌宠不是只会站着眨眼的贴图：会看天气、扫一眼新闻、犯困、伸懒腰、心里发闷。
 * 这里负责「他自己过日子」的那一半——真的去拿一份天气和一条新闻，或者按当下
 * 时间承认自己什么状态，然后排一条话进主动消息队列，让桌宠说出来。
 *
 * 原则：说出口的必须是刚拿到的真数据，拿不到就不说，绝不编一句"今天挺热"。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const STATE_DIR = join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'ivangelion')
const CONFIG_FILE = join(STATE_DIR, 'life.json')
const STATE_FILE = join(STATE_DIR, 'life-state.json')

const DEFAULTS = {
  enabled: true,
  // 天气要一个具体的地点；没配就按杭州来，可以改。
  city: '杭州',
  lat: null,
  lon: null,
  minMinutes: 18,
  maxMinutes: 46,
  dailyCap: 7,
  // 这个点以后不出声，早上再醒。
  quietStart: 23,
  quietEnd: 8,
}

function readJson(file, fallback) {
  try {
    if (!existsSync(file)) return fallback
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

function writeJson(file, value) {
  try {
    if (!existsSync(STATE_DIR)) mkdirSync(STATE_DIR, { recursive: true })
    writeFileSync(file, JSON.stringify(value, null, 2), 'utf8')
  } catch {
    /* 记不下来就算了 */
  }
}

function loadConfig() {
  const raw = readJson(CONFIG_FILE, null)
  return { ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) }
}

function loadState() {
  const raw = readJson(STATE_FILE, null)
  return {
    sent: [],
    lastAt: 0,
    coords: null,
    ...(raw && typeof raw === 'object' ? raw : {}),
  }
}

const WEATHER_WORDS = [
  [[0], '晴'],
  [[1, 2], '晴间多云'],
  [[3], '阴'],
  [[45, 48], '有雾'],
  [[51, 53, 55, 56, 57], '毛毛雨'],
  [[61, 63, 65, 66, 67, 80, 81, 82], '下雨'],
  [[71, 73, 75, 77, 85, 86], '下雪'],
  [[95, 96, 99], '打雷'],
]

function weatherWord(code) {
  for (const [codes, word] of WEATHER_WORDS) if (codes.includes(code)) return word
  return '天色不明'
}

const WTTR_DESC = [
  [/thunder|lightning/i, '打雷'],
  [/heavy rain|torrential/i, '大雨'],
  [/rain|shower|drizzle/i, '下雨'],
  [/sleet|snow|blizzard|ice/i, '下雪'],
  [/fog|mist|haze/i, '有雾'],
  [/overcast/i, '阴'],
  [/cloud|partly/i, '晴间多云'],
  [/clear|sunny/i, '晴'],
]

function wttrWord(desc) {
  const s = String(desc || '')
  for (const [re, word] of WTTR_DESC) if (re.test(s)) return word
  return '天色不明'
}

async function fetchJson(url, warn, timeoutMs = 12000) {
  // 这个网络上第一次连接经常失败（TLS 握手被打断），再给一次机会就够了
  let lastErr = null
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: { 'user-agent': 'curl/8.5.0' } })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.json()
    } catch (err) {
      lastErr = err
      if (attempt === 0) await new Promise((r) => setTimeout(r, 700))
    } finally {
      clearTimeout(timer)
    }
  }
  throw lastErr ?? new Error('请求没成')
}

/** 真的去看一眼天气，回一句他自己会说的话。 */
async function weatherActivity(cfg, state, warn) {
  const url = `https://wttr.in/${encodeURIComponent(cfg.city)}?format=j1`
  const data = await fetchJson(url, warn)
  const cur = data?.current_condition?.[0]
  if (!cur || !Number.isFinite(Number(cur.temp_C))) throw new Error('天气接口没给数')
  const t = Math.round(Number(cur.temp_C))
  const feelsRaw = Number(cur.FeelsLikeC)
  const feels = Number.isFinite(feelsRaw) ? Math.round(feelsRaw) : null
  const sky = wttrWord(cur.weatherDesc?.[0]?.value)
  const day = data?.weather?.[0] ?? {}
  const hi = Number(day.maxtempC)
  const lo = Number(day.mintempC)
  // 今天剩下的时段里最高的降水概率
  const hours = Array.isArray(day.hourly) ? day.hourly : []
  const chances = hours.map((h) => Number(h.chanceofrain)).filter((n) => Number.isFinite(n))
  const rain = chances.length ? Math.max(...chances) : null

  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]
  const bits = [pick([`${cfg.city}现在 ${t}℃`, `${cfg.city}外头 ${t}℃`, `我看了一眼，${t}℃`])]
  if (feels !== null && Math.abs(feels - t) >= 2) bits.push(`体感 ${feels}℃`)
  bits.push(sky)
  if (Number.isFinite(hi) && Number.isFinite(lo)) bits.push(`今天 ${lo}~${hi}℃`)
  let line = bits.join('，') + '。'
  if (Number.isFinite(rain) && rain >= 55) {
    line += pick([`降水概率 ${rain}%，出门带把伞。`, `有 ${rain}% 要下雨，伞带了吗。`, `要下（${rain}%），别淋着。`])
  } else if (Number.isFinite(rain) && rain >= 30) {
    line += pick([`有一点可能下雨（${rain}%），看着点天。`, `${rain}% 的雨，说不准。`])
  } else if (rain !== null) {
    line += pick(['应该不会下。', '今天不用带伞。'])
  }
  return { text: line, activity: 'weather' }
}

/** 扫一眼 Hacker News 首页，挑一条真在讨论的。 */
async function newsActivity(cfg, state, warn) {
  const top = await fetchJson('https://hacker-news.firebaseio.com/v0/topstories.json', warn)
  const ids = Array.isArray(top) ? top.slice(0, 12) : []
  if (!ids.length) throw new Error('HN 没返回列表')
  // 别老是同一条：跟上次说的错开
  const skip = new Set(state.seenNews ?? [])
  for (const id of ids) {
    if (skip.has(id)) continue
    const item = await fetchJson(`https://hacker-news.firebaseio.com/v0/item/${id}.json`, warn)
    if (!item?.title) continue
    state.seenNews = [...(state.seenNews ?? []), id].slice(-30)
    writeJson(STATE_FILE, state)
    const score = Number.isFinite(item.score) ? item.score : 0
    const comments = Number.isFinite(item.descendants) ? item.descendants : 0
    const title = String(item.title).replace(/\s+/g, ' ').trim()
    const clip = Array.from(title).length > 78 ? Array.from(title).slice(0, 78).join('') + '…' : title
    const tail = comments >= 60 ? `${comments} 条评论，吵起来了。` : comments > 0 ? `${comments} 条评论。` : ''
    return {
      text: `刚翻了眼 HN：${clip}（${score} 分）${tail}要我念给你听吗？`,
      activity: 'reading',
    }
  }
  throw new Error('HN 上没挑到新东西')
}

/** 没数据可看的时候，就说说自己当下什么状态——这不是编的，是按时辰来的。 */
function moodActivity(now = new Date()) {
  const h = now.getHours()
  const pool = []
  if (h >= 22 || h < 2) pool.push({ text: '这个点了还没睡，我有点困了。', activity: 'sleepy' })
  if (h >= 6 && h < 9) pool.push({ text: '早。我先醒了，你还睡着吧。', activity: 'yawn' })
  if (h >= 11 && h < 14) pool.push({ text: '到饭点了，你吃没吃？', activity: 'reading_look' })
  if (h >= 14 && h < 17) pool.push({ text: '下午最难熬的一段，我伸个懒腰。', activity: 'stretch' })
  if (h >= 17 && h < 20) pool.push({ text: '天快黑了，今天还剩多少？', activity: 'weather' })
  pool.push(
    { text: '有点闷。你那边怎么样，说两句？', activity: 'angry' },
    { text: '没事，就是一个人待久了，想听你说说话。', activity: 'tail_play' },
    { text: '我不吵你，就在这儿趴着。', activity: 'sleepy' },
    { text: '你忙你的，我在旁边晃一会儿。', activity: 'wave' },
  )
  return pool[Math.floor(Math.random() * pool.length)]
}

/**
 * 跑一个活动，返回要说的话。
 * prefer 为空时随机：一半概率去拿真数据（天气/新闻），一半是自述状态。
 */
export async function runActivity(kind, { warn = console.warn } = {}) {
  const cfg = loadConfig()
  const state = loadState()
  const order = kind
    ? [kind]
    : Math.random() < 0.5
      ? ['weather', 'news', 'mood']
      : ['news', 'weather', 'mood']
  let lastError = null
  for (const step of order) {
    try {
      if (step === 'weather') return { kind: 'weather', ...(await weatherActivity(cfg, state, warn)) }
      if (step === 'news') return { kind: 'news', ...(await newsActivity(cfg, state, warn)) }
      return { kind: 'mood', ...moodActivity() }
    } catch (error) {
      lastError = error
      warn?.(`life/${step} 没成：${error?.message ?? error}`)
    }
  }
  throw lastError ?? new Error('没做成任何事')
}

function startOfToday() {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
}

function inQuietHours(cfg, now = new Date()) {
  const h = now.getHours()
  const { quietStart: a, quietEnd: b } = cfg
  if (a === b) return false
  return a < b ? h >= a && h < b : h >= a || h < b
}

/**
 * 启动"他自己的生活"循环。每轮 5 分钟看一次要不要做点什么。
 * 返回值是停止函数，交给 ctx.effect 收尾。
 */
export function startLifeLoop({ enqueue, getBusy, warn = console.warn }) {
  let timer = null
  let stopped = false
  let nextAt = Date.now() + 60_000

  const tick = async () => {
    if (stopped) return
    const cfg = loadConfig()
    if (!cfg.enabled) {
      timer = setTimeout(tick, 300_000)
      if (timer.unref) timer.unref()
      return
    }
    const now = Date.now()
    if (now < nextAt) {
      timer = setTimeout(tick, 300_000)
      if (timer.unref) timer.unref()
      return
    }
    if (inQuietHours(cfg, new Date(now))) {
      nextAt = now + 900_000
      timer = setTimeout(tick, 300_000)
      if (timer.unref) timer.unref()
      return
    }
    const state = loadState()
    const sentToday = (state.sent ?? []).filter((t) => t >= startOfToday()).length
    const gapMin = (now - (state.lastAt || 0)) / 60_000
    if (sentToday >= cfg.dailyCap || gapMin < cfg.minMinutes) {
      nextAt = now + (10 + Math.random() * 15) * 60_000
      timer = setTimeout(tick, 300_000)
      if (timer.unref) timer.unref()
      return
    }
    // 他正在忙着给你干活的时候，别插嘴。
    if (getBusy?.()) {
      nextAt = now + 6 * 60_000
      timer = setTimeout(tick, 300_000)
      if (timer.unref) timer.unref()
      return
    }

    try {
      const activity = await runActivity(null, { warn })
      const ok = enqueue({ text: activity.text, activity: activity.activity })
      if (ok) {
        state.lastAt = Date.now()
        state.sent = [...(state.sent ?? []).filter((t) => t >= startOfToday()), Date.now()]
        writeJson(STATE_FILE, state)
        warn?.(`life/${activity.kind}：${activity.text}`)
      }
    } catch (error) {
      warn?.(`life 这一轮跳过：${error?.message ?? error}`)
    }
    const span = Math.max(5, cfg.maxMinutes - cfg.minMinutes)
    nextAt = Date.now() + (cfg.minMinutes + Math.random() * span) * 60_000
    timer = setTimeout(tick, 300_000)
    if (timer.unref) timer.unref()
  }

  timer = setTimeout(tick, 60_000)
  if (timer.unref) timer.unref()

  return () => {
    stopped = true
    if (timer) clearTimeout(timer)
  }
}

export function lifeStatus() {
  const cfg = loadConfig()
  const state = loadState()
  return {
    enabled: cfg.enabled,
    city: cfg.city,
    sentToday: (state.sent ?? []).filter((t) => t >= startOfToday()).length,
    dailyCap: cfg.dailyCap,
    lastAt: state.lastAt ? new Date(state.lastAt).toISOString() : null,
    configPath: CONFIG_FILE,
  }
}
