import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('agent memory: save, update, scoped recall, and reload', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ivan-recall-'))
  process.env.IVANGELION_HOME = root
  try {
    const { registerAgentMemoryTools } = await import('../src/memory/agent-tools.js')
    const { saveMemory, forgetMemory, archiveMemory } = await import('../src/memory/crud.js')
    const { initDatabase, closeDatabase } = await import('../src/memory/db.js')
    initDatabase()
    const tools = new Map()
    const a = join(root, 'project-a'), b = join(root, 'project-b')
    registerAgentMemoryTools({ effect: fn => fn(), tools: { register: t => tools.set(t.name, t) },
      sessions: { get: id => id === 'a' || id === 'b' ? ({header: {cwd: id === 'a' ? a : b}}) : undefined } })
    const save = (id, content, scope) => tools.get('ivan_memory_save').execute({type:'preference',title:'图表 配色',content,scope}, {agent:{id}})
    const search = id => tools.get('ivan_memory_search').execute({query:'配色，图表'}, {agent:{id}})
    await save('a','工作区甲')
    await save('b','工作区乙')
    await save('a','甲新版')
    await save('a','全局约定','global')
    const hidden = saveMemory({type:'preference',title:'图表配色 私有',content:'不外露',sensitivity:'private'})
    forgetMemory(saveMemory({type:'preference',title:'图表配色 作废',content:'旧偏好'}).id)
    assert.ok(hidden.id)
    archiveMemory(saveMemory({type:'preference',title:'图表配色 归档',content:'归档项目'}).id)
    const recall = tools.get('ivan_memory_search')
    assert.deepEqual(JSON.parse(await recall.execute({query:'图表 配色'}, {agent:{id:'a'}})).length, 2)
    await assert.rejects(recall.execute({query:'图表 配色'}, {}), /无法确认调用会话/)
    await assert.rejects(search('unknown'), /无法确认工作区/)
    await assert.rejects(save('unknown','不保存'), /无法确认工作区/)
    closeDatabase()
    initDatabase()
    assert.deepEqual(JSON.parse(await search('a')).map(m => m.content).sort(), ['全局约定','甲新版'].sort())
    assert.deepEqual(JSON.parse(await search('b')).map(m => m.content).sort(), ['全局约定','工作区乙'].sort())
    closeDatabase()
  } finally {
    delete process.env.IVANGELION_HOME
    rmSync(root, {recursive:true,force:true})
  }
})
