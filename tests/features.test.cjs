const {test}=require('node:test')
const assert=require('node:assert/strict')
const {plan}=require('../sql.js')
const {parseCSV,compare,matchComparedRows,BLANK_KEY,parseDateValue,toCSV,exportSQL,exportMermaid,linkCardinality,profileTable,suggestRelationships,remapColumns,examples,parseProject,syncKeyLinks}=require('../data.js')

const tables=(sql,prior,opts)=>plan(sql,prior,1,opts).changes.map(c=>c.table)
const rows=(sql,prior)=>tables(sql,prior).at(-1).rows

test('WHERE IN on numeric columns matches canonical numeric values consistently with =',()=>{
 const [t]=tables(`CREATE TABLE prices(id INT, amount FLOAT);
 INSERT INTO prices VALUES (1,'001'),(2,'1.00'),(3,'1e0'),(4,'2.50'),(5,'12,50');`)
 assert.deepEqual(rows('SELECT id FROM prices WHERE amount = 1',[t]),[['1'],['2'],['3']])
 assert.deepEqual(rows('SELECT id FROM prices WHERE amount IN (1)',[t]),[['1'],['2'],['3']])
 assert.deepEqual(rows('SELECT id FROM prices WHERE amount IN (1, 12.5)',[t]),[['1'],['2'],['3'],['5']])
 assert.deepEqual(rows('SELECT id FROM prices WHERE amount NOT IN (1)',[t]),[['4'],['5']])
})

test('BETWEEN, ILIKE and NOT (...) work in WHERE',()=>{
 const [t]=tables(`CREATE TABLE items(id INT, name TEXT, price INT);
 INSERT INTO items VALUES (1,'Bàn Phím',500),(2,'Chuột không dây',300),(3,'Màn hình',4000),(4,'Bàn làm việc',2000);`)
 assert.deepEqual(rows('SELECT id FROM items WHERE price BETWEEN 300 AND 2000 ORDER BY id',[t]),[['1'],['2'],['4']])
 assert.deepEqual(rows('SELECT id FROM items WHERE price NOT BETWEEN 300 AND 2000',[t]),[['3']])
 assert.deepEqual(rows("SELECT id FROM items WHERE name ILIKE 'bàn%' ORDER BY id",[t]),[['1'],['4']])
 assert.deepEqual(rows("SELECT id FROM items WHERE NOT (id = 1 OR id = 3) ORDER BY id",[t]),[['2'],['4']])
})

test('RIGHT JOIN, FULL OUTER JOIN, CROSS JOIN, HAVING, UNION and expressions',()=>{
 const [a,b]=tables(`CREATE TABLE a(id INT, grp TEXT, qty INT, price INT);
 CREATE TABLE b(id INT, label TEXT);
 INSERT INTO a VALUES (1,'X',2,100),(2,'X',3,200),(3,'Y',1,50);
 INSERT INTO b VALUES (1,'one'),(4,'four');`)
 assert.deepEqual(rows('SELECT a.id, b.label FROM a RIGHT JOIN b ON a.id=b.id ORDER BY b.id',[a,b]),[['1','one'],['','four']])
 assert.equal(rows('SELECT a.id, b.id AS bid FROM a FULL OUTER JOIN b ON a.id=b.id',[a,b]).length,4)
 assert.equal(rows('SELECT a.id, b.id AS bid FROM a CROSS JOIN b',[a,b]).length,6)
 assert.deepEqual(rows('SELECT grp, SUM(qty) AS total FROM a GROUP BY grp HAVING SUM(qty) >= 3',[a,b]),[['X','5']])
 assert.deepEqual(rows('SELECT id, qty * price AS total, COALESCE(grp, \'none\') AS g FROM a WHERE id = 2',[a,b]),[['2','600','X']])
 assert.deepEqual(rows('SELECT id FROM a WHERE id <= 2 UNION SELECT id FROM b WHERE id = 1 UNION SELECT id FROM b WHERE id = 4 ORDER BY id',[a,b]),[['1'],['2'],['4']])
 assert.equal(rows('SELECT id FROM a WHERE id = 1 UNION ALL SELECT id FROM b WHERE id = 1',[a,b]).length,2)
})

