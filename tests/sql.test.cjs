const {test}=require('node:test')
const assert=require('node:assert/strict')
const {plan,defaultRow}=require('../sql.js')
const {parseCSV,examples,parseProject,checkKeys,syncKeyLinks}=require('../data.js')
const list=(text,tables)=>plan(text,tables).changes.map(c=>c.table)
const one=(text,tables)=>list(text,tables)[0]
const restored=tables=>parseProject(JSON.stringify({
 format:'DataMap/1',tables:tables.map((t,i)=>({...t,x:i*300,y:0,color:i%5})),links:syncKeyLinks(tables,[])
}))

test('inline and named keys, forward references, comments, quoted data and multi-row inserts',()=>{
 const result=plan(`
 -- dữ liệu đơn hàng
 CREATE TABLE orders (
  order_id INT, customer_id INT NOT NULL, amount decimal(12, 2) DEFAULT 0,
  CONSTRAINT pk PRIMARY KEY(order_id),
  CONSTRAINT fk FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE CASCADE
 );
 /* ; ignored */ CREATE TABLE customers (
   id SERIAL PRIMARY KEY, name VARCHAR(255) NOT NULL, email TEXT UNIQUE
 );
 INSERT INTO customers (email, name) VALUES
 (NULL, N'O''Brien, ; -- ví dụ'), ('h@example.com', 'Hà
Nội');
 INSERT INTO orders VALUES (1,1,12.80), (2,2,DEFAULT);`,[],91)
 const [orders,customers]=result.changes.map(c=>c.table)
 assert.equal(result.statements,4)
 assert.deepEqual(result.warnings,[])
 assert.equal(result.nextId,93)
 assert.equal(orders.cols[0].pk,true)
 assert.equal(orders.cols[1].notNull,true)
 assert.deepEqual(orders.cols[1].ref,[92,0])
 assert.equal(orders.cols[2].type,'FLOAT')
 assert.equal(orders.cols[2].sqlType,'decimal(12, 2)')
 assert.deepEqual(orders.rows,[['1','1','12.80'],['2','2','0']])
 assert.equal(customers.cols[2].unique,true)
 assert.deepEqual(customers.rows,[['1',"O'Brien, ; -- ví dụ",''],['2','Hà\nNội','h@example.com']])
 assert.deepEqual(checkKeys(orders,[customers,orders]),[])
 assert.deepEqual(syncKeyLinks([orders,customers],[]),[[92,0,91,1,'FK']])
})

test('backticks, mysql dump options, index declarations and AUTO_INCREMENT',()=>{
 const text="DROP TABLE IF EXISTS `my table`; CREATE TABLE `my table` ("+
  "`id` bigint unsigned NOT NULL AUTO_INCREMENT, `Đã xong` tinyint(1) DEFAULT 1,"+
  "`kind` enum('a','b') DEFAULT 'a', PRIMARY KEY (`id`), KEY `k` (`kind`), UNIQUE KEY uq (`kind`)"+
  ") ENGINE=InnoDB AUTO_INCREMENT=9 DEFAULT CHARSET=utf8mb4;"+
  "INSERT INTO `my table` (`Đã xong`) VALUES (0),(DEFAULT);"
 const {changes,warnings}=plan(text)
 const t=changes[0].table
 assert.equal(t.name,'my table')
 assert.deepEqual(t.cols.map(c=>c.type),['INT','BOOL','TEXT'])
 assert.deepEqual(t.rows,[['9','0','a'],['10','1','a']])
 assert.equal(t.cols[2].unique,true)
 assert.ok(warnings.some(w=>w.includes('DROP TABLE')))
})

test('SQL Server identifiers, GO separators, identity steps and Unicode data',()=>{
 const t=one(`CREATE TABLE [dbo].[Người nhận] (
  [id] [int] IDENTITY(10,2) NOT NULL,
  [Tên] [nvarchar](100) NOT NULL,
  [day] [datetime2](7),
  CONSTRAINT [PK_Nhan] PRIMARY KEY CLUSTERED ([id] ASC) ON [PRIMARY]
 ) ON [PRIMARY]
 GO
 INSERT INTO [dbo].[Người nhận] ([Tên]) VALUES (N'Nguyễn Văn A'),(N'Hà')
 GO`)
 assert.deepEqual(t.cols.map(c=>c.type),['INT','TEXT','DATE'])
 assert.deepEqual(t.rows,[['10','Nguyễn Văn A',''],['12','Hà','']])
})

