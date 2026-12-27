'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { spawnSync, spawn } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const CLI = path.join(ROOT, 'cli.cjs')
const { parseColumnSpec } = require('../cli.cjs')
const { loadSources } = require('../cli/loader.cjs')
const { renderSVG } = require('../cli/layout.cjs')
const { buildAppHTML, buildReportHTML } = require('../cli/bundler.cjs')
const { createServer } = require('../server.cjs')

function runCLI(args, opts = {}) {
 return spawnSync(process.execPath, [CLI, ...args], {
  cwd: opts.cwd || ROOT,
  input: opts.input,
  encoding: 'utf8',
  timeout: 20000
 })
}

function runCLIAsync(args, opts = {}) {
 return new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [CLI, ...args], {
   cwd: opts.cwd || ROOT,
   stdio: ['pipe', 'pipe', 'pipe']
  })
  let stdout = '', stderr = ''
  child.stdout.on('data', d => { stdout += d.toString('utf8') })
  child.stderr.on('data', d => { stderr += d.toString('utf8') })
  child.on('error', reject)
  child.on('close', status => resolve({ status, stdout, stderr }))
  if (opts.input != null) child.stdin.write(opts.input)
  child.stdin.end()
 })
}

function makeTempDir() {
 return fs.mkdtempSync(path.join(os.tmpdir(), 'datamap-cli-test-'))
}

test('CLI help and version', () => {
 const help = runCLI(['--help'])
 assert.equal(help.status, 0)
 assert.match(help.stdout, /DataMap CLI/)
 assert.match(help.stdout, /render/)
 assert.match(help.stdout, /serve/)

 const ver = runCLI(['--version'])
 assert.equal(ver.status, 0)
 assert.match(ver.stdout, /datamap 1\./)
})

test('parseColumnSpec handles Windows drive paths, multi-table specs, and short names', () => {
 assert.deepEqual(parseColumnSpec('C:\\data\\orders.csv:user_id'), {
  filePath: 'C:\\data\\orders.csv',
  tableName: null,
  colName: 'user_id'
 })
 assert.deepEqual(parseColumnSpec('C:\\data\\dump.sql#orders:user_id'), {
  filePath: 'C:\\data\\dump.sql',
  tableName: 'orders',
  colName: 'user_id'
 })
 assert.deepEqual(parseColumnSpec('a:id'), {
  filePath: 'a',
  tableName: null,
  colName: 'id'
 })
 assert.throws(() => parseColumnSpec('C:\\data\\orders.csv'))
})

