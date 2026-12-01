/**
 * Automatic memory update system
 * Monitors session activity and saves important information
 */
import { saveMemory } from './crud.js'
import { updatePersonalityTrait, dailyPersonalityUpdate } from './personality.js'
import { PersonalityTrait } from './types.js'
import { checkProactiveMessage, recordProactiveMessage, enqueueProactiveMessage } from './proactive.js'

/**
 * Start automatic memory monitoring
 * Listens to DSH events and extracts memorable information
 */
export function startMemoryWatcher(ctx) {
  const log = (msg) => {
    try {
      ctx.logger?.debug?.(`[ivangelion:watcher] ${msg}`)
    } catch {}
  }

  // Track daily activity for personality updates
  let dailyActivity = {
    user_active_days: 0,
    completed_tasks: 0,
    failed_tasks: 0,
    positive_interactions: 0,
    new_topics: 0,
    total_days: 0
  }

  // 收集本轮助手说了什么，idle 时抽成记忆
  let turnBuffer = ''
  ctx.on('agent/assistant-stream', (event) => {
    try {
      const piece = event?.text ?? event?.delta ?? event?.chunk?.text ?? ''
      if (piece) turnBuffer += piece
      if (turnBuffer.length > 8000) turnBuffer = turnBuffer.slice(-8000)
    } catch {
      /* ignore */
    }
  })

  // Listen to agent status changes
  ctx.on('agent/status', (event) => {
    try {
      if (event?.status === 'idle' && event?.session) {
        log(`Agent went idle in session ${event.session}`)
        
        // This is a good time to check if we learned anything important
        // In a full implementation, we'd analyze the recent conversation here
        
        dailyActivity.user_active_days++

        // 一轮结束时把这一轮抽成记忆（重复的按 type+title 合并）
        if (turnBuffer.trim()) {
          try {
            for (const m of extractMemorableInfo(turnBuffer)) {
              saveMemory(m)
            }
            log(`memory extracted from turn (${turnBuffer.length} chars)`)
          } catch (err) {
            ctx.logger?.warn?.('[ivangelion:watcher] extract failed:', err?.message || err)
          }
          turnBuffer = ''
        }
      }
    } catch (err) {
      ctx.logger?.error?.('[ivangelion:watcher] Error handling agent/status:', err)
    }
  })

  // Listen to tool results for task completion tracking
  ctx.on('tools/result', (event) => {
    try {
      if (event?.success) {
        dailyActivity.completed_tasks++
        
        // Positive feedback increases warmth slightly
        if (Math.random() < 0.1) { // 10% chance to trigger
          updatePersonalityTrait(
            PersonalityTrait.WARMTH,
            0.01,
            '成功完成任务'
          )
        }
      } else if (event?.error) {
        dailyActivity.failed_tasks++
        
        // Failures might decrease patience slightly
        if (dailyActivity.failed_tasks > 3 && Math.random() < 0.05) {
          updatePersonalityTrait(
            PersonalityTrait.PATIENCE,
            -0.01,
            '任务失败较多'
          )
        }
      }
    } catch (err) {
      ctx.logger?.error?.('[ivangelion:watcher] Error handling tools/result:', err)
    }
  })

  // Schedule daily personality update (23:00)
  const scheduleDailyUpdate = () => {
    const now = new Date()
    const target = new Date(now)
    target.setHours(23, 0, 0, 0)
    
    if (target <= now) {
      target.setDate(target.getDate() + 1)
    }
    
    const msUntil = target - now
    
    setTimeout(() => {
      try {
        log('Running daily personality update')
        const changes = dailyPersonalityUpdate(dailyActivity)
        log(`Updated ${changes.length} personality traits`)
        
        // Reset daily activity
        dailyActivity = {
          user_active_days: 0,
          completed_tasks: 0,
          failed_tasks: 0,
          positive_interactions: 0,
          new_topics: 0,
          total_days: dailyActivity.total_days + 1
        }
        
        // Schedule next update
        scheduleDailyUpdate()
      } catch (err) {
        ctx.logger?.error?.('[ivangelion:watcher] Daily update failed:', err)
      }
    }, msUntil)
    
    log(`Next daily update scheduled for ${target.toISOString()}`)
  }

  scheduleDailyUpdate()

  // Periodic check (every hour) for proactive messaging opportunity
  const hourlyCheck = setInterval(() => {
    try {
      // Import here to avoid circular dependencies
      const decision = checkProactiveMessage()

      if (decision.shouldSend) {
        log(`Proactive message opportunity: ${decision.type}`)
        recordProactiveMessage(decision.type)
        enqueueProactiveMessage(decision.content)
      }
    } catch (err) {
      ctx.logger?.error?.('[ivangelion:watcher] Hourly check failed:', err)
    }
  }, 60 * 60 * 1000) // Every hour

  // Cleanup on dispose
  ctx.on('dispose', () => {
    clearInterval(hourlyCheck)
    log('Memory watcher stopped')
  })

  log('Memory watcher started')
}

/**
 * Extract memorable information from a conversation turn
 * This is a simplified heuristic-based extractor
 * A full implementation might use NLP or LLM-based extraction
 */
export function extractMemorableInfo(conversationText) {
  const memories = []
  
  // Heuristic: Look for decision-like patterns
  const decisionPatterns = [
    /decided to (.+)/i,
    /chose (.+) over/i,
    /will use (.+)/i,
    /plan to (.+)/i
  ]
  
  for (const pattern of decisionPatterns) {
    const match = conversationText.match(pattern)
    if (match) {
      memories.push({
        type: 'decision',
        title: match[1].substring(0, 100),
        content: match[0],
        importance: 3
      })
    }
  }
  
  // Heuristic: Look for preference statements
  const preferencePatterns = [
    /I prefer (.+)/i,
    /I like (.+)/i,
    /I always (.+)/i,
    /I never (.+)/i
  ]
  
  for (const pattern of preferencePatterns) {
    const match = conversationText.match(pattern)
    if (match) {
      memories.push({
        type: 'preference',
        title: match[1].substring(0, 100),
        content: match[0],
        importance: 3
      })
    }
  }
  
  return memories
}
