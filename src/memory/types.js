/**
 * Memory type definitions and constants
 */

export const MemoryType = {
  PREFERENCE: 'preference',
  PROJECT: 'project',
  DECISION: 'decision',
  HISTORY: 'history',
  PITFALL: 'pitfall',
  CONSTRAINT: 'constraint',
  REJECTED_SOLUTION: 'rejected_solution'
}

export const RelationType = {
  TEMPORAL: 'temporal',      // A happened before/after B
  SEMANTIC: 'semantic',      // A is conceptually related to B
  CAUSAL: 'causal',         // A caused/resulted in B
  ENTITY: 'entity'          // A and B share an entity (project, person, file)
}

export const PersonalityTrait = {
  TSUNDERE: 'tsundere',     // 傲娇度 0.5-1.0 (never below 0.5)
  WARMTH: 'warmth',         // 温暖度 0-1
  PATIENCE: 'patience',     // 耐心度 0-1
  CURIOSITY: 'curiosity',   // 好奇心 0-1
  LOYALTY: 'loyalty'        // 忠诚度/亲密度 0-1
}

export const DEFAULT_TRAITS = {
  [PersonalityTrait.TSUNDERE]: 0.75,
  [PersonalityTrait.WARMTH]: 0.6,
  [PersonalityTrait.PATIENCE]: 0.7,
  [PersonalityTrait.CURIOSITY]: 0.65,
  [PersonalityTrait.LOYALTY]: 0.5
}

/** Minimum threshold for proactive reminders */
export const REMINDER_IMPORTANCE_THRESHOLD = 4

/** Days of inactivity before "miss you" message */
export const MISS_YOU_DAYS = 7

/** Maximum proactive messages per day */
export const MAX_DAILY_MESSAGES = 3

/** Minimum hours between proactive messages */
export const MIN_MESSAGE_INTERVAL_HOURS = 4
