/**
 * JSON-based database implementation
 * Lightweight alternative to SQLite for memory storage
 */
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { renameSync, unlinkSync } from 'node:fs'
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { DEFAULT_TRAITS } from './types.js'
import { STATE_DIR } from '../state-dir.js'

const DATA_DIR = STATE_DIR
const MEMORIES_FILE = join(DATA_DIR, 'memories.json')
const RELATIONS_FILE = join(DATA_DIR, 'relations.json')
const TRAITS_FILE = join(DATA_DIR, 'traits.json')
const HISTORY_FILE = join(DATA_DIR, 'history.json')
const PROACTIVE_FILE = join(DATA_DIR, 'proactive.json')

let data = {
  memories: [],
  relations: [],
  traits: {},
  history: [],
  proactive: []
}

let nextMemoryId = 1
let committed = null
let diskText = null
let nextRelationId = 1
let nextHistoryId = 1
let nextProactiveId = 1

/**
 * Initialize the database and load existing data
 */
export function initDatabase() {
  // Ensure data directory exists
  if (!existsSync(DATA_DIR)) {
    mkdirSync(DATA_DIR, { recursive: true })
  }

  committed = null
  data.memories = []
  diskText = readMemoryFile()
  const loaded = diskText === null ? { memories: [] } : JSON.parse(diskText)
  if (!Array.isArray(loaded?.memories)) throw new Error('Invalid memory store')
  const ids = new Set()
  nextMemoryId = Number.isSafeInteger(loaded.nextId) ? Math.max(1, loaded.nextId) : 1
  for (const row of loaded.memories) {
    const id = Number(row?.id)
    if (!Number.isSafeInteger(id) || id < 1 || ids.has(id)) throw new Error('Invalid memory ID')
    ids.add(id)
    nextMemoryId = Math.max(nextMemoryId, id + 1)
  }
  data.memories = loaded.memories
  committed = JSON.stringify({ memories: data.memories, nextId: nextMemoryId })

  // Load relations
  if (existsSync(RELATIONS_FILE)) {
    try {
      const loaded = JSON.parse(readFileSync(RELATIONS_FILE, 'utf8'))
      data.relations = loaded.relations || []
      nextRelationId = loaded.nextId || 1
    } catch (err) {
      console.warn('[ivangelion:db] Failed to load relations:', err.message)
    }
  }

  // Load traits
  if (existsSync(TRAITS_FILE)) {
    try {
      data.traits = JSON.parse(readFileSync(TRAITS_FILE, 'utf8'))
    } catch (err) {
      console.warn('[ivangelion:db] Failed to load traits:', err.message)
    }
  }

  // Initialize default traits if empty
  if (Object.keys(data.traits).length === 0) {
    for (const [name, value] of Object.entries(DEFAULT_TRAITS)) {
      data.traits[name] = {
        value,
        last_updated: new Date().toISOString()
      }
    }
    saveTraits()
  }

  // Load history
  if (existsSync(HISTORY_FILE)) {
    try {
      const loaded = JSON.parse(readFileSync(HISTORY_FILE, 'utf8'))
      data.history = loaded.history || []
      nextHistoryId = loaded.nextId || 1
    } catch (err) {
      console.warn('[ivangelion:db] Failed to load history:', err.message)
    }
  }

  // Load proactive messages
  if (existsSync(PROACTIVE_FILE)) {
    try {
      const loaded = JSON.parse(readFileSync(PROACTIVE_FILE, 'utf8'))
      data.proactive = loaded.messages || []
      nextProactiveId = loaded.nextId || 1
    } catch (err) {
      console.warn('[ivangelion:db] Failed to load proactive:', err.message)
    }
  }

  console.log(`[ivangelion:db] Initialized with ${data.memories.length} memories`)
}

/**
 * Get the in-memory database (simulates SQLite connection)
 */
/**
 * Direct JSON store access (bypasses the SQL shim).
 * crud/search operate on these to avoid shim parsing ambiguity.
 */
export function getStore() {
  return data
}

export function persistMemories() {
  saveMemories()
}

export function persistRelations() {
  saveRelations()
}

export function takeMemoryId() {
  return nextMemoryId++
}

export function takeRelationId() {
  return nextRelationId++
}

