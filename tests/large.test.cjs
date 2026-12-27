'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const zlib = require('node:zlib')
const {
 parseCSV, createCSVChunkParser, parseJSONData, parseXLSX,
 findKeyIssueRows, cleanTableData, linkCardinality, parseProject, examples
} = require('../data.js')

// Helper to construct a real minimal ZIP (.xlsx) buffer in memory with deflated entries
function buildZip(entries) {
 const enc = new TextEncoder()
 const localParts = []
 const cdParts = []
 let offset = 0
 function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
   c ^= buf[i]
   for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return (c ^ 0xffffffff) >>> 0
 }
 for (const [name, content] of entries) {
  const nameBytes = enc.encode(name)
  const rawBytes = enc.encode(content)
  const compBytes = zlib.deflateRawSync(rawBytes)
  const crc = crc32(rawBytes)
  const local = Buffer.alloc(30 + nameBytes.length + compBytes.length)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt16LE(8, 8) // deflate-raw
  local.writeUInt32LE(crc, 14)
  local.writeUInt32LE(compBytes.length, 18)
  local.writeUInt32LE(rawBytes.length, 22)
  local.writeUInt16LE(nameBytes.length, 26)
  Buffer.from(nameBytes).copy(local, 30)
  compBytes.copy(local, 30 + nameBytes.length)
  localParts.push(local)

  const cd = Buffer.alloc(46 + nameBytes.length)
  cd.writeUInt32LE(0x02014b50, 0)
  cd.writeUInt16LE(20, 4)
  cd.writeUInt16LE(20, 6)
  cd.writeUInt16LE(8, 10)
  cd.writeUInt32LE(crc, 16)
  cd.writeUInt32LE(compBytes.length, 20)
  cd.writeUInt32LE(rawBytes.length, 24)
  cd.writeUInt16LE(nameBytes.length, 28)
  cd.writeUInt32LE(offset, 42)
  Buffer.from(nameBytes).copy(cd, 46)
  cdParts.push(cd)
  offset += local.length
 }
 const cdBuf = Buffer.concat(cdParts)
 const eocd = Buffer.alloc(22)
 eocd.writeUInt32LE(0x06054b50, 0)
 eocd.writeUInt16LE(entries.length, 8)
 eocd.writeUInt16LE(entries.length, 10)
 eocd.writeUInt32LE(cdBuf.length, 12)
 eocd.writeUInt32LE(offset, 16)
 return Buffer.concat([...localParts, cdBuf, eocd])
}

test('streaming chunked CSV parser matches full parseCSV across arbitrary chunk boundaries, including multiline quotes', () => {
 const raw = '\uFEFFsep=;\r\nid;ten;ghi_chu\r\n1;"Nguyễn; An";"Dòng 1\r\nDòng ""2""\r\nDòng 3"\r\n2;Bình;Gọn\r\n3;Chi;\r\n'
 const expected = parseCSV(raw)
 for (const step of [5, 13, 29, 64]) {
  const stream = createCSVChunkParser()
  for (let i = 0; i < raw.length; i += step) {
   const next = Math.min(raw.length, i + step)
   stream.feed(raw.slice(i, next), next >= raw.length)
  }
  const actual = stream.finish()
  assert.deepEqual(actual.cols, expected.cols)
  assert.deepEqual(actual.rows, expected.rows)
 }
})

test('CSV Wizard options: skipRows, hasHeader=false, selectedCols, delimiter and maxRows early stop', () => {
 const report = 'BÁO CÁO DOANH THU THÁNG 12\nNgày xuất: 2026-12-27\nid|khach|tien|rac\n10|An|500000|x\n11|Bình|700000|y\n12|Chi|900000|z'
 const data = parseCSV(report, { skipRows: 2, delimiter: '|', selectedCols: [0, 1, 2], maxRows: 2 })
 assert.deepEqual(data.cols.map(c => c.name), ['id', 'khach', 'tien'])
 assert.deepEqual(data.rows, [['10', 'An', '500000'], ['11', 'Bình', '700000']])
 const autoSep = parseCSV('BÁO CÁO QUÝ 4\nma_sp;ten_sp;don_gia\nSP1;Bàn phím;500', { skipRows: 1 })
 assert.deepEqual(autoSep.cols.map(c => c.name), ['ma_sp', 'ten_sp', 'don_gia'])
 const headless = parseCSV('1,An\n2,Bình', { hasHeader: false })
 assert.deepEqual(headless.cols.map(c => c.name), ['cot_1', 'cot_2'])
 assert.equal(headless.rows.length, 2)
})

