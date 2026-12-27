const {test}=require('node:test')
const assert=require('node:assert/strict')
const {plan}=require('../sql.js')
const {parseProject,checkKeys,syncKeyLinks}=require('../data.js')
const idx=require('../indexes.js')
const tables=(sql,prior)=>plan(sql,prior).changes.map(c=>c.table)
const entries=(table,all=[table])=>idx.schema(table,id=>all.find(t=>t.id===id))
const asProject=tables=>({
 format:'DataMap/1',tables:tables.map((t,n)=>({...t,x:n*500,y:0,color:n%5})),links:syncKeyLinks(tables,[])
})
const restore=list=>parseProject(JSON.stringify(asProject(list))).tables

test('imports named PK, FK, UNIQUE and CHECK with column order, actions and comments',()=>{
 const raw=`CREATE TABLE s.people (
  tenant int, code varchar(10) NOT NULL, email text CONSTRAINT uq_mail UNIQUE,
  CONSTRAINT pk_people PRIMARY KEY(code, tenant)
 );
 CREATE TABLE s.orders (
  region int, customer varchar(10), qty int CONSTRAINT positive CHECK (qty>0), total DECIMAL(10,2),
  CONSTRAINT ck_total CHECK (total > 0 AND qty > 0),
  CONSTRAINT fk_customer FOREIGN KEY(customer,region) REFERENCES s.people(code,tenant)
    MATCH SIMPLE ON DELETE RESTRICT ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED
 );
 COMMENT ON TABLE s.orders IS 'Đơn hàng';
 COMMENT ON COLUMN s.orders.customer IS 'Mã của khách';
 COMMENT ON CONSTRAINT fk_customer ON s.orders IS 'Hai cột';
 CREATE INDEX ix_orders ON s.orders USING btree (region ASC, total DESC NULLS LAST) INCLUDE (customer);
 COMMENT ON INDEX s.ix_orders IS 'Lọc theo vùng';
 INSERT INTO s.people VALUES(1,'001','secret@example.com');
 INSERT INTO s.orders VALUES(1,'001',2,400);`
 const original=tables(raw)
 const saved=restore(original)
 const [parent,child]=saved
 assert.equal(parent.cols[2].uniqueName,'uq_mail')
 assert.deepEqual(idx.primary(parent),[1,0])
 assert.equal(idx.choose(parent,[0,1]).name,'pk_people')
 assert.equal(child.sqlComment,'Đơn hàng')
 assert.equal(child.cols[1].sqlComment,'Mã của khách')
 const keys=entries(child,saved)
 assert.deepEqual(keys,entries(original[1],original))
 const fk=keys.find(k=>k.kind==='FK')
 assert.equal(fk.name,'fk_customer')
 assert.equal(fk.comment,'Hai cột')
 assert.equal(fk.description,'(customer, region) → s.people (code, tenant) MATCH SIMPLE ON DELETE RESTRICT ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED')
 const index=keys.find(k=>k.name==='ix_orders')
 assert.deepEqual(index.ids,[0,3])
 assert.equal(index.description,'USING btree (region ASC, total DESC NULLS LAST) INCLUDE (customer)')
 assert.equal(index.comment,'Lọc theo vùng')
 assert.deepEqual(keys.filter(k=>k.kind==='CHECK').map(k=>k.ids),[[2],[3,2]])
 assert.equal(checkKeys(child,saved).length,0)
 assert.doesNotMatch(parent.sqlDDL.join(''),/INSERT|secret@/)
 assert.equal(child.sqlDDL.length,6)
 assert.match(child.sqlDDL[0],/CHECK \(total > 0 AND qty > 0\)/)
})