export function getDatabase() {
  return {
    prepare: (sql) => {
      // Mock SQLite prepared statement interface
      return {
        run: (...params) => executeSql(sql, params, 'run'),
        get: (...params) => executeSql(sql, params, 'get'),
        all: (...params) => executeSql(sql, params, 'all')
      }
    }
  }
}

/**
 * Close database (save all data)
 */
export function closeDatabase() {
  // Every memory mutation persists synchronously. Never rewrite a stale store on close.
  saveRelations()
  saveTraits()
  saveHistory()
  saveProactive()
  console.log('[ivangelion:db] Database closed and saved')
}

/**
 * Execute SQL-like operations on JSON data
 */
function executeSql(sql, params, mode) {
  const sqlLower = sql.toLowerCase().trim()

  // INSERT INTO memories
  if (sqlLower.includes('insert into memories')) {
    const memory = {
      id: nextMemoryId++,
      type: params[0],
      title: params[1],
      content: params[2],
      importance: params[3] || 3,
      tags: JSON.stringify(params[4] || []),
      created_at: params[5] || new Date().toISOString(),
      updated_at: params[6] || new Date().toISOString(),
      occurred_at: params[7] || null,
      source: params[8] || null,
      archived: params[9] || 0,
      forgotten: params[10] || 0,
      workspace_scope: params[11] || null,
      agent_scope: params[12] || null,
      sensitivity: params[13] || null,
      last_accessed_at: params[14] || null
    }
    data.memories.push(memory)
    saveMemories()
    return { lastInsertRowid: memory.id, changes: 1 }
  }

  // SELECT FROM memories
  if (sqlLower.includes('select') && sqlLower.includes('from memories')) {
    let results = [...data.memories]

    // WHERE type = ?
    if (sqlLower.includes('type = ?') && params[0]) {
      results = results.filter(m => m.type === params[0])
    }

    // WHERE archived = 0
    if (sqlLower.includes('archived = 0')) {
      results = results.filter(m => m.archived === 0)
    }

    // WHERE forgotten = 0
    if (sqlLower.includes('forgotten = 0')) {
      results = results.filter(m => m.forgotten === 0)
    }

    // WHERE id = ?
    if (sqlLower.includes('id = ?') && params[0]) {
      results = results.filter(m => m.id === parseInt(params[0], 10))
    }

    // ORDER BY
    if (sqlLower.includes('order by')) {
      if (sqlLower.includes('importance desc')) {
        results.sort((a, b) => b.importance - a.importance || new Date(b.created_at) - new Date(a.created_at))
      }
    }

    // LIMIT
    const limitMatch = sqlLower.match(/limit (\d+)/)
    if (limitMatch) {
      const limit = parseInt(limitMatch[1], 10)
      const offsetMatch = sqlLower.match(/offset (\d+)/)
      const offset = offsetMatch ? parseInt(offsetMatch[1], 10) : 0
      results = results.slice(offset, offset + limit)
    }

    // GROUP BY aggregates used by memory statistics.
    const groupBy = sqlLower.match(/group by\s+(type|importance)/)
    if (groupBy) {
      const key = groupBy[1]
      const counts = new Map()
      for (const row of results) counts.set(row[key], (counts.get(row[key]) || 0) + 1)
      const grouped = [...counts].map(([value, count]) => ({ [key]: value, count }))
      if (sqlLower.includes('order by importance desc')) grouped.sort((a, b) => b.importance - a.importance)
      return grouped
    }

    if (sqlLower.includes('max(created_at) as last_time')) {
      return { last_time: results.reduce((latest, row) => !latest || row.created_at > latest ? row.created_at : latest, null) }
    }

    // COUNT(*)
    if (sqlLower.includes('count(*)')) {
      const row = { count: results.length }
      return mode === 'all' ? [row] : row
    }

    return mode === 'get' ? results[0] || null : results
  }

  // UPDATE memories
  if (sqlLower.includes('update memories')) {
    const idMatch = sqlLower.match(/where id = \?/)
    if (idMatch && params[params.length - 1]) {
      const id = parseInt(params[params.length - 1], 10)
      const memory = data.memories.find(m => m.id === id)
      if (memory) {
        // Update fields based on SET clause
        if (sqlLower.includes('archived = ?')) memory.archived = params[0]
        if (sqlLower.includes('forgotten = ?')) memory.forgotten = params[0]
        if (sqlLower.includes('updated_at = ?')) memory.updated_at = params[params.length - 2]
        saveMemories()
        return { changes: 1 }
      }
    }
    return { changes: 0 }
  }

  // DELETE FROM memories
  if (sqlLower.includes('delete from memories')) {
    const before = data.memories.length
    data.memories = data.memories.filter(m => m.id !== parseInt(params[0], 10))
    const changes = before - data.memories.length
    if (changes > 0) saveMemories()
    return { changes }
  }

  // INSERT INTO personality_traits
  if (sqlLower.includes('insert into personality_traits')) {
    data.traits[params[0]] = {
      value: params[1],
      last_updated: params[2]
    }
    saveTraits()
    return { changes: 1 }
  }

  // SELECT FROM personality_traits
  if (sqlLower.includes('from personality_traits')) {
    if (mode === 'all') {
      return Object.entries(data.traits).map(([name, t]) => ({
        trait_name: name,
        value: t.value,
        last_updated: t.last_updated
      }))
    }
  }

  // INSERT INTO personality_history
  if (sqlLower.includes('insert into personality_history')) {
    data.history.push({
      id: nextHistoryId++,
      timestamp: params[0],
      trait_name: params[1],
      old_value: params[2],
      new_value: params[3],
      reason: params[4]
    })
    saveHistory()
    return { changes: 1 }
  }

  // SELECT FROM personality_history
  if (sqlLower.includes('from personality_history')) {
    return mode === 'all' ? data.history : data.history[0] || null
  }

  // INSERT INTO proactive_messages
  if (sqlLower.includes('insert into proactive_messages')) {
    data.proactive.push({
      id: nextProactiveId++,
      timestamp: params[0],
      message_type: params[1],
      delivered: params[2]
    })
    saveProactive()
    return { changes: 1 }
  }

  // SELECT FROM proactive_messages
  if (sqlLower.includes('from proactive_messages')) {
    let results = [...data.proactive]
    if (sqlLower.includes('delivered = 1')) {
      results = results.filter(m => m.delivered === 1)
    }
    if (sqlLower.includes('count(*)')) {
      return { count: results.length }
    }
    return mode === 'all' ? results : results[0] || null
  }

  // Default: return empty result
  console.warn('[ivangelion:db] Unhandled SQL:', sql.substring(0, 100))
  return mode === 'all' ? [] : mode === 'get' ? null : { changes: 0 }
}

