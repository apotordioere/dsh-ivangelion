/**
 * Keyword search and statistics, computed directly over the JSON store.
 */
import { normalize } from 'node:path'
import { getStore, persistMemories } from './db.js'

export function workspaceKey(path) {
  if (!path) return null
  const value = normalize(path).replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? value.toLowerCase() : value
}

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
  recallScope = undefined,
  occurredFrom = null,
  occurredTo = null
} = {}) {
  const store = getStore()
  const normalizeText = value => String(value ?? '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
  const q = normalizeText(query)
  if (!q) return []
  const terms = [...new Set(q.split(/[\s,，、]+/u).filter(Boolean))]

  const from = occurredFrom ? new Date(occurredFrom).getTime() : null
  const to = occurredTo ? new Date(occurredTo).getTime() : null

  const scored = []

  for (const m of store.memories) {
    if (toBool(m.archived) || toBool(m.forgotten)) continue
    if (type && m.type !== type) continue
    if (workspaceScope && m.workspace_scope !== workspaceScope) continue
    if (recallScope !== undefined) {
      if (m.agent_scope || (m.sensitivity && m.sensitivity !== 'public')) continue
      if (m.workspace_scope && workspaceKey(m.workspace_scope) !== workspaceKey(recallScope)) continue
    }

    if (from !== null || to !== null) {
      const t = new Date(m.occurred_at || m.created_at).getTime()
      if (from !== null && t < from) continue
      if (to !== null && t > to) continue
    }

    const title = normalizeText(m.title)
    const content = normalizeText(m.content)
    const tags = normalizeText(parseTags(m.tags).join(' '))
    const weight = term => Number(title.includes(term)) * 100 + Number(content.includes(term)) * 50 + Number(tags.includes(term)) * 30
    const scores = terms.map(weight)
    const phrase = weight(q)
    if (!phrase && (!scores.length || scores.some(s => !s))) continue
    const score = phrase * 2 + scores.reduce((a, b) => a + b, 0) / Math.max(1, scores.length)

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
