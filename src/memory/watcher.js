/**
 * Automatic memory update system
 * Monitors session activity and saves important information
 */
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

  // Memory is written only on an explicit request through the memory tools.
  ctx.on('agent/status', (event) => {
    if (event?.status === 'idle' && (event?.agent?.id || event?.session)) {
      dailyActivity.user_active_days++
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
  let dailyTimer
  const scheduleDailyUpdate = () => {
    const now = new Date()
    const target = new Date(now)
    target.setHours(23, 0, 0, 0)
    
    if (target <= now) {
      target.setDate(target.getDate() + 1)
    }
    
    const msUntil = target - now
    
    dailyTimer = setTimeout(() => {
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
    clearTimeout(dailyTimer)
    clearInterval(hourlyCheck)
    log('Memory watcher stopped')
  })

  log('Memory watcher started')
}
