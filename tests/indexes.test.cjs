const {test}=require('node:test')
const assert=require('node:assert/strict')
const idx=require('../indexes.js')
const {plan}=require('../sql.js')
const {parseCSV,parseProject,syncKeyLinks,compare,checkKeys}=require('../data.js')
const make=(text,tables)=>plan(text,tables).changes.map(c=>c.table)
const read=(text,tables)=>make(text,tables).at(-1).rows
const table=(id,csv)=>({id,name:'t'+id,color:id%5,x:0,y:0,...parseCSV(csv)})
const project=tables=>({format:'DataMap/1',tables,links:syncKeyLinks(tables,[])})
const copy=tables=>parseProject(JSON.stringify(project(tables)))

test('SQL reads column, named, compound and inline indexes, preserving order',()=>{
 const [t]=make(`
 CREATE TABLE sales (sale INT, shop INT, dt DATE, code TEXT, customer TEXT,
    PRIMARY KEY(shop,sale), KEY ix_dt(dt), INDEX ix_customer(customer,shop));
 ALTER TABLE sales ADD INDEX ix_shop (shop,dt);
 CREATE UNIQUE INDEX uq_code ON sales(code);
 CREATE INDEX IF NOT EXISTS ix_shop ON sales(sale);
 `)
 assert.deepEqual(idx.primary(t),[1,0])
 assert.equal(t.cols[2].idx,true)
 assert.equal(t.cols[2].indexName,'ix_dt')
 assert.equal(t.cols[3].uniqueName,'uq_code')
 assert.equal(t.cols[0].idx,undefined)
 assert.deepEqual(t.indexes,[{ids:[4,1],name:'ix_customer'},{ids:[1,2],name:'ix_shop'}])
 assert.equal(idx.choose(t,[1,4]).name,'ix_customer')
 assert.equal(idx.choose(t,[1,0]).kind,'PK')
 assert.equal(idx.choose(t,[1]).kind,'PK')
 assert.equal(idx.choose(t,[0]),undefined)
 assert.throws(()=>plan('CREATE INDEX IX_SHOP ON sales(sale)',[t]),/đã có/)
 assert.throws(()=>plan('CREATE INDEX bad ON sales(unknown_column)',[t]),/cột/)
 const [changed]=make('CREATE INDEX ix_new ON sales(sale,dt)',[t])
 assert.equal(changed.indexes.length,3)
 assert.equal(t.indexes.length,2)
 assert.equal(changed.rows,t.rows)
})

test('indexed WHERE preserves input order, checks all conditions and reuses lookup maps',()=>{
 const [t]=make(`CREATE TABLE events(kind TEXT, user_id INT, info TEXT);
 CREATE INDEX ix_event ON events(kind,user_id);
 INSERT INTO events VALUES ('a',2,'red'),('b',3,'green'),('b',2,'red'),('a',1,'blue'),('c',1,'red');`)
 const query="SELECT info FROM events e WHERE e.user_id IN (1,2) AND kind IN ('b','a') AND info = 'red'"
 const a=plan(query,[t]),b=plan(query,[t])
 assert.deepEqual(a.changes[0].table.rows,[['red'],['red']])
 assert.deepEqual(a.accesses[0].columns,['kind','user_id'])
 assert.equal(a.accesses[0].candidates,3)
 assert.equal(a.accesses[0].reused,false)
 assert.equal(b.accesses[0].reused,true)
 const partial=plan("SELECT * FROM events WHERE kind = 'a'",[t])
 assert.deepEqual(partial.accesses[0].columns,['kind'])
 assert.equal(partial.accesses[0].candidates,2)
 const scan=plan("SELECT * FROM events WHERE user_id = 3",[t])
 assert.equal(scan.accesses[0].kind,'')
 assert.equal(scan.accesses[0].candidates,5)
})

