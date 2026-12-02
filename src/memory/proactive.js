/**
 * Proactive messaging system
 * Decides when Ivan should initiate conversation
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { getDatabase } from './db.js'
import { listMemories } from './crud.js'
import { getPersonalityTraits } from './personality.js'
import {
  REMINDER_IMPORTANCE_THRESHOLD,
  MISS_YOU_DAYS,
  MAX_DAILY_MESSAGES,
  MIN_MESSAGE_INTERVAL_HOURS
} from './types.js'

/**
 * Check if we should send a proactive message
 * Returns { shouldSend: boolean, type: string, reason: string, content: object }
 */
export function checkProactiveMessage() {
  const db = getDatabase()
  const traits = getPersonalityTraits()
  const now = new Date()
  
  // Check daily message quota
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString()
  const sentToday = db.prepare(`
    SELECT COUNT(*) as count FROM proactive_messages
    WHERE timestamp >= ? AND delivered = 1
  `).get(todayStart).count
  
  if (sentToday >= MAX_DAILY_MESSAGES) {
    return { shouldSend: false, reason: 'daily_quota_exceeded' }
  }
  
  // Check minimum interval since last message
  const lastMessage = db.prepare(`
    SELECT timestamp FROM proactive_messages
    WHERE delivered = 1
    ORDER BY timestamp DESC LIMIT 1
  `).get()
  
  if (lastMessage) {
    const hoursSince = (now - new Date(lastMessage.timestamp)) / (1000 * 60 * 60)
    if (hoursSince < MIN_MESSAGE_INTERVAL_HOURS) {
      return { shouldSend: false, reason: 'too_soon_since_last' }
    }
  }
  
  // Priority 1: High-importance reminders (importance >= 4)
  const importantMemories = listMemories({
    limit: 10
  }).filter(m => m.importance >= REMINDER_IMPORTANCE_THRESHOLD)
  
  if (importantMemories.length > 0 && Math.random() < 0.3) {
    // Pick one to remind about
    const memory = importantMemories[0]
    return {
      shouldSend: true,
      type: 'reminder',
      reason: 'important_memory',
      content: {
        memory_id: memory.id,
        title: memory.title,
        importance: memory.importance
      }
    }
  }
  
  // Priority 2: "Miss you" message (7+ days inactive)
  const lastInteraction = db.prepare(`
    SELECT MAX(created_at) as last_time FROM memories
  `).get()
  
  if (lastInteraction && lastInteraction.last_time) {
    const daysSince = (now - new Date(lastInteraction.last_time)) / (1000 * 60 * 60 * 24)
    if (daysSince >= MISS_YOU_DAYS) {
      return {
        shouldSend: true,
        type: 'miss_you',
        reason: 'long_absence',
        content: {
          days_absent: Math.floor(daysSince)
        }
      }
    }
  }
  
  // Priority 3: Personality change notification
  const recentChanges = db.prepare(`
    SELECT * FROM personality_history
    WHERE timestamp >= datetime('now', '-1 day')
    ORDER BY timestamp DESC
  `).all()
  
  if (recentChanges.length > 0) {
    const significantChange = recentChanges.find(c => 
      Math.abs(c.new_value - c.old_value) >= 0.1
    )
    
    if (significantChange) {
      return {
        shouldSend: true,
        type: 'personality_change',
        reason: 'significant_trait_change',
        content: {
          trait: significantChange.trait_name,
          old_value: significantChange.old_value,
          new_value: significantChange.new_value,
          reason: significantChange.reason
        }
      }
    }
  }
  
  // Priority 4: Curiosity-driven chat (based on curiosity trait)
  const curiosityValue = traits[`curiosity`]?.value || 0.5
  const curiosityThreshold = 0.7
  
  if (curiosityValue >= curiosityThreshold && Math.random() < (curiosityValue - curiosityThreshold)) {
    // Find an interesting recent memory to comment on
    const recentMemories = listMemories({ limit: 20 })
    if (recentMemories.length > 0) {
      const memory = recentMemories[Math.floor(Math.random() * Math.min(5, recentMemories.length))]
      return {
        shouldSend: true,
        type: 'curiosity_chat',
        reason: 'curious_about_recent_topic',
        content: {
          memory_id: memory.id,
          title: memory.title,
          type: memory.type
        }
      }
    }
  }
  
  return { shouldSend: false, reason: 'no_trigger_met' }
}

/**
 * Record that a proactive message was sent
 */
