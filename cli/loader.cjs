'use strict'

const fs = require('node:fs')
const path = require('node:path')
const Data = require('../data.js')
const DataIndexes = require('../indexes.js')
const DataMapSQL = require('../sql.js')

const PALETTE_COUNT = 5

function decodeBuffer(buf, preferredEncoding) {
 const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
 if (preferredEncoding && preferredEncoding !== 'auto') {
  return { text: new TextDecoder(preferredEncoding).decode(u8), encoding: preferredEncoding }
 }
 if (u8.length >= 2 && u8[0] === 0xff && u8[1] === 0xfe) {
  return { text: new TextDecoder('utf-16le').decode(u8.subarray(2)), encoding: 'utf-16le' }
 }
 if (u8.length >= 2 && u8[0] === 0xfe && u8[1] === 0xff) {
  return { text: new TextDecoder('utf-16be').decode(u8.subarray(2)), encoding: 'utf-16be' }
 }
 if (u8.length >= 3 && u8[0] === 0xef && u8[1] === 0xbb && u8[2] === 0xbf) {
  return { text: new TextDecoder('utf-8').decode(u8.subarray(3)), encoding: 'utf-8' }
 }
 try {
  const sample = u8.subarray(0, Math.min(u8.length, 65536))
  new TextDecoder('utf-8', { fatal: true }).decode(sample.subarray(0, Math.max(0, sample.length - 4)))
  return { text: new TextDecoder('utf-8').decode(u8), encoding: 'utf-8' }
 } catch {
  return { text: new TextDecoder('windows-1258').decode(u8), encoding: 'windows-1258', fallback: true }
 }
}

function uniqueName(name, tables) {
 const base = String(name || 'table').trim() || 'table'
 let candidate = base
 let n = 2
 while (tables.some(t => t.name === candidate)) {
  candidate = `${base} (${n++})`
 }
 return candidate
}

function inferFormat(filePath) {
 const ext = path.extname(filePath || '').toLowerCase()
 if (ext === '.sql') return 'sql'
 if (ext === '.xlsx') return 'xlsx'
 if (ext === '.json') return 'json'
 if (ext === '.ndjson' || ext === '.jsonl') return 'ndjson'
 if (ext === '.tsv') return 'tsv'
 return 'csv'
}

function baseTableName(filePath, fallback = 'data') {
 if (!filePath) return fallback
 const parsed = path.parse(filePath)
 return parsed.name || fallback
}

function mergeProject(state, project) {
 const idMap = new Map()
 for (const t of project.tables) {
  idMap.set(t.id, state.seq++)
 }
 for (const t of project.tables) {
  const cols = t.cols.map(c => (c.ref ? { ...c, ref: [idMap.get(c.ref[0]), c.ref[1]] } : { ...c }))
  state.tables.push({
   ...t,
   id: idMap.get(t.id),
   name: uniqueName(t.name, state.tables),
   color: Number.isInteger(t.color) ? t.color % PALETTE_COUNT : state.tables.length % PALETTE_COUNT,
   cols
  })
 }
 for (const edge of project.links || []) {
  const [a, i, b, j, kind] = edge
  if (!kind && idMap.has(a) && idMap.has(b)) {
   state.links.push([idMap.get(a), i, idMap.get(b), j])
  }
 }
 for (const note of project.notes || []) {
  state.notes.push({
   ...note,
   id: state.seq++,
   color: Number.isInteger(note.color) ? note.color % PALETTE_COUNT : state.notes.length % PALETTE_COUNT
  })
 }
}

function applySQLToState(state, sqlText, opts = {}) {
 if (!sqlText || !sqlText.trim()) return { changes: [], warnings: [], accesses: [] }
 const planned = DataMapSQL.plan(sqlText, state.tables, state.seq, {
  structureOnly: !!opts.structureOnly,
  skipUnsupported: !!opts.skipUnsupported
 })
 for (const { table, isNew } of planned.changes) {
  if (isNew) {
   table.color = state.tables.length % PALETTE_COUNT
   state.tables.push(table)
  } else {
   const idx = state.tables.findIndex(t => t.id === table.id)
   if (idx >= 0) state.tables[idx] = table
   else {
    table.color = state.tables.length % PALETTE_COUNT
    state.tables.push(table)
   }
  }
 }
 state.seq = planned.nextId
 for (const w of planned.warnings || []) state.warnings.push(w)
 for (const a of planned.accesses || []) state.accesses.push(a)
 return planned
}