test('column and table attributes retain literals, default expressions, collation and generated storage',()=>{
 const [t]=restore(tables(`CREATE TABLE invoice (
  id BIGINT NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) COLLATE utf8mb4_bin NULL DEFAULT '' COMMENT 'Tên hiển thị',
  amount DECIMAL(12,2) DEFAULT 0.00,
  discount DECIMAL(12,2) DEFAULT NULL,
  updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  subtotal DECIMAL(12,2) GENERATED ALWAYS AS (amount - discount) STORED,
  PRIMARY KEY(id), KEY ix_amount (amount DESC) USING BTREE
 ) ENGINE=InnoDB AUTO_INCREMENT=25 DEFAULT CHARSET=utf8mb4 COMMENT='Bán hàng';
 INSERT INTO invoice(name) VALUES('A');`))
 assert.equal(t.cols[0].sqlIdentity,'AUTO_INCREMENT')
 assert.equal(t.rows[0][0],'25')
 assert.equal(t.cols[1].explicitNull,true)
 assert.equal(t.cols[1].sqlComment,'Tên hiển thị')
 assert.deepEqual(t.cols[1].sqlExtras,['COLLATE utf8mb4_bin'])
 assert.deepEqual(t.cols.slice(1,5).map(c=>c.sqlDefault),["''",'0.00','NULL','CURRENT_TIMESTAMP'])
 assert.deepEqual(t.cols[4].sqlExtras,['ON UPDATE CURRENT_TIMESTAMP'])
 assert.equal(t.cols[5].sqlGenerated,'GENERATED ALWAYS AS (amount - discount) STORED')
 assert.match(t.sqlOptions,/ENGINE=InnoDB AUTO_INCREMENT=25 DEFAULT CHARSET=utf8mb4 COMMENT='Bán hàng'/)
 assert.equal(entries(t).find(k=>k.isIndex).description,'USING BTREE (amount DESC)')
})

test('multiple indexes on the same columns stay visible with independent sort directions',()=>{
 const [t]=restore(tables(`CREATE TABLE stock (code text, amount int,
   KEY k1(code ASC), KEY k2(code DESC), UNIQUE KEY uk(code,amount DESC));
 CREATE INDEX k3 ON stock(code,amount ASC);
 CREATE INDEX k4 ON stock(code DESC,amount ASC);
 CREATE INDEX IF NOT EXISTS k4 ON stock(amount);`))
 const indexes=entries(t).filter(k=>k.isIndex)
 assert.deepEqual(indexes.map(k=>k.name),['k1','k2','uk','k3','k4'])
 assert.equal(indexes[2].kind,'UQ')
 assert.equal(indexes[4].description,'(code DESC, amount ASC)')
 assert.equal(t.sqlDDL.length,3)
 assert.equal(idx.definitions(t).length,3)
 assert.throws(()=>plan('CREATE INDEX k2 ON stock(amount)',[t]),/đã có/)
})

test('filtered, expression, prefix, fulltext and spatial indexes do not create global constraints',()=>{
 const [t]=restore(tables(`CREATE TABLE news (email TEXT, enabled INT, content TEXT, coords TEXT,
   FULLTEXT KEY ft(content), SPATIAL INDEX geo(coords), KEY email_prefix(email(20)));
 CREATE UNIQUE INDEX active_email ON news(email) WHERE enabled = 1;
 CREATE INDEX folded_email ON news (lower(email) DESC);
 CREATE UNIQUE INDEX by_expression ON news ((lower(email) || content));
 INSERT INTO news VALUES ('x',0,'abc',''),('x',0,'abc','');`))
 const keys=entries(t)
 assert.equal(keys.length,6)
 assert.ok(keys.every(k=>k.isIndex&&k.displayOnly))
 assert.equal(keys[2].description,'(email(20))')
 assert.equal(keys[3].description,'UNIQUE INDEX (email) WHERE enabled = 1')
 assert.deepEqual(keys[4].ids,[0])
 assert.deepEqual(keys[5].ids,[0,2])
 assert.equal(idx.definitions(t).length,0)
 assert.equal(idx.unique(t,[0]),false)
 assert.deepEqual(checkKeys(t,[t]),[])
 const result=plan("SELECT * FROM news WHERE email='x'",[t])
 assert.equal(result.accesses[0].kind,'')
 assert.equal(result.changes[0].table.rows.length,2)
})

