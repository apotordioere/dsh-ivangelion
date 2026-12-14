import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('token stays stable when the state dir cannot be written', async t => {
  // 把“状态目录”指到一个普通文件上：mkdir/写入都会失败
  const root = fs.mkdtempSync(join(tmpdir(), 'ivan-notoken-'))
  const blocked = join(root, 'not-a-dir')
  fs.writeFileSync(blocked, 'x')
  process.env.IVANGELION_HOME = blocked
  t.after(() => {
    delete process.env.IVANGELION_HOME
    fs.rmSync(root, { recursive: true, force: true })
  })
  const { ensurePetToken, petToken, petAuth } = await import('../src/pet-token.js')
  const first = ensurePetToken()
  assert.ok(first.error, '写盘应该失败，好让 fallback 生效')
  assert.match(first.token, /^[0-9a-f]{64}$/)
  assert.equal(petToken(), first.token)
  assert.equal(petToken(), first.token, '第二次仍要同一枚')
  assert.equal(petAuth({ headers: { 'x-ivan-token': first.token } }), 'anonymous')
  assert.equal(petAuth({ headers: {} }), 'deny')
})