async function addBufferSource(state, buf, { format, name, filePath, opts = {}, multiFile = false }) {
 const fmt = (format || inferFormat(filePath)).toLowerCase()
 const csvOpts = {
  delimiter: opts.delimiter || (fmt === 'tsv' ? '\t' : undefined),
  skipRows: Number.isFinite(opts.skipRows) ? opts.skipRows : 0,
  hasHeader: opts.hasHeader !== false,
  maxRows: Number.isFinite(opts.maxRows) ? opts.maxRows : undefined
 }

 if (fmt === 'xlsx') {
  const sheets = await Data.parseXLSX(buf, csvOpts)
  const filePrefix = baseTableName(filePath, name || 'workbook')
  for (const sheet of sheets) {
   const rawName = multiFile && sheets.length > 1 ? `${filePrefix} · ${sheet.name}` : sheet.name
   state.tables.push({
    id: state.seq++,
    name: uniqueName(rawName, state.tables),
    color: state.tables.length % PALETTE_COUNT,
    cols: sheet.cols,
    rows: sheet.rows
   })
  }
  return
 }

 const { text } = decodeBuffer(buf, opts.encoding)

 if (fmt === 'sql') {
  applySQLToState(state, text, opts)
  return
 }

 if (fmt === 'project') {
  const proj = Data.parseProject(text)
  mergeProject(state, proj)
  return
 }

 if (fmt === 'json' || fmt === 'ndjson' || fmt === 'jsonl') {
  try {
   const parsed = Data.parseJSONData(text, { maxRows: csvOpts.maxRows, hasHeader: csvOpts.hasHeader })
   state.tables.push({
    id: state.seq++,
    name: uniqueName(name || baseTableName(filePath, 'json_data'), state.tables),
    color: state.tables.length % PALETTE_COUNT,
    cols: parsed.cols,
    rows: parsed.rows
   })
  } catch (err) {
   if (err && err.message === 'IS_DATAMAP_PROJECT') {
    const proj = Data.parseProject(text)
    mergeProject(state, proj)
   } else {
    throw err
   }
  }
  return
 }

 // Default: CSV / TSV / TXT
 const parsed = Data.parseCSV(text, csvOpts)
 state.tables.push({
  id: state.seq++,
  name: uniqueName(name || baseTableName(filePath, 'table'), state.tables),
  color: state.tables.length % PALETTE_COUNT,
  cols: parsed.cols,
  rows: parsed.rows
 })
}

function applyAutoLinks(state, minScore = 80) {
 if (state.tables.length < 2) return []
 state.links = Data.syncKeyLinks(state.tables, state.links)
 const suggestions = Data.suggestRelationships(state.tables, state.links)
 const applied = []
 const usedChildCols = new Set()
 const usedPairs = new Set(state.links.map(([a, , b]) => (a < b ? `${a}:${b}` : `${b}:${a}`)))

 for (const s of suggestions) {
  if (s.score < minScore) continue
  // Never add secondary inferred edges onto a child column that already has a resolved FK
  if (s.child.cols[s.cCol]?.ref) continue
  const childColKey = `${s.child.id}:${s.cCol}`
  if (usedChildCols.has(childColKey)) continue
  const pairKey = s.parent.id < s.child.id ? `${s.parent.id}:${s.child.id}` : `${s.child.id}:${s.parent.id}`
  // Avoid piling duplicate inferred links between an already-linked pair unless explicit name match
  if (usedPairs.has(pairKey) && s.score < 92) continue

  const parentIsUnique = DataIndexes.unique(s.parent, [s.pCol])
  if (s.kind === 'FK' && !s.child.cols[s.cCol].ref && parentIsUnique) {
   s.child.cols[s.cCol].fk = true
   s.child.cols[s.cCol].ref = [s.parent.id, s.pCol]
   usedChildCols.add(childColKey)
   usedPairs.add(pairKey)
   applied.push({
    kind: 'FK',
    score: s.score,
    from: `${s.child.name}.${s.child.cols[s.cCol].name}`,
    to: `${s.parent.name}.${s.parent.cols[s.pCol].name}`,
    reason: s.reason
   })
  } else if (!state.links.some(e => Data.sameLink(e, s.parent.id, s.pCol, s.child.id, s.cCol))) {
   state.links.push([s.parent.id, s.pCol, s.child.id, s.cCol])
   usedChildCols.add(childColKey)
   usedPairs.add(pairKey)
   applied.push({
    kind: 'LINK',
    score: s.score,
    from: `${s.child.name}.${s.child.cols[s.cCol].name}`,
    to: `${s.parent.name}.${s.parent.cols[s.pCol].name}`,
    reason: s.reason
   })
  }
 }
 state.links = Data.syncKeyLinks(state.tables, state.links)
 return applied
}