test('high-speed CSV parser handles 100,000 rows cleanly and quickly', () => {
 const lines = ['id,code,customer,city,amount,created_at,active,note']
 for (let i = 1; i <= 100000; i++) {
  lines.push(`${i},KH${i},Khách hàng ${i},Hà Nội,${i * 1500},2026-12-01,true,Đơn hàng tự động`)
 }
 const bigCSV = lines.join('\n')
 const t0 = performance.now()
 const stream = createCSVChunkParser()
 const chunk = 512 * 1024
 for (let p = 0; p < bigCSV.length; p += chunk) {
  const end = Math.min(bigCSV.length, p + chunk)
  stream.feed(bigCSV.slice(p, end), end >= bigCSV.length)
 }
 const parsed = stream.finish()
 const elapsed = performance.now() - t0
 assert.equal(parsed.rows.length, 100000)
 assert.deepEqual(parsed.cols.map(c => c.type), ['INT', 'TEXT', 'TEXT', 'TEXT', 'INT', 'DATE', 'BOOL', 'TEXT'])
 assert.ok(elapsed < 2000, `Expected < 2000ms for 100k rows, took ${Math.round(elapsed)}ms`)

 // Fast cardinality mode avoids full 100k scan on initial paint
 const bigTableA = { id: 1, name: 'BigA', cols: parsed.cols, rows: parsed.rows }
 const bigTableB = { id: 2, name: 'BigB', cols: parsed.cols, rows: parsed.rows.slice(0, 100) }
 const fastCard = linkCardinality(bigTableA, [0], bigTableB, [0], true)
 assert.equal(fastCard.label, '1:1')
 assert.equal(fastCard.approx, true)
})

test('parseJSONData reads JSON object arrays, API wrappers and NDJSON', () => {
 const api = JSON.stringify({
  status: 'ok',
  data: [
   { id: 1, name: 'An', meta: { vip: true } },
   { id: 2, name: 'Bình', extra: 'Mới' }
  ]
 })
 const t1 = parseJSONData(api)
 assert.deepEqual(t1.cols.map(c => c.name), ['id', 'name', 'meta', 'extra'])
 assert.equal(t1.cols[0].type, 'INT')
 assert.equal(t1.rows[0][2], '{"vip":true}')
 assert.equal(t1.rows[0][3], '')
 assert.equal(t1.rows[1][3], 'Mới')

 const ndjson = '{"ma":"SP01","gia":12000}\n{"ma":"SP02","gia":25000}\n'
 const t2 = parseJSONData(ndjson)
 assert.deepEqual(t2.rows, [['SP01', '12000'], ['SP02', '25000']])
 assert.throws(() => parseJSONData(JSON.stringify({ format: 'DataMap/1', tables: [], links: [] })), /IS_DATAMAP_PROJECT/)
})

test('parseXLSX extracts multiple sheets, shared strings, sparse columns, booleans and Excel dates', async () => {
 const zipBuf = buildZip([
  ['xl/_rels/workbook.xml.rels', `<?xml version="1.0"?><Relationships>
   <Relationship Id="rId1" Target="worksheets/sheet1.xml"/>
   <Relationship Id="rId2" Target="worksheets/sheet2.xml"/>
  </Relationships>`],
  ['xl/workbook.xml', `<?xml version="1.0"?><workbook><sheets>
   <sheet name="Khách &amp; Đối tác" sheetId="1" r:id="rId1"/>
   <sheet name="Đơn hàng" sheetId="2" r:id="rId2"/>
  </sheets></workbook>`],
  ['xl/sharedStrings.xml', `<?xml version="1.0"?><sst>
   <si><t>ma_kh</t></si><si><t>ho_ten</t></si><si><t>ngay_tao</t></si>
   <si><t>Minh Anh</t></si><si><t>Hoàng Nam</t></si>
  </sst>`],
  ['xl/styles.xml', `<?xml version="1.0"?><styleSheet>
   <cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs>
  </styleSheet>`],
  ['xl/worksheets/sheet1.xml', `<?xml version="1.0"?><worksheet><sheetData>
   <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>
   <row r="2"><c r="A2"><v>101</v></c><c r="B2" t="s"><v>3</v></c><c r="C2" s="1"><v>46023</v></c></row>
   <row r="3"><c r="A3"><v>102</v></c><c r="C3" s="1"><v>46024</v></c></row>
  </sheetData></worksheet>`],
  ['xl/worksheets/sheet2.xml', `<?xml version="1.0"?><worksheet><sheetData>
   <row r="1"><c r="A1" t="inlineStr"><is><t>ma_don</t></is></c><c r="B1" t="inlineStr"><is><t>da_giao</t></is></c></row>
   <row r="2"><c r="A2"><v>5001</v></c><c r="B2" t="b"><v>1</v></c></row>
  </sheetData></worksheet>`]
 ])
 const sheets = await parseXLSX(zipBuf)
 assert.equal(sheets.length, 2)
 assert.equal(sheets[0].name, 'Khách & Đối tác')
 assert.deepEqual(sheets[0].cols.map(c => c.name), ['ma_kh', 'ho_ten', 'ngay_tao'])
 assert.equal(sheets[0].cols[2].type, 'DATE')
 assert.equal(sheets[0].rows[0][1], 'Minh Anh')
 assert.match(sheets[0].rows[0][2], /^2026-01-01$/)
 assert.equal(sheets[0].rows[1][1], '') // Sparse skipped B3 preserved cleanly!
 assert.equal(sheets[1].name, 'Đơn hàng')
 assert.deepEqual(sheets[1].rows, [['5001', 'true']])
})

