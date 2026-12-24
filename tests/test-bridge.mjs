// Offline logic test for the dsh-float-chat bridge (uses a fake sessionController).
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Readable } from 'node:stream'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const mod = await import(pathToFileURL(path.join(root, 'plugin', 'host.js')).href)
const routes = []
const listeners = new Map()
const historyRecords = [
  { type: 'event', event: { seq: 0, type: 'user/message', time: 1, data: { content: [{ type: 'text', text: 'parent Q' }], source: { kind: 'user' } } } },
  { type: 'event', event: { seq: 1, type: 'assistant/message', time: 2, data: { message: { content: [{ type: 'text', text: 'parent A' }] } } } },
  { type: 'event', event: { seq: 2, type: 'session/end-seed', time: 3, data: { inherited: true } } },
]
let prompted = null
let created = null
const sc = {
  async events() { return { records: historyRecords, cursor: 2, hasMore: false } },
  async create(req) { created = req; return { sessionId: 'session-child' } },
  async fork() { return { sessionId: 'session-child' } },
  async prompt(req) { prompted = req; return { accepted: true } },
  async state() { return { cursor: 2, active: true, running: false, queue: null, pendingInput: [] } },
  async attachment(req) { return { attachment: req.attachment, data: 'AAAA' } },
}
const ctx = {
  logger: { warn: (...args) => console.log('WARN', ...args) },
  webServer: {
    port: 51234,
    register(def) { routes.push(def); return () => {} },
  },
  get(name) { return name === 'sessionController' ? sc : undefined },
  on(name, cb) { if (!listeners.has(name)) listeners.set(name, []); listeners.get(name).push(cb); return () => {} },
  emit() {},
  effect() {},
}
mod.apply(ctx)

async function call(method, body) {
  const def = routes.find((route) => route.path === '/dsh-float-chat/api' && route.kind === 'prefix')
  const req = Readable.from([Buffer.from(JSON.stringify(body))])
  req.method = 'POST'
  req.url = '/dsh-float-chat/api/' + method
  let out = ''
  const res = {
    writeHead(code) { this.code = code },
    end(chunk) { if (chunk !== undefined) out += String(chunk) },
  }
  await def.handler(req, res)
  return { status: res.code, body: JSON.parse(out) }
}

let failures = 0
function check(name, cond) {
  console.log((cond ? 'PASS ' : 'FAIL ') + name)
  if (!cond) failures++
}

const start = await call('sidechat.start', { sessionId: 'session-parent' })
check('start creates an independent session and returns childId', start.status === 200 && start.body.ok === true && start.body.value.childId === 'session-child' && created !== null)

const first = await call('sidechat.events', { childId: 'session-child', afterSeq: 0 })
const firstSeqs = first.body.value.events.map((event) => event.seq)
check('history starts at fork boundary when present (parent prefix dropped)', JSON.stringify(firstSeqs) === '[2]')

const prompt = await call('sidechat.prompt', { childId: 'session-child', text: 'look', receipts: ['r1', 'r2'] })
check('prompt accepted', prompt.status === 200 && prompt.body.value.accepted === true)
check('prompt content = text + two file receipts', JSON.stringify(prompted.content) === JSON.stringify([
  { type: 'text', text: 'look' }, { type: 'file', receiptId: 'r1' }, { type: 'file', receiptId: 'r2' },
]))
check('prompt uses queue mode + uuid', prompted.mode === 'queue' && typeof prompted.requestId === 'string' && prompted.sessionId === 'session-child')

// live events: register watcher then emit through the fake Cordis event bus
const onSessionEvent = (listeners.get('session/event') || [])[0]
const onStream = (listeners.get('agent/assistant-stream') || [])[0]
check('both host listeners registered', typeof onSessionEvent === 'function' && typeof onStream === 'function')
onSessionEvent({ id: 'session-child' }, { seq: 3, type: 'user/message', data: { content: [{ type: 'text', text: 'look' }, { type: 'image', attachment: { attachmentId: 'sha256:x', mediaType: 'image/png', bytes: 70, width: 1, height: 1, name: 'tiny.png' } }], source: { kind: 'user' } } })
onStream({ agent: { session: { id: 'session-child' } }, frame: { type: 'start', attemptId: 'a1', revision: 1, turn: 0, step: 0 } })
onStream({ agent: { session: { id: 'session-child' } }, frame: { type: 'chunk', attemptId: 'a1', revision: 2, index: 0, time: 1, chunk: { type: 'text-delta', index: 0, text: 'hi' } } })
const second = await call('sidechat.events', { childId: 'session-child', afterSeq: 2 })
check('incremental events include new durable user row', second.body.value.events.some((event) => event.seq === 3 && event.type === 'user/message'))
check('live chunk mapped with turn/step (snapshot)', second.body.value.live.length === 1 && second.body.value.live[0].data.chunk.text === 'hi' && second.body.value.live[0].data.turn === 0)
onStream({ agent: { session: { id: 'session-child' } }, frame: { type: 'chunk', attemptId: 'a1', revision: 3, index: 0, time: 2, chunk: { type: 'text-delta', index: 0, text: ' there' } } })
const again = await call('sidechat.events', { childId: 'session-child', afterSeq: 3 })
check('repeated poll returns idempotent accumulated snapshot', again.body.value.live.length === 1 && again.body.value.live[0].data.chunk.text === 'hi there')
onSessionEvent({ id: 'session-child' }, { seq: 4, type: 'assistant/message', data: { turn: 0, step: 0, message: { content: [{ type: 'text', text: 'hi there' }] } } })
const third = await call('sidechat.events', { childId: 'session-child', afterSeq: 3 })
check('assistant/message clears live buffer', third.body.value.live.length === 0 && third.body.value.events.some((event) => event.seq === 4))

const info = await call('sidechat.info', { childId: 'session-child' })
check('info reports idle', info.body.value.status === 'idle')
const att = await call('sidechat.attachment', { childId: 'session-child', attachment: { attachmentId: 'sha256:x', mediaType: 'image/png' } })
check('attachment returns data', att.body.value.data === 'AAAA')

const unknown = await call('sidechat.nope', {})
check('unknown method -> 404 JSON error', unknown.status === 404 && unknown.body.ok === false && /unknown float-chat API method/.test(unknown.body.error.message))

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES')
process.exit(failures === 0 ? 0 : 1)