function readStreamAll(stream) {
 return new Promise((resolve, reject) => {
  const chunks = []
  stream.on('data', c => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)))
  stream.on('end', () => resolve(Buffer.concat(chunks)))
  stream.on('error', reject)
 })
}

async function loadSources(files = [], opts = {}) {
 const state = {
  tables: [],
  links: [],
  notes: [],
  seq: 1,
  warnings: [],
  accesses: [],
  autoLinksApplied: [],
  sources: []
 }

 if (opts.demo) {
  for (const t of Data.examples()) {
   t.id = state.seq++
   state.tables.push(t)
  }
  Data.upgradeSampleKeys(state.tables, state.links)
 }
 if (opts.demoFed) {
  for (const t of Data.federatedExamples('Khách hàng mẫu')) {
   t.id = state.seq++
   state.tables.push(t)
  }
 }

 const resolvedFiles = files.map(f => path.resolve(f))
 for (const absPath of resolvedFiles) {
  if (!fs.existsSync(absPath)) {
   throw new Error(`Không tìm thấy tệp đầu vào: ${absPath}`)
  }
  const stat = fs.statSync(absPath)
  if (stat.isDirectory()) {
   throw new Error(`Đường dẫn là thư mục, không phải tệp dữ liệu: ${absPath}`)
  }
  const buf = fs.readFileSync(absPath)
  const explicitName = resolvedFiles.length === 1 && opts.name ? opts.name : undefined
  await addBufferSource(state, buf, {
   filePath: absPath,
   name: explicitName,
   opts,
   multiFile: resolvedFiles.length > 1
  })
  state.sources.push(absPath)
 }

 if (opts.stdin || opts.stdinBuffer != null) {
  const stdinBuf = opts.stdinBuffer != null
   ? (Buffer.isBuffer(opts.stdinBuffer) ? opts.stdinBuffer : Buffer.from(opts.stdinBuffer))
   : await readStreamAll(process.stdin)
  if (stdinBuf.length > 0) {
   const fmt = typeof opts.stdin === 'string' && opts.stdin !== 'true' ? opts.stdin : 'sql'
   await addBufferSource(state, stdinBuf, {
    format: fmt,
    name: opts.name || 'stdin_data',
    opts
   })
   state.sources.push(`stdin:${fmt}`)
  }
 }

 if (opts.sqlFile) {
  const sqlPath = path.resolve(opts.sqlFile)
  if (!fs.existsSync(sqlPath)) throw new Error(`Không tìm thấy tệp SQL: ${sqlPath}`)
  const { text } = decodeBuffer(fs.readFileSync(sqlPath), opts.encoding)
  applySQLToState(state, text, opts)
  state.sources.push(sqlPath)
 }

 if (opts.sql) {
  applySQLToState(state, opts.sql, opts)
 }

 // Notes from CLI flags
 const noteTexts = Array.isArray(opts.notes) ? opts.notes : opts.note ? [opts.note] : []
 for (const text of noteTexts) {
  if (!String(text).trim()) continue
  state.notes.push({
   id: state.seq++,
   x: 40 + state.notes.length * 260,
   y: -150,
   text: String(text),
   color: state.notes.length % PALETTE_COUNT
  })
 }

 // Upgrade legacy sample keys if any, then synchronize key/FK/FED links
 Data.upgradeSampleKeys(state.tables, state.links)
 state.links = Data.syncKeyLinks(state.tables, state.links)

 if (opts.autoLink) {
  const minScore = Number.isFinite(opts.minScore) ? opts.minScore : 80
  state.autoLinksApplied = applyAutoLinks(state, minScore)
 }

 // Invalidate cached indexes so downstream inspect/check run fresh
 for (const t of state.tables) DataIndexes.invalidate(t)

 return state
}

module.exports = {
 decodeBuffer,
 uniqueName,
 inferFormat,
 applySQLToState,
 applyAutoLinks,
 loadSources
}