test('SQL Server index storage, computed columns, and named defaults stay attached to the right columns',()=>{
 const [t]=restore(tables(`
 CREATE TABLE [dbo].[orders] (
  [id] BIGINT IDENTITY(10,2) NOT NULL,
  [buyer] [nvarchar](100) COLLATE Latin1_General_CI_AS NOT NULL,
  [day] datetime2(7) NULL, [qty] int NOT NULL, [price] decimal(12,2),
  [total] AS ([qty]*[price]) PERSISTED,
  CONSTRAINT [PK_orders] PRIMARY KEY CLUSTERED ([id] ASC) WITH (FILLFACTOR = 85) ON [PRIMARY]
 ) ON [PRIMARY]
 GO
 ALTER TABLE dbo.orders ADD CONSTRAINT DF_qty DEFAULT ((1)) FOR qty;
 ALTER TABLE dbo.orders ADD CONSTRAINT CK_positive CHECK (([price] >= (0)));
 CREATE NONCLUSTERED INDEX ix_buyer ON [dbo].[orders] ([buyer] ASC,[day] DESC)
  INCLUDE ([qty], [price]) WITH (FILLFACTOR=90) ON [PRIMARY]
 GO
 INSERT INTO dbo.orders (buyer,price) VALUES (N'Trang',25000);`))
 assert.equal(t.cols[0].sqlIdentity,'IDENTITY(10,2)')
 assert.equal(t.cols[3].sqlDefault,'((1))')
 assert.equal(t.cols[3].sqlDefaultName,'DF_qty')
 assert.equal(t.cols[5].sqlGenerated,'AS ([qty]*[price]) PERSISTED')
 assert.equal(t.rows[0][0],'10')
 assert.equal(t.rows[0][3],'1')
 assert.match(entries(t).find(k=>k.name==='PK_orders').description,/PRIMARY KEY CLUSTERED \(id ASC\) WITH \(FILLFACTOR = 85\)/)
 const index=entries(t).find(k=>k.name==='ix_buyer')
 assert.match(index.description,/NONCLUSTERED INDEX \(buyer ASC, day DESC\) INCLUDE/)
 assert.match(index.description,/FILLFACTOR=90/)
 assert.equal(t.sqlDDL.length,4)
})

test('schema-only ALTER and COMMENT changes are isolated from prior snapshots',()=>{
 const [old]=tables(`CREATE TABLE person (
  id int GENERATED BY DEFAULT AS IDENTITY (START WITH 100 INCREMENT BY 5) CONSTRAINT pk_person PRIMARY KEY,
  mail text DEFAULT 'x', created timestamp DEFAULT CURRENT_TIMESTAMP
 ); CREATE INDEX ix_mail ON person(mail);
 INSERT INTO person(mail) VALUES ('a'),('b');`)
 const snapshot=structuredClone(old)
 const [updated]=tables(`
 ALTER TABLE ONLY person ALTER COLUMN mail SET DEFAULT 'đã cập nhật', ALTER COLUMN mail SET NOT NULL;
 COMMENT ON INDEX ix_mail IS 'Chỉ mục chính cho địa chỉ';
 ALTER TABLE person ADD CONSTRAINT uq_pair UNIQUE(id, mail);
 ALTER TABLE person ALTER COLUMN created DROP DEFAULT;
 INSERT INTO person DEFAULT VALUES;`,[old])
 assert.deepEqual(old,snapshot)
 assert.deepEqual(updated.rows.at(-1),['110','đã cập nhật',''])
 assert.equal(updated.cols[1].notNull,true)
 assert.equal(updated.cols[1].sqlDefault,"'đã cập nhật'")
 assert.equal(updated.cols[2].sqlDefault,undefined)
 assert.equal(entries(updated).find(k=>k.name==='ix_mail').comment,'Chỉ mục chính cho địa chỉ')
 assert.equal(updated.sqlDDL.length,6)
 const saved=restore([updated])[0]
 assert.deepEqual(saved.sqlDDL,updated.sqlDDL)
 assert.throws(()=>plan("COMMENT ON INDEX ix_mail IS 'new'; CREATE INDEX invalid ON person(missing)",[old]))
 assert.deepEqual(old,snapshot)
 const [dropped]=tables('COMMENT ON INDEX ix_mail IS NULL; ALTER TABLE person ALTER COLUMN mail DROP NOT NULL',[updated])
 assert.equal(entries(dropped).find(k=>k.name==='ix_mail').comment,'')
 assert.equal(dropped.cols[1].notNull,false)
})

