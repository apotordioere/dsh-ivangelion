/**
 * Personality evolution system
 */
import { getDatabase } from './db.js'
import { PersonalityTrait, DEFAULT_TRAITS } from './types.js'

/**
 * Get current personality traits
 */
export function getPersonalityTraits() {
  const db = getDatabase()
  const traits = db.prepare('SELECT * FROM personality_traits').all()
  
  const result = {}
  for (const trait of traits) {
    result[trait.trait_name] = {
      value: trait.value,
      last_updated: trait.last_updated
    }
  }
  return result
}

/**
 * Update a personality trait
 * @param {string} traitName - Trait name from PersonalityTrait enum
 * @param {number} delta - Change amount (-1 to +1, applied with decay)
 * @param {string} reason - Why this change happened
 */
export function updatePersonalityTrait(traitName, delta, reason) {
  const db = getDatabase()
  
  // Get current value
  const current = db.prepare('SELECT value FROM personality_traits WHERE trait_name = ?').get(traitName)
  if (!current) {
    throw new Error(`Unknown trait: ${traitName}`)
  }
  
  // Apply change with decay (smaller changes for extreme values)
  let newValue = current.value + delta * 0.1 // Scale down changes
  
  // Tsundere has a floor of 0.5 (never goes below)
  if (traitName === PersonalityTrait.TSUNDERE) {
    newValue = Math.max(0.5, Math.min(1.0, newValue))
  } else {
    newValue = Math.max(0.0, Math.min(1.0, newValue))
  }
  
  const now = new Date().toISOString()
  
  // Record history
  db.prepare(`
    INSERT INTO personality_history (timestamp, trait_name, old_value, new_value, reason)
    VALUES (?, ?, ?, ?, ?)
  `).run(now, traitName, current.value, newValue, reason)
  
  // Update trait
  db.prepare(`
    UPDATE personality_traits SET value = ?, last_updated = ? WHERE trait_name = ?
  `).run(newValue, now, traitName)
  
  return {
    trait: traitName,
    old_value: current.value,
    new_value: newValue,
    change: newValue - current.value
  }
}

/**
 * Calculate personality changes based on daily activity
 * This should be called once per day (e.g., at 23:00)
 */
export function dailyPersonalityUpdate(activitySummary) {
  const changes = []
  
  // Loyalty increases with interaction frequency
  if (activitySummary.user_active_days > 0) {
    const loyaltyBoost = Math.min(0.05, activitySummary.user_active_days * 0.01)
    changes.push(updatePersonalityTrait(
      PersonalityTrait.LOYALTY,
      loyaltyBoost,
      `每日互动 ${activitySummary.user_active_days} 次`
    ))
  }
  
  // Patience decreases with repeated failed tasks, increases with successes
  if (activitySummary.failed_tasks > activitySummary.completed_tasks * 2) {
    changes.push(updatePersonalityTrait(
      PersonalityTrait.PATIENCE,
      -0.02,
      '任务失败次数较多'
    ))
  } else if (activitySummary.completed_tasks > 5) {
    changes.push(updatePersonalityTrait(
      PersonalityTrait.PATIENCE,
      0.01,
      '任务完成顺利'
    ))
  }
  
  // Warmth increases when user expresses gratitude or concern
  if (activitySummary.positive_interactions > 0) {
    changes.push(updatePersonalityTrait(
      PersonalityTrait.WARMTH,
      activitySummary.positive_interactions * 0.01,
      '用户表达关心或感谢'
    ))
  }
  
  // Curiosity increases with new topics discussed
  if (activitySummary.new_topics > 3) {
    changes.push(updatePersonalityTrait(
      PersonalityTrait.CURIOSITY,
      0.02,
      '讨论了新话题'
    ))
  }
  
  // Tsundere slightly decreases with long-term interaction (but stays >= 0.5)
  if (activitySummary.total_days > 30) {
    changes.push(updatePersonalityTrait(
      PersonalityTrait.TSUNDERE,
      -0.005,
      '长期互动渐渐放松警惕'
    ))
  }
  
  return changes
}

/**
 * Get personality history within a date range
 */
export function getPersonalityHistory(fromDate = null, toDate = null, limit = 100) {
  const db = getDatabase()
  
  let query = 'SELECT * FROM personality_history WHERE 1=1'
  const params = []
  
  if (fromDate) {
    query += ' AND timestamp >= ?'
    params.push(fromDate)
  }
  
  if (toDate) {
    query += ' AND timestamp <= ?'
    params.push(toDate)
  }
  
  query += ' ORDER BY timestamp DESC LIMIT ?'
  params.push(limit)
  
  return db.prepare(query).all(...params)
}

/**
 * Check if significant personality change occurred (for notifications)
 */
export function checkSignificantChanges(sinceDate) {
  const history = getPersonalityHistory(sinceDate)
  const significant = []
  
  for (const record of history) {
    const changeMagnitude = Math.abs(record.new_value - record.old_value)
    if (changeMagnitude >= 0.1) {
      significant.push(record)
    }
  }
  
  return significant
}
