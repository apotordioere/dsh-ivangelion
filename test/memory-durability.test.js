import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { syncBuiltinESMExports } from 'node:module'

test('failed replace rolls back; external edits and corrupt files survive', async t => {
  const root = fs.mkdtempSync(join(tmpdir(), 'ivan-durable-'))
  process.env.IVANGELION_HOME = root
  t.after(() => fs.rmSync(root, {recursive:true, force:true}))
  const db = await import('../src/memory/db.js')
  const { saveMemory } = await import('../src/memory/crud.js')
  const file = join(root, 'memories.json')
  const save = content => saveMemory({type:'project',title:'test',content})
  db.initDatabase()
  save('original')
  const original = fs.readFileSync(file,'utf8')
  const rename = fs.renameSync
  try {
    fs.renameSync = () => { throw new Error('replace failed') }
    syncBuiltinESMExports()
    assert.throws(() => save('lost'), /replace failed/)
  } finally { fs.renameSync = rename; syncBuiltinESMExports() }
  assert.equal(db.getStore().memories[0].content,'original')
  assert.equal(fs.readFileSync(file,'utf8'),original)
  assert.ok(!fs.readdirSync(root).some(f => f.endsWith('.tmp')))
  fs.writeFileSync(file,'{')
  assert.throws(() => save('stale'), /store changed/)
  assert.throws(db.initDatabase, SyntaxError)
  assert.throws(() => save('overwrite'), /unavailable/)
  db.closeDatabase()
  assert.equal(fs.readFileSync(file,'utf8'),'{')
})
