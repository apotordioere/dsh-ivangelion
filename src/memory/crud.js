/**
 * Core CRUD operations for memories.
 *
 * 直接操作 JSON 存储（db.js 的 getStore），不经过 SQL 模拟层：
 * 那层对 WHERE/UPDATE/JOIN 的解析不完整，曾导致 merged 误判与更新丢失。
 */
import {
  getStore,
  persistMemories,
  persistRelations,
  takeMemoryId,
  takeRelationId
} from './db.js'

import { workspaceKey } from './search.js'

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

function hydrate(m) {
  return {
    ...m,
    tags: parseTags(m.tags),
    archived: toBool(m.archived),
    forgotten: toBool(m.forgotten)
  }
}

/**
 * Save a memory (merge when the same type+title+sensitivity is still active)
 */
export function saveMemory({
  type,
  title,
  content,
  importance = 3,
  tags = [],
  occurredAt = null,
  source = null,
  workspaceScope = null,
  agentScope = null,
  sensitivity = null
}) {
  if (!type || !title) throw new Error('saveMemory: type 与 title 必填')

  const store = getStore()
  const now = new Date().toISOString()
  const key = sensitivity || null

  const existing = store.memories.find(
    m => m.type === type
      && m.title === title
      && (m.sensitivity || null) === key
      && workspaceKey(m.workspace_scope) === workspaceKey(workspaceScope)
      && (m.agent_scope || null) === (agentScope || null)
      && !toBool(m.archived)
      && !toBool(m.forgotten)
  )

  if (existing) {
    Object.assign(existing, {
      content,
      importance,
      tags: JSON.stringify(tags || []),
      updated_at: now,
      occurred_at: occurredAt ?? existing.occurred_at ?? null,
      source: source ?? existing.source ?? null,
      workspace_scope: workspaceScope ?? existing.workspace_scope ?? null,
      agent_scope: agentScope ?? existing.agent_scope ?? null
    })
    persistMemories()
    return { id: existing.id, merged: true, changes: 1 }
  }

  const row = {
    id: takeMemoryId(),
    type,
    title,
    content,
    importance,
    tags: JSON.stringify(tags || []),
    created_at: now,
    updated_at: now,
    occurred_at: occurredAt ?? null,
    source: source ?? null,
    archived: false,
    forgotten: false,
    workspace_scope: workspaceScope ?? null,
    agent_scope: agentScope ?? null,
    sensitivity: key,
    last_accessed_at: null
  }

  store.memories.push(row)
  persistMemories()
  return { id: row.id, merged: false }
}

/**
 * Get one memory by id (touches last_accessed_at)
 */
export function getMemory(id) {
  const store = getStore()
  const memory = store.memories.find(m => Number(m.id) === Number(id))
  if (!memory) return null
  memory.last_accessed_at = new Date().toISOString()
  persistMemories()
  return hydrate(memory)
}

/**
 * List memories with filters
 */
export function listMemories({
  type = null,
  includeArchived = false,
  workspaceScope = null,
  occurredFrom = null,
  occurredTo = null,
  limit = 50,
  offset = 0
} = {}) {
  const store = getStore()
  const from = occurredFrom ? new Date(occurredFrom).getTime() : null
  const to = occurredTo ? new Date(occurredTo).getTime() : null

  const rows = store.memories.filter(m => {
    if (!includeArchived && toBool(m.archived)) return false
    if (toBool(m.forgotten)) return false
    if (type && m.type !== type) return false
    if (workspaceScope && m.workspace_scope !== workspaceScope) return false
    if (from !== null || to !== null) {
      const t = new Date(m.occurred_at || m.created_at).getTime()
      if (from !== null && t < from) return false
      if (to !== null && t > to) return false
    }
    return true
  })

  rows.sort((a, b) => {
    if (b.importance !== a.importance) return b.importance - a.importance
    return String(b.created_at).localeCompare(String(a.created_at))
  })

  return rows.slice(offset, offset + limit).map(hydrate)
}

