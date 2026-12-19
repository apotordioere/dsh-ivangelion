/**
 * 记忆闭环的本机 HTTP 入口。
 * 控制类接口（状态/触发/通知）要桌宠令牌（x-ivan-token 头或 ?token=）。
 * 记忆册页面也把令牌带在查询串里，宠物托盘用它打开默认浏览器。
 */
import { timingSafeEqual } from 'node:crypto'
import { petAuth, petToken } from '../pet-token.js'
import { htmlEscape, fmtLocal, isDayKey, tokenFromQuery, readBodyLimited } from './util.js'

const KIND_LABEL = {
  fact: '事实',
  preference: '偏好',
  event: '经历过',
  promise: '约定',
  lesson: '学会的',
  relation: '我们之间',
}
const ABOUT_LABEL = { user: '哥', ivan: '我', shared: '我们' }
const STATUS_LABEL = { pending: '等着整理', running: '正在整理', done: '整理好了', stale: '之后又聊了新的，等着补记', error: '这次没整理成', skipped: '这天没聊什么' }

function tokenMatches(req, url) {
  const q = String(url.searchParams.get('token') || '')
  if (q) {
    try {
      const a = Buffer.from(q, 'utf8')
      const b = Buffer.from(petToken(), 'utf8')
      if (a.length === b.length && timingSafeEqual(a, b)) return true
    } catch {}
  }
  try {
    return petAuth(req) === 'anonymous'
  } catch {
    return false
  }
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(body) })
  res.end(body)
}

function sendHtml(res, status, html) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
  })
  res.end(html)
}

function sendText(res, status, text) {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
  res.end(text)
}

function stars(n) {
  const k = Math.max(1, Math.min(5, Number(n) || 3))
  return '●'.repeat(k) + '○'.repeat(5 - k)
}

