'use strict'
// Optional loopback server. CSV/Excel/JSON/SQL files are read in the browser,
// or pushed live from DataMap CLI (`datamap serve` / `datamap push`).
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const Data = require('./data.js')
const { layoutTables } = require('./cli/layout.cjs')
const { safeJSONForScript } = require('./cli/bundler.cjs')

const MAX_PUSH_BYTES = 64 * 1024 * 1024

const assets = new Map([
 ['index.html', 'text/html'],
 ['style.css', 'text/css'],
 ['data.js', 'text/javascript'],
 ['indexes.js', 'text/javascript'],
 ['sql.js', 'text/javascript'],
 ['storage.js', 'text/javascript'],
 ['panels.js', 'text/javascript'],
 ['app.js', 'text/javascript']
])

function readBody(req, limitBytes = MAX_PUSH_BYTES) {
 return new Promise((resolve, reject) => {
  const chunks = []
  let size = 0
  req.on('data', chunk => {
   size += chunk.length
   if (size > limitBytes) {
    reject(Object.assign(new Error('Payload vượt quá giới hạn 64 MB.'), { statusCode: 413 }))
    req.destroy()
    return
   }
   chunks.push(chunk)
  })
  req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
  req.on('error', reject)
 })
}

function mergeLiveState(currentData, incomingData) {
 const tables = currentData.tables.map(t => ({ ...t, cols: t.cols.map(c => ({ ...c })) }))
 const links = (currentData.links || []).map(e => e.slice())
 const notes = (currentData.notes || []).map(n => ({ ...n }))
 let seq = Math.max(
  currentData.seq || 1,
  ...tables.map(t => (t.id || 0) + 1),
  ...notes.map(n => (n.id || 0) + 1)
 )

 const idMap = new Map()
 const existingNames = new Set(tables.map(t => t.name))
 for (const t of incomingData.tables) idMap.set(t.id, seq++)
 for (const t of incomingData.tables) {
  let name = t.name
  let suffix = 2
  while (existingNames.has(name)) name = `${t.name} (${suffix++})`
  existingNames.add(name)
  const cols = t.cols.map(c => (c.ref ? { ...c, ref: [idMap.get(c.ref[0]), c.ref[1]] } : { ...c }))
  const copy = { ...t, id: idMap.get(t.id), name, cols }
  delete copy.x
  delete copy.y
  tables.push(copy)
 }
 for (const edge of incomingData.links || []) {
  const [a, i, b, j, kind] = edge
  if (!kind && idMap.has(a) && idMap.has(b)) links.push([idMap.get(a), i, idMap.get(b), j])
 }
 for (const note of incomingData.notes || []) {
  notes.push({ ...note, id: seq++ })
 }
 const syncedLinks = Data.syncKeyLinks(tables, links)
 layoutTables(tables, syncedLinks, { notes })
 return { format: 'DataMap/1', tables, links: syncedLinks, notes, seq }
}

