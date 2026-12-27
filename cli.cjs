#!/usr/bin/env node
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const { spawn } = require('node:child_process')

const Data = require('./data.js')
const DataIndexes = require('./indexes.js')
const { loadSources } = require('./cli/loader.cjs')
const { layoutTables, renderSVG, escXML } = require('./cli/layout.cjs')
const { buildAppHTML, buildReportHTML, safeJSONForScript } = require('./cli/bundler.cjs')
const { createServer } = require('./server.cjs')

const VERSION = '1.0.0'

const HELP_TEXT = `DataMap CLI v${VERSION} — Trực quan hóa CSV, Excel (.xlsx), JSON, SQL ra HTML / SVG / JSON (0 phụ thuộc)

CÁCH DÙNG:
  datamap <lệnh> [tệp...] [tùy chọn]
  node cli.cjs <lệnh> [tệp...] [tùy chọn]

CÁC LỆNH CHÍNH:
  render  [files...]   Xuất sơ đồ tương tác 1 tệp HTML (--mode app|report)
  inspect [files...]   Đọc schema, kiểu cột, profiling (--profile) & gợi ý liên kết (--suggest-links)
  check   [files...]   Kiểm tra lỗi PK/UQ/NOT NULL/FK/FED (--strict trả exit code 2 khi có lỗi)
  query   [files...]   Chạy SQL cục bộ trên tệp CSV/XLSX/JSON/SQL (--sql "..." --format table|json|csv|html)
  compare <A:c> <B:c>  Đối chiếu lệch dữ liệu giữa 2 cột (--format text|json|csv|html)
  export  [files...]   Xuất sang postgres | mysql | mssql | mermaid | svg | json
  serve   [files...]   Chạy Live Server cục bộ nạp sẵn dữ liệu (--open --watch --port 5173)
  push    [files...]   Đẩy dữ liệu/SQL mới lên trình duyệt đang chạy 'datamap serve'

TÙY CHỌN CHUNG (nhập liệu):
  --sql <query>            Chạy thêm lệnh SQL sau khi nạp các tệp
  --sql-file <path>        Chạy thêm tệp SQL sau khi nạp các tệp
  --stdin <fmt>            Đọc dữ liệu từ stdin (sql | csv | tsv | json | ndjson | project)
  --name <tableName>       Đặt tên bảng khi nạp từ stdin hoặc 1 tệp
  --auto-link              Tự động nối các quan hệ phát hiện từ dữ liệu
  --min-score <0-100>      Ngưỡng điểm tối thiểu cho --auto-link (mặc định: 80)
  --structure-only         Chỉ nạp cấu trúc bảng SQL (bỏ INSERT)
  --skip-unsupported       Bỏ qua các câu lệnh SQL chưa hỗ trợ
  --delimiter <char>       Ký tự phân cách CSV (vd: ",", ";", "\\t")
  --skip-rows <n>          Bỏ qua N dòng tiêu đề thừa đầu tệp CSV/XLSX
  --max-rows <n>           Giới hạn tối đa N dòng đọc mỗi tệp
  --encoding <enc>         Ép bảng mã tệp (vd: utf-8, windows-1258)
  --demo / --demo-fed      Nạp dữ liệu mẫu có sẵn
  --note <text>            Thêm ghi chú dán (Sticky Note) lên sơ đồ (dùng nhiều lần được)
  --json                   Xuất kết quả định dạng JSON chuẩn cho AI Agent

TÙY CHỌN XUẤT HTML (render):
  -o, --out <path>         Đường dẫn tệp xuất (dùng '-' để ghi ra stdout; mặc định: datamap.html)
  --mode <app|report>      'app' (full DataMap Web App, mặc định) hoặc 'report' (báo cáo tĩnh nhẹ)
  --theme <light|dark>     Giao diện Sáng hoặc Tối mặc định
  --layout <layered|grid>  Thuật toán bố cục: 'layered' phân tầng giảm cắt chéo (mặc định) hoặc 'grid'
  --spacing <normal|wide>  Độ rộng hành lang giữa các bảng ('wide' thoáng hơn cho sơ đồ nhiều dây)
  --title <text>           Tiêu đề sơ đồ / báo cáo
  --preview                Bật sẵn chế độ xem dữ liệu từng dòng trên sơ đồ
  --compact                Thu gọn các bảng nhiều cột
  --max-embed-rows <n|all> Giới hạn dòng nhúng mỗi bảng ở mode app (mặc định: 25000)
  --sample-rows <n>        Số dòng mẫu mỗi bảng ở mode report (mặc định: 100)
  --no-rows                Chỉ nhúng cấu trúc schema, không nhúng dòng dữ liệu
  --open                   Tự mở tệp HTML / URL trên trình duyệt (Local)

VÍ DỤ NHANH:
  node cli.cjs render schema.sql orders.csv --auto-link --out erd.html
  cat dump.sql | node cli.cjs render --stdin sql --mode report --theme dark --out report.html
  node cli.cjs inspect orders.csv users.xlsx --profile --suggest-links --json
  node cli.cjs check schema.sql --strict --json
  node cli.cjs compare orders.csv:user_id users.csv:id --ignore-case --format html --out diff.html
  node cli.cjs serve schema.sql orders.csv --auto-link --watch --open
`