function bookHtml(data, status, token, msg = '') {
  const esc = htmlEscape
  const counts = data.counts || {}
  const traits = [...(data.persona?.traits || [])].reverse()
  const active = data.items.filter((m) => m.status === 'active').sort((a, b) => (b.importance - a.importance) || ((b.strength || 1) - (a.strength || 1)) || (b.id - a.id))
  const gone = data.items.filter((m) => m.status !== 'active').sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
  const summaries = data.summaries || []
  const days = Object.entries(data.days || {}).sort(([a], [b]) => b.localeCompare(a))
  const badDays = days.filter(([, i]) => i && (i.status === 'error' || i.status === 'pending' || i.status === 'stale'))
  const lastLedger = (status.ledger || [])[status.ledger.length - 1] || null
  const tokenAttr = esc(token)

  const memoryCards = active.length === 0
    ? '<p class="empty">记忆册还是空的。等今天整理完，这里就会有第一笔。</p>'
    : active.map((m) => `
      <article class="card mem">
        <div class="mem-head"><span class="tag">${esc(KIND_LABEL[m.kind] || m.kind)}</span><span class="dim">关于 ${esc(ABOUT_LABEL[m.about] || m.about)}</span><span class="stars" title="重要度 ${esc(m.importance)}/5">${stars(m.importance)}</span></div>
        <p class="mem-text">${esc(m.text)}</p>
        <div class="mem-foot"><span>印证 ×${esc(m.strength || 1)}</span><span>第一次 ${esc(m.firstSeen || '')}</span><span>最近 ${esc(m.lastSeen || '')}</span>
          <form method="post" action="/ivan-mind/memory/forget" class="inline-form">
            <input type="hidden" name="token" value="${tokenAttr}"><input type="hidden" name="id" value="${esc(m.id)}"><input type="hidden" name="action" value="forget">
            <button type="submit" class="quiet-btn">放下这条</button>
          </form>
        </div>
      </article>`).join('')

  const traitCards = traits.length === 0
    ? '<p class="empty">还没有新长出来的性格。多数平常日子这里都是空的，等真的被相处改变一点，才会记在这儿。</p>'
    : traits.map((t) => `
      <article class="card trait">
        <p class="trait-text">${esc(t.text)}</p>
        <p class="dim">${esc(t.day || fmtLocal(Date.parse(t.at)))}${t.source === 'mind' ? ' · 从那天的相处里长出来的' : ''}${t.reason ? ' · ' + esc(t.reason) : ''}</p>
      </article>`).join('')

  const diaryCards = summaries.length === 0
    ? '<p class="empty">还没有整理过任何一天。</p>'
    : summaries.map((s) => {
        const c = s.counts || {}
        return `
      <article class="card diary">
        <div class="diary-head"><h3>${esc(s.date)}</h3><span class="dim">${esc(fmtLocal(Date.parse(s.generatedAt)))} 整理</span></div>
        <p class="diary-text">${esc(s.diary || '')}</p>
        <div class="chips">
          <span>素材 ${esc(c.messages || 0)} 条</span><span>新记住 ${esc(c.added || 0)}</span><span>又印证 ${esc(c.reinforced || 0)}</span>
          ${c.traitsAdded ? `<span class="up">性格 +${esc(c.traitsAdded)}</span>` : ''}${c.traitsDropped ? `<span class="down">性格 −${esc(c.traitsDropped)}</span>` : ''}
        </div>
        ${(s.traitsAdded && s.traitsAdded.length) ? `<p class="small">新长出来的：${esc(s.traitsAdded.join('；'))}</p>` : ''}
        ${(s.warnings && s.warnings.length) ? `<p class="small warn">备注：${esc(s.warnings.join('；'))}</p>` : ''}
      </article>`
      }).join('')

  const goneCards = gone.length === 0
    ? '<p class="empty">还没有放下或更新的记忆。</p>'
    : gone.map((m) => `
      <article class="card gone">
        <p class="mem-text">${esc(m.text)}</p>
        <div class="mem-foot"><span>${m.status === 'forgotten' ? '已放下' : '被更新的记忆取代'}${m.forgottenAt ? ' · ' + esc(fmtLocal(Date.parse(m.forgottenAt))) : ''}</span>
        ${m.status === 'forgotten' ? `<form method="post" action="/ivan-mind/memory/forget" class="inline-form"><input type="hidden" name="token" value="${tokenAttr}"><input type="hidden" name="id" value="${esc(m.id)}"><input type="hidden" name="action" value="restore"><button type="submit" class="quiet-btn">重新记起</button></form>` : ''}
        </div>
      </article>`).join('')

  const dayRows = days.length === 0
    ? '<p class="empty">循环还没开始跑。</p>'
    : days.slice(0, 14).map(([date, i]) => `<tr><td>${esc(date)}</td><td>${esc(STATUS_LABEL[i.status] || i.status || '—')}</td><td>${esc(i.messageCount ?? i.summarizedCount ?? 0)}</td><td>${esc(i.runs || 0)}</td><td>${i.error ? '<span class="warn">' + esc(i.error) + '</span>' : '—'}</td></tr>`).join('')

  const ledgerLine = lastLedger
    ? `${esc(fmtLocal(Date.parse(lastLedger.at)))} · ${lastLedger.ok ? '成功' : '失败'} · ${esc(lastLedger.ms ?? '—')} ms · ${esc(lastLedger.provider || '')}/${esc(lastLedger.model || '')}${lastLedger.usage ? ' · 用量 ' + esc(JSON.stringify(lastLedger.usage)) : ''}${lastLedger.error ? ' · ' + esc(lastLedger.error) : ''}`
    : '还没有调用过模型。'

  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ivan 的记忆册</title>
<style>
:root{--ink:#1c2b3a;--dim:#60758a;--line:#dbe5ef;--blue:#3b82c4;--bg:#f4f8fc;--card:#fff;--soft:#eaf3fb;--warn:#a15a2a;--good:#2f7d6b}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.75 "Microsoft YaHei","PingFang SC",system-ui,sans-serif}
.wrap{max-width:980px;margin:0 auto;padding:36px 22px 72px}
header.top{display:flex;align-items:center;gap:16px;margin-bottom:22px}.mark{width:46px;height:46px;border-radius:13px;background:linear-gradient(145deg,#e8f4ff,#b9daf7);display:flex;align-items:center;justify-content:center;font-size:24px;color:#2766a0;box-shadow:0 4px 14px #3b82c422}
h1{font-size:27px;margin:0;letter-spacing:.02em}.sub{color:var(--dim);margin:2px 0 0;font-size:13px}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:20px 0 28px}.stat{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px 16px}.stat b{font-size:24px;display:block;line-height:1.25}.stat span{color:var(--dim);font-size:12.5px}
h2{font-size:18px;margin:32px 0 12px;display:flex;align-items:baseline;gap:8px}h2 small{font-size:12px;color:var(--dim);font-weight:400}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px 18px;margin:10px 0}
.mem-text{margin:8px 0;font-size:16px}.mem-head{display:flex;align-items:center;gap:9px;flex-wrap:wrap}.tag{background:var(--soft);color:#2b6ca8;border-radius:999px;padding:1px 10px;font-size:12px}.dim{color:var(--dim);font-size:12.5px}.stars{color:#4b93d3;font-size:11px;letter-spacing:1px;margin-left:auto}
.mem-foot{display:flex;align-items:center;gap:14px;flex-wrap:wrap;color:var(--dim);font-size:12.5px}.inline-form{display:inline;margin:0}.quiet-btn{margin-left:auto;border:0;background:transparent;color:var(--dim);font:inherit;font-size:12.5px;cursor:pointer;text-decoration:underline dotted;padding:2px 0}.quiet-btn:hover{color:#b14d42}
.trait .trait-text{margin:0 0 4px;font-size:17px;color:#1f5d93}.trait{border-left:4px solid #6aaee6}
.diary-head{display:flex;align-items:baseline;gap:12px}.diary-head h3{margin:0;font-size:16px}.diary-text{margin:10px 0;white-space:pre-wrap}.chips{display:flex;gap:8px;flex-wrap:wrap;font-size:12px;color:var(--dim)}.chips span{background:var(--soft);border-radius:999px;padding:1px 10px}.chips .up{color:var(--good);background:#e6f5f0}.chips .down{color:var(--warn);background:#fbeee3}.small{font-size:12.5px;margin:8px 0 0}.warn{color:var(--warn)}
.empty{color:var(--dim);border:1px dashed var(--line);border-radius:14px;padding:16px 18px;background:#fafcfe;font-size:13.5px}
details.more{margin-top:10px}details.more summary{cursor:pointer;color:var(--dim);font-size:13px;margin:18px 0 6px}.gone{opacity:.82;background:#fbfcfe}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden;font-size:13px}th,td{padding:8px 10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}th{background:var(--soft);color:#42617d;font-weight:500}tr:last-child td{border-bottom:0}
.note{background:#fff;border:1px solid var(--line);border-radius:14px;padding:16px 18px;font-size:13px;color:var(--dim)}.note b{color:var(--ink);font-weight:500}.notice{background:#e8f3fc;border:1px solid #c4def5;color:#245c8d;border-radius:12px;padding:10px 14px;margin-bottom:16px;font-size:13.5px}
footer{margin-top:34px;color:var(--dim);font-size:12px;text-align:center}@media(max-width:640px){.stats{grid-template-columns:repeat(2,1fr)}.wrap{padding:22px 14px 50px}}
</style></head><body><div class="wrap">
<header class="top"><div class="mark">◈</div><div><h1>Ivan 的记忆册</h1><p class="sub">每天整理一次。互动沉淀成记忆，反复印证的，才慢慢长成我的性格。</p></div></header>
${msg ? `<div class="notice">${esc(msg)}</div>` : ''}
<div class="stats"><div class="stat"><b>${esc(counts.active || 0)}</b><span>还在记着的事</span></div><div class="stat"><b>${esc(counts.daysSummarized || 0)}</b><span>整理过的日子</span></div><div class="stat"><b>${esc(traits.length)}</b><span>新长出来的性格</span></div><div class="stat"><b>${esc((counts.superseded || 0) + (counts.forgotten || 0))}</b><span>已经更新或放下</span></div></div>

<h2>新长出来的我 <small>最多留最近 6 条；身份、形象、语气底色和工作契约不在这里改</small></h2>
${traitCards}

<h2>我记着的事 <small>只有这些会被带进下一次对话；最多自动带要紧的 ${esc(16)} 条，其余用工具翻</small></h2>
${memoryCards}

<div class="note"><b>怎么运作：</b>每天 ${esc(status.dailyAt)} 之后自动整理这一天（凌晨 ${esc(status.boundaryHour)} 点前还算前一天）。只读 DSH 会话里哥和我的文字，不读思考过程和工具输出；子代理会话不算。记忆、日记、模型调用记录都只放在这台电脑的本地状态目录。模型不可用时会保留当天素材和错误，有限重试，不会拿没总结的内容去改人设。</div>

<h2>每天的我 <small>按日期倒序</small></h2>
${diaryCards}

<details class="more"><summary>已经放下或被取代的记忆（${gone.length}）</summary>${goneCards}</details>
<details class="more"><summary>循环运转情况（最近 14 个逻辑日）</summary>
${badDays.length ? `<p class="small warn">有 ${badDays.length} 天还没收尾：${esc(badDays.slice(0, 5).map(([d, i]) => d + '（' + (STATUS_LABEL[i.status] || i.status) + '）').join('、'))}</p>` : ''}
<table><thead><tr><th>日期</th><th>状态</th><th>素材条数</th><th>已整理次数</th><th>最近错误</th></tr></thead><tbody>${dayRows}</tbody></table>
<p class="small">第一次跑循环的日子：${esc(data.firstDay || '—')} · 上次扫会话：${esc(fmtLocal(Date.parse(data.lastScanAt)) || '还没扫过')}${data.lastScanError ? ' · ' + esc(data.lastScanError) : ''}</p>
<p class="small">最近一次模型调用：${ledgerLine}</p>
</details>

<footer>这页只在本机的 DSH 服务里打开。链接里带着临时令牌，别发给别人。</footer>
</div></body></html>`
}

export function registerMindRoutes(ctx, engine) {
  const disposers = []
  // DSH 的 WebRoute 默认要登录态，桌宠和本机浏览器都没有。这里让鉴权层只认
  // 桌宠令牌（请求头或查询串），处理函数里再校验一遍，其余访问一律 deny。
  const mindAuth = (req) => {
    try {
      return tokenMatches(req, new URL(req.url || '/', 'http://localhost')) ? 'anonymous' : 'deny'
    } catch {
      return 'deny'
    }
  }
  const add = (path, handler, label) => {
    disposers.push(ctx.webServer.register({ kind: 'exact', path, auth: mindAuth, handler }))
    return label
  }
  const guard = (req, res, url, needBody = false) => {
    if (tokenMatches(req, url)) return true
    sendJson(res, 403, { ok: false, error: '需要桌宠令牌' })
    return false
  }

  add('/ivan-mind/state', async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    if (!guard(req, res, url)) return
    sendJson(res, 200, engine.getStatus())
  })

  add('/ivan-mind/scan', async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    if (!guard(req, res, url)) return
    try {
      const r = await engine.scanNow()
      sendJson(res, 200, r)
    } catch (err) {
      sendJson(res, 500, { ok: false, error: String(err?.message ?? err) })
    }
  })

  add('/ivan-mind/daily', async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    if (!guard(req, res, url)) return
    if (String(req.method || 'GET').toUpperCase() !== 'POST') {
      sendJson(res, 405, { ok: false, error: '只接受 POST' })
      return
    }
    try {
      const date = url.searchParams.get('date') || undefined
      const force = url.searchParams.get('force') === '1'
      const result = await engine.runDaily(date, { force, trigger: 'http' })
      sendJson(res, result.ok ? 200 : 500, result)
    } catch (err) {
      sendJson(res, 500, { ok: false, error: String(err?.message ?? err) })
    }
  })

  add('/ivan-mind/notice', async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    if (!guard(req, res, url)) return
    try {
      const ack = url.searchParams.get('ack') || ''
      sendJson(res, 200, engine.getNotice(ack))
    } catch (err) {
      sendJson(res, 500, { ok: false, error: String(err?.message ?? err) })
    }
  })

  add('/ivan-mind/book', async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    if (!tokenMatches(req, url)) {
      sendText(res, 403, '需要从 Ivan 的桌宠托盘打开记忆册。')
      return
    }
    try {
      const token = url.searchParams.get('token') || ''
      const msg = url.searchParams.get('msg') || ''
      sendHtml(res, 200, bookHtml(engine.getBookData(), engine.getStatus(), token, msg))
    } catch (err) {
      sendText(res, 500, '记忆册打不开：' + String(err?.message ?? err))
    }
  })

  add('/ivan-mind/memory/forget', async (req, res) => {
    if (String(req.method || 'GET').toUpperCase() !== 'POST') {
      sendJson(res, 405, { ok: false, error: '只接受 POST' })
      return
    }
    let token = tokenFromQuery(req)
    let params = null
    try {
      const raw = await readBodyLimited(req, 8192)
      const ct = String(req.headers?.['content-type'] || '')
      if (ct.includes('application/json')) {
        const j = JSON.parse(raw || '{}')
        params = new URLSearchParams()
        for (const [k, v] of Object.entries(j)) params.set(k, String(v ?? ''))
      } else {
        params = new URLSearchParams(raw)
      }
      if (!token) token = params.get('token') || ''
    } catch (err) {
      sendText(res, 400, '请求不对：' + String(err?.message ?? err))
      return
    }
    const url = new URL(req.url, 'http://localhost')
    if (token) url.searchParams.set('token', token)
    if (!tokenMatches(req, url)) {
      sendText(res, 403, '令牌不对。')
      return
    }
    try {
      const id = Number(params.get('id'))
      const action = params.get('action') === 'restore' ? 'restore' : 'forget'
      const r = engine.forgetMemory(id, action === 'restore')
      const msg = r.ok
        ? (action === 'restore' ? `把「#${id}」重新记起来了。` : `把「#${id}」放下了。以后不会自动带进对话，原始日记还在。`)
        : ('没改成：' + r.error)
      const back = new URLSearchParams({ token, msg })
      res.writeHead(303, { location: '/ivan-mind/book?' + back.toString(), 'cache-control': 'no-store' })
      res.end()
    } catch (err) {
      sendText(res, 500, '没改成：' + String(err?.message ?? err))
    }
  })

  return () => {
    for (const d of disposers) {
      try {
        if (typeof d === 'function') d()
      } catch {}
    }
  }
}
