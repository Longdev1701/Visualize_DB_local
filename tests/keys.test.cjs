const {test}=require('node:test')
const assert=require('node:assert/strict')
const {examples,parseCSV,checkKeys,syncKeyLinks,upgradeSampleKeys,parseProject}=require('../data.js')

test('PK checks the entire tuple, including commas and blank values',()=>{
 const table=parseCSV('a;b\na;b,c\na,b;c\na;c')
 for(const c of table.cols)c.pk=true
 assert.deepEqual(checkKeys(table,[table]),[])
 table.rows.push(['a',' c '],['a',''])
 const issues=checkKeys(table,[table])
 assert.equal(issues.length,2)
 assert.match(issues[0],/1 dòng thiếu/)
 assert.match(issues[1],/1 dòng trùng/)
})

test('UNIQUE ignores missing values and compares trimmed strings',()=>{
 const table=parseCSV('email,name\n,An\n,Bao\nX,Chi\nx,Duc\n x ,Lan')
 table.cols[0].unique=true
 assert.deepEqual(checkKeys(table,[table]),['UNIQUE (email) có 1 dòng trùng với dòng trước.'])
})

test('foreign key checks target uniqueness and missing values',()=>{
 const tables=examples(),child=tables[1]
 assert.deepEqual(checkKeys(child,tables),[])
 child.rows.push(['40','0001','2'],['41','',''])
 assert.equal(checkKeys(child,tables).length,1)
 tables[0].cols[1].pk=true
 const issues=checkKeys(child,tables)
 assert.equal(issues.length,2)
 assert.match(issues[0],/PK đơn/)
 assert.match(issues[1],/1 dòng không khớp/)
 delete child.cols[1].ref
 assert.match(checkKeys(child,tables)[0],/chưa chọn/)
})

test('manual comparisons coexist with FK links and survive removal of an FK',()=>{
 const tables=examples(),manual=[2,1,1,0]
 const edges=syncKeyLinks(tables,[manual])
 assert.deepEqual(edges,[manual,[3,0,2,2,'FK']])
 assert.deepEqual(syncKeyLinks(tables,edges),edges)
 tables[1].cols[1].fk=false
 tables[1].cols[2].fk=false
 assert.deepEqual(syncKeyLinks(tables,edges),[manual])
})

test('older example diagrams keep custom links and respect explicitly cleared keys',()=>{
 const tables=examples()
 for(const t of tables)t.cols=t.cols.map(({name,type})=>({name,type}))
 const links=[[1,0,2,1],[3,3,2,4]]
 upgradeSampleKeys(tables,links)
 assert.equal(tables[2].cols[0].pk,true)
 assert.deepEqual(tables[1].cols[1].ref,[1,0])
 assert.equal(tables[1].cols[4].fk,undefined)
 assert.deepEqual(syncKeyLinks(tables,links),links)
 tables[2].cols[0].pk=false
 upgradeSampleKeys(tables,links)
 assert.equal(tables[2].cols[0].pk,false)
})

test('backup preserves mixed keys and rejects malformed or dangling references',()=>{
 const tables=examples().map((t,i)=>({...t,x:i*340,y:0}))
 tables[1].cols[1].pk=true
 const links=syncKeyLinks(tables,[])
 const read=()=>parseProject(JSON.stringify({format:'DataMap/1',tables,links}))
 const restored=read()
 assert.equal(restored.tables[1].cols[1].pk,true)
 assert.equal(restored.tables[1].cols[1].fk,true)
 assert.deepEqual(restored.tables[1].cols[1].ref,[1,0])
 assert.deepEqual(restored.links,links)
 tables[1].cols[1].pk='true'
 assert.throws(read)
 tables[1].cols[1].pk=true
 tables[1].cols[1].ref=[4,0]
 assert.throws(read)
 links.length=0
 assert.throws(read)
 tables[1].cols[1].ref=[1,100]
 assert.throws(read)
 tables[1].cols[1].ref=[2,0]
 assert.throws(read)
})