test('pending FK actions survive separate imports and valid edits follow renamed columns',()=>{
 const [child]=restore(tables(`CREATE TABLE detail (shop int, sku text,
  CONSTRAINT fk_item FOREIGN KEY(shop,sku) REFERENCES item(shop,code) ON DELETE CASCADE);
 CREATE INDEX idx_code ON detail(sku DESC,shop);`))
 assert.match(entries(child)[0].description,/item .*Chờ bảng đích ON DELETE CASCADE/)
 const group=tables('CREATE TABLE item(shop int, code text, PRIMARY KEY(shop,code));',[child])
 const resolved=group.find(t=>t.name==='detail')
 const parent=group.find(t=>t.name==='item')
 const schema=entries(resolved,group)
 assert.match(schema.find(k=>k.kind==='FK').description,/→ item \(shop, code\) ON DELETE CASCADE/)
 resolved.cols[1].name='key_code'
 parent.name='inventory'
 assert.match(entries(resolved,group)[0].description,/key_code.*inventory/)
 assert.match(entries(resolved,group).find(k=>k.name==='idx_code').description,/key_code DESC/)
 resolved.indexes=[]
 idx.reconcileSQL(resolved)
 assert.ok(!entries(resolved,group).some(k=>k.name==='idx_code'))
 assert.match(resolved.sqlDDL.join(' '),/CREATE INDEX idx_code ON detail\(sku DESC,shop\)/)
})

test('restore rejects malformed SQL metadata and remains compatible with older backups',()=>{
 const [t]=tables('CREATE TABLE data(a int NOT NULL, b int, CONSTRAINT pk_data PRIMARY KEY (a)); CREATE INDEX ix_b ON data(b DESC)')
 const invalid=[
  x=>x.sqlKeys[0].ids=[4], x=>x.sqlKeys[0].kind='html',x=>x.sqlKeys[0].name={},
  x=>x.sqlKeys[1].parts[0].id=0,x=>x.sqlKeys[1].parts[0].suffix={},
  x=>x.sqlKeys[1].displayOnly='true',x=>x.cols[0].sqlComment=[],
  x=>x.sqlDDL=[null],x=>x.cols[1].sqlExtras='unknown'
 ]
 for(const mutate of invalid){
  const q=structuredClone(t)
  mutate(q)
  assert.throws(()=>restore([q]),/không hợp lệ/)
 }
 delete t.sqlKeys
 delete t.sqlDDL
 const [old]=restore([t])
 assert.equal(entries(old).find(k=>k.kind==='IDX').name,'ix_b')
})

