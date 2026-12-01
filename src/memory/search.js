/**
 * Keyword search and statistics, computed directly over the JSON store.
 */
import { getStore, persistMemories } from './db.js'

const toBool = v => v === true || v === 1

function parseTags(tags) {
  if (Array.isArray(tags)) return tags
  try {
    const parsed = JSON.parse(tags || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/**
 * Search memories by keyword over title / content / tags
 */
export function searchMemories({
  query = '',
  type = null,
  limit = 20,
  workspaceScope = null,
  occurredFrom = null,
  occurredTo = null
} = {}) {
  const store = getStore()
  const q = String(query || '').trim().toLowerCase()
  if (!q) return []

  const from = occurredFrom ? new Date(occurredFrom).getTime() : null
  const to = occurredTo ? new Date(occurredTo).getTime() : null

  const scored = []

  for (const m of store.memories) {
    if (toBool(m.archived) || toBool(m.forgotten)) continue
    if (type && m.type !== type) continue
    if (workspaceScope && m.workspace_scope !== workspaceScope) continue

    if (from !== null || to !== null) {
      const t = new Date(m.occurred_at || m.created_at).getTime()
      if (from !== null && t < from) continue
      if (to !== null && t > to) continue
    }

    const title = String(m.title || '').toLowerCase()
    const content = String(m.content || '').toLowerCase()
    const tags = parseTags(m.tags).join(' ').toLowerCase()

    let score = 0
    if (title.includes(q)) score += 100
    if (content.includes(q)) score += 50
    if (tags.includes(q)) score += 30
    if (score === 0) continue

    scored.push({
      ...m,
      tags: parseTags(m.tags),
      archived: toBool(m.archived),
      forgotten: toBool(m.forgotten),
      relevance: score
    })
  }

  scored.sort((a, b) => {
    if (b.relevance !== a.relevance) return b.relevance - a.relevance
    if (b.importance !== a.importance) return b.importance - a.importance
    return String(b.created_at).localeCompare(String(a.created_at))
  })

  return scored.slice(0, limit)
}

/**
 * Memory statistics (computed in JS — never rely on SQL aggregation)
 */
export function getMemoryStats() {
  const store = getStore()
  const memories = store.memories || []
  const active = memories.filter(m => !toBool(m.archived) && !toBool(m.forgotten))

  const byType = {}
  const byImportance = {}

  for (const memory of active) {
    byType[memory.type] = (byType[memory.type] || 0) + 1
    byImportance[memory.importance] = (byImportance[memory.importance] || 0) + 1
  }

  return {
    total: active.length,
    byType,
    byImportance,
    archived: memories.filter(m => toBool(m.archived)).length,
    forgotten: memories.filter(m => toBool(m.forgotten)).length
  }
}

/**
 * Touch a memory (used by external callers that already fetched a row)
 */
export function touchMemory(id) {
  const store = getStore()
  const memory = store.memories.find(m => Number(m.id) === Number(id))
  if (!memory) return false
  memory.last_accessed_at = new Date().toISOString()
  persistMemories()
  return true
}
