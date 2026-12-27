const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const path = require('node:path')
const {parseCSV,compare,examples,parseProject} = require('../data.js')

test('quoted values, BOM, CRLF and empty cells survive parsing',()=>{
 const text = '\uFEFFid,name,note,empty\r\n0012,"Hà, An","dòng 1\r\ndòng ""2""",\r\n\r\n'
 const data = parseCSV(text)
 assert.deepEqual(data.rows,[['0012','Hà, An','dòng 1\r\ndòng "2"','']])
 assert.equal(data.cols[0].type,'TEXT')
})
test('long IDs and multiline notes in the sample survive CSV import and backup',()=>{
 const csv=readFileSync(path.join(__dirname,'../docs/giao-hang.csv'),'utf8')
 const table={...parseCSV(csv),name:'Giao hàng',id:1,x:0,y:0,color:0}
 assert.equal(table.rows.length,3)
 assert.ok(table.rows.every(r=>r.length===5))
 assert.ok(table.rows[0][3].length>100)
 assert.match(table.rows[0][4],/chính\.\r?\nVui lòng/)
 assert.match(table.rows[2][4],/"Hàng dễ vỡ, xin nhẹ tay"/)
 const project=parseProject(JSON.stringify({format:'DataMap/1',tables:[table],links:[]}))
 assert.deepEqual(project.tables[0].rows,table.rows)
})
test('delimiter detection ignores quoted punctuation',()=>{
 for(const sep of [',','\t',';','|']){
  const data=parseCSV(['"tên,;|"','mã'].join(sep)+'\n'+'Linh'+sep+'3')
  assert.deepEqual(data.rows,[['Linh','3']])
  assert.equal(data.cols[0].name,'tên,;|')
 }
})
test('Excel separator directive and inferred types',()=>{
 const text='sep=;\r\nSố;Giá;Ngày;Đúng;Mã\n10;7,20;2025-12-10;true;01234'
 const data=parseCSV(text)
 assert.deepEqual(data.cols.map(c=>c.type),['INT','FLOAT','DATE','BOOL','TEXT'])
 assert.equal(data.rows[0][1],'7,20')
})
test('irregular rows and duplicate or missing headers keep every field',()=>{
 const data=parseCSV('a,a,,a_2\n1,2,3,4,5\n6')
 assert.deepEqual(data.cols.map(c=>c.name),['a','a_2','Cột 3','a_2_2','Cột 5'])
 assert.deepEqual(data.rows,[['1','2','3','4','5'],['6']])
})
test('header-only tables and single columns are allowed',()=>{
 assert.deepEqual(parseCSV('id,ten\n').rows,[])
 assert.deepEqual(parseCSV('id\n""\n2').rows,[[''],['2']])
})
test('empty files and unterminated quotes produce clear errors',()=>{
 assert.throws(()=>parseCSV('\uFEFF\r\n'),/trống/)
 assert.throws(()=>parseCSV('x\n"y'),/ngoặc kép/)
})
test('comparison trims whitespace, ignores blanks, preserves case and counts repetitions',()=>{
 const left = parseCSV('mã\n01\n01\n 1 \nA\n""')
 const right = parseCSV('mã\n1\n1\na\n""')
 assert.deepEqual(compare(left,0,right,0),[[['1',1,2]],[['01',2,0],['A',1,0]],[['a',0,1]]])
})
test('backup restores values and validates columns, coordinates and links',()=>{
 const data={format:'DataMap/1',tables:examples().map((t,i)=>({...t,x:i*300,y:0})),links:[[1,0,2,1]]}
 const read=()=>parseProject(JSON.stringify(data))
 assert.deepEqual(read().tables[1].rows,data.tables[1].rows)
 assert.deepEqual(read().links,data.links)
 data.links[0][1]=999
 assert.throws(read)
 data.links[0][1]=0
 data.tables[0].x='abc'
 assert.throws(read)
 data.tables[0].x=0
 data.tables[0].cols[0].type='UNKNOWN'
 assert.throws(read)
})