test('OR, grouped conditions, literal spaces, NULL and scans give the same rows with and without IDX',()=>{
 const [plain]=make(`CREATE TABLE p (id INT, v TEXT, name TEXT);
 INSERT INTO p VALUES (1,'x','abc'),(2,'y','def'),(3,' x ','abd'),(4,NULL,'e'),(5,'y','last');`)
 const [fast]=make('CREATE INDEX ix_v ON p(v); CREATE INDEX ix_id ON p(id)',[plain])
 for(const expression of [
  "v='y' OR id=1 OR id=5", "v='x' OR name LIKE 'a%'", "v=' x '", 'v IS NULL',
  'v=NULL', "v IN ('x','y',NULL)", "v NOT IN ('x','z')", "v='y' AND (id=2 OR id=5)",
  "(id=1 OR v='y') AND id>1", "(v='y' AND id=2) OR (id=3 AND name LIKE 'a%')", "id=1 AND id=2",
  "id=2 AND v IS NOT NULL", "v='' OR id>=2","v=='x'"
 ]){
  const query='SELECT * FROM p WHERE '+expression
  assert.deepEqual(read(query,[fast]),read(query,[plain]),expression)
 }
 assert.equal(plan("SELECT * FROM p WHERE v='y' OR id=1",[fast]).accesses.length,2)
 assert.equal(plan("SELECT * FROM p WHERE v='x' OR name LIKE 'a%'",[fast]).accesses[0].kind,'')
})

test('indexed equality follows decimal comparison without rounding bigint identifiers',()=>{
 const t=table(1,'code\n001\n1\n1.00\n1e0\n0.1\n9007199254740992\n9007199254740993\n-0\n0\ninvalid')
 t.cols[0].type='FLOAT'
 const fast={...t,cols:[{...t.cols[0],idx:true}]}
 const where=n=>'SELECT code FROM t1 WHERE code = '+n
 for(const n of ['1','0','0.10','9007199254740993',"'invalid'","'1,00'"]){
  assert.deepEqual(read(where(n),[fast]),read(where(n),[t]))
 }
 assert.equal(read(where('1'),[fast]).length,4)
 const sameBucket=plan('SELECT code FROM t1 WHERE code IN (1,1.00,1e0)',[fast])
 assert.equal(sameBucket.accesses[0].candidates,4)
 assert.deepEqual(sameBucket.changes[0].table.rows,read('SELECT code FROM t1 WHERE code IN (1,1.00,1e0)',[t]))
 assert.equal(plan(where('9007199254740993'),[fast]).accesses[0].candidates,1)
 const text={...fast,cols:[{...fast.cols[0],type:'TEXT'}]}
 assert.deepEqual(read(where('1'),[text]),[['1']])
})

test('append and replace invalidate positions without changing older SQL snapshots',()=>{
 const [t]=make("CREATE TABLE p(a TEXT, INDEX ix_a (a)); INSERT INTO p VALUES ('x');")
 const query="SELECT * FROM p WHERE a='x';"
 const batch=plan(query+"INSERT INTO p VALUES ('x');"+query+"INSERT INTO p VALUES ('x');"+query,[t])
 assert.deepEqual(batch.changes.filter(c=>c.query).map(c=>c.table.rows.length),[1,2,3])
 assert.deepEqual(batch.accesses.map(step=>step.candidates),[1,2,3])
 assert.equal(t.rows.length,1)
 assert.equal(idx.lookup(t,[0]).first(['x']),0)
 t.rows=[['z']]
 assert.equal(idx.lookup(t,[0]).first(['x']),-1)
 t.rows.push([' x '])
 assert.deepEqual(idx.lookup(t,[0]).positions(['x']),[1])
 idx.invalidate(t)
 assert.equal(idx.lookup(t,[0]).reused,false)
})

test('multicolumn JOIN uses the declared order and keeps duplicate matches and unmatched rows',()=>{
 const [left,right]=make(`CREATE TABLE l (id INT, src TEXT); CREATE TABLE r (code INT, source TEXT, quantity INT);
 INSERT INTO l VALUES (1,'P'),(1,'Q'),(2,'P'),(3,NULL);
 INSERT INTO r VALUES (1,'Q',1),(1,'P',2),(1,'P',3),(3,NULL,4);`)
 const [fast]=make('CREATE INDEX ix_source ON r(source,code)',[right])
 const query='SELECT l.id,r.quantity FROM l LEFT JOIN r ON l.id=r.code AND r.source=l.src'
 const first=plan(query,[left,fast])
 assert.deepEqual(first.changes[0].table.rows,[['1','2'],['1','3'],['1','1'],['2',''],['3','']])
 assert.deepEqual(first.accesses[0].columns,['source','code'])
 assert.equal(first.accesses[0].probes,4)
 assert.equal(first.accesses[0].candidates,3)
 assert.equal(plan(query,[left,fast]).accesses[0].reused,true)
 for(const text of [query,query.replace('LEFT','INNER'),query+" WHERE l.src='P'"]){
  assert.deepEqual(read(text,[left,fast]),read(text,[left,right]))
 }
})