/**
 * Save helpers
 */
function readMemoryFile() {
  try { return readFileSync(MEMORIES_FILE, 'utf8') }
  catch (err) { if (err.code === 'ENOENT') return null; throw err }
}

function saveMemories() {
  if (committed === null) {
    data.memories = []
    throw new Error('Memory store unavailable')
  }
  const tmp = `${MEMORIES_FILE}.${randomUUID()}.tmp`
  try {
    const text = JSON.stringify({ memories: data.memories, nextId: nextMemoryId }, null, 2)
    writeFileSync(tmp, text, { flag: 'wx', flush: true, mode: 0o600 })
    if (readMemoryFile() !== diskText) throw new Error('Memory store changed; reload before saving')
    renameSync(tmp, MEMORIES_FILE)
    committed = diskText = text
  } catch (err) {
    const snapshot = JSON.parse(committed)
    data.memories = snapshot.memories
    nextMemoryId = snapshot.nextId
    try { unlinkSync(tmp) } catch {}
    throw err
  }
}

function saveRelations() {
  writeFileSync(RELATIONS_FILE, JSON.stringify({
    relations: data.relations,
    nextId: nextRelationId
  }, null, 2), 'utf8')
}

function saveTraits() {
  writeFileSync(TRAITS_FILE, JSON.stringify(data.traits, null, 2), 'utf8')
}

function saveHistory() {
  writeFileSync(HISTORY_FILE, JSON.stringify({
    history: data.history,
    nextId: nextHistoryId
  }, null, 2), 'utf8')
}

function saveProactive() {
  writeFileSync(PROACTIVE_FILE, JSON.stringify({
    messages: data.proactive,
    nextId: nextProactiveId
  }, null, 2), 'utf8')
}