test('render --mode app and --mode report with CSV + SQL + auto-link + XSS safety', () => {
 const dir = makeTempDir()
 try {
  const usersCsv = path.join(dir, 'users.csv')
  const ordersCsv = path.join(dir, 'orders.csv')
  fs.writeFileSync(usersCsv, 'id,name,email\n1,"An </script><script>alert(1)</script>",an@example.com\n2,Binh,binh@example.com\n')
  fs.writeFileSync(ordersCsv, 'order_id,user_id,amount\n101,1,450000\n102,2,320000\n103,1,150000\n')

  const appOut = path.join(dir, 'erd_app.html')
  const resApp = runCLI([
   'render', usersCsv, ordersCsv,
   '--auto-link', '--theme', 'dark', '--title', 'Shop ERD',
   '--note', 'Dữ liệu bán hàng Q4',
   '--out', appOut, '--json'
  ])
  assert.equal(resApp.status, 0, resApp.stderr)
  const metaApp = JSON.parse(resApp.stdout)
  assert.equal(metaApp.ok, true)
  assert.equal(metaApp.mode, 'app')
  assert.equal(metaApp.tables, 2)
  assert.ok(metaApp.links >= 1, 'Expected auto-link between orders.user_id and users.id')

  const appHtml = fs.readFileSync(appOut, 'utf8')
  assert.match(appHtml, /window\.__DATAMAP_PRELOAD__=/)
  assert.match(appHtml, /<title>Shop ERD • DataMap<\/title>/)
  // Ensure malicious </script> inside CSV value was escaped to \u003c/script\u003e
  assert.ok(!appHtml.includes('An </script><script>alert(1)</script>'))
  assert.ok(appHtml.includes('An \\u003c/script\\u003e'))
  // Ensure no external stylesheet/script src remains
  assert.ok(!appHtml.includes('<script src="app.js">'))
  assert.ok(!appHtml.includes('<link rel="stylesheet" href="style.css">'))

  const repOut = path.join(dir, 'erd_report.html')
  const resRep = runCLI([
   'render', usersCsv, ordersCsv,
   '--auto-link', '--mode', 'report', '--theme', 'light',
   '--out', repOut, '--json'
  ])
  assert.equal(resRep.status, 0, resRep.stderr)
  const metaRep = JSON.parse(resRep.stdout)
  assert.equal(metaRep.mode, 'report')
  assert.equal(metaRep.tables, 2)
  const repHtml = fs.readFileSync(repOut, 'utf8')
  assert.match(repHtml, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
  assert.ok(!repHtml.includes('An </script><script>alert(1)</script>'))
 } finally {
  fs.rmSync(dir, { recursive: true, force: true })
 }
})

test('render supports --stdin sql pipe and --max-embed-rows truncation metadata', () => {
 const dir = makeTempDir()
 try {
  const sql = `
   CREATE TABLE departments (id INT PRIMARY KEY, name VARCHAR(50) NOT NULL);
   CREATE TABLE employees (id INT PRIMARY KEY, dept_id INT REFERENCES departments(id), salary INT);
   INSERT INTO departments VALUES (1, 'Engineering'), (2, 'Design');
   INSERT INTO employees VALUES (10, 1, 100), (11, 1, 120), (12, 2, 90);
  `
  const out = path.join(dir, 'piped.html')
  const res = runCLI(['render', '--stdin', 'sql', '--max-embed-rows', '2', '--out', out, '--json'], { input: sql })
  assert.equal(res.status, 0, res.stderr)
  const meta = JSON.parse(res.stdout)
  assert.equal(meta.tables, 2)
  assert.equal(meta.links, 1)
  assert.equal(meta.truncatedTables.length, 1)
  assert.equal(meta.truncatedTables[0].name, 'employees')
  assert.equal(meta.truncatedTables[0].embeddedRows, 2)
  assert.equal(meta.truncatedTables[0].originalRows, 3)
 } finally {
  fs.rmSync(dir, { recursive: true, force: true })
 }
})

test('inspect --profile --suggest-links --json returns structured metadata for AI agents', () => {
 const dir = makeTempDir()
 try {
  const customers = path.join(dir, 'customers.json')
  const invoices = path.join(dir, 'invoices.ndjson')
  fs.writeFileSync(customers, JSON.stringify([
   { id: 1, full_name: 'Alice', city: 'HN' },
   { id: 2, full_name: 'Bob', city: 'HCM' }
  ]))
  fs.writeFileSync(invoices, '{"inv_id":10,"customer_id":1,"total":500}\n{"inv_id":11,"customer_id":2,"total":800}\n')

  const res = runCLI(['inspect', customers, invoices, '--profile', '--suggest-links', '--json'])
  assert.equal(res.status, 0, res.stderr)
  const data = JSON.parse(res.stdout)
  assert.equal(data.tablesCount, 2)
  assert.equal(data.totalRows, 4)
  assert.ok(data.tables[0].columns[0].profile)
  assert.ok(Array.isArray(data.suggestedLinks))
  assert.ok(data.suggestedLinks.some(s => s.from === 'invoices.customer_id' && s.to === 'customers.id'))
 } finally {
  fs.rmSync(dir, { recursive: true, force: true })
 }
})

test('check detects PK duplicate & FK orphan rows and exits with code 2 under --strict', () => {
 const sql = `
  CREATE TABLE users (id INT PRIMARY KEY, email VARCHAR(100) NOT NULL);
  CREATE TABLE orders (id INT PRIMARY KEY, user_id INT REFERENCES users(id));
  INSERT INTO users VALUES (1, 'a@x.com'), (1, '');
  INSERT INTO orders VALUES (10, 1), (11, 999);
 `
 const res = runCLI(['check', '--stdin', 'sql', '--strict', '--json'], { input: sql })
 assert.equal(res.status, 2, 'Expected exit code 2 on key issues under --strict')
 const report = JSON.parse(res.stdout)
 assert.equal(report.ok, false)
 assert.ok(report.totalIssues >= 3)
 assert.ok(report.totalBadRows >= 2)
 const orderCheck = report.results.find(r => r.table === 'orders')
 assert.equal(orderCheck.ok, false)
 assert.ok(orderCheck.sampleBadRows.some(r => r.values.user_id === '999'))
})

test('query executes SQL across CSV files and outputs JSON, CSV, and HTML', () => {
 const dir = makeTempDir()
 try {
  const usersCsv = path.join(dir, 'users.csv')
  const ordersCsv = path.join(dir, 'orders.csv')
  fs.writeFileSync(usersCsv, 'id,name\n1,Minh\n2,Lan\n')
  fs.writeFileSync(ordersCsv, 'oid,uid,total\n10,1,200\n11,1,300\n12,2,150\n')

  const sql = 'SELECT u.name, SUM(o.total) AS revenue FROM orders o JOIN users u ON o.uid = u.id GROUP BY u.name ORDER BY revenue DESC'
  const resJson = runCLI(['query', usersCsv, ordersCsv, '--sql', sql, '--format', 'json'])
  assert.equal(resJson.status, 0, resJson.stderr)
  const parsed = JSON.parse(resJson.stdout)
  assert.equal(parsed.rowCount, 2)
  assert.equal(parsed.rows[0].name, 'Minh')
  assert.equal(parsed.rows[0].revenue, '500')

  const htmlOut = path.join(dir, 'q.html')
  const resHtml = runCLI(['query', usersCsv, ordersCsv, '--sql', sql, '--format', 'html', '--out', htmlOut])
  assert.equal(resHtml.status, 0, resHtml.stderr)
  assert.ok(fs.existsSync(htmlOut))
 } finally {
  fs.rmSync(dir, { recursive: true, force: true })
 }
})

test('compare diffs two CSV columns with --ignore-case --norm-num and generates HTML report', () => {
 const dir = makeTempDir()
 try {
  const leftCsv = path.join(dir, 'left.csv')
  const rightCsv = path.join(dir, 'right.csv')
  fs.writeFileSync(leftCsv, 'code,val\n001,a\n002,b\n003,c\n')
  fs.writeFileSync(rightCsv, 'ref,val\n1,x\n2,y\n4,z\n')

  const resJson = runCLI(['compare', `${leftCsv}:code`, `${rightCsv}:ref`, '--norm-num', '--format', 'json', '--strict'])
  assert.equal(resJson.status, 2, 'Expected exit code 2 when diffs exist under --strict')
  const diff = JSON.parse(resJson.stdout)
  assert.equal(diff.summary.matchedKeys, 2)
  assert.equal(diff.summary.leftOnlyKeys, 1)
  assert.equal(diff.summary.rightOnlyKeys, 1)

  const diffHtml = path.join(dir, 'diff.html')
  const resHtml = runCLI(['compare', `${leftCsv}:code`, `${rightCsv}:ref`, '--norm-num', '--format', 'html', '--out', diffHtml])
  assert.equal(resHtml.status, 0, resHtml.stderr)
  const html = fs.readFileSync(diffHtml, 'utf8')
  assert.match(html, /Đối chiếu/)
  assert.match(html, /leftOnly/)
 } finally {
  fs.rmSync(dir, { recursive: true, force: true })
 }
})

test('export generates PostgreSQL DDL, Mermaid ERD, SVG, and DataMap/1 JSON', () => {
 const sql = `
  CREATE TABLE categories (id INT PRIMARY KEY, title VARCHAR(80));
  CREATE TABLE products (id INT PRIMARY KEY, cat_id INT REFERENCES categories(id), price FLOAT);
 `
 const ddl = runCLI(['export', '--stdin', 'sql', '--format', 'postgres'], { input: sql })
 assert.equal(ddl.status, 0, ddl.stderr)
 assert.match(ddl.stdout, /CREATE TABLE "categories"/)
 assert.match(ddl.stdout, /REFERENCES "categories"/)

 const mmd = runCLI(['export', '--stdin', 'sql', '--format', 'mermaid'], { input: sql })
 assert.equal(mmd.status, 0, mmd.stderr)
 assert.match(mmd.stdout, /erDiagram/)

 const svg = runCLI(['export', '--stdin', 'sql', '--format', 'svg', '--theme', 'dark'], { input: sql })
 assert.equal(svg.status, 0, svg.stderr)
 assert.match(svg.stdout, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
 assert.match(svg.stdout, /categories/)
 assert.match(svg.stdout, /products/)

 const proj = runCLI(['export', '--stdin', 'sql', '--format', 'json'], { input: sql })
 assert.equal(proj.status, 0, proj.stderr)
 const json = JSON.parse(proj.stdout)
 assert.equal(json.format, 'DataMap/1')
 assert.equal(json.tables.length, 2)
})

test('Live server (createServer) serves state, streams SSE update, and accepts CLI push', async () => {
 const initial = await loadSources([], { demo: true })
 const handle = createServer({
  live: true,
  title: 'Test Live',
  initialData: {
   format: 'DataMap/1',
   tables: initial.tables,
   links: initial.links,
   notes: initial.notes,
   seq: initial.seq
  }
 })

 await new Promise(resolve => handle.server.listen(0, '127.0.0.1', resolve))
 const port = handle.server.address().port
 const baseUrl = `http://127.0.0.1:${port}`

 try {
  // Check HTML has live boot marker
  const indexRes = await fetch(`${baseUrl}/`)
  assert.equal(indexRes.status, 200)
  const indexHtml = await indexRes.text()
  assert.match(indexHtml, /window\.__DATAMAP_LIVE__=/)

  // Check initial state
  const stateRes = await fetch(`${baseUrl}/api/state`)
  const stateJson = await stateRes.json()
  assert.equal(stateJson.data.tables.length, 3)

  // Connect an SSE listener before pushing
  let sseChunk = ''
  const sseDone = new Promise((resolve, reject) => {
   const req = http.get(`${baseUrl}/api/events`, res => {
    res.setEncoding('utf8')
    res.on('data', chunk => {
     sseChunk += chunk
     if (sseChunk.includes('event: update')) {
      req.destroy()
      resolve(sseChunk)
     }
    })
   })
   req.on('error', err => {
    if (sseChunk.includes('event: update')) resolve(sseChunk)
    else reject(err)
   })
  })

  // Wait briefly so SSE client is registered, then run `cli.cjs push` via async subprocess
  await new Promise(r => setTimeout(r, 80))
  const pushRes = await runCLIAsync(
   ['push', '--stdin', 'csv', '--name', 'pushed_metrics', '--mode', 'merge', '--url', baseUrl, '--json'],
   { input: 'metric,value\nlatency_ms,42\nthroughput,1200\n' }
  )
  assert.equal(pushRes.status, 0, pushRes.stderr)
  const pushJson = JSON.parse(pushRes.stdout)
  assert.equal(pushJson.ok, true)
  assert.equal(pushJson.tables, 4)

  const sseOutput = await sseDone
  assert.match(sseOutput, /event: update/)

  const afterRes = await fetch(`${baseUrl}/api/state`)
  const afterJson = await afterRes.json()
  assert.equal(afterJson.data.tables.length, 4)
  assert.ok(afterJson.data.tables.some(t => t.name === 'pushed_metrics'))
 } finally {
  await handle.close()
 }
})

test('Direct headless helpers produce valid SVG and HTML bundles', async () => {
 const state = await loadSources([], { demo: true, notes: ['Kiểm thử nhanh'] })
 const svg = renderSVG(state.tables, state.links, state.notes, { dark: false })
 assert.match(svg, /<svg xmlns/)
 assert.match(svg, /GHI CHÚ/)

 const appBundle = buildAppHTML(state, { title: 'Unit Bundle', noRows: true })
 assert.equal(appBundle.meta.tables, 3)
 assert.match(appBundle.html, /Unit Bundle/)

 const reportBundle = buildReportHTML(state, { title: 'Unit Report', theme: 'dark' })
 assert.equal(reportBundle.meta.tables, 3)
 assert.match(reportBundle.html, /class="dark"/)
})

test('Complex 12-table schema has zero card overlaps, zero badge overlaps, and zero badge-card overlaps', async () => {
 const complexSQL = `
  CREATE TABLE countries (id INT PRIMARY KEY, name VARCHAR(80));
  CREATE TABLE users (id INT PRIMARY KEY, country_id INT REFERENCES countries(id), email VARCHAR(120) UNIQUE);
  CREATE TABLE addresses (id INT PRIMARY KEY, user_id INT REFERENCES users(id), country_id INT REFERENCES countries(id), street VARCHAR(120));
  CREATE TABLE categories (id INT PRIMARY KEY, parent_id INT REFERENCES categories(id), title VARCHAR(80));
  CREATE TABLE brands (id INT PRIMARY KEY, name VARCHAR(80));
  CREATE TABLE products (id INT PRIMARY KEY, category_id INT REFERENCES categories(id), brand_id INT REFERENCES brands(id), sku VARCHAR(40) UNIQUE);
  CREATE TABLE coupons (id INT PRIMARY KEY, code VARCHAR(32) UNIQUE);
  CREATE TABLE orders (
   id INT PRIMARY KEY,
   user_id INT REFERENCES users(id),
   billing_addr_id INT REFERENCES addresses(id),
   shipping_addr_id INT REFERENCES addresses(id),
   coupon_id INT REFERENCES coupons(id),
   total FLOAT
  );
  CREATE TABLE order_items (id INT PRIMARY KEY, order_id INT REFERENCES orders(id), product_id INT REFERENCES products(id), qty INT);
  CREATE TABLE payments (id INT PRIMARY KEY, order_id INT REFERENCES orders(id), amount FLOAT);
  CREATE TABLE shipments (id INT PRIMARY KEY, order_id INT REFERENCES orders(id), origin_addr_id INT REFERENCES addresses(id), dest_addr_id INT REFERENCES addresses(id));
  CREATE TABLE audit_logs (id INT PRIMARY KEY, event_type VARCHAR(40), payload TEXT);
 `
 const state = await loadSources([], { sql: complexSQL })
 assert.equal(state.tables.length, 12)
 assert.ok(state.links.length >= 14, `Expected >= 14 FK links, got ${state.links.length}`)

 const { layoutTables } = require('../cli/layout.cjs')
 const { boxes } = layoutTables(state.tables, state.links, { layout: 'layered', spacing: 'wide', repack: true })
 const rectList = [...boxes.values()]
 assert.equal(rectList.length, 12)

 // 1. Zero card-to-card overlaps (with at least 20px breathing room)
 for (let i = 0; i < rectList.length; i++) {
  for (let j = i + 1; j < rectList.length; j++) {
   const a = rectList[i], b = rectList[j]
   const overlap = a.x < b.x + b.w + 20 && b.x < a.x + a.w + 20 && a.y < b.y + b.h + 20 && b.y < a.y + a.h + 20
   assert.equal(overlap, false, `Cards overlap: (${a.x},${a.y}) vs (${b.x},${b.y})`)
  }
 }

 // 2. Render SVG and verify zero badge-to-badge & zero badge-to-card overlaps
 const svg = renderSVG(state.tables, state.links, [], { dark: true, layout: 'layered', spacing: 'wide', repack: true })
 assert.match(svg, /class="wire-halo"/)
 assert.match(svg, /data-from-id=/)
 const badges = []
 const re = /data-bx="([^"]+)" data-by="([^"]+)" data-bw="([^"]+)" data-bh="([^"]+)"/g
 let m
 while ((m = re.exec(svg))) {
  badges.push({ x: +m[1], y: +m[2], w: +m[3], h: +m[4] })
 }
 assert.equal(badges.length, state.links.length)

 for (let i = 0; i < badges.length; i++) {
  for (let j = i + 1; j < badges.length; j++) {
   const a = badges[i], b = badges[j]
   const hit = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
   assert.equal(hit, false, `Badges #${i} and #${j} overlap: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`)
  }
  for (const card of rectList) {
   const a = badges[i]
   const hit = a.x < card.x + card.w && card.x < a.x + a.w && a.y < card.y + card.h && card.y < a.y + a.h
   assert.equal(hit, false, `Badge #${i} overlaps card: ${JSON.stringify(a)} vs ${JSON.stringify(card)}`)
  }
 }
})

test('Smart --auto-link avoids noisy measure/name links while keeping genuine key links', async () => {
 const banHang = path.join(ROOT, 'docs', 'ban-hang.sql')
 const giaoHang = path.join(ROOT, 'docs', 'giao-hang.csv')
 const state = await loadSources([banHang, giaoHang], { autoLink: true, minScore: 80 })
 // Should NOT auto-link non-key measure/name columns like ho_ten, so_hoa_don, or ghi_chu
 assert.ok(!state.autoLinksApplied.some(l => /ho_ten|so_hoa_don|ghi_chu/.test(l.from + ' ' + l.to)),
  'Unexpected noisy auto-links: ' + JSON.stringify(state.autoLinksApplied))
 // Should cleanly link giao-hang.ma_kh -> thanh_vien.id
 assert.ok(state.autoLinksApplied.some(l => l.from === 'giao-hang.ma_kh' && l.to === 'thanh_vien.id'),
  'Expected giao-hang.ma_kh -> thanh_vien.id in: ' + JSON.stringify(state.autoLinksApplied))
})

test('Auto-link never connects generic id<->id or sibling FK columns across multi-table SQL + CSV/NDJSON', async () => {
 const dir = makeTempDir()
 try {
  const sqlFile = path.join(dir, 'erp.sql')
  const csvFile = path.join(dir, 'carriers.csv')
  const ndjsonFile = path.join(dir, 'events.ndjson')
  fs.writeFileSync(sqlFile, `
   CREATE TABLE roles (id INT PRIMARY KEY, name VARCHAR(40));
   CREATE TABLE users (id INT PRIMARY KEY, role_id INT REFERENCES roles(id));
   CREATE TABLE orders (id INT PRIMARY KEY, user_id INT REFERENCES users(id));
   CREATE TABLE shipments (id INT PRIMARY KEY, order_id INT REFERENCES orders(id), carrier_code VARCHAR(20));
   CREATE TABLE payments (id INT PRIMARY KEY, order_id INT REFERENCES orders(id));
   INSERT INTO roles VALUES (1, 'admin'), (2, 'user');
   INSERT INTO users VALUES (1, 1), (2, 2);
   INSERT INTO orders VALUES (10, 1), (11, 2);
   INSERT INTO shipments VALUES (100, 10, 'GHTK'), (101, 11, 'GHN');
   INSERT INTO payments VALUES (200, 10), (201, 11);
  `)
  fs.writeFileSync(csvFile, 'carrier_code,title\nGHTK,Fast\nGHN,Express\n')
  fs.writeFileSync(ndjsonFile, '{"ev_id":1,"user_id":1}\n{"ev_id":2,"user_id":2}\n')

  const state = await loadSources([sqlFile, csvFile, ndjsonFile], { autoLink: true, minScore: 80 })
  const pairs = state.autoLinksApplied.map(l => `${l.from}->${l.to}`)
  // Must NOT link generic PK id<->id (roles.id <-> users.id) or sibling FKs (payments.order_id <-> shipments.order_id)
  assert.ok(!pairs.some(p => p.includes('roles.id') && p.includes('users.id')), 'Should not link id<->id: ' + pairs)
  assert.ok(!pairs.some(p => p.includes('payments.order_id') && p.includes('shipments.order_id')), 'Should not link sibling FKs: ' + pairs)
  // Must cleanly link cross-format CSV & NDJSON tables
  assert.ok(pairs.some(p => p.includes('carriers.carrier_code') && p.includes('shipments.carrier_code')), 'Missing CSV link: ' + pairs)
  assert.ok(pairs.some(p => p.includes('events.user_id') && p.includes('users.id')), 'Missing NDJSON link: ' + pairs)
 } finally {
  fs.rmSync(dir, { recursive: true, force: true })
 }
})