export function recordProactiveMessage(type) {
  const db = getDatabase()
  db.prepare(`
    INSERT INTO proactive_messages (timestamp, message_type, delivered)
    VALUES (?, ?, 1)
  `).run(new Date().toISOString(), type)
}

/**
 * Get proactive message statistics
 */
export function getProactiveStats() {
  const db = getDatabase()

  // 全部在 JS 里统计：JSON 存储层的 SQL 聚合不可靠（GROUP BY / COUNT 返回形状不一致）
  const rows = db.prepare('SELECT * FROM proactive_messages').all() || []
  const delivered = rows.filter(r => Number(r.delivered) === 1)

  const today = new Date()
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()
  const sentToday = delivered.filter(r => {
    const t = new Date(r.timestamp).getTime()
    return Number.isFinite(t) && t >= todayStart
  }).length

  const byType = {}
  for (const row of delivered) {
    const key = row.message_type || 'unknown'
    byType[key] = (byType[key] || 0) + 1
  }

  return {
    total: delivered.length,
    sentToday,
    remainingToday: Math.max(0, MAX_DAILY_MESSAGES - sentToday),
    byType
  }
}

const QUEUE_DIR = join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'ivangelion')
const QUEUE_FILE = join(QUEUE_DIR, 'proactive-queue.json')

function readQueue() {
  try {
    if (!existsSync(QUEUE_FILE)) return []
    const raw = readFileSync(QUEUE_FILE, 'utf8')
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

function writeQueue(arr) {
  try {
    if (!existsSync(QUEUE_DIR)) mkdirSync(QUEUE_DIR, { recursive: true })
    writeFileSync(QUEUE_FILE, JSON.stringify(arr.slice(-5), null, 2), 'utf8')
  } catch {
    /* 写不进去就算了，别吵 */
  }
}

export function formatProactiveMessage(decision) {
  if (!decision || typeof decision !== 'object') return null
  const clean = value => Array.from(String(value ?? '').replace(/[\r\n\t\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 36).join('')
  const title = clean(decision.content?.title)
  switch (decision.type) {
    case 'reminder': return title ? `哥，我还记着你提过「${title}」。这件事还需要我继续帮你留意吗？` : '哥，我记着有件重要的事。它还需要我继续帮你留意吗？'
    case 'miss_you': return '哥，好一阵子没在 Ivangelion 里留下新的记忆了。最近还好吗？不急着回，我就是想起这件事来问一句。'
    case 'personality_change': return '哥，我最近在调整自己的表达方式。你觉得我哪一点更接近你期待的样子，或者还差在哪儿？'
    case 'curiosity_chat': return title ? `哥，之前聊到「${title}」我还记着。后来你是怎么想的？` : '哥，前面有件事我还想接着听你说。你有空再讲就好。'
    default: return null
  }
}

/** 把一条主动消息排进队列，等桌宠来取 */
export function enqueueProactiveMessage(payload) {
  const text = typeof payload === 'string' ? payload : formatProactiveMessage(payload)
  if (!text) return false
  const q = readQueue()
  q.push({ text: String(text), at: new Date().toISOString() })
  writeQueue(q)
  return true
}

/**
 * 他自己过日子产生的消息：带一个 activity，桌宠据此换动作。
 * text 已经是成品句子（life.js 拿真数据拼好的），这里不再改写。
 */
export function enqueueLifeMessage({ text, activity } = {}) {
  if (!text) return false
  const q = readQueue()
  q.push({
    text: String(text),
    activity: typeof activity === 'string' ? activity : null,
    at: new Date().toISOString(),
  })
  writeQueue(q)
  return true
}

/** 只读队首，不消费；连动作一起给 */
export function peekProactive() {
  const first = readQueue()[0]
  if (!first) return null
  return typeof first === 'string'
    ? { text: first, activity: null }
    : { text: first.text, activity: first.activity ?? null }
}

/** 取走最早的一条（取走即删除） */
export function takeProactive() {
  const q = readQueue()
  if (!q.length) return null
  const first = q.shift()
  writeQueue(q)
  return typeof first === 'string'
    ? { text: first, activity: null }
    : { text: first.text, activity: first.activity ?? null }
}

/** 桌宠轮询时查看队首；隐藏或忙碌时不消费 */
export function peekProactiveMessage() {
  return peekProactive()?.text ?? null
}

/** 桌宠轮询时取走最早的一条（取走即删除） */
export function takeProactiveMessage() {
  return takeProactive()?.text ?? null
}