test('UPDATE, DELETE, ALTER DROP/RENAME, sqlQuery retention and skipUnsupported',()=>{
 const [t]=tables(`CREATE TABLE users(id INT PRIMARY KEY, name TEXT, role TEXT);
 INSERT INTO users VALUES (1,'An','user'),(2,'Bình','admin'),(3,'Chi','user');`)
 const [u1]=tables("UPDATE users SET role = 'member' WHERE id = 1; DELETE FROM users WHERE id = 3;",[t])
 assert.deepEqual(u1.rows,[['1','An','member'],['2','Bình','admin']])
 assert.equal(t.rows.length,3)
 const [u2]=tables('ALTER TABLE users RENAME COLUMN name TO full_name, DROP COLUMN role;',[u1])
 assert.deepEqual(u2.cols.map(c=>c.name),['id','full_name'])
 assert.deepEqual(u2.rows,[['1','An'],['2','Bình']])
 const qTable=tables('CREATE VIEW admins AS SELECT id, full_name FROM users WHERE id = 2;',[u2])[0]
 assert.match(qTable.sqlQuery,/SELECT id, full_name FROM users WHERE id = 2/)
 const restored=parseProject(JSON.stringify({format:'DataMap/1',tables:[{...qTable,x:0,y:0,color:0}],links:[]}))
 assert.equal(restored.tables[0].sqlQuery,qTable.sqlQuery)
 const skipped=plan('CREATE TABLE ok(id INT); GRANT ALL ON ok TO public; TRUNCATE TABLE ok;',[],1,{skipUnsupported:true})
 assert.equal(skipped.changes.length,1)
 assert.ok(skipped.warnings.some(w=>w.includes('GRANT')&&w.includes('TRUNCATE')))
})

test('flexible compare options, CSV export, SQL DDL export and Mermaid export',()=>{
 const a={...parseCSV('code\n001\nABC\n""\n2'),id:1,name:'A',color:0,x:0,y:0}
 const b={...parseCSV('code\n1.00\nabc\n""\n3'),id:2,name:'B',color:1,x:300,y:0}
 const strict=compare(a,0,b,0)
 assert.equal(strict[0].length,0)
 const loose=compare(a,0,b,0,{ignoreCase:true,normalizeNumbers:true,includeBlanks:true})
 assert.equal(loose[0].length,3)
 assert.ok(loose[0].some(([k])=>k===BLANK_KEY))
 assert.equal(matchComparedRows(b,0,'1',{normalizeNumbers:true}).length,1)
 const csv=toCSV([{name:'a'},{name:'b'}],[['1','hello, "world"'],['2','line1\nline2']])
 assert.ok(csv.startsWith('\uFEFF'))
 assert.deepEqual(parseCSV(csv).rows,[['1','hello, "world"'],['2','line1\nline2']])
 const sample=examples()
 const pgDDL=exportSQL(sample,'postgres')
 assert.match(pgDDL,/CREATE TABLE "Khách hàng"/)
 assert.match(pgDDL,/FOREIGN KEY \("ma_kh"\) REFERENCES "Khách hàng" \("ma_kh"\)/)
 const mysqlDDL=exportSQL(sample,'mysql')
 assert.match(mysqlDDL,/CREATE TABLE `Đơn hàng`/)
 const mmd=exportMermaid(sample,syncKeyLinks(sample,[]))
 assert.match(mmd,/erDiagram/)
 assert.match(mmd,/\|\|--o\{/)
})

test('date parsing, column profiling, relationship suggestions, cardinality and column remapping',()=>{
 assert.ok(parseDateValue('02/01/2026')<parseDateValue('01/12/2026'))
 assert.ok(parseDateValue('2025-12-31')<parseDateValue('2026-01-01'))
 const sample=examples()
 const prof=profileTable(sample[1])
 assert.equal(prof[0].distinct,36)
 assert.equal(prof[0].blanks,0)
 assert.equal(prof[3].min,'1')
 assert.equal(prof[3].max,'3')
 assert.equal(linkCardinality(sample[0],[0],sample[1],[1]).label,'1:N')
 const rawTables=sample.map(t=>({...t,cols:t.cols.map(({name,type})=>({name,type}))}))
 const suggestions=suggestRelationships(rawTables,[])
 assert.ok(suggestions.some(s=>s.parent.id===1&&s.child.id===2&&s.child.cols[s.cCol].name==='ma_kh'))
 assert.ok(suggestions.some(s=>s.parent.id===3&&s.child.id===2&&s.child.cols[s.cCol].name==='ma_sp'))
 const remappedLinks=remapColumns(sample,syncKeyLinks(sample,[]),1,[1,0,2,3,4])
 assert.equal(sample[0].cols[0].name,'ho_ten')
 assert.equal(sample[0].cols[1].name,'ma_kh')
 assert.deepEqual(sample[1].cols[1].ref,[1,1])
 assert.ok(remappedLinks.some(e=>e[0]===1&&e[1]===1&&e[2]===2&&e[3]===1))
})