test('PostgreSQL schema, ALTER TABLE ONLY, dollar quoting and named unique index',()=>{
 const [parent,child]=list(`CREATE TABLE "public"."people" (id BIGSERIAL, email text);
 CREATE TABLE public.payments (id int, user_id int, memo text);
 ALTER TABLE ONLY public.people ADD CONSTRAINT people_pk PRIMARY KEY(id);
 CREATE UNIQUE INDEX ux ON public.people USING btree (email);
 ALTER TABLE ONLY public.payments ADD CONSTRAINT fk FOREIGN KEY(user_id) REFERENCES people(id);
 INSERT INTO people (email) VALUES ('abc'::text);
 INSERT INTO public.payments VALUES (1,1,$note$an; 'example'($note$);`)
 assert.equal(parent.cols[1].unique,true)
 assert.equal(parent.cols[0].pk,true)
 assert.deepEqual(child.cols[1].ref,[parent.id,0])
 assert.equal(child.rows[0][2],"an; 'example'(")
})

test('ALTER/INSERT on a CSV use a proposed copy only, including when later statements fail',()=>{
 const csv={...parseCSV('id,name\n001,Mai'),id:13,name:'CSV cũ',color:0,x:100,y:300}
 const before=structuredClone(csv)
 const insert=`ALTER TABLE "CSV cũ" ADD COLUMN nhom TEXT DEFAULT 'A';
 INSERT INTO "CSV cũ" (name,id) VALUES ('Hoàng','002');`
 const {changes,nextId}=plan(insert,[csv])
 assert.equal(changes[0].isNew,false)
 assert.equal(changes[0].added,1)
 assert.equal(nextId,14)
 assert.deepEqual(changes[0].table.rows,[['001','Mai','A'],['002','Hoàng','A']])
 assert.deepEqual(csv,before)
 assert.throws(()=>plan(insert+'\nINSERT INTO "CSV cũ" (id) VALUES (1,2);',[csv]),e=>e.line===3)
 assert.deepEqual(csv,before)
})

test('INSERT by itself infers columns and types, never converts long integers to JS numbers',()=>{
 const t=one("INSERT INTO codes (id,note) VALUES (99999999999999999999999,'a'),(2,'b');")
 assert.equal(t.cols[0].type,'INT')
 assert.equal(t.rows[0][0],'99999999999999999999999')
 const u=one("INSERT INTO a VALUES ('001',12.50,TRUE);")
 assert.deepEqual(u.cols.map(c=>c.name),['cot_1','cot_2','cot_3'])
 assert.deepEqual(u.rows,[['001','12.50','true']])
})

test('composite primary, unique and foreign keys are checked as tuples and persist',()=>{
 const tables=list(`CREATE TABLE stock(shop INT, id INT, label TEXT, PRIMARY KEY(shop,id), UNIQUE(shop,label));
 CREATE TABLE sale(shop INT, item INT, FOREIGN KEY(shop,item) REFERENCES stock(shop,id));
 INSERT INTO stock VALUES (1,2,'x'),(2,3,'x');
 INSERT INTO sale VALUES(1,2),(1,3);`)
 const saved=restored(tables)
 assert.equal(saved.links.length,2)
 assert.deepEqual(saved.tables[0].uniqueGroups,[[0,2]])
 assert.deepEqual(saved.tables[1].fkGroups,[[0,1]])
 assert.deepEqual(checkKeys(saved.tables[0],saved.tables),[])
 const warnings=checkKeys(saved.tables[1],saved.tables)
 assert.equal(warnings.length,1)
 assert.match(warnings[0],/1 dòng không khớp/)
})

test('self-references between different columns and identity defaults survive backups',()=>{
 const tables=list("CREATE TABLE team(id SERIAL PRIMARY KEY, parent int REFERENCES team(id), memo TEXT DEFAULT 'Chưa có'); INSERT INTO team (parent) VALUES (NULL),(1);")
 const saved=restored(tables)
 assert.deepEqual(saved.links,[[1,0,1,1,'FK']])
 const t=one('INSERT INTO team(parent) VALUES (2);',saved.tables)
 assert.deepEqual(t.rows.at(-1),['3','2','Chưa có'])
 assert.equal(t.cols[0].sqlType,'SERIAL')
})

test('unknown parents produce visible FK warnings, malformed SQL is rejected with location',()=>{
 const {warnings,changes}=plan('CREATE TABLE child (code int REFERENCES missing(id));')
 assert.match(warnings[0],/missing/)
 assert.equal(changes[0].table.cols[0].fk,true)
 assert.throws(()=>plan('CREATE TABLE t(a INT, FOREIGN KEY (x) REFERENCES t(a));'),/cột/)
 assert.throws(()=>plan('CREATE TABLE t(a INT PRIMARY KEY, b INT PRIMARY KEY);'),/PRIMARY KEY/)
 assert.throws(()=>plan('INSERT INTO t VALUES(1);\nTRUNCATE TABLE t;'),e=>e.line===2)
 assert.throws(()=>plan("INSERT INTO t VALUES ('abc);"),/Chưa đóng/)
 assert.throws(()=>plan('CREATE TABLE t(a TEXT b INT);'),/phẩy/)
 assert.throws(()=>plan('CREATE TABLE t (a INT); CREATE TABLE t (b TEXT);'),/đã có/)
 assert.throws(()=>plan('CREATE TABLE t(a int); INSERT INTO t(x) VALUES(1);'),/Không có cột/)
 assert.throws(()=>plan('CREATE TABLE t(a int); INSERT INTO t(a,a) VALUES(1,2);'),/lặp/)
 assert.throws(()=>plan('INSERT INTO t(a) VALUES(unknown());'),/biểu thức/)
 assert.throws(()=>plan('CREATE TABLE t(a INT, b DECIMAL(10,2);'),/ngoặc/)
})