test('MySQL dump with late MODIFY AUTO_INCREMENT preserves existing keys, rows and comments',()=>{
 const [t]=restore(tables(`-- SQL từ ví dụ một trang tin
START TRANSACTION;
CREATE TABLE \`tin_tuc\` (
  \`id\` int(11) unsigned NOT NULL,
  \`nhom\` varchar(32) NOT NULL,
  \`ten\` varchar(250) NOT NULL,
  \`luc_tao\` timestamp(3) NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Không thay đổi AUTO_INCREMENT=12';
INSERT INTO tin_tuc (id,nhom,ten) VALUES (11,'A','Bài số 1');
ALTER TABLE \`tin_tuc\` ADD PRIMARY KEY (\`id\`), ADD UNIQUE KEY \`uniq_ten\` (\`ten\`), ADD KEY \`idx_nhom\` (\`nhom\`,\`luc_tao\` DESC);
ALTER TABLE \`tin_tuc\` MODIFY \`id\` int(11) unsigned NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=42;
INSERT INTO tin_tuc (nhom,ten) VALUES ('A','Bài số 2');
ALTER TABLE tin_tuc AUTO_INCREMENT=103;
INSERT INTO tin_tuc (nhom,ten) VALUES ('B','Bài số 3');
COMMIT;`))
 assert.deepEqual(t.rows.map(r=>r[0]),['11','42','103'])
 assert.ok(t.rows.every(r=>/\d{2}:\d{2}:\d{2}\.\d{3}$/.test(r[3])))
 assert.equal(t.cols[0].sqlType,'int(11) unsigned')
 assert.deepEqual(idx.primary(t),[0])
 assert.deepEqual(t.cols[0].identity,[103,1])
 assert.equal(t.cols[3].timePrecision,3)
 assert.match(t.sqlOptions,/COMMENT='Không thay đổi AUTO_INCREMENT=12' AUTO_INCREMENT=103$/)
 assert.equal(t.sqlDDL.length,4)
 assert.deepEqual(entries(t).filter(k=>k.isIndex).map(k=>k.name),['uniq_ten','idx_nhom'])
 const original=structuredClone(t)
 const [u]=tables("ALTER TABLE tin_tuc MODIFY COLUMN ten VARCHAR(400) DEFAULT 'x', AUTO_INCREMENT=110; INSERT INTO tin_tuc(nhom) VALUES ('C');",[t])
 assert.deepEqual(t,original)
 assert.equal(u.cols[2].uniqueName,'uniq_ten')
 assert.equal(u.cols[2].unique,true)
 assert.deepEqual(u.rows.at(-1).slice(0,3),['110','C','x'])
 assert.throws(()=>plan('ALTER TABLE tin_tuc AUTO_INCREMENT=400; ALTER TABLE tin_tuc MODIFY id;',[t]),/kiểu dữ liệu/)
 assert.throws(()=>plan('ALTER TABLE tin_tuc AUTO_INCREMENT=0',[t]),/AUTO_INCREMENT/)
 assert.deepEqual(t,original)
})

test('temporal precision and changed sequence defaults survive import and removal',()=>{
 const [t]=restore(tables(`CREATE TABLE times(id INT DEFAULT nextval('sequence_id'), clock TIME DEFAULT CURRENT_TIME(6), stamp timestamp DEFAULT NOW(2)); INSERT INTO times DEFAULT VALUES;`))
 assert.equal(t.rows[0][0],'1')
 assert.match(t.rows[0][1],/^\d{2}:\d{2}:\d{2}\.\d{6}$/)
 assert.match(t.rows[0][2],/\.\d{2}$/)
 const [changed]=tables("ALTER TABLE times ALTER COLUMN id SET DEFAULT 5, ALTER COLUMN clock DROP DEFAULT; INSERT INTO times DEFAULT VALUES;",[t])
 assert.equal(changed.cols[0].identity,undefined)
 assert.equal(changed.cols[1].timePrecision,undefined)
 assert.deepEqual(changed.rows.at(-1).slice(0,2),['5',''])
})

test('SQL sample demonstrates all three indexes and INSERT alone has no inferred indexes',()=>{
 const sql=require('node:fs').readFileSync(require('node:path').join(__dirname,'../docs/thuoc-tinh.sql'),'utf8')
 const list=restore(tables(sql))
 assert.equal(list.length,2)
 const keys=list.flatMap(t=>entries(t,list)).filter(k=>k.isIndex)
 assert.deepEqual(keys.map(k=>k.name),['idx_mail','idx_orders_customer_date','ux_open'])
 assert.equal(keys.filter(k=>k.displayOnly).length,2)
 const raw=plan("INSERT INTO standalone(id,email) VALUES(1,'a@example.com')")
 assert.match(raw.warnings.join(' '),/INSERT không khai báo khóa hay chỉ mục/)
 assert.deepEqual(entries(raw.changes[0].table),[])
})

