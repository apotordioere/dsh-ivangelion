import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('pet routes admit only the token written for the desktop pet', async t => {
  const root = fs.mkdtempSync(join(tmpdir(), 'ivan-token-'))
  process.env.IVANGELION_HOME = root
  t.after(() => {
    delete process.env.IVANGELION_HOME
    fs.rmSync(root, { recursive: true, force: true })
  })
  const { petAuth, petToken, PET_TOKEN_FILE } = await import('../src/pet-token.js')
  const token = petToken()
  assert.match(token, /^[0-9a-f]{64}$/)
  assert.equal(fs.readFileSync(PET_TOKEN_FILE, 'utf8').trim(), token)
  assert.equal(petAuth({ headers: { 'x-ivan-token': token } }), 'anonymous')
  assert.equal(petAuth({ headers: new Headers({ 'x-ivan-token': token }) }), 'anonymous')
  assert.equal(petAuth({ headers: {} }), 'deny')
  assert.equal(petAuth({}), 'deny')
  assert.equal(petAuth({ headers: { 'x-ivan-token': 'f'.repeat(64) } }), 'deny')
  assert.equal(petAuth({ headers: { 'x-ivan-token': '' } }), 'deny')
  // 再读一次拿到的是同一枚，不会因为进程内缓存抖动
  assert.equal(petToken(), token)
})