test('IF NOT EXISTS keeps original table definition and can append to it',()=>{
 const t=one('CREATE TABLE ok (id INT);')
 const add=plan('CREATE TABLE IF NOT EXISTS ok(other TEXT); INSERT INTO ok VALUES(2);',[t])
 assert.equal(add.changes[0].table.cols[0].name,'id')
 assert.deepEqual(add.changes[0].table.rows,[['2']])
 assert.equal(t.rows.length,0)
 assert.match(add.warnings[0],/Giữ nguyên/)
})
test('manual rows and SQL inserts share defaults and identity steps',()=>{
 const table=one("CREATE TABLE item(id INT IDENTITY(2,2) PRIMARY KEY, label TEXT, qty INT DEFAULT 1); INSERT INTO item(label) VALUES ('a');")
 const row=defaultRow(table)
 assert.deepEqual(row,['4','','1'])
 row[1]='b'
 table.rows.push(row)
 const updated=one("INSERT INTO item(label) VALUES ('c')",[table])
 assert.deepEqual(updated.rows.at(-1),['6','c','1'])
 assert.deepEqual(defaultRow(updated),['8','','1'])
})

test('SELECT supports multiple aliases, typed conditions, LIKE, IN, ORDER BY and pagination',()=>{
 const tables=examples()
 const t=one(`SELECT k.ma_kh AS id, k.ho_ten ten FROM "Khách hàng" k
 WHERE (k.ma_kh >= 2 AND k.ma_kh IN (2,3,10,11)) OR k.ho_ten LIKE 'Hà %'
 ORDER BY id DESC LIMIT 3 OFFSET 1;`,tables)
 assert.deepEqual(t.rows.map(row=>row[0]),['11','10','3'])
 assert.deepEqual(t.cols.map(c=>c.name),['id','ten'])
 assert.equal(tables[0].rows[0][0],'1')
 assert.deepEqual(one('SELECT 1 AS id, TRUE AS ok;').rows,[['1','true']])
})

test('JOIN and GROUP BY support aggregate results, including unmatched LEFT rows',()=>{
 const text=`CREATE TABLE p(id INT, label TEXT);
 CREATE TABLE c(id INT, n INT);
 INSERT INTO p VALUES(1,'An'),(2,'Bảo');
 INSERT INTO c VALUES(1,4),(1,6),(1,4);
 SELECT p.id, p.label, count(c.id) n, SUM(c.n) tong, MIN(c.n) min_value,
 MAX(c.n) max_value, AVG(c.n) tb, COUNT(DISTINCT c.n) k
 FROM p LEFT JOIN c ON c.id=p.id GROUP BY p.id, p.label ORDER BY p.id;`
 const t=list(text).at(-1)
 assert.deepEqual(t.rows[0],['1','An','3','14','4','6',String(14/3),'2'])
 assert.deepEqual(t.rows[1],['2','Bảo','0','','','','','0'])
 assert.equal(t.name,'Kết quả 1')
})

test('result snapshots can be named, copied and joined without source mutation',()=>{
 const tables=list(`CREATE TABLE src(id INT PRIMARY KEY, city TEXT);
 INSERT INTO src VALUES(1,'HN'),(2,'HN'),(3,'HCM');
 CREATE VIEW cities AS SELECT DISTINCT city FROM src ORDER BY city;
 CREATE TABLE clone AS SELECT * FROM src;
 INSERT INTO clone SELECT * FROM src WHERE id=1;
 SELECT s.*, c.id FROM src s INNER JOIN clone c ON c.id=s.id AND c.city=s.city;`)
 assert.equal(tables[0].rows.length,3)
 assert.deepEqual(tables[1].rows,[['HCM'],['HN']])
 assert.equal(tables[2].rows.length,4)
 assert.equal(tables[3].rows.length,4)
 assert.deepEqual(tables[3].cols.map(c=>c.name),['id','city','id_2'])
 assert.equal(tables[2].cols[0].pk,undefined)
})