/**
 * Update fields of one memory
 */
export function updateMemory(id, updates = {}) {
  const store = getStore()
  const memory = store.memories.find(m => Number(m.id) === Number(id))
  if (!memory) return { updated: false }

  const allowed = ['type', 'title', 'content', 'importance', 'occurred_at', 'source',
    'workspace_scope', 'agent_scope', 'sensitivity']
  let changes = 0

  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(updates, key) && updates[key] !== undefined) {
      memory[key] = updates[key]
      changes++
    }
  }
  if (updates.tags !== undefined) {
    memory.tags = JSON.stringify(Array.isArray(updates.tags) ? updates.tags : parseTags(updates.tags))
    changes++
  }
  if (typeof updates.archived === 'boolean') {
    memory.archived = updates.archived
    changes++
  }
  if (typeof updates.forgotten === 'boolean') {
    memory.forgotten = updates.forgotten
    changes++
  }

  if (changes > 0) {
    memory.updated_at = new Date().toISOString()
    persistMemories()
  }
  return { updated: changes > 0, changes }
}

/**
 * Permanently delete one memory (and its relations)
 */
export function deleteMemory(id) {
  const store = getStore()
  const before = store.memories.length
  store.memories = store.memories.filter(m => Number(m.id) !== Number(id))
  const deleted = before !== store.memories.length
  if (deleted) {
    store.relations = store.relations.filter(
      r => Number(r.from_id) !== Number(id) && Number(r.to_id) !== Number(id)
    )
    persistMemories()
    persistRelations()
  }
  return { deleted }
}

/**
 * Archive / unarchive
 */
export function archiveMemory(id, archived = true) {
  const store = getStore()
  const memory = store.memories.find(m => Number(m.id) === Number(id))
  if (!memory) return { archived: false }
  memory.archived = Boolean(archived)
  memory.updated_at = new Date().toISOString()
  persistMemories()
  return { archived: memory.archived }
}

/**
 * Forget / unforget
 */
export function forgetMemory(id, forgotten = true) {
  const store = getStore()
  const memory = store.memories.find(m => Number(m.id) === Number(id))
  if (!memory) return { forgotten: false }
  memory.forgotten = Boolean(forgotten)
  memory.updated_at = new Date().toISOString()
  persistMemories()
  return { forgotten: memory.forgotten }
}

/**
 * Link two memories
 */
export function linkMemories(fromId, toId, relationType = 'related') {
  const store = getStore()
  const from = Number(fromId)
  const to = Number(toId)
  if (!from || !to || from === to) throw new Error('linkMemories: 需要两个不同的记忆 id')

  const existing = store.relations.find(
    r => Number(r.from_id) === from && Number(r.to_id) === to && r.relation_type === relationType
  )
  if (existing) return { id: existing.id, existed: true }

  const row = {
    id: takeRelationId(),
    from_id: from,
    to_id: to,
    relation_type: relationType,
    created_at: new Date().toISOString()
  }
  store.relations.push(row)
  persistRelations()
  return { id: row.id, existed: false }
}

/**
 * Memories related to one memory
 */
export function getRelatedMemories(id, relationType = null) {
  const store = getStore()
  const self = Number(id)
  const seen = new Set()
  const out = []

  for (const rel of store.relations) {
    const from = Number(rel.from_id)
    const to = Number(rel.to_id)
    if (from !== self && to !== self) continue
    if (relationType && rel.relation_type !== relationType) continue
    const otherId = from === self ? to : from
    if (!otherId || otherId === self || seen.has(otherId)) continue
    seen.add(otherId)
    const memory = store.memories.find(m => Number(m.id) === otherId)
    if (!memory || toBool(memory.archived) || toBool(memory.forgotten)) continue
    out.push({ ...hydrate(memory), relation_type: rel.relation_type })
  }

  return out
}
