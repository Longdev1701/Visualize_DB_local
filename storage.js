'use strict'

// Keep row data separate so moving a card only writes the diagram.
// Large tables (> 10,000 rows) are stored in 10,000-row chunks in IndexedDB
// so saving/loading 200k+ rows avoids structured-clone memory spikes and
// renders the diagram immediately from chunk 0 while streaming remaining rows.
const workspace = (() => {
 const name = 'DataMap-' + location.pathname
 const fallbackKey = name + '-snapshot'
 const indexKey = 'workspaces'
 const CHUNK_SIZE = 10000
 let db, committed = new Map(), revision = 0, writable = true
 let ephemeral = false, ephemeralLabel = 'Bản chụp độc lập', memStore = new Map()
 let streamToken = 0
 let onStreamUpdate = null
 let meta = { activeId: 'default', list: [{ id: 'default', name: 'Sơ đồ chính', updated: Date.now() }] }

 const layoutKey = id => id === 'default' ? 'layout' : 'layout:' + id
 const rowKey = (id, tid) => id === 'default' ? tid : id + ':' + tid
 const chunkKey = (id, tid, c) => rowKey(id, tid) + ':c' + c

 function open(){
  return new Promise((resolve, reject) => {
   const req = indexedDB.open(name, 1)
   req.onupgradeneeded = () => req.result.createObjectStore('workspace')
   req.onerror = () => reject(req.error)
   req.onsuccess = () => resolve(req.result)
  })
 }

 function readMetaFallback(){
  try {
   const raw = localStorage.getItem(fallbackKey + '-meta')
   if (raw) {
    const parsed = JSON.parse(raw)
    if (parsed?.activeId && Array.isArray(parsed.list) && parsed.list.length) meta = parsed
   }
  } catch {}
 }
 function saveMetaFallback(){
  try { localStorage.setItem(fallbackKey + '-meta', JSON.stringify(meta)) } catch {}
 }

 async function streamRemainingChunks(id, chunkedTables, token){
  for (const { table, totalChunks } of chunkedTables) {
   const parts = [table.rows]
   for (let start = 1; start < totalChunks; start += 4) {
    if (token !== streamToken || !db) return
    const end = Math.min(totalChunks, start + 4)
    const batch = await new Promise((resolve, reject) => {
     const tx = db.transaction('workspace')
     const store = tx.objectStore('workspace')
     const out = new Array(end - start)
     for (let c = start; c < end; c++) {
      const req = store.get(chunkKey(id, table.id, c))
      req.onsuccess = () => { out[c - start] = req.result || [] }
     }
     tx.oncomplete = () => resolve(out)
     tx.onabort = () => reject(tx.error)
    })
    if (token !== streamToken) return
    for (const part of batch) parts.push(part)
    table.rows = [].concat(...parts)
    DataIndexes.invalidate(table)
    if (onStreamUpdate) onStreamUpdate(table, end === totalChunks)
    await new Promise(r => setTimeout(r, 0))
   }
   committed.set(table.id, { rows: table.rows, chunks: totalChunks })
  }
 }

 async function loadWorkspaceData(id){
  const token = ++streamToken
  committed = new Map()
  if(ephemeral) return memStore.get(id) || null
  if(!db){
   try {
    const key = id === 'default' ? fallbackKey : fallbackKey + ':' + id
    return JSON.parse(localStorage.getItem(key))
   } catch { writable = false; return null }
  }
  const chunked = []
  const layout = await new Promise((resolve, reject) => {
   const tx = db.transaction('workspace')
   const store = tx.objectStore('workspace')
   let resultLayout = null
   const req = store.get(layoutKey(id))
   req.onsuccess = () => {
    resultLayout = req.result
    if(!resultLayout) return
    for(const t of resultLayout.tables){
     if(t.rowChunks && t.rowChunks > 1){
      const totalChunks = t.rowChunks
      delete t.rowChunks
      const data = store.get(chunkKey(id, t.id, 0))
      data.onsuccess = () => {
       t.rows = data.result || []
       chunked.push({ table: t, totalChunks })
      }
     } else {
      delete t.rowChunks
      const data = store.get(rowKey(id, t.id))
      data.onsuccess = () => {
       t.rows = data.result || []
       committed.set(t.id, { rows: t.rows, chunks: 1 })
      }
     }
    }
   }
   tx.oncomplete = () => resolve(resultLayout)
   tx.onabort = () => reject(tx.error)
  })
  if (chunked.length && token === streamToken) {
   streamRemainingChunks(id, chunked, token).catch(err => console.error(err))
  }
  return layout
 }

 async function load(){
  try {
   db = await open()
   await new Promise((resolve, reject) => {
    const tx = db.transaction('workspace')
    const req = tx.objectStore('workspace').get(indexKey)
    req.onsuccess = () => {
     if (req.result?.activeId && Array.isArray(req.result.list) && req.result.list.length) meta = req.result
    }
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
   })
  } catch {
   readMetaFallback()
  }
  return loadWorkspaceData(meta.activeId)
 }

 function writeMeta(){
  if(ephemeral || !writable) return Promise.resolve()
  if(!db){ saveMetaFallback(); return Promise.resolve() }
  return new Promise((resolve, reject) => {
   const tx = db.transaction('workspace', 'readwrite')
   tx.objectStore('workspace').put(meta, indexKey)
   tx.oncomplete = () => resolve()
   tx.onabort = () => reject(tx.error)
  })
 }

 function write(tables, links, seq, notes, id){
  return new Promise((resolve, reject) => {
   if(!writable) throw Error('storage')
   const entry = meta.list.find(w => w.id === id)
   if(entry) entry.updated = Date.now()
   if(!db){
    const key = id === 'default' ? fallbackKey : fallbackKey + ':' + id
    localStorage.setItem(key, JSON.stringify({tables, links, seq, notes}))
    saveMetaFallback()
    resolve()
    return
   }
   const tx = db.transaction('workspace', 'readwrite')
   const store = tx.objectStore('workspace')
   const next = new Map()
   const tableMetas = tables.map(({rows, ...tMeta}) => {
    const numChunks = rows.length > CHUNK_SIZE ? Math.ceil(rows.length / CHUNK_SIZE) : 1
    next.set(tMeta.id, { rows, chunks: numChunks })
    return numChunks > 1 ? { ...tMeta, rowChunks: numChunks } : tMeta
   })
   tx.oncomplete = () => { committed = next; resolve() }
   tx.onabort = () => reject(tx.error)
   try {
    store.put(meta, indexKey)
    store.put({tables: tableMetas, links, seq, notes}, layoutKey(id))
    for(const [tid, info] of next){
     const prev = committed.get(tid)
     if(prev && prev.rows === info.rows && prev.chunks === info.chunks) continue
     if(info.chunks === 1){
      store.put(info.rows, rowKey(id, tid))
      if(prev?.chunks > 1){
       for(let c = 0; c < prev.chunks; c++) store.delete(chunkKey(id, tid, c))
      }
     } else {
      if(!prev || prev.chunks === 1) store.delete(rowKey(id, tid))
      for(let c = 0; c < info.chunks; c++){
       store.put(info.rows.slice(c * CHUNK_SIZE, (c + 1) * CHUNK_SIZE), chunkKey(id, tid, c))
      }
      if(prev?.chunks > info.chunks){
       for(let c = info.chunks; c < prev.chunks; c++) store.delete(chunkKey(id, tid, c))
      }
     }
    }
    for(const [tid, prev] of committed.entries()){
     if(next.has(tid)) continue
     if(prev.chunks > 1){
      for(let c = 0; c < prev.chunks; c++) store.delete(chunkKey(id, tid, c))
     } else store.delete(rowKey(id, tid))
    }
   } catch(error) {
    tx.abort()
    reject(error)
   }
  })
 }

 // Avoid racing consecutive drag/import/delete transactions.
 let queue = Promise.resolve()
 function save(tables, links, seq, notes = []){
  const current = ++revision
  const id = meta.activeId
  const snapshot = tables.map(t => ({...t}))
  const edges = links.slice()
  const noteSnap = notes.map(n => ({...n}))
  if(ephemeral){
   const entry = meta.list.find(w => w.id === id)
   if(entry) entry.updated = Date.now()
   memStore.set(id, { tables: snapshot, links: edges, seq, notes: noteSnap })
   if($('saved')) $('saved').innerHTML = icon('check', 16) + ephemeralLabel
   return Promise.resolve()
  }
  $('saved').textContent = 'Đang lưu…'
  queue = queue.then(() => write(snapshot, edges, seq, noteSnap, id)).then(() => {
   if(revision === current) $('saved').innerHTML = icon('check', 16) + 'Đã lưu cục bộ'
  }).catch(() => {
   $('saved').textContent = 'Chưa lưu'
   toast('Trình duyệt không lưu được thay đổi. Hãy giữ tệp gốc và tải bản sao trước khi đóng.')
  })
  return queue
 }

 function list(){
  return meta.list.map(w => ({...w, active: w.id === meta.activeId}))
 }
 function active(){
  return meta.list.find(w => w.id === meta.activeId) || meta.list[0]
 }
 async function switchTo(id){
  await queue
  if(!meta.list.some(w => w.id === id)) return null
  meta.activeId = id
  await writeMeta()
  return loadWorkspaceData(id)
 }
 async function create(title){
  await queue
  streamToken++
  const id = 'ws-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6)
  meta.list.push({ id, name: title.trim() || 'Sơ đồ mới', updated: Date.now() })
  meta.activeId = id
  committed = new Map()
  await writeMeta()
  return id
 }
 async function rename(id, title){
  await queue
  const entry = meta.list.find(w => w.id === id)
  if(!entry || !title.trim()) return
  entry.name = title.trim()
  entry.updated = Date.now()
  await writeMeta()
 }
 async function remove(id){
  await queue
  if(meta.list.length <= 1) return null
  const idx = meta.list.findIndex(w => w.id === id)
  if(idx < 0) return null
  if(ephemeral){
   memStore.delete(id)
  } else if(!db){
   try { localStorage.removeItem(id === 'default' ? fallbackKey : fallbackKey + ':' + id) } catch {}
  } else {
   await new Promise((resolve, reject) => {
    const tx = db.transaction('workspace', 'readwrite')
    const store = tx.objectStore('workspace')
    const req = store.get(layoutKey(id))
    req.onsuccess = () => {
     const old = req.result
     store.delete(layoutKey(id))
     for(const t of old?.tables || []){
      if(t.rowChunks > 1){
       for(let c = 0; c < t.rowChunks; c++) store.delete(chunkKey(id, t.id, c))
      } else store.delete(rowKey(id, t.id))
     }
    }
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
   })
  }
  meta.list.splice(idx, 1)
  if(meta.activeId === id) meta.activeId = meta.list[0].id
  await writeMeta()
  return loadWorkspaceData(meta.activeId)
 }
 function setStreamHandler(fn){ onStreamUpdate = fn }
 function setEphemeral(enabled, title, label = 'Bản chụp độc lập'){
  ephemeral = !!enabled
  ephemeralLabel = label
  if(ephemeral){
   memStore = new Map()
   meta = { activeId: 'default', list: [{ id: 'default', name: (title || 'DataMap').trim(), updated: Date.now() }] }
  }
 }

 return { load, save, list, active, switchTo, create, rename, remove, setStreamHandler, setEphemeral }
})()