test('unsupported or ambiguous SELECT expressions do not return misleading results',()=>{
 const tables=list('CREATE TABLE t (id INT); CREATE TABLE b (id INT);')
 assert.throws(()=>plan('SELECT id FROM t JOIN b ON t.id=b.id;',tables),/nhiều cột/)
 assert.throws(()=>plan('SELECT unknown FROM t;',tables),/tìm thấy cột/)
 assert.throws(()=>plan('SELECT COUNT(*),id FROM t;',tables),/GROUP BY/)
 assert.throws(()=>plan('SELECT * FROM missing;',tables),/Chưa có bảng/)
 assert.throws(()=>plan('SELECT * FROM t LIMIT -1;',tables),/nguyên/)
})
test('SQL Server export with default constraints, foreign key checks and temporal literals',()=>{
 const tables=list(`SET ANSI_NULLS ON
 GO
 CREATE TABLE [dbo].[users] ([id] int PRIMARY KEY);
 CREATE TABLE dbo.logs (id INT IDENTITY(100,10), user_id INT, time_utc DATETIME, count_n INT);
 ALTER TABLE dbo.logs ADD CONSTRAINT [DF_time] DEFAULT (getdate()) FOR [time_utc];
 ALTER TABLE dbo.logs ADD DEFAULT ((0)) FOR count_n;
 ALTER TABLE dbo.logs WITH CHECK ADD CONSTRAINT FK_log FOREIGN KEY(user_id) REFERENCES dbo.users(id);
 ALTER TABLE dbo.logs CHECK CONSTRAINT FK_log;
 CREATE NONCLUSTERED INDEX ix ON dbo.logs (user_id);
 INSERT INTO dbo.logs (user_id) VALUES(7);
 INSERT INTO dbo.logs (user_id,time_utc) VALUES(7,NOW()),(8,CURRENT_TIMESTAMP);`)
 const t=restored(tables).tables[1]
 assert.deepEqual(t.cols[1].ref,[1,0])
 assert.equal(t.cols[2].defaultTime,'TIMESTAMP')
 assert.deepEqual(t.rows.map(row=>row[0]),['100','110','120'])
 for(const row of t.rows){
  assert.match(row[2],/^\d{4}-\d{2}-\d{2} \d\d:\d\d:\d\d$/)
  assert.equal(row[3],'0')
 }
})

test('bundled SQL example makes two linked tables and a grouped result',()=>{
 const sql=require('node:fs').readFileSync(require('node:path').join(__dirname,'../docs/ban-hang.sql'),'utf8')
 const saved=restored(list(sql))
 assert.deepEqual(saved.tables.map(t=>t.name),['thanh_vien','hoa_don','tong_hop'])
 assert.deepEqual(saved.links,[[1,0,2,1,'FK']])
 assert.ok(saved.tables[1].rows[1][4].includes('\n'))
 assert.deepEqual(saved.tables[2].rows,[['Minh Anh','2','600000'],['Hoàng Nam','1','325000'],['Gia Bảo','0','']])
})


test('a parent arriving in a later script resolves a pending composite reference without touching the old layout',()=>{
 const child=restored(list('CREATE TABLE details (region INT, customer_id INT, FOREIGN KEY(region,customer_id) REFERENCES customers(area,id));')).tables[0]
 const before=structuredClone(child)
 const changes=plan('CREATE TABLE customers(area INT, id INT, PRIMARY KEY(area,id));',[child]).changes
 assert.deepEqual(child,before)
 assert.equal(changes.length,2)
 const [parent,linked]=changes.map(c=>c.table)
 assert.deepEqual(linked.fkGroups,[[0,1]])
 assert.equal(linked.pendingRefs,undefined)
 assert.deepEqual(linked.cols[1].ref,[parent.id,1])
 assert.deepEqual(checkKeys(linked,[parent,linked]),[])
 assert.equal(restored([parent,linked]).links.length,2)
 const partial=plan('CREATE TABLE customers(id INT PRIMARY KEY);',[child])
 assert.equal(partial.changes.length,1)
 assert.ok(partial.warnings.some(w=>w.includes('chưa khớp')))
 assert.deepEqual(child,before)
})

test('large IDs, quoted dots, exact decimals and comma-decimal CSV values',()=>{
 const tables=list(`CREATE TABLE t ("order.id" BIGINT, price decimal(10,2));
 INSERT INTO t VALUES(9007199254740992,0.10),(9007199254740993,0.20);
 SELECT "order.id" FROM t WHERE "order.id"=9007199254740993;
 SELECT sum(price) AS s, avg(price) AS avg_price FROM t;`)
 assert.deepEqual(tables[1].rows,[['9007199254740993']])
 assert.deepEqual(tables[2].rows,[['0.30','0.15']])
 const csv={...parseCSV('gia;ten\n12,05;a\n-1,02;b'),id:1,name:'CSV'}
 assert.deepEqual(one('SELECT SUM(gia) FROM CSV',[csv]).rows,[['11.03']])
})