function createServer(options = {}) {
 const live = !!options.live
 const clients = new Set()
 let revision = 1

 let liveState = live
  ? {
     title: options.title || 'DataMap Live',
     theme: options.theme || null,
     preview: !!options.preview,
     compact: !!options.compact,
     revision,
     data: options.initialData || { format: 'DataMap/1', tables: [], links: [], notes: [], seq: 1 }
    }
  : null

 if (live && liveState.data?.tables?.length) {
  layoutTables(liveState.data.tables, liveState.data.links || [], {
   compact: liveState.compact,
   notes: liveState.data.notes || []
  })
 }

 function broadcast(message) {
  const payload = JSON.stringify({
   revision,
   tables: liveState.data.tables.length,
   links: liveState.data.links.length,
   message: message || `Đã cập nhật sơ đồ (${liveState.data.tables.length} bảng)`
  })
  const frame = `event: update\ndata: ${payload}\n\n`
  for (const res of clients) {
   try {
    res.write(frame)
   } catch {
    clients.delete(res)
   }
  }
 }

 function updateState(next, message) {
  if (!live) return liveState
  const mode = next.mode === 'merge' ? 'merge' : 'replace'
  const rawData = next.data || next
  const nextData = mode === 'merge'
   ? mergeLiveState(liveState.data, rawData)
   : {
      format: 'DataMap/1',
      tables: rawData.tables || [],
      links: Data.syncKeyLinks(rawData.tables || [], rawData.links || []),
      notes: rawData.notes || [],
      seq: rawData.seq || (Math.max(0, ...(rawData.tables || []).map(t => t.id || 0), ...(rawData.notes || []).map(n => n.id || 0)) + 1)
     }
  layoutTables(nextData.tables, nextData.links, { compact: next.compact ?? liveState.compact, notes: nextData.notes })
  revision++
  liveState = {
   title: next.title || liveState.title,
   theme: next.theme !== undefined ? next.theme : liveState.theme,
   preview: next.preview !== undefined ? !!next.preview : liveState.preview,
   compact: next.compact !== undefined ? !!next.compact : liveState.compact,
   revision,
   data: nextData
  }
  broadcast(message || next.message)
  return liveState
 }

 const pingTimer = live
  ? setInterval(() => {
     for (const res of clients) {
      try {
       res.write(': ping\n\n')
      } catch {
       clients.delete(res)
      }
     }
    }, 25000)
  : null
 if (pingTimer && typeof pingTimer.unref === 'function') pingTimer.unref()

 const server = http.createServer(async (req, res) => {
  const route = (req.url || '/').split('?')[0]

  if (live && route === '/api/health' && req.method === 'GET') {
   res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
   res.end(JSON.stringify({
    ok: true,
    live: true,
    revision,
    tables: liveState.data.tables.length,
    links: liveState.data.links.length,
    clients: clients.size
   }))
   return
  }

  if (live && route === '/api/state' && req.method === 'GET') {
   res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
   res.end(JSON.stringify(liveState))
   return
  }

  if (live && route === '/api/events' && req.method === 'GET') {
   res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive'
   })
   res.write(`event: ready\ndata: ${JSON.stringify({ revision })}\n\n`)
   clients.add(res)
   req.on('close', () => clients.delete(res))
   return
  }

  if (live && route === '/api/push' && req.method === 'POST') {
   try {
    const raw = await readBody(req)
    const body = JSON.parse(raw)
    const project = body.data || body
    if (!project || !Array.isArray(project.tables)) {
     res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' })
     res.end(JSON.stringify({ ok: false, error: 'Payload thiếu danh sách bảng (tables).' }))
     return
    }
    const updated = updateState(
     {
      mode: body.mode === 'merge' ? 'merge' : 'replace',
      title: body.title,
      theme: body.theme,
      preview: body.preview,
      compact: body.compact,
      message: body.message,
      data: project
     },
     body.message
    )
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify({
     ok: true,
     revision: updated.revision,
     tables: updated.data.tables.length,
     links: updated.data.links.length,
     clients: clients.size
    }))
   } catch (err) {
    const code = err.statusCode || 400
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ ok: false, error: err.message || String(err) }))
   }
   return
  }

  const file = route === '/' ? 'index.html' : route.slice(1)
  if (!['GET', 'HEAD'].includes(req.method) || !assets.has(file)) {
   res.writeHead(404).end()
   return
  }
  fs.readFile(path.join(__dirname, file), (error, bytes) => {
   if (error) {
    res.writeHead(500).end()
    return
   }
   let body = bytes
   if (live && file === 'index.html') {
    const liveBoot = `<script>window.__DATAMAP_LIVE__=${safeJSONForScript({ title: liveState.title })};</script>`
    body = Buffer.from(
     bytes.toString('utf8').replace('<script src="indexes.js">', `${liveBoot}\n<script src="indexes.js">`),
     'utf8'
    )
   }
   res.writeHead(200, {
    'Content-Type': assets.get(file) + '; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
   })
   res.end(req.method === 'HEAD' ? undefined : body)
  })
 })

 server.on('close', () => {
  if (pingTimer) clearInterval(pingTimer)
  for (const res of clients) {
   try {
    res.end()
   } catch {}
  }
  clients.clear()
 })

 function close() {
  if (pingTimer) clearInterval(pingTimer)
  for (const res of clients) {
   try {
    res.end()
   } catch {}
  }
  clients.clear()
  return new Promise(resolve => {
   server.close(() => resolve())
   if (typeof server.closeAllConnections === 'function') server.closeAllConnections()
  })
 }

 return {
  server,
  close,
  updateState,
  getState: () => liveState,
  clientCount: () => clients.size
 }
}

if (require.main === module) {
 const port = Number(process.env.PORT) || 5173
 const host = process.env.HOST || '127.0.0.1'
 const { server } = createServer({ live: false })
 server.listen(port, host, () => {
  console.log(`DataMap  http://${host}:${port}/`)
 })
}

module.exports = { createServer }