test('AK, CK, NK and SK require values, UQ skips blanks and IDX allows duplicates',()=>{
 for(const role of ['ak','ck','nk','sk','unique','idx']){
  const t=table(1,'id,val\n1,foo\n2, foo \n3,\n4,')
  t.cols[1][role]=true
  const issues=checkKeys(t,[t]).join(' ')
  assert.equal(issues.includes('1 dòng trùng'),role!=='idx')
  assert.equal(issues.includes('2 dòng thiếu'),!['unique','idx'].includes(role))
  assert.equal(idx.unique(t,[1]),role!=='idx')
 }
 const t=table(1,'id,label\n1,foo')
 t.cols[0].pk=t.cols[0].ak=true
 assert.match(checkKeys(t,[t])[0],/trùng với khóa chính/)
})

test('alternate and composite candidate keys are valid FK targets',()=>{
 const p=table(1,'id,region,code,alias\n1,HN,A,one\n2,HCM,A,two')
 p.cols[0].pk=true
 p.cols[3].ak=true
 p.ckGroups=[[2,1]]
 const c=table(2,'region,code,alias\nHN,A,one\nHCM,A,two')
 c.fkGroups=[[0,1]]
 c.cols.forEach((col,n)=>Object.assign(col,{fk:true,ref:[1,n+1]}))
 const all=[p,c]
 assert.deepEqual(checkKeys(p,all),[])
 assert.deepEqual(checkKeys(c,all),[])
 c.rows.push(['HCM','B','missing'])
 assert.equal(checkKeys(c,all).length,2)
 p.rows=p.rows.concat([['3','HN','B','other'],['4','HN','A','three']])
 assert.match(checkKeys(p,all)[0],/CK.*1 dòng trùng/)
 const a=copy(all)
 assert.deepEqual(a.links,[[1,1,2,0,'FK'],[1,2,2,1,'FK'],[1,3,2,2,'FK']])
 assert.deepEqual(a.tables[0].ckGroups,[[2,1]])
})

test('source + ID isolates local identifiers, label has no side effects',()=>{
 const t=table(1,'origin,id,notes\nA,01,c\nB,01,c\nB,1,')
 t.cols[1].fed={mode:'source',source:0}
 t.cols[2].fed={mode:'label'}
 assert.deepEqual(checkKeys(t,[t]),[])
 assert.equal(idx.definitions(t).length,1)
 assert.deepEqual(idx.definitions(t)[0].ids,[0,1])
 assert.equal(idx.choose(t,[2]),undefined)
 assert.equal(idx.choose(t,[1]),undefined)
 assert.deepEqual(syncKeyLinks([t],[]),[])
 const query="SELECT origin,id FROM t1 WHERE id = '01' AND origin='B'"
 const result=plan(query,[t])
 assert.equal(result.accesses[0].kind,'FED')
 assert.deepEqual(result.changes[0].table.rows,[['B','01']])
 t.rows.push(['B','01','c'],['','01','missing source'])
 const warnings=checkKeys(t,[t]).join(' ')
 assert.match(warnings,/FED.*1 dòng trùng/)
 assert.match(warnings,/FED.*1 dòng thiếu/)
 assert.deepEqual(copy([t]).tables[0].cols[1].fed,{mode:'source',source:0})
})