const VALUE_FLAGS = new Set([
 'out', 'o', 'mode', 'theme', 'layout', 'spacing', 'title', 'sql', 'sql-file', 'stdin', 'name',
 'min-score', 'delimiter', 'skip-rows', 'max-rows', 'max-embed-rows',
 'sample-rows', 'encoding', 'format', 'f', 'port', 'p', 'host', 'url',
 'note', 'limit', 'message'
])

const BOOL_FLAGS = new Set([
 'auto-link', 'structure-only', 'skip-unsupported', 'no-header', 'no-rows',
 'preview', 'compact', 'open', 'watch', 'json', 'profile', 'suggest-links',
 'strict', 'ignore-case', 'norm-num', 'include-blanks', 'demo', 'demo-fed',
 'help', 'h', 'version', 'v', 'repack'
])

function parseArgs(argv) {
 const positionals = []
 const flags = { notes: [] }

 for (let i = 0; i < argv.length; i++) {
  const arg = argv[i]
  if (arg === '--') {
   positionals.push(...argv.slice(i + 1))
   break
  }
  if (arg === '-' || !arg.startsWith('-')) {
   positionals.push(arg)
   continue
  }

  let key, val
  if (arg.startsWith('--')) {
   const eq = arg.indexOf('=')
   if (eq > 0) {
    key = arg.slice(2, eq)
    val = arg.slice(eq + 1)
   } else {
    key = arg.slice(2)
   }
  } else {
   key = arg.slice(1)
  }

  if (key === 'o') key = 'out'
  if (key === 'f') key = 'format'
  if (key === 'p') key = 'port'
  if (key === 'h') key = 'help'
  if (key === 'v') key = 'version'

  if (BOOL_FLAGS.has(key)) {
   flags[key] = val !== undefined ? !['false', '0', 'no'].includes(val.toLowerCase()) : true
   continue
  }

  if (VALUE_FLAGS.has(key)) {
   if (val === undefined) {
    if (i + 1 >= argv.length) throw new Error(`Thiếu giá trị cho tùy chọn --${key}`)
    val = argv[++i]
   }
   if (key === 'note') flags.notes.push(val)
   else flags[key] = val
   continue
  }

  throw new Error(`Không nhận diện được tùy chọn: ${arg} (chạy 'datamap --help' để xem hướng dẫn)`)
 }

 return { command: positionals[0] || '', args: positionals.slice(1), flags }
}

function toInt(val, name) {
 if (val === undefined) return undefined
 const n = Number(val)
 if (!Number.isFinite(n) || n < 0) throw new Error(`Giá trị không hợp lệ cho --${name}: ${val}`)
 return Math.trunc(n)
}

function buildLoaderOpts(flags) {
 let delimiter = flags.delimiter
 if (delimiter === '\\t' || delimiter === 'tab') delimiter = '\t'
 return {
  sql: flags.sql,
  sqlFile: flags['sql-file'],
  stdin: flags.stdin,
  name: flags.name,
  autoLink: !!flags['auto-link'],
  minScore: flags['min-score'] !== undefined ? toInt(flags['min-score'], 'min-score') : 80,
  structureOnly: !!flags['structure-only'],
  skipUnsupported: !!flags['skip-unsupported'],
  delimiter,
  skipRows: flags['skip-rows'] !== undefined ? toInt(flags['skip-rows'], 'skip-rows') : 0,
  hasHeader: !flags['no-header'],
  maxRows: flags['max-rows'] !== undefined ? toInt(flags['max-rows'], 'max-rows') : undefined,
  encoding: flags.encoding,
  demo: !!flags.demo,
  demoFed: !!flags['demo-fed'],
  notes: flags.notes || []
 }
}

function ensureInput(files, flags, allowEmpty = false) {
 const hasInput = files.length > 0 || flags.stdin || flags.sql || flags['sql-file'] || flags.demo || flags['demo-fed']
 if (!hasInput && !allowEmpty) {
  throw new Error('Chưa cung cấp tệp dữ liệu đầu vào (CSV, XLSX, JSON, SQL), --sql, --stdin hoặc --demo.')
 }
}

function writeOutput(outPath, content) {
 if (!outPath || outPath === '-') {
  process.stdout.write(content)
  return null
 }
 const abs = path.resolve(outPath)
 fs.mkdirSync(path.dirname(abs), { recursive: true })
 fs.writeFileSync(abs, content, 'utf8')
 return abs
}

function openExternal(target) {
 try {
  if (process.platform === 'win32') {
   spawn('cmd', ['/c', 'start', '', target], { detached: true, stdio: 'ignore' }).unref()
  } else if (process.platform === 'darwin') {
   spawn('open', [target], { detached: true, stdio: 'ignore' }).unref()
  } else {
   spawn('xdg-open', [target], { detached: true, stdio: 'ignore' }).unref()
  }
 } catch {}
}