test('findKeyIssueRows locates exact row and column violations for PK, NOT NULL and FK', () => {
 const parent = { id: 1, name: 'Khách', ...parseCSV('id\n1\n2') }
 parent.cols[0].pk = true
 const child = { id: 2, name: 'Đơn', ...parseCSV('id,khach_id,ten\n10,1,An\n10,99,\n,2,Bình') }
 child.cols[0].pk = true
 child.cols[1].fk = true
 child.cols[1].ref = [1, 0]
 child.cols[2].notNull = true

 const res = findKeyIssueRows(child, [parent, child])
 assert.equal(res.totalRows, 3)
 assert.ok(res.byRow.get(0).get(0).some(m => m.includes('trùng')))
 assert.ok(res.byRow.get(1).get(0).some(m => m.includes('Trùng với dòng #1')))
 assert.ok(res.byRow.get(1).get(1).some(m => m.includes('FK không tồn tại')))
 assert.ok(res.byRow.get(1).get(2).some(m => m.includes('NOT NULL')))
 assert.ok(res.byRow.get(2).get(0).some(m => m.includes('Thiếu giá trị')))
})

test('cleanTableData performs trim, dedupe, removeEmpty, fillEmpty, replace and case transforms', () => {
 const t = parseCSV('id,ten,ghi_chu\n 1 , nguyễn văn an ,""\n1,NGUYỄN VĂN AN,ok\n"","",""\n2,trần bình,cũ')
 const r1 = cleanTableData(t, 'trim')
 assert.equal(r1.changed, 1)
 assert.equal(r1.rows[0][1], 'nguyễn văn an')
 const r2 = cleanTableData({ ...t, rows: r1.rows }, 'removeEmpty')
 assert.equal(r2.changed, 1)
 assert.equal(r2.rows.length, 3)
 const r3 = cleanTableData({ ...t, rows: r2.rows }, 'case', { colIndex: 1, caseMode: 'title' })
 assert.equal(r3.rows[0][1], 'Nguyễn Văn An')
 assert.equal(r3.rows[1][1], 'Nguyễn Văn An')
 const r4 = cleanTableData({ ...t, rows: r3.rows }, 'dedupe', { colIndex: 0 })
 assert.equal(r4.changed, 1)
 assert.equal(r4.rows.length, 2)
 const r5 = cleanTableData({ ...t, rows: r4.rows }, 'fillEmpty', { colIndex: 2, fillValue: 'Mặc định' })
 assert.equal(r5.rows[0][2], 'Mặc định')
 const r6 = cleanTableData({ ...t, rows: r5.rows }, 'replace', { colIndex: 2, findValue: 'MẶC ĐỊNH', replaceValue: 'Mới', ignoreCase: true })
 assert.equal(r6.rows[0][2], 'Mới')
})

test('parseProject preserves sticky notes and hidden table flags while rejecting malformed notes', () => {
 const tbls = examples().map((t, i) => ({ ...t, x: i * 300, y: 0, hidden: i === 2 }))
 const notes = [{ id: 99, x: 120, y: -80, text: 'Quy tắc đối chiếu quý 4', color: 2 }]
 const restored = parseProject(JSON.stringify({ format: 'DataMap/1', tables: tbls, links: [], notes }))
 assert.equal(restored.tables[2].hidden, true)
 assert.equal(restored.tables[0].hidden, undefined)
 assert.deepEqual(restored.notes, notes)
 assert.throws(() => parseProject(JSON.stringify({ format: 'DataMap/1', tables: tbls, links: [], notes: [{ id: 'bad', x: 0, y: 0, text: '' }] })), /không hợp lệ/)
})