test('shared FED counts matching and missing records across sources without duplicate edges',()=>{
 const a=table(1,'key,name\n001,An\n002,Bình\n002,Chi\n,other')
 const b=table(2,'id\n001\n003')
 const c=table(3,'client\n001 \n002\n003\n1')
 a.cols[0].fed={mode:'shared',group:'Khách'}
 b.cols[0].fed={mode:'shared',group:' KHÁCH '}
 b.cols[0].ak=true
 c.cols[0].fed={mode:'shared',group:'khách'.normalize('NFD')}
 const all=[a,b,c]
 const group=idx.federations(all).get('khách')
 assert.equal(group.length,3)
 assert.deepEqual(idx.federatedCounts(group),[['001',1,1,1],['002',2,0,1],['003',0,1,1],['1',0,0,1]])
 const edges=[[2,0,1,0,'FED'],[2,0,3,0,'FED']]
 assert.deepEqual(syncKeyLinks(all,[]),edges)
 assert.deepEqual(syncKeyLinks(all,edges),edges)
 assert.deepEqual(copy(all).links,edges)
 assert.deepEqual(syncKeyLinks(all,[[1,0,2,0]]),[[1,0,2,0],edges[1]])
 a.cols[0].fk=true
 a.cols[0].ref=[2,0]
 assert.deepEqual(syncKeyLinks(all,edges),[[2,0,1,0,'FK'],edges[1]])
 assert.deepEqual(compare(a,0,b,0),[[['001',1,1]],[['002',2,0]],[['003',0,1]]])
 b.rows=b.rows.concat([['002']])
 assert.deepEqual(compare(a,0,b,0)[0],[['001',1,1],['002',2,1]])
 c.cols[0].fed={mode:'label'}
 assert.deepEqual(syncKeyLinks(all,edges),[[2,0,1,0,'FK']])
})

test('project round-trip retains composite order, index names and role settings',()=>{
 const t=table(2,'store,number,email,token,serial,created\n')
 t.cols[0].pk=t.cols[1].pk=true
 t.primaryOrder=[1,0]
 Object.assign(t.cols[2],{ak:true,nk:true})
 t.cols[3].ck=true
 t.cols[4].sk=true
 Object.assign(t.cols[5],{idx:true,indexName:'ix_created'})
 t.indexes=[{ids:[2,5],name:'ix_a'}]
 t.akGroups=[[5,2]];t.nkGroups=[[3,2]]
 const [restored]=copy([t]).tables
 assert.deepEqual(idx.definitions(restored),idx.definitions(t))
 assert.deepEqual(idx.primary(restored),[1,0])
 assert.equal(idx.choose(restored,[5]).name,'ix_created')
})

test('reject bad roles, ambiguous federation groups, invalid indices and mismatched edges',()=>{
 const t=table(1,'a,b,c\na,b,c')
 const other=table(2,'d\nd')
 const invalid=[
  x=>x.cols[0].ak='yes',x=>x.cols[0].indexName='missing',x=>x.cols[0].nk=x.cols[0].sk=true,
  x=>x.cols[1].fed={mode:'source',source:1},x=>x.cols[0].fed={mode:'source',source:20},
  x=>x.cols[0].fed={mode:'shared',group:' '},x=>x.cols[0].fed={mode:'invalid'},
  x=>x.cols[0].fed=x.cols[1].fed={mode:'shared',group:'g'},x=>x.indexes=[{ids:[0,0],name:'ix'}],
  x=>x.indexes=[{ids:[0,1],name:'ix'},{ids:[0,1],name:'ix2'}],x=>x.akGroups=[[1,3]],x=>x.primaryOrder=[1,2]
 ]
 for(const fn of invalid){
  const doc=project([structuredClone(t)])
  fn(doc.tables[0])
  assert.throws(()=>parseProject(JSON.stringify(doc)),/không hợp lệ/)
 }
 const doc=project([t,other])
 doc.links.push([1,0,2,0,'FED'])
 assert.throws(()=>parseProject(JSON.stringify(doc)),/không hợp lệ/)
})