function formatASCII(cols, rows, limit = 50) {
 const headers = cols.map(c => c.name)
 const shown = rows.slice(0, limit)
 const widths = headers.map((h, i) => {
  let max = Math.min(36, h.length)
  for (const r of shown) {
   const len = String(r[i] ?? '').length
   if (len > max) max = Math.min(36, len)
  }
  return max
 })
 const pad = (s, w) => {
  const str = String(s ?? '').replace(/\r?\n/g, ' ')
  return str.length > w ? str.slice(0, Math.max(1, w - 1)) + '…' : str.padEnd(w)
 }
 const sep = '+' + widths.map(w => '-'.repeat(w + 2)).join('+') + '+'
 const head = '| ' + headers.map((h, i) => pad(h, widths[i])).join(' | ') + ' |'
 const body = shown.map(r => '| ' + widths.map((w, i) => pad(r[i] ?? '', w)).join(' | ') + ' |')
 const lines = [sep, head, sep, ...body, sep]
 if (rows.length > shown.length) lines.push(`... (hiển thị ${shown.length}/${rows.length} dòng)`)
 return lines.join('\n') + '\n'
}

// Parse "<file>[#<table>]:<column>" safely on Windows (handling C:\... drive colons)
function parseColumnSpec(spec) {
 const lastColon = spec.lastIndexOf(':')
 if (lastColon <= 0 || (lastColon === 1 && /^[A-Za-z]:[\\/]/.test(spec))) {
  throw new Error(`Định dạng cột không hợp lệ: "${spec}". Dùng <file>:<cột> hoặc <file>#<tên_bảng>:<cột>.`)
 }
 const leftPart = spec.slice(0, lastColon)
 const colName = spec.slice(lastColon + 1).trim()
 if (!colName) throw new Error(`Thiếu tên cột trong "${spec}".`)
 const hashIdx = leftPart.lastIndexOf('#')
 const filePath = hashIdx > 0 ? leftPart.slice(0, hashIdx) : leftPart
 const tableName = hashIdx > 0 ? leftPart.slice(hashIdx + 1).trim() : null
 return { filePath, tableName, colName }
}

function resolveTableAndCol(state, tableName, colName, label) {
 let table
 if (tableName) {
  table = state.tables.find(t => t.name.toLowerCase() === tableName.toLowerCase())
  if (!table) throw new Error(`Không tìm thấy bảng "${tableName}" trong ${label}.`)
 } else {
  if (state.tables.length === 0) throw new Error(`Không có bảng nào trong ${label}.`)
  if (state.tables.length > 1) {
   const names = state.tables.map(t => t.name).join(', ')
   throw new Error(`Tệp ${label} có nhiều bảng (${names}). Hãy chỉ định rõ <file>#<tên_bảng>:<cột>.`)
  }
  table = state.tables[0]
 }
 const colIdx = table.cols.findIndex(c => c.name.toLowerCase() === colName.toLowerCase())
 if (colIdx < 0) {
  throw new Error(`Không tìm thấy cột "${colName}" trong bảng "${table.name}".`)
 }
 return { table, colIdx }
}

function buildCompareHTML(summary, matched, leftOnly, rightOnly, opts = {}) {
 const dark = opts.theme === 'dark'
 const title = opts.title || `Đối chiếu ${summary.left} ↔ ${summary.right}`
 const payload = { summary, matched: matched.slice(0, 2000), leftOnly: leftOnly.slice(0, 2000), rightOnly: rightOnly.slice(0, 2000) }
 return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escXML(title)} • DataMap</title>