// Off-main-thread file & SQL processor using an inline Blob Web Worker
// (works on both file:// and http://localhost without external worker files).
const DataLoader = (() => {
 const SLICE_BYTES = 1536 * 1024 // 1.5 MB streaming slices
 let workerUrl = null

 function getWorkerUrl(){
  if(workerUrl) return workerUrl
  const fns = [
   inferType, detectDelimiter, buildColsFromRows, parseCSV, createCSVChunkParser,
   parseJSONData, decodeXMLEntities, excelSerialToDate, inflateRawBytes,
   unzipEntries, colLettersToIndex, parseXLSX, makeDataIndexes, makeDataMapSQL
  ].map(fn => fn.toString()).join('\n')
  const body = `'use strict';\n${fns}\nconst DataIndexes = makeDataIndexes();\nconst DataMapSQL = makeDataMapSQL();\n` + `
async function detectFileEncoding(file, preferred){
 if(preferred && preferred !== 'auto') return { encoding: preferred, offset: 0 };
 const head = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
 if(head[0] === 255 && head[1] === 254) return { encoding: 'utf-16le', offset: 2 };
 if(head[0] === 254 && head[1] === 255) return { encoding: 'utf-16be', offset: 2 };
 if(head[0] === 239 && head[1] === 187 && head[2] === 191) return { encoding: 'utf-8', offset: 3 };
 try {
  new TextDecoder('utf-8', { fatal: true }).decode(head.subarray(0, Math.max(0, head.length - 4)));
  return { encoding: 'utf-8', offset: 0 };
 } catch {
  return { encoding: 'windows-1258', offset: 0, fallback: true };
 }
}
self.onmessage = async e => {
 const { id, kind, file, opts = {}, sql, tables, seq } = e.data;
 try {
  if(kind === 'sql'){
   const res = DataMapSQL.plan(sql, tables, seq, opts);
   self.postMessage({ id, ok: true, result: res });
   return;
  }
  if(kind === 'xlsx'){
   self.postMessage({ id, progress: { pct: 15, rows: 0, stage: 'Đang giải nén tệp Excel…' } });
   const buf = await file.arrayBuffer();
   self.postMessage({ id, progress: { pct: 55, rows: 0, stage: 'Đang đọc các Sheet…' } });
   const sheets = await parseXLSX(buf, opts);
   self.postMessage({ id, ok: true, result: { multi: true, tables: sheets } });
   return;
  }
  const { encoding, offset: startOffset, fallback } = await detectFileEncoding(file, opts.encoding);
  if(kind === 'json'){
   self.postMessage({ id, progress: { pct: 25, rows: 0, stage: 'Đang đọc tệp JSON…' } });
   const bytes = new Uint8Array(await file.arrayBuffer());
   const text = new TextDecoder(encoding).decode(bytes.subarray(startOffset));
   const data = parseJSONData(text, opts);
   self.postMessage({ id, ok: true, result: { multi: false, data, fallbackEncoding: fallback ? encoding : null } });
   return;
  }
  // Streaming chunked CSV/TSV/TXT reader
  const total = file.size || 1;
  const align = encoding.startsWith('utf-16') ? 2 : 1;
  const step = ${SLICE_BYTES} - (${SLICE_BYTES} % align);
  const decoder = new TextDecoder(encoding);
  const parser = createCSVChunkParser(opts);
  let pos = startOffset;
  while(pos < file.size){
   const next = Math.min(file.size, pos + step);
   const chunkBytes = new Uint8Array(await file.slice(pos, next).arrayBuffer());
   const isLast = next >= file.size;
   const text = decoder.decode(chunkBytes, { stream: !isLast });
   parser.feed(text, isLast);
   pos = next;
   self.postMessage({ id, progress: { pct: Math.min(99, Math.round(pos / total * 100)), rows: parser.rowCount, loaded: pos, total: file.size } });
   if(parser.done) break;
  }
  const data = parser.finish();
  self.postMessage({ id, ok: true, result: { multi: false, data, fallbackEncoding: fallback ? encoding : null } });
 } catch(err) {
  self.postMessage({ id, ok: false, error: err.message || String(err), line: err.line, position: err.position });
 }
};`
  workerUrl = URL.createObjectURL(new Blob([body], { type: 'text/javascript' }))
  return workerUrl
 }

 function runWorkerTask(payload, onProgress, signal){
  return new Promise((resolve, reject) => {
   if(signal?.aborted) return reject(new DOMException('Đã hủy', 'AbortError'))
   let worker
   try { worker = new Worker(getWorkerUrl()) }
   catch { return resolve(null) } // Null triggers main-thread chunked fallback
   const id = 1
   const cleanup = () => { try { worker.terminate() } catch {} }
   if(signal){
    signal.addEventListener('abort', () => {
     cleanup()
     reject(new DOMException('Đã hủy', 'AbortError'))
    }, { once: true })
   }
   worker.onmessage = e => {
    const msg = e.data
    if(msg.id !== id) return
    if(msg.progress){ onProgress?.(msg.progress); return }
    cleanup()
    if(msg.ok) resolve(msg.result)
    else {
     const err = new Error(msg.error)
     if(msg.line) err.line = msg.line
     if(msg.position != null) err.position = msg.position
     reject(err)
    }
   }
   worker.onerror = err => {
    cleanup()
    reject(new Error(err.message || 'Lỗi xử lý tệp trong Worker.'))
   }
   worker.postMessage({ id, ...payload })
  })
 }

 async function detectMainEncoding(file, preferred){
  if(preferred && preferred !== 'auto') return { encoding: preferred, offset: 0 }
  const head = new Uint8Array(await file.slice(0, 65536).arrayBuffer())
  if(head[0] === 255 && head[1] === 254) return { encoding: 'utf-16le', offset: 2 }
  if(head[0] === 254 && head[1] === 255) return { encoding: 'utf-16be', offset: 2 }
  if(head[0] === 239 && head[1] === 187 && head[2] === 191) return { encoding: 'utf-8', offset: 3 }
  try {
   new TextDecoder('utf-8', { fatal: true }).decode(head.subarray(0, Math.max(0, head.length - 4)))
   return { encoding: 'utf-8', offset: 0 }
  } catch {
   return { encoding: 'windows-1258', offset: 0, fallback: true }
  }
 }

 async function parseFileFallback(kind, file, opts, onProgress, signal){
  const checkAbort = () => { if(signal?.aborted) throw new DOMException('Đã hủy', 'AbortError') }
  checkAbort()
  if(kind === 'xlsx'){
   onProgress?.({ pct: 30, rows: 0, stage: 'Đang đọc tệp Excel…' })
   const sheets = await parseXLSX(await file.arrayBuffer(), opts)
   checkAbort()
   return { multi: true, tables: sheets }
  }
  const { encoding, offset: startOffset, fallback } = await detectMainEncoding(file, opts.encoding)
  if(kind === 'json'){
   const bytes = new Uint8Array(await file.arrayBuffer())
   checkAbort()
   const text = new TextDecoder(encoding).decode(bytes.subarray(startOffset))
   return { multi: false, data: parseJSONData(text, opts), fallbackEncoding: fallback ? encoding : null }
  }
  const total = file.size || 1
  const align = encoding.startsWith('utf-16') ? 2 : 1
  const step = SLICE_BYTES - (SLICE_BYTES % align)
  const decoder = new TextDecoder(encoding)
  const parser = createCSVChunkParser(opts)
  let pos = startOffset
  while(pos < file.size){
   checkAbort()
   const next = Math.min(file.size, pos + step)
   const chunkBytes = new Uint8Array(await file.slice(pos, next).arrayBuffer())
   const isLast = next >= file.size
   parser.feed(decoder.decode(chunkBytes, { stream: !isLast }), isLast)
   pos = next
   onProgress?.({ pct: Math.min(99, Math.round(pos / total * 100)), rows: parser.rowCount, loaded: pos, total: file.size })
   if(parser.done) break
   await new Promise(r => setTimeout(r, 0))
  }
  return { multi: false, data: parser.finish(), fallbackEncoding: fallback ? encoding : null }
 }

 async function parseFile(file, opts = {}, onProgress, signal){
  const low = file.name.toLowerCase()
  const kind = low.endsWith('.xlsx') ? 'xlsx' : (low.endsWith('.json') || low.endsWith('.ndjson') || low.endsWith('.jsonl')) ? 'json' : 'csv'
  // Small CSV/JSON (< 512 KB) skips worker spawn overhead (~15ms) unless XLSX
  if(kind !== 'xlsx' && file.size < 512 * 1024){
   return parseFileFallback(kind, file, opts, onProgress, signal)
  }
  const workerRes = await runWorkerTask({ kind, file, opts }, onProgress, signal)
  if(workerRes !== null) return workerRes
  return parseFileFallback(kind, file, opts, onProgress, signal)
 }

 async function planSQL(sql, tables, seq, opts = {}, signal){
  const totalRows = tables.reduce((s, t) => s + t.rows.length, 0)
  if(sql.length < 120000 && totalRows < 40000){
   return DataMapSQL.plan(sql, tables, seq, opts)
  }
  const workerRes = await runWorkerTask({ kind: 'sql', sql, tables, seq, opts }, null, signal)
  if(workerRes !== null) return workerRes
  return DataMapSQL.plan(sql, tables, seq, opts)
 }

 async function inspectCSVSample(file, opts = {}){
  const { encoding, offset } = await detectMainEncoding(file, opts.encoding)
  const sampleBytes = new Uint8Array(await file.slice(offset, offset + 131072).arrayBuffer())
  const rawText = new TextDecoder(encoding).decode(sampleBytes)
  // Drop potentially truncated last line if file was sliced
  const lastNL = file.size > offset + 131072 ? rawText.lastIndexOf('\n') : -1
  const cleanSample = lastNL > 0 ? rawText.slice(0, lastNL) : rawText
  const parsed = parseCSV(cleanSample, { ...opts, maxRows: 12 })
  return { encoding, rawPreview: cleanSample.split(/\r?\n/).slice(0, 8), parsed }
 }

 return { parseFile, planSQL, inspectCSVSample }
})()
