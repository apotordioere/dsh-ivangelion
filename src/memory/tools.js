/**
 * Tool registration for memory system
 */
import { initDatabase, closeDatabase } from './db.js'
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
import { MemoryType, RelationType } from './types.js'

/**
 * Register all memory tools with the DSH context
 */
export function registerMemoryTools(ctx) {
  // Initialize database
  try {
    initDatabase()
    ctx.logger?.info?.('[ivangelion] Database initialized')
  } catch (err) {
    ctx.logger?.error?.('[ivangelion] Failed to initialize database:', err)
    return
  }

  // ivan_memory_save - Save a memory
  ctx.tool('ivan_memory_save', {
    description: '保存记忆（新建或合并到同类型同标题的现有记忆）',
    parameters: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: Object.values(MemoryType),
          description: '记忆类型'
        },
        title: {
          type: 'string',
          description: '简短唯一标题'
        },
        content: {
          type: 'string',
          description: '记忆内容'
        },
        importance: {
          type: 'integer',
          minimum: 1,
          maximum: 5,
          description: '重要程度 1-5，默认 3'
        },
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: '可选标签'
        },
        occurred_at: {
          type: 'string',
          description: '可选 ISO-8601 时间戳'
        },
        source: {
          type: 'string',
          description: '可选来源'
        },
        workspace_scope: {
          type: 'string',
          description: '可选工作区范围'
        },
        agent_scope: {
          type: 'string',
          description: '可选 agent 范围'
        },
        sensitivity: {
          type: 'string',
          description: '可选敏感度标签'
        }
      },
      required: ['type', 'title', 'content']
    },
    handler: async (params) => {
      try {
        const result = saveMemory({
          type: params.type,
          title: params.title,
          content: params.content,
          importance: params.importance,
          tags: params.tags,
          occurredAt: params.occurred_at,
          source: params.source,
          workspaceScope: params.workspace_scope,
          agentScope: params.agent_scope,
          sensitivity: params.sensitivity
        })
        return { success: true, ...result }
      } catch (err) {
        return { success: false, error: err.message }
      }
    }
  })

  // ivan_memory_search - Search memories
  ctx.tool('ivan_memory_search', {
    description: '搜索记忆（通过标题/内容/标签关键词）',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: '搜索关键词'
        },
        type: {
          type: 'string',
          enum: Object.values(MemoryType),
          description: '可选：按类型过滤'
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          description: '最多返回条数，默认 20'
        },
        workspace_scope: {
          type: 'string',
          description: '可选工作区范围'
        },
        occurred_from: {
          type: 'string',
          description: '可选起始时间'
        },
        occurred_to: {
          type: 'string',
          description: '可选结束时间'
        }
      },
      required: ['query']
    },
    handler: async (params) => {
      try {
        const memories = searchMemories({
          query: params.query,
          type: params.type,
          limit: params.limit || 20,
          workspaceScope: params.workspace_scope,
          occurredFrom: params.occurred_from,
          occurredTo: params.occurred_to
        })
        return { success: true, memories, count: memories.length }
      } catch (err) {
        return { success: false, error: err.message }
      }
    }
  })

  // ivan_memory_list - List memories
  ctx.tool('ivan_memory_list', {
    description: '列出记忆（按重要程度和时间排序）',
    parameters: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: Object.values(MemoryType),
          description: '可选：按类型过滤'
        },
        include_archived: {
          type: 'boolean',
          description: '是否包含已归档记忆，默认 false'
        },
        workspace_scope: {
          type: 'string',
          description: '可选工作区范围'
        },
        occurred_from: {
          type: 'string',
          description: '可选起始时间'
        },
        occurred_to: {
          type: 'string',
          description: '可选结束时间'
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 200,
          description: '最多返回条数，默认 50'
        },
        offset: {
          type: 'integer',
          minimum: 0,
          description: '分页偏移，默认 0'
        }
      }
    },
    handler: async (params) => {
      try {
        const memories = listMemories({
          type: params.type,
          includeArchived: params.include_archived,
          workspaceScope: params.workspace_scope,
          occurredFrom: params.occurred_from,
          occurredTo: params.occurred_to,
          limit: params.limit || 50,
          offset: params.offset || 0
        })
        const stats = getMemoryStats()
        return { success: true, memories, count: memories.length, stats }
      } catch (err) {
        return { success: false, error: err.message }
      }
    }
  })

  // ivan_memory_get - Get one memory
  ctx.tool('ivan_memory_get', {
    description: '获取单条记忆详情',
    parameters: {
      type: 'object',
      properties: {
        id: {
          type: 'integer',
          description: '记忆 ID'
        }
      },
      required: ['id']
    },
    handler: async (params) => {
      try {
        const memory = getMemory(params.id)
        if (!memory) {
          return { success: false, error: 'Memory not found' }
        }
        return { success: true, memory }
      } catch (err) {
        return { success: false, error: err.message }
      }
    }
  })

  // ivan_memory_update - Update memory
  ctx.tool('ivan_memory_update', {
    description: '更新记忆',
    parameters: {
      type: 'object',
      properties: {
        id: {
          type: 'integer',
          description: '记忆 ID'
        },
        type: {
          type: 'string',
          enum: Object.values(MemoryType)
        },
        title: { type: 'string' },
        content: { type: 'string' },
        importance: {
          type: 'integer',
          minimum: 1,
          maximum: 5
        },
        tags: {
          type: 'array',
          items: { type: 'string' }
        },
        occurred_at: { type: 'string' },
        source: { type: 'string' },
        workspace_scope: { type: 'string' },
        agent_scope: { type: 'string' },
        sensitivity: { type: 'string' }
      },
      required: ['id']
    },
    handler: async (params) => {
      try {
        const { id, ...updates } = params
        const result = updateMemory(id, updates)
        if (result.changes === 0) {
          return { success: false, error: 'Memory not found or no changes made' }
        }
        return { success: true, ...result }
      } catch (err) {
        return { success: false, error: err.message }
      }
    }
  })

  // ivan_memory_delete - Delete memory
  ctx.tool('ivan_memory_delete', {
    description: '永久删除记忆',
    parameters: {
      type: 'object',
      properties: {
        id: {
          type: 'integer',
          description: '记忆 ID'
        }
      },
      required: ['id']
    },
    handler: async (params) => {
      try {
        const result = deleteMemory(params.id)
        if (!result.deleted) {
          return { success: false, error: 'Memory not found' }
        }
        return { success: true }
      } catch (err) {
        return { success: false, error: err.message }
      }
    }
  })

  // ivan_memory_archive - Archive/restore memory
  ctx.tool('ivan_memory_archive', {
    description: '归档或恢复记忆（从活跃列表中隐藏，但可恢复）',
    parameters: {
      type: 'object',
      properties: {
        id: {
          type: 'integer',
          description: '记忆 ID'
        },
        archived: {
          type: 'boolean',
          description: '归档 (true) 或恢复 (false)，默认 true'
        }
      },
      required: ['id']
    },
    handler: async (params) => {
      try {
        const result = archiveMemory(params.id, params.archived !== false)
        if (result.changes === 0) {
          return { success: false, error: 'Memory not found' }
        }
        return { success: true }
      } catch (err) {
        return { success: false, error: err.message }
      }
    }
  })

  // ivan_memory_forget - Forget/restore memory visibility
  ctx.tool('ivan_memory_forget', {
    description: '遗忘或恢复记忆可见性（从搜索和注入中隐藏）',
    parameters: {
      type: 'object',
      properties: {
        id: {
          type: 'integer',
          description: '记忆 ID'
        },
        forgotten: {
          type: 'boolean',
          description: '遗忘 (true) 或恢复 (false)，默认 true'
        }
      },
      required: ['id']
    },
    handler: async (params) => {
      try {
        const result = forgetMemory(params.id, params.forgotten !== false)
        if (result.changes === 0) {
          return { success: false, error: 'Memory not found' }
        }
        return { success: true }
      } catch (err) {
        return { success: false, error: err.message }
      }
    }
  })

  // ivan_memory_link - Create relation between memories
  ctx.tool('ivan_memory_link', {
    description: '在两条记忆之间建立关系',
    parameters: {
      type: 'object',
      properties: {
        from_id: {
          type: 'integer',
          description: '起始记忆 ID'
        },
        to_id: {
          type: 'integer',
          description: '目标记忆 ID'
        },
        relation_type: {
          type: 'string',
          enum: Object.values(RelationType),
          description: '关系类型'
        }
      },
      required: ['from_id', 'to_id', 'relation_type']
    },
    handler: async (params) => {
      try {
        const result = linkMemories(params.from_id, params.to_id, params.relation_type)
        return { success: true, ...result }
      } catch (err) {
        return { success: false, error: err.message }
      }
    }
  })

  // ivan_memory_related - Find related memories
  ctx.tool('ivan_memory_related', {
    description: '查找与指定记忆相关的其他记忆',
    parameters: {
      type: 'object',
      properties: {
        id: {
          type: 'integer',
          description: '记忆 ID'
        },
        relation_type: {
          type: 'string',
          enum: Object.values(RelationType),
          description: '可选：按关系类型过滤'
        }
      },
      required: ['id']
    },
    handler: async (params) => {
      try {
        const memories = getRelatedMemories(params.id, params.relation_type)
        return { success: true, memories, count: memories.length }
      } catch (err) {
        return { success: false, error: err.message }
      }
    }
  })

  // Cleanup on dispose
  ctx.on('dispose', () => {
    try {
      closeDatabase()
      ctx.logger?.info?.('[ivangelion] Database closed')
    } catch (err) {
      ctx.logger?.error?.('[ivangelion] Error closing database:', err)
    }
  })
}
