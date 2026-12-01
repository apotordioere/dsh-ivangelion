/**
 * HTTP routes for memory system
 * Exposes memory functionality via REST API
 */
import {
  saveMemory,
  getMemory,
  listMemories,
  updateMemory,
  deleteMemory,
  archiveMemory,
  forgetMemory,
  linkMemories,
  getRelatedMemories
} from './crud.js'
import { searchMemories, getMemoryStats } from './search.js'
import { getPersonalityTraits, getPersonalityHistory } from './personality.js'
import { getProactiveStats } from './proactive.js'

/**
 * Register HTTP routes for memory system
 */
export function registerMemoryRoutes(ctx) {
  const log = (msg) => ctx.logger?.info?.(`[ivangelion:routes] ${msg}`)
  const disposers = []

  // POST /ivangelion/memory - Save a memory
  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ivangelion/memory',
    handler: async (req, res) => {
      if (req.method !== 'POST') {
        res.writeHead(405, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: false, error: 'Method not allowed' }))
        return
      }
      
      try {
        const body = await readBody(req)
        const memory = saveMemory(body)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: true, memory }))
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: false, error: err.message }))
      }
    }
  }))

  // 带 id 的操作全部走 query/body：本代宿主的 webServer 只匹配 exact 路径，
  // prefix 路由与 `:id` 占位符都不会命中（实测 GET /ivangelion/memory/1 → 404）。

  // GET /ivangelion/memory/get?id=1 - Get a memory by ID
  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ivangelion/memory/get',
    handler: async (req, res) => {
      try {
        const url = new URL(req.url, 'http://localhost')
        const id = parseInt(url.searchParams.get('id') || '', 10)
        if (!Number.isFinite(id)) {
          res.writeHead(400, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ success: false, error: 'id is required' }))
          return
        }
        const memory = getMemory(id)
        if (memory) {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ success: true, memory }))
        } else {
          res.writeHead(404, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ success: false, error: 'Memory not found' }))
        }
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: false, error: err.message }))
      }
    }
  }))

  // POST /ivangelion/memory/update - Update a memory { id, ...patch }
  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ivangelion/memory/update',
    handler: async (req, res) => {
      try {
        const body = await readBody(req)
        const { id, ...patch } = body
        const memory = updateMemory(parseInt(id, 10), patch)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: true, memory }))
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: false, error: err.message }))
      }
    }
  }))

  // POST /ivangelion/memory/archive - Archive or restore { id, archived }
  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ivangelion/memory/archive',
    handler: async (req, res) => {
      try {
        const body = await readBody(req)
        const archived = body.archived === undefined ? true : Boolean(body.archived)
        const memory = archiveMemory(parseInt(body.id, 10), archived)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: true, archived, memory }))
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: false, error: err.message }))
      }
    }
  }))

  // POST /ivangelion/memory/forget - Suppress or restore { id, forgotten }
  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ivangelion/memory/forget',
    handler: async (req, res) => {
      try {
        const body = await readBody(req)
        const forgotten = body.forgotten === undefined ? true : Boolean(body.forgotten)
        const memory = forgetMemory(parseInt(body.id, 10), forgotten)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: true, forgotten, memory }))
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: false, error: err.message }))
      }
    }
  }))

  // POST /ivangelion/memory/delete - Permanently delete { id }
  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ivangelion/memory/delete',
    handler: async (req, res) => {
      try {
        const body = await readBody(req)
        const ok = deleteMemory(parseInt(body.id, 10))
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: true, deleted: ok }))
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: false, error: err.message }))
      }
    }
  }))

  // POST /ivangelion/memory/link - Link two memories { fromId, toId, relationType }
  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ivangelion/memory/link',
    handler: async (req, res) => {
      try {
        const body = await readBody(req)
        const relation = linkMemories(
          parseInt(body.fromId, 10),
          parseInt(body.toId, 10),
          body.relationType || 'semantic'
        )
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: true, relation }))
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: false, error: err.message }))
      }
    }
  }))

  // GET /ivangelion/memory/related?id=1&relationType= - Related memories
  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ivangelion/memory/related',
    handler: async (req, res) => {
      try {
        const url = new URL(req.url, 'http://localhost')
        const id = parseInt(url.searchParams.get('id') || '', 10)
        const relationType = url.searchParams.get('relationType') || undefined
        const related = getRelatedMemories(id, relationType)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: true, related }))
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: false, error: err.message }))
      }
    }
  }))

  // GET /ivangelion/memories - List memories
  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ivangelion/memories',
    handler: async (req, res) => {
      if (req.method !== 'GET') {
        res.writeHead(405, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: false, error: 'Method not allowed' }))
        return
      }
      
      try {
        const url = new URL(req.url, 'http://localhost')
        const params = {
          type: url.searchParams.get('type'),
          limit: parseInt(url.searchParams.get('limit') || '20', 10),
          offset: parseInt(url.searchParams.get('offset') || '0', 10),
          includeArchived: url.searchParams.get('includeArchived') === 'true'
        }
        const memories = listMemories(params)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: true, memories }))
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: false, error: err.message }))
      }
    }
  }))

  // POST /ivangelion/memory/search - Search memories
  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ivangelion/memory/search',
    handler: async (req, res) => {
      if (req.method !== 'POST') {
        res.writeHead(405, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: false, error: 'Method not allowed' }))
        return
      }
      
      try {
        const body = await readBody(req)
        const memories = searchMemories(body)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: true, memories }))
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: false, error: err.message }))
      }
    }
  }))

  // GET /ivangelion/personality - Get personality traits
  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ivangelion/personality',
    handler: async (req, res) => {
      if (req.method !== 'GET') {
        res.writeHead(405, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: false, error: 'Method not allowed' }))
        return
      }
      
      try {
        const traits = getPersonalityTraits()
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: true, traits }))
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: false, error: err.message }))
      }
    }
  }))

  // GET /ivangelion/personality/history - Get personality history
  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ivangelion/personality/history',
    handler: async (req, res) => {
      if (req.method !== 'GET') {
        res.writeHead(405, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: false, error: 'Method not allowed' }))
        return
      }
      
      try {
        const history = getPersonalityHistory()
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: true, history }))
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: false, error: err.message }))
      }
    }
  }))

  // GET /ivangelion/stats - Get memory and proactive stats
  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ivangelion/stats',
    handler: async (req, res) => {
      if (req.method !== 'GET') {
        res.writeHead(405, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: false, error: 'Method not allowed' }))
        return
      }
      
      try {
        const memoryStats = getMemoryStats()
        const proactiveStats = getProactiveStats()
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          success: true,
          memory: memoryStats,
          proactive: proactiveStats
        }))
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ success: false, error: err.message }))
      }
    }
  }))

  log('Memory HTTP routes registered')
  return () => {
    for (const dispose of disposers.reverse()) dispose?.()
    log('Memory HTTP routes disposed')
  }
}

/**
 * Helper to read request body
 */
async function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = ''
    req.on('data', chunk => { body += chunk.toString() })
    req.on('end', () => {
      try {
        resolve(JSON.parse(body))
      } catch (err) {
        reject(new Error('Invalid JSON'))
      }
    })
    req.on('error', reject)
  })
}