test('named UNIQUE indexes keep names through import, planning and backups',()=>{
 const [t]=make('CREATE TABLE p (a TEXT,b TEXT,c TEXT,CONSTRAINT uq_ab UNIQUE(a,b)); CREATE UNIQUE INDEX uq_bc ON p (b,c)')
 const [restored]=copy([{...t,x:0,y:0,color:0}]).tables
 assert.deepEqual(idx.definitions(restored).map(d=>d.name),['uq_ab','uq_bc'])
 assert.equal(plan("SELECT * FROM p WHERE c='C' AND b='B'",[restored]).accesses[0].name,'uq_bc')
 assert.throws(()=>plan('CREATE INDEX uq_bc ON p(a)',[restored]),/đã có/)
 const [more]=make('CREATE UNIQUE INDEX uq_ac ON p(a,c)',[restored])
 assert.equal(Object.keys(more.uniqueNames).length,3)
 assert.equal(Object.keys(restored.uniqueNames).length,2)
 more.uniqueNames['1,9']='bad'
 assert.throws(()=>copy([more]),/không hợp lệ/)
})

test('comparing both columns of a source key avoids collisions and ignores partial tuples',()=>{
 const a=table(1,'source,id\nA,01\nB,01\nC,02\nD,\n"A,B",C\nA,"B,C"')
 const b=table(2,'id,source\n01,A\n01,B\n01,B\n01,C\nC,"A,B"\n,D')
 const result=compare(a,[0,1],b,[1,0])
 assert.deepEqual(result.map(rows=>rows.map(([value,...totals])=>[JSON.parse(value),...totals])),[
  [[['A','01'],1,1],[['B','01'],1,2],[['A,B','C'],1,1]],
  [[['C','02'],1,0],[['A','B,C'],1,0]],[[['C','01'],0,1]]
 ])
})

test('prioritize one precise unique lookup while honoring all remaining predicates',()=>{
 const [t]=make(`CREATE TABLE t(id INT PRIMARY KEY, city TEXT, status TEXT, INDEX ix_city_status (city,status));
 INSERT INTO t VALUES (1,'HN','ok'),(2,'HN','ok'),(3,'HCM','ok');`)
 const sql="SELECT id FROM t WHERE city='HN' AND status='ok' AND id="
 const yes=plan(sql+'1',[t]),no=plan(sql+'3',[t])
 assert.equal(yes.accesses[0].kind,'PK')
 assert.equal(yes.accesses[0].candidates,1)
 assert.deepEqual(yes.changes[0].table.rows,[['1']])
 assert.deepEqual(no.changes[0].table.rows,[])
})

test('FK indexes work before the end of the SQL batch, including forward declarations',()=>{
 const batch=plan(`CREATE TABLE p (id INT, s TEXT, PRIMARY KEY(s,id));
 CREATE TABLE logs (s TEXT, ref INT, FOREIGN KEY(s, ref) REFERENCES p(s, id));
 INSERT INTO p VALUES (1,'web');
 INSERT INTO logs VALUES ('web',1),('pos',1),('pos',1);
 SELECT * FROM p LEFT JOIN logs l ON p.id=l.ref AND p.s=l.s;`)
 assert.equal(batch.accesses[0].kind,'FK')
 assert.equal(batch.accesses[0].candidates,1)
 const tables=batch.changes.map(c=>c.table)
 assert.match(checkKeys(tables[1],tables)[0],/2 dòng không khớp/)
 const [waiting]=make('CREATE TABLE temp (a INT,b INT,FOREIGN KEY(a,b) REFERENCES missing(a,b))')
 assert.equal(waiting.fkGroups,undefined)
 assert.equal(copy([{...waiting,x:0,y:0,color:0}]).tables[0].pendingRefs.length,1)
})

test('the three-source FED example includes all modes and one complete code',()=>{
 const all=require('../data.js').federatedExamples().map((t,i)=>({...t,id:i+1,x:0,y:0}))
 for(const t of all)assert.deepEqual(checkKeys(t,all),[])
 const saved=copy(all)
 assert.deepEqual(saved.links,[[1,0,2,3,'FED'],[1,0,3,1,'FED']])
 const group=[...idx.federations(saved.tables).values()][0]
 const counts=idx.federatedCounts(group)
 assert.deepEqual(counts.filter(row=>row.slice(1).every(Boolean)),[['KH01',1,2,1]])
 assert.deepEqual(counts.find(row=>row[0]==='KH04'),['KH04',0,1,1])
 assert.deepEqual(new Set(saved.tables.flatMap(t=>t.cols.map(c=>c.fed?.mode).filter(Boolean))),new Set(['shared','source','label']))
})