test('structure-only preview skips COPY data, non-schema SQL and procedure bodies, keeping subsequent indexes',()=>{
 const sql="\\restrict code\nCREATE TYPE tier AS ENUM ('a', 'b');\nCREATE TABLE shop (id INT, title TEXT, tier tier DEFAULT 'a'::tier);\nCOPY shop (id, title, tier) FROM stdin;\n1\tCREATE TABLE fake(name int); John John's ; \tb\n\\.\nCREATE INDEX ix_title ON shop(title DESC);\nALTER TABLE ONLY shop ADD CONSTRAINT pk_shop PRIMARY KEY(id);\nSELECT 1;\n\\unrestrict code"+ `
 CREATE FUNCTION demo() RETURNS text AS $$ BEGIN RETURN 'CREATE TABLE unwanted(id INT);'; END $$ LANGUAGE plpgsql;
 INSERT INTO shop values(9, 'CREATE TABLE unwanted(id INT);', 'a');
 DELETE FROM shop;
 CREATE TABLE from_query AS SELECT * FROM shop;
 CREATE VIEW v AS SELECT * FROM shop;
 COMMENT ON INDEX ix_title IS 'Sắp theo tên';`
 const options={structureOnly:true}
 const out=plan(sql,[],1,options)
 assert.equal(out.changes.length,1)
 const [t]=restore([out.changes[0].table])
 assert.equal(t.name,'shop')
 assert.equal(t.rows.length,0)
 assert.deepEqual(entries(t).map(k=>k.name),['ix_title','pk_shop'])
 assert.equal(entries(t)[0].comment,'Sắp theo tên')
 assert.doesNotMatch(t.sqlDDL.join(' '),/COPY|unwanted|fake|INSERT|RETURN/)
 assert.match(out.warnings.join(' '),/1 COPY/)
 assert.throws(()=>plan('COPY shop FROM stdin;\n1\ttest\nCREATE TABLE missing(id INT);',[],1,options),/COPY/)
 assert.throws(()=>plan('CREATE TABLE test (id INT); CREATE INDEX ix ON test(unknown)',[],1,options),/cột/)
 assert.throws(()=>plan('TRUNCATE TABLE shop'),/Chưa hỗ trợ/)
})

test('structure-only preview keeps old rows and does not hide bad DDL',()=>{
 const [old]=tables("CREATE TABLE shop(id INT PRIMARY KEY, title TEXT); INSERT INTO shop VALUES(1,'abc')")
 const out=plan("INSERT INTO shop VALUES(2,'def'); ALTER TABLE shop ADD KEY ix_title(title); SELECT * FROM shop;",[old],2,{structureOnly:true})
 assert.equal(out.changes.length,1)
 assert.equal(out.changes[0].added,0)
 assert.deepEqual(out.changes[0].table.rows,[['1','abc']])
 assert.equal(entries(out.changes[0].table)[1].name,'ix_title')
 assert.equal(old.cols[1].idx,undefined)
 assert.equal(plan('INSERT INTO shop VALUES(4,5);',[],1,{structureOnly:true}).changes.length,0)
})

test('PostgreSQL delayed identity metadata retains sequence name, step and original ALTER text',()=>{
 const sql=`CREATE TABLE public.logs (id bigint NOT NULL, info text);
 ALTER TABLE public.logs ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
   SEQUENCE NAME public.logs_id_seq START WITH 900 INCREMENT BY 4 NO MINVALUE NO MAXVALUE CACHE 1
 );
 ALTER TABLE ONLY public.logs ADD CONSTRAINT logs_pkey PRIMARY KEY (id);
 CREATE INDEX idx_logs_info ON public.logs USING btree (info DESC);
 INSERT INTO public.logs (info) VALUES ('one'), ('two');`
 const [t]=restore(tables(sql))
 assert.deepEqual(t.rows.map(r=>r[0]),['900','904'])
 assert.match(t.cols[0].sqlIdentity,/SEQUENCE NAME public.logs_id_seq/)
 assert.equal(entries(t)[1].name,'idx_logs_info')
 const [updated]=tables('ALTER TABLE public.logs ALTER COLUMN id DROP IDENTITY IF EXISTS;',[t])
 assert.equal(updated.cols[0].identity,undefined)
 assert.equal(updated.cols[0].sqlIdentity,undefined)
 assert.match(updated.sqlDDL[1],/ADD GENERATED ALWAYS AS IDENTITY/)
 assert.deepEqual(t.cols[0].identity,[900,4])
})