<style>
*{box-sizing:border-box}body{margin:0;font:14px/1.45 "Segoe UI",system-ui,sans-serif;background:#f5f7fc;color:#1c2136;padding:22px}
body.dark{background:#0e111c;color:#e8edf9}
.wrap{max-width:1100px;margin:0 auto}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin:16px 0}
.stat{background:#fff;border:1px solid #d9dde9;border-radius:12px;padding:14px 16px}
body.dark .stat{background:#171b2b;border-color:#303854}
.stat b{font-size:22px;display:block;margin-top:4px}
.tabs{display:flex;gap:8px;margin:14px 0}
.tab{padding:8px 14px;border-radius:8px;border:1px solid #d9dde9;background:#fff;color:inherit;cursor:pointer;font-weight:600}
body.dark .tab{background:#171b2b;border-color:#303854}
.tab.active{background:#583fd6;border-color:#583fd6;color:#fff}
input{width:100%;max-width:380px;padding:8px 12px;border:1px solid #d9dde9;border-radius:8px;background:#fff;color:inherit;margin-bottom:10px}
body.dark input{background:#171b2b;border-color:#303854}
table{width:100%;border-collapse:collapse;background:#fff;border-radius:10px;overflow:hidden;border:1px solid #d9dde9}
body.dark table{background:#171b2b;border-color:#303854}
th,td{padding:8px 12px;border-bottom:1px solid #e6e9f2;text-align:left}
body.dark th,body.dark td{border-color:#262d47}
th{background:#f0f2f9}body.dark th{background:#20263c}
.ok{color:#059669}.warn{color:#dc2626}
</style></head><body class="${dark ? 'dark' : ''}">
<div class="wrap">
 <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
  <h2 style="margin:0">${escXML(title)}</h2>
  <div style="flex:1"></div>
  <button class="tab" onclick="document.body.classList.toggle('dark')">Sáng / Tối</button>
 </div>
 <div class="cards">
  <div class="stat"><span>Khớp cả hai bên</span><b class="ok">${summary.matchedKeys.toLocaleString('vi-VN')} khóa</b><small>${summary.matchRate}% tỷ lệ khớp</small></div>
  <div class="stat"><span>Chỉ có bên trái (${escXML(summary.left)})</span><b class="warn">${summary.leftOnlyKeys.toLocaleString('vi-VN')} khóa</b><small>${summary.leftOnlyRows.toLocaleString('vi-VN')} dòng</small></div>
  <div class="stat"><span>Chỉ có bên phải (${escXML(summary.right)})</span><b class="warn">${summary.rightOnlyKeys.toLocaleString('vi-VN')} khóa</b><small>${summary.rightOnlyRows.toLocaleString('vi-VN')} dòng</small></div>
 </div>
 <div class="tabs">
  <button class="tab active" data-t="leftOnly">Chỉ có bên trái (${summary.leftOnlyKeys})</button>
  <button class="tab" data-t="rightOnly">Chỉ có bên phải (${summary.rightOnlyKeys})</button>
  <button class="tab" data-t="matched">Khớp cả hai (${summary.matchedKeys})</button>
 </div>
 <input id="q" placeholder="Lọc giá trị khóa…">
 <table><thead><tr><th>#</th><th>Giá trị khóa</th><th>Số dòng bên trái</th><th>Số dòng bên phải</th></tr></thead><tbody id="tb"></tbody></table>
</div>
<script>
const D=${safeJSONForScript(payload)};
let tab='leftOnly';
const esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
function draw(){
 const q=document.getElementById('q').value.trim().toLowerCase();
 const list=D[tab].filter(r=>!q||String(r[0]).toLowerCase().includes(q));
 document.getElementById('tb').innerHTML=list.length
  ?list.map((r,i)=>'<tr><td>'+(i+1)+'</td><td><code>'+esc(r[0])+'</code></td><td>'+r[1]+'</td><td>'+r[2]+'</td></tr>').join('')
  :'<tr><td colspan="4" style="opacity:.65">Không có mục nào.</td></tr>';
}
document.querySelectorAll('[data-t]').forEach(b=>b.onclick=()=>{
 tab=b.dataset.t;
 document.querySelectorAll('[data-t]').forEach(x=>x.classList.toggle('active',x===b));
 draw();
});
document.getElementById('q').oninput=draw;
draw();
<\/script></body></html>`
}

async function cmdRender(files, flags) {
 ensureInput(files, flags)
 const state = await loadSources(files, buildLoaderOpts(flags))
 const mode = (flags.mode || 'app').toLowerCase()
 if (!['app', 'report'].includes(mode)) {
  throw new Error(`Chế độ --mode không hợp lệ: ${mode} (chỉ hỗ trợ 'app' hoặc 'report').`)
 }

 const maxEmbedRows = flags['max-embed-rows'] === 'all'
  ? 'all'
  : flags['max-embed-rows'] !== undefined
   ? toInt(flags['max-embed-rows'], 'max-embed-rows')
   : undefined

 const renderOpts = {
  title: flags.title || (files.length === 1 ? path.parse(files[0]).name : 'DataMap'),
  theme: flags.theme,
  layout: flags.layout || 'layered',
  spacing: flags.spacing || 'normal',
  preview: !!flags.preview,
  compact: !!flags.compact,
  repack: !!flags.repack,
  noRows: !!flags['no-rows'],
  maxEmbedRows,
  sampleRows: flags['sample-rows'] !== undefined ? toInt(flags['sample-rows'], 'sample-rows') : 100
 }

 const built = mode === 'report' ? buildReportHTML(state, renderOpts) : buildAppHTML(state, renderOpts)
 const outTarget = flags.out || 'datamap.html'
 const written = writeOutput(outTarget, built.html)

 if (written && flags.open) openExternal(written)

 if (outTarget !== '-') {
  const result = {
   ok: true,
   out: written,
   ...built.meta,
   autoLinksApplied: state.autoLinksApplied.length,
   warnings: state.warnings
  }
  if (flags.json) {
   console.log(JSON.stringify(result, null, 2))
  } else {
   const kb = (built.meta.bytes / 1024).toFixed(1)
   console.log(`Đã xuất HTML (${mode}): ${written}`)
   console.log(`  ${built.meta.tables} bảng · ${built.meta.links} liên kết · ${kb} KB`)
   if (state.autoLinksApplied.length) console.log(`  Tự động nối: ${state.autoLinksApplied.length} liên kết`)
   if (built.meta.truncatedTables?.length) {
    console.log(`  Lưu ý rút gọn dòng: ${built.meta.truncatedTables.map(x => `${x.name} (${x.embeddedRows}/${x.originalRows})`).join(', ')}`)
   }
  }
 }
 return 0
}

async function cmdInspect(files, flags) {
 ensureInput(files, flags)
 const state = await loadSources(files, buildLoaderOpts(flags))
 const byId = new Map(state.tables.map(t => [t.id, t]))

 const tablesReport = state.tables.map(t => {
  const profile = flags.profile ? Data.profileTable(t) : null
  const schemaItems = DataIndexes.schema(t, id => byId.get(id))
  const issues = Data.checkKeys(t, state.tables)
  return {
   id: t.id,
   name: t.name,
   rows: t.rows.length,
   columns: t.cols.map((c, i) => {
    const refTable = c.ref ? byId.get(c.ref[0]) : null
    const refCol = refTable?.cols[c.ref[1]]
    const colObj = {
     name: c.name,
     type: c.type,
     sqlType: c.sqlType || null,
     pk: !!c.pk,
     fk: !!c.fk,
     unique: !!c.unique,
     notNull: !!c.notNull,
     idx: !!c.idx,
     ref: refTable && refCol ? `${refTable.name}.${refCol.name}` : null
    }
    if (profile && profile[i]) colObj.profile = profile[i]
    return colObj
   }),
   indexes: schemaItems.filter(x => x.isIndex).map(x => ({ name: x.name, description: x.description })),
   issuesCount: issues.length
  }
 })

 const linksReport = state.links.map(([a, i, b, j, kind]) => {
  const ta = byId.get(a), tb = byId.get(b)
  return {
   from: ta ? `${ta.name}.${ta.cols[i]?.name}` : `${a}:${i}`,
   to: tb ? `${tb.name}.${tb.cols[j]?.name}` : `${b}:${j}`,
   kind: kind || 'MANUAL'
  }
 })

 const suggestions = flags['suggest-links']
  ? Data.suggestRelationships(state.tables, state.links).map(s => ({
     score: s.score,
     kind: s.kind,
     from: `${s.child.name}.${s.child.cols[s.cCol].name}`,
     to: `${s.parent.name}.${s.parent.cols[s.pCol].name}`,
     reason: s.reason
    }))
  : undefined

 const payload = {
  tablesCount: state.tables.length,
  totalRows: state.tables.reduce((s, t) => s + t.rows.length, 0),
  linksCount: state.links.length,
  tables: tablesReport,
  links: linksReport,
  ...(suggestions ? { suggestedLinks: suggestions } : {}),
  warnings: state.warnings
 }

 if (flags.json) {
  console.log(JSON.stringify(payload, null, 2))
  return 0
 }

 console.log(`DataMap Inspect · ${payload.tablesCount} bảng · ${payload.totalRows.toLocaleString('en-US')} dòng · ${payload.linksCount} liên kết\n`)
 for (const t of tablesReport) {
  console.log(`■ ${t.name} (${t.rows.toLocaleString('en-US')} dòng, ${t.columns.length} cột${t.issuesCount ? `, ⚠ ${t.issuesCount} lỗi khóa` : ''})`)
  for (const c of t.columns) {
   const tags = [c.pk ? 'PK' : '', c.fk ? 'FK' : '', c.unique ? 'UQ' : '', c.idx ? 'IDX' : '', c.notNull ? 'NN' : ''].filter(Boolean).join(',')
   const ref = c.ref ? ` -> ${c.ref}` : ''
   const prof = c.profile ? ` [distinct=${c.profile.distinct}, empty=${c.profile.emptyPct}%]` : ''
   console.log(`  - ${c.name}: ${c.sqlType || c.type}${tags ? ` [${tags}]` : ''}${ref}${prof}`)
  }
 }
 if (suggestions?.length) {
  console.log('\nGợi ý liên kết tự động:')
  for (const s of suggestions) {
   console.log(`  - [${s.score}% ${s.kind}] ${s.from} -> ${s.to} (${s.reason})`)
  }
 }
 return 0
}

async function cmdCheck(files, flags) {
 ensureInput(files, flags)
 const state = await loadSources(files, buildLoaderOpts(flags))
 const limit = flags.limit !== undefined ? toInt(flags.limit, 'limit') : 20

 const results = []
 let totalIssues = 0
 let totalBadRows = 0

 for (const t of state.tables) {
  const issues = Data.checkKeys(t, state.tables)
  const { totalRows, byRow } = Data.findKeyIssueRows(t, state.tables)
  totalIssues += issues.length
  totalBadRows += totalRows
  const sampleBadRows = []
  for (const [rowIndex, cellMap] of byRow.entries()) {
   if (sampleBadRows.length >= limit) break
   const colIds = [...cellMap.keys()]
   const reasons = [...new Set([...cellMap.values()].flat())]
   sampleBadRows.push({
    rowNumber: rowIndex + 1,
    columns: colIds.map(ci => t.cols[ci]?.name || String(ci)),
    reasons,
    values: Object.fromEntries(colIds.map(ci => [t.cols[ci]?.name || String(ci), t.rows[rowIndex]?.[ci] ?? '']))
   })
  }
  results.push({
   table: t.name,
   rows: t.rows.length,
   ok: issues.length === 0,
   issues,
   badRowsCount: totalRows,
   sampleBadRows
  })
 }

 const payload = {
  ok: totalIssues === 0,
  tablesChecked: state.tables.length,
  totalIssues,
  totalBadRows,
  autoLinksApplied: state.autoLinksApplied,
  results
 }

 if (flags.json) {
  console.log(JSON.stringify(payload, null, 2))
 } else {
  if (totalIssues === 0) {
   console.log(`OK · Đã kiểm tra ${state.tables.length} bảng, không phát hiện lỗi khóa hoặc ràng buộc.`)
  } else {
   console.log(`PHÁT HIỆN ${totalIssues} CẢNH BÁO KHÓA (${totalBadRows} dòng ảnh hưởng):\n`)
   for (const r of results) {
    if (r.ok) continue
    console.log(`■ ${r.table} (${r.badRowsCount} dòng lỗi)`)
    for (const msg of r.issues) console.log(`  - ${msg}`)
    for (const sample of r.sampleBadRows.slice(0, 5)) {
     console.log(`    · Dòng #${sample.rowNumber}: ${sample.reasons.join('; ')} ${JSON.stringify(sample.values)}`)
    }
   }
  }
 }

 return flags.strict && totalIssues > 0 ? 2 : 0
}

async function cmdQuery(files, flags) {
 if (!flags.sql && !flags['sql-file']) {
  throw new Error('Lệnh query yêu cầu --sql "<câu lệnh SQL>" hoặc --sql-file <đường_dẫn>.')
 }
 const loaderOpts = buildLoaderOpts(flags)
 const queryText = flags['sql-file']
  ? fs.readFileSync(path.resolve(flags['sql-file']), 'utf8')
  : flags.sql
 // Load base tables first without running query SQL, then execute query so we capture exact result table
 const baseOpts = { ...loaderOpts, sql: undefined, sqlFile: undefined }
 const state = await loadSources(files, baseOpts)
 const planned = require('./cli/loader.cjs').applySQLToState(state, queryText, loaderOpts)
 state.links = Data.syncKeyLinks(state.tables, state.links)

 const lastChange = planned.changes[planned.changes.length - 1]
 if (!lastChange) {
  throw new Error('Câu lệnh SQL không tạo hoặc cập nhật bảng kết quả nào.')
 }
 const resultTable = lastChange.table
 const format = (flags.format || (flags.json ? 'json' : 'table')).toLowerCase()

 if (format === 'html') {
  const mode = (flags.mode || 'app').toLowerCase()
  const built = mode === 'report'
   ? buildReportHTML(state, { title: flags.title || resultTable.name, theme: flags.theme, preview: true })
   : buildAppHTML(state, { title: flags.title || resultTable.name, theme: flags.theme, preview: true })
  const outPath = flags.out || 'query_result.html'
  const written = writeOutput(outPath, built.html)
  if (written && flags.open) openExternal(written)
  if (outPath !== '-') console.log(`Đã xuất kết quả truy vấn HTML (${resultTable.rows.length} dòng): ${written}`)
  return 0
 }

 let output
 if (format === 'json') {
  const objects = resultTable.rows.map(r => {
   const o = {}
   resultTable.cols.forEach((c, i) => { o[c.name] = r[i] ?? '' })
   return o
  })
  output = JSON.stringify({
   table: resultTable.name,
   rowCount: resultTable.rows.length,
   columns: resultTable.cols.map(c => ({ name: c.name, type: c.type })),
   rows: objects,
   warnings: state.warnings
  }, null, 2) + '\n'
 } else if (format === 'csv') {
  output = Data.toCSV(resultTable)
 } else if (format === 'table') {
  output = formatASCII(resultTable.cols, resultTable.rows, flags.limit !== undefined ? toInt(flags.limit, 'limit') : 50)
 } else {
  throw new Error(`Định dạng --format không hợp lệ cho query: ${format} (dùng table|json|csv|html)`)
 }

 const written = writeOutput(flags.out || '-', output)
 if (written) console.log(`Đã ghi kết quả truy vấn (${resultTable.rows.length} dòng) vào ${written}`)
 return 0
}

async function cmdCompare(args, flags) {
 if (args.length < 2) {
  throw new Error('Lệnh compare yêu cầu 2 đối số: <leftFile[:col]> <rightFile[:col]> (VD: orders.csv:user_id users.csv:id)')
 }
 const leftSpec = parseColumnSpec(args[0])
 const rightSpec = parseColumnSpec(args[1])
 const loaderOpts = buildLoaderOpts(flags)

 const leftState = await loadSources([leftSpec.filePath], loaderOpts)
 const rightState = path.resolve(leftSpec.filePath) === path.resolve(rightSpec.filePath)
  ? leftState
  : await loadSources([rightSpec.filePath], loaderOpts)

 const left = resolveTableAndCol(leftState, leftSpec.tableName, leftSpec.colName, leftSpec.filePath)
 const right = resolveTableAndCol(rightState, rightSpec.tableName, rightSpec.colName, rightSpec.filePath)

 const compareOpts = {
  ignoreCase: !!flags['ignore-case'],
  normalizeNumbers: !!flags['norm-num'],
  includeBlanks: !!flags['include-blanks']
 }

 const [matched, leftOnly, rightOnly] = Data.compare(left.table, left.colIdx, right.table, right.colIdx, compareOpts)
 const totalDistinct = matched.length + leftOnly.length + rightOnly.length
 const matchRate = totalDistinct ? Number(((matched.length / totalDistinct) * 100).toFixed(2)) : 100

 const summary = {
  left: `${left.table.name}.${left.table.cols[left.colIdx].name}`,
  right: `${right.table.name}.${right.table.cols[right.colIdx].name}`,
  options: compareOpts,
  matchedKeys: matched.length,
  leftOnlyKeys: leftOnly.length,
  rightOnlyKeys: rightOnly.length,
  leftOnlyRows: leftOnly.reduce((s, x) => s + x[1], 0),
  rightOnlyRows: rightOnly.reduce((s, x) => s + x[2], 0),
  matchRate
 }

 const format = (flags.format || (flags.json ? 'json' : 'text')).toLowerCase()
 if (format === 'html') {
  const html = buildCompareHTML(summary, matched, leftOnly, rightOnly, { theme: flags.theme, title: flags.title })
  const outPath = flags.out || 'compare_diff.html'
  const written = writeOutput(outPath, html)
  if (written && flags.open) openExternal(written)
  if (outPath !== '-') console.log(`Đã xuất báo cáo đối chiếu HTML: ${written} (khớp ${matchRate}%)`)
  return 0
 }

 let output
 if (format === 'json') {
  const limit = flags.limit !== undefined ? toInt(flags.limit, 'limit') : 500
  output = JSON.stringify({
   summary,
   leftOnly: leftOnly.slice(0, limit).map(([key, leftCount]) => ({ key, leftCount })),
   rightOnly: rightOnly.slice(0, limit).map(([key, , rightCount]) => ({ key, rightCount })),
   matched: matched.slice(0, limit).map(([key, leftCount, rightCount]) => ({ key, leftCount, rightCount }))
  }, null, 2) + '\n'
 } else if (format === 'csv') {
  const rows = [
   ...leftOnly.map(([k, l, r]) => ['left_only', k, String(l), String(r)]),
   ...rightOnly.map(([k, l, r]) => ['right_only', k, String(l), String(r)]),
   ...matched.map(([k, l, r]) => ['matched', k, String(l), String(r)])
  ]
  output = Data.toCSV({
   cols: [{ name: 'status' }, { name: 'key' }, { name: 'left_rows' }, { name: 'right_rows' }],
   rows
  })
 } else {
  const lines = [
   `Đối chiếu: ${summary.left} ↔ ${summary.right}`,
   `  Khớp cả hai bên : ${summary.matchedKeys} khóa (${summary.matchRate}%)`,
   `  Chỉ có bên trái : ${summary.leftOnlyKeys} khóa (${summary.leftOnlyRows} dòng)`,
   `  Chỉ có bên phải : ${summary.rightOnlyKeys} khóa (${summary.rightOnlyRows} dòng)`
  ]
  if (leftOnly.length) {
   lines.push('\nMẫu chỉ có bên trái:')
   for (const [k, n] of leftOnly.slice(0, 10)) lines.push(`  - ${k} (${n} dòng)`)
  }
  if (rightOnly.length) {
   lines.push('\nMẫu chỉ có bên phải:')
   for (const [k, , n] of rightOnly.slice(0, 10)) lines.push(`  - ${k} (${n} dòng)`)
  }
  output = lines.join('\n') + '\n'
 }

 const written = writeOutput(flags.out || '-', output)
 if (written) console.log(`Đã ghi kết quả đối chiếu vào ${written}`)
 return flags.strict && (leftOnly.length > 0 || rightOnly.length > 0) ? 2 : 0
}

async function cmdExport(files, flags) {
 ensureInput(files, flags)
 const state = await loadSources(files, buildLoaderOpts(flags))
 const format = (flags.format || 'postgres').toLowerCase()

 let content
 if (['postgres', 'mysql', 'mssql'].includes(format)) {
  content = Data.exportSQL(state.tables, format) + '\n'
 } else if (format === 'mermaid' || format === 'mmd') {
  content = Data.exportMermaid(state.tables, state.links) + '\n'
 } else if (format === 'svg') {
  content = renderSVG(state.tables, state.links, state.notes, {
   theme: flags.theme,
   layout: flags.layout || 'layered',
   spacing: flags.spacing || 'normal',
   compact: !!flags.compact,
   repack: !!flags.repack
  })
 } else if (format === 'json') {
  layoutTables(state.tables, state.links, {
   layout: flags.layout || 'layered',
   spacing: flags.spacing || 'normal',
   notes: state.notes
  })
  const payload = {
   format: 'DataMap/1',
   tables: flags['no-rows'] ? state.tables.map(t => ({ ...t, rows: [] })) : state.tables,
   links: state.links,
   ...(state.notes.length ? { notes: state.notes } : {})
  }
  content = JSON.stringify(payload, null, 2) + '\n'
 } else {
  throw new Error(`Định dạng --format không hỗ trợ: ${format} (dùng postgres|mysql|mssql|mermaid|svg|json)`)
 }

 const written = writeOutput(flags.out || '-', content)
 if (written) console.log(`Đã xuất ${format.toUpperCase()}: ${written}`)
 return 0
}

async function cmdServe(files, flags) {
 const port = flags.port !== undefined ? toInt(flags.port, 'port') : 5173
 const host = flags.host || '127.0.0.1'
 const loaderOpts = buildLoaderOpts(flags)

 const initialState = (files.length || flags.stdin || flags.sql || flags['sql-file'] || flags.demo || flags['demo-fed'])
  ? await loadSources(files, loaderOpts)
  : { tables: [], links: [], notes: [], seq: 1 }

 const { server, updateState, close } = createServer({
  live: true,
  title: flags.title || (files.length === 1 ? path.parse(files[0]).name : 'DataMap Live'),
  theme: flags.theme,
  preview: !!flags.preview,
  compact: !!flags.compact,
  initialData: {
   format: 'DataMap/1',
   tables: initialState.tables,
   links: initialState.links,
   notes: initialState.notes,
   seq: initialState.seq
  }
 })

 await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(port, host, resolve)
 })

 const addr = server.address()
 const url = `http://${host}:${addr.port}/`
 console.log(`DataMap Live Server  ${url}`)
 console.log(`  Đang nạp ${initialState.tables.length} bảng · ${initialState.links.length} liên kết`)
 console.log(`  API đẩy dữ liệu: POST ${url}api/push  (hoặc dùng 'datamap push <files...>')`)

 if (flags.open) openExternal(url)

 const watchers = []
 if (flags.watch && files.length) {
  let debounce = null
  const reload = () => {
   clearTimeout(debounce)
   debounce = setTimeout(async () => {
    try {
     const next = await loadSources(files, loaderOpts)
     updateState(
      {
       mode: 'replace',
       data: { format: 'DataMap/1', tables: next.tables, links: next.links, notes: next.notes, seq: next.seq }
      },
      `Tự động tải lại (${next.tables.length} bảng)`
     )
     console.log(`[watch] Đã cập nhật sơ đồ (${next.tables.length} bảng, ${next.links.length} liên kết)`)
    } catch (err) {
     console.error(`[watch] Lỗi đọc lại tệp: ${err.message}`)
    }
   }, 250)
  }
  for (const f of files) {
   const abs = path.resolve(f)
   try {
    watchers.push(fs.watch(abs, reload))
   } catch (err) {
    console.error(`[watch] Không theo dõi được ${abs}: ${err.message}`)
   }
  }
  console.log(`  Đang theo dõi thay đổi trên ${watchers.length} tệp (--watch)`)
 }

 const shutdown = () => {
  for (const w of watchers) try { w.close() } catch {}
  close().then(() => process.exit(0))
 }
 process.on('SIGINT', shutdown)
 process.on('SIGTERM', shutdown)
 return null // Keep event loop alive
}

function postJSON(urlStr, payload) {
 return new Promise((resolve, reject) => {
  const target = new URL(urlStr)
  const body = Buffer.from(JSON.stringify(payload), 'utf8')
  const req = http.request(
   {
    hostname: target.hostname,
    port: target.port || 80,
    path: target.pathname + target.search,
    method: 'POST',
    headers: {
     'Content-Type': 'application/json; charset=utf-8',
     'Content-Length': body.length
    }
   },
   res => {
    const chunks = []
    res.on('data', c => chunks.push(c))
    res.on('end', () => {
     const text = Buffer.concat(chunks).toString('utf8')
     try {
      const parsed = JSON.parse(text)
      if (res.statusCode >= 400) reject(new Error(parsed.error || `HTTP ${res.statusCode}`))
      else resolve(parsed)
     } catch {
      if (res.statusCode >= 400) reject(new Error(text || `HTTP ${res.statusCode}`))
      else resolve({ ok: true, raw: text })
     }
    })
   }
  )
  req.on('error', err => reject(new Error(`Không kết nối được tới DataMap Live Server (${urlStr}): ${err.message}`)))
  req.write(body)
  req.end()
 })
}

async function cmdPush(files, flags) {
 ensureInput(files, flags)
 const state = await loadSources(files, buildLoaderOpts(flags))
 const baseUrl = (flags.url || 'http://127.0.0.1:5173').replace(/\/+$/, '')
 const mode = flags.mode === 'merge' ? 'merge' : 'replace'

 const response = await postJSON(`${baseUrl}/api/push`, {
  mode,
  title: flags.title,
  theme: flags.theme,
  preview: flags.preview,
  compact: flags.compact,
  message: flags.message,
  data: {
   format: 'DataMap/1',
   tables: state.tables,
   links: state.links,
   notes: state.notes,
   seq: state.seq
  }
 })

 if (flags.json) {
  console.log(JSON.stringify(response, null, 2))
 } else {
  console.log(`Đã đẩy (${mode}) lên ${baseUrl}: ${response.tables} bảng · ${response.links} liên kết · ${response.clients} trình duyệt đang mở`)
 }
 return 0
}

async function run(argv = process.argv.slice(2)) {
 const { command, args, flags } = parseArgs(argv)

 if (flags.version) {
  console.log(`datamap ${VERSION}`)
  return 0
 }
 if (!command || command === 'help' || flags.help) {
  console.log(HELP_TEXT)
  return 0
 }

 switch (command) {
  case 'render':
  case 'html':
  case 'build-html':
   return cmdRender(args, flags)
  case 'inspect':
   return cmdInspect(args, flags)
  case 'check':
   return cmdCheck(args, flags)
  case 'query':
   return cmdQuery(args, flags)
  case 'compare':
  case 'diff':
   return cmdCompare(args, flags)
  case 'export':
   return cmdExport(args, flags)
  case 'serve':
   return cmdServe(args, flags)
  case 'push':
   return cmdPush(args, flags)
  default:
   throw new Error(`Không có lệnh "${command}". Chạy 'datamap --help' để xem danh sách lệnh.`)
 }
}

if (require.main === module) {
 run().then(code => {
  if (typeof code === 'number') process.exit(code)
 }).catch(err => {
  console.error(`Lỗi: ${err.message}`)
  process.exit(1)
 })
}

module.exports = { run, parseArgs, parseColumnSpec }
