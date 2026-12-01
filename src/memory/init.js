/**
 * Memory system initialization
 * Database setup and cleanup
 */
import { initDatabase, closeDatabase } from './db.js'

/**
 * Initialize memory system
 * Sets up database and cleanup handlers
 */
export function initializeMemorySystem(ctx) {
  // Initialize database
  try {
    initDatabase()
    ctx.logger?.info?.('[ivangelion] Memory database initialized')
  } catch (err) {
    ctx.logger?.error?.('[ivangelion] Failed to initialize database:', err)
    throw err // Let caller handle the error
  }

  // Cleanup on dispose
  ctx.on('dispose', () => {
    try {
      closeDatabase()
      ctx.logger?.info?.('[ivangelion] Memory database closed')
    } catch (err) {
      ctx.logger?.warn?.('[ivangelion] Error closing database:', err)
    }
  })

  ctx.logger?.info?.('[ivangelion] Memory system initialized')
}
