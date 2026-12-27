'use strict'

// The editor builds a proposed set of changes entirely in memory. It never
// evaluates JavaScript from the input or sends SQL to a database.
function makeDataMapSQL(){
 const guess=typeof module==='undefined'?inferType:require('./data.js').inferType
 const indexes=typeof module==='undefined'?DataIndexes:require('./indexes.js')
 const lower=s=>s.toLowerCase()
 const isID=t=>t?.kind==='word'||t?.kind==='name'
 const tokenText=t=>t?.value??'cuối lệnh'
 function fail(t,message){
  const error=new Error(message)
  error.line=t?.line||1
  error.position=t?.pos||0
  throw error
 }

 // Treat quoted strings, comments and quoted identifiers as indivisible so
 // punctuation inside a value can never split a row or start a new statement.
 function* scan(text,structureOnly=false){
  let pos=0,line=1
  let first=true,copy=false,previous=null,fromStdin=false
  const advance=()=>{if(text[pos++]==='\n')line++}
  const word=/[\p{L}_$#][\p{L}\p{M}\p{N}_$#]*/uy
  const number=/(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?/y
  const dollar=/\$(?:[a-zA-Z_]\w*)?\$/y
  while(pos<text.length){
   const ch=text[pos],pair=text.slice(pos,pos+2)
   const start={pos,line}
   if(/\s/.test(ch)){advance();continue}
   if(structureOnly&&first&&ch==='\\'&&/^\\(?:restrict|unrestrict|connect|encoding)\b/i.test(text.slice(pos,pos+20))){
    while(pos<text.length&&text[pos]!=='\n')pos++
    continue
   }
   if(pair==='--'||ch==='#'&&(!pos||/\s/.test(text[pos-1]))){
    while(pos<text.length&&text[pos]!=='\n')pos++
    continue
   }
   if(pair==='/*'){
    pos+=2
    let depth=1
    while(pos<text.length&&depth){
     if(text.startsWith('/*',pos)){depth++;pos+=2}
     else if(text.startsWith('*/',pos)){depth--;pos+=2}
     else advance()
    }
    if(depth)fail(start,'Chú thích /* chưa đóng bằng */.')
    continue
   }
   let value,kind
   dollar.lastIndex=word.lastIndex=number.lastIndex=pos
   const tag=ch==='$'&&dollar.exec(text)?.[0]
   if(tag){
    pos+=tag.length
    const end=text.indexOf(tag,pos)
    if(end<0)fail(start,'Thiếu dấu đóng '+tag+'.')
    value=text.slice(pos,end);kind='string'
    while(pos<end+tag.length)advance()
   }else if(ch==="'"||ch==='"'||ch==='\x60'||ch==='['||/^[nNeEbB]'$/.test(pair)){
    const prefix=pair[1]==="'"&&/[nNeEbB]/.test(ch)
    if(prefix)pos++
    const open=text[pos++],close=open==='['?']':open
    kind=open==="'"?'string':'name';value=''
    let ended=false
    while(pos<text.length){
     const c=text[pos]
     advance()
     if(c===close){
      if(text[pos]===close){value+=close;pos++;continue}
      ended=true;break
     }
     if(c==='\\'&&kind==='string'&&pos<text.length){
      const next=text[pos]
      const escape={"'":"'","\\":"\\",'"':'"',n:'\n',r:'\r',t:'\t',b:'\b','0':'\0'}
      if(Object.hasOwn(escape,next)){value+=escape[next];pos++;continue}
     }
     value+=c
    }
    if(!ended)fail(start,'Chưa đóng dấu '+close+' trong lệnh SQL.')
   }else if((value=word.exec(text)?.[0])!==undefined){
    pos+=value.length;kind='word'
    if(value.toUpperCase()==='GO'&&/^\s*$/.test(text.slice(text.lastIndexOf('\n',start.pos-1)+1,start.pos))&&/^[ \t]*(?:--[^\n]*)?(?:\r?\n|$)/.test(text.slice(pos))){
     value=';';kind='symbol'
    }
   }else if((value=number.exec(text)?.[0])!==undefined){
    pos+=value.length;kind='number'
   }else{
    value=['<>','!=','<=','>=','::','||','=='].includes(pair)?pair:ch
    pos+=value.length;kind='symbol'
   }
   const key=kind==='word'?value.toUpperCase():kind==='symbol'?value:null
   const token={...start,end:pos,kind,value,key}
   if(structureOnly){
    if(first)copy=key==='COPY'
    if(copy&&previous==='FROM'&&key==='STDIN')fromStdin=true
    first=key===';'
    previous=key
    // A PostgreSQL text dump puts unquoted records after COPY. Treat the
    // complete payload as data, even when a value resembles a DDL statement.
    if(first&&fromStdin){
     const end=/^\\\.[ \t]*$/gm
     end.lastIndex=pos
     if(!end.exec(text))fail(start,'Thiếu dòng kết thúc \\. của phần dữ liệu COPY FROM STDIN.')
     while(pos<end.lastIndex)advance()
     fromStdin=false
    }
   }
   yield token
  }
 }

 class Cursor{
  constructor(tokens,fallback){
   this.tokens=tokens;this.i=0;this.fallback=fallback||tokens[0]
  }
  peek(n=0){return this.tokens[this.i+n]}
  get end(){return this.i>=this.tokens.length}
  get key(){return this.peek()?.key}
  error(message){fail(this.peek()||this.tokens.at(-1)||this.fallback,message)}
  read(){if(this.end)this.error('Lệnh SQL chưa đầy đủ.');return this.tokens[this.i++]}
  take(key){if(this.key!==key)return false;this.i++;return true}
  expect(key){if(!this.take(key))this.error('Cần có “'+key+'” tại vị trí “'+tokenText(this.peek())+'”.')}
  finish(){if(!this.end)this.error('Chưa hỗ trợ phần “'+tokenText(this.peek())+'” hoặc thiếu dấu ; giữa hai lệnh.')}
  id(){
   if(!isID(this.peek())||!this.peek().value.trim())this.error('Cần tên bảng hoặc tên cột tại đây.')
   return this.read().value
  }
  name(){
   let name=this.id()
   while(this.take('.'))name+='.'+this.id()
   return name
  }
  // Read up to a separator at the current parenthesis depth.
  until(keys){
   const start=this.i
   let depth=0
   while(!this.end){
    if(depth===0&&keys.includes(this.key))break
    if(this.key==='(')depth++
    if(this.key===')'&&--depth<0)this.error('Thừa dấu ngoặc đóng.')
    this.i++
   }
   if(depth)this.error('Thiếu dấu ngoặc đóng.')
   return this.tokens.slice(start,this.i)
  }
  items(){
   const start=this.peek()
   this.expect('(')
   const parts=[]
   do{
    const part=this.until([',',')'])
    if(!part.length)this.error('Thiếu tên cột hoặc giá trị giữa các dấu phân cách.')
    parts.push(part)
   }while(this.take(','))
   if(!this.take(')'))fail(start,'Thiếu dấu ngoặc đóng cho danh sách này.')
   return parts
  }
  columns(){
   return this.items().map(tokens=>{
    const p=new Cursor(tokens),name=p.id()
    if(p.key==='(')p.items() // MySQL index prefix
    p.take('ASC')||p.take('DESC')
    p.finish()
    return name
   })
  }
 }

 function typeFor(type){
  const base=type.trim().toUpperCase().split(/[\s(]/)[0].replace(/^[\["\x60]|[\]"\x60]$/g,'')
  if(/^(BOOL(EAN)?|BIT)$/.test(base)||/^TINYINT\s*\(\s*1\s*\)/i.test(type))return 'BOOL'
  if(/^(TINYINT|SMALLINT|MEDIUMINT|BIGINT|INT(EGER)?[248]?|BIGSERIAL|SMALLSERIAL|SERIAL|YEAR)$/.test(base))return 'INT'
  if(/^(NUMERIC|DEC(IMAL)?|NUMBER|MONEY|SMALLMONEY|FLOAT[48]?|DOUBLE|REAL|FIXED)$/.test(base))return 'FLOAT'
  if(/^(DATE|DATETIME2?|DATETIMEOFFSET|SMALLDATETIME|TIME|TIMETZ|TIMESTAMP(TZ)?)$/.test(base))return 'DATE'
  return 'TEXT'
 }
 const useDefault=Symbol('default')
 const temporal=new Map([['CURRENT_DATE','DATE'],['CURRENT_TIME','TIME'],['CURRENT_TIMESTAMP','TIMESTAMP'],['NOW','TIMESTAMP'],['GETDATE','TIMESTAMP'],['SYSDATETIME','TIMESTAMP']])
 function clockValue(kind,precision=0){
  const now=new Date()
  const local=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString()
  if(kind==='DATE')return local.slice(0,10)
  const fraction=precision?'.'+local.slice(20,23).padEnd(precision,'0').slice(0,precision):''
  if(kind==='TIME')return local.slice(11,19)+fraction
  return local.slice(0,19).replace('T',' ')+fraction
 }
 function defaultValue(col){
  return col.defaultTime?clockValue(col.defaultTime,col.timePrecision):col.defaultValue??''
 }
 function nextIdentity(table,index){
  let [next,step]=table.cols[index].identity
  for(const row of table.rows){
   if(!row[index])continue
   const n=Number(row[index])
   if(Number.isSafeInteger(n)&&(step>0?n>=next:n<=next))next=n+step
  }
  return {next,step}
 }
 function defaultRow(table){
  return table.cols.map((col,i)=>{
   if(!col.identity)return defaultValue(col)
   const {next}=nextIdentity(table,i)
   return Number.isSafeInteger(next)?String(next):''
  })
 }
 function sourceText(sql,tokens){
  return tokens.length?sql.slice(tokens[0].pos,tokens.at(-1).end).trim():''
 }
 function rememberDDL(table,p,sql){
  // Save only statements describing this table. Inserts and query results
  // are stored separately as rows, never copied into the schema viewer.
  table.sqlDDL??=[]
  table.sqlDDL.push(sourceText(sql,p.tokens)+';')
 }
 function assignDefault(col,expr,table,warn,sql,name=''){
  if(!expr.length)fail(null,'Thiếu giá trị sau DEFAULT.')
  if(/^nextval\b/i.test(col.sqlDefault)&&!col.sqlIdentity)delete col.identity
  delete col.defaultValue
  delete col.defaultTime
  delete col.timePrecision
  col.sqlDefault=sourceText(sql,expr)
  if(name)col.sqlDefaultName=name
  else delete col.sqlDefaultName
  if(expr[0].key==='NEXTVAL'){col.identity=[1,1];return}
  while(expr.length>=3&&expr[0].key==='('&&expr.at(-1).key===')')expr=expr.slice(1,-1)
  if(!expr.length)fail(null,'Thiếu giá trị sau DEFAULT.')
  try{
   const value=literal(expr)
   if(temporal.has(expr[0].key)){
    col.defaultTime=temporal.get(expr[0].key)
    if(expr[1]?.key==='('&&expr[2]?.kind==='number')col.timePrecision=Number(expr[2].value)
   }
   else if(value!==useDefault)col.defaultValue=value
  }catch{
   warn('Không tính giá trị DEFAULT dạng biểu thức cho '+table.name+'.'+col.name+'.')
  }
 }
 function literal(tokens){
  const c=new Cursor(tokens)
  if(c.take('(')){
   const inner=c.until([')'])
   c.expect(')');c.finish()
   if(inner.length===0||inner[0].key==='(')fail(tokens[0],'Cần một giá trị cụ thể.')
   return literal(inner)
  }
  const sign=c.take('-')?'-':c.take('+')?'+':''
  if(['DATE','TIMESTAMP','TIME'].includes(c.key)&&c.peek(1)?.kind==='string')c.read()
  const t=c.read()
  if(sign&&t.kind!=='number')fail(t,'Dấu âm hoặc dương phải đi cùng số.')
  let value
  if(t.key==='NULL')value=''
  else if(t.key==='DEFAULT')value=useDefault
  else if(temporal.has(t.key)){
   let precision=0
   if(c.take('(')){
    if(c.peek()?.kind==='number'){
     precision=Number(c.read().value)
     if(!Number.isInteger(precision)||precision<0||precision>9)c.error('Độ chính xác thời gian không hợp lệ.')
    }
    c.expect(')')
   }
   else if(!t.key.startsWith('CURRENT_'))fail(t,'Thiếu dấu () sau '+t.value+'.')
   value=clockValue(temporal.get(t.key),precision)
  }
  else if(t.key==='TRUE'||t.key==='FALSE')value=lower(t.key)
  else if(['number','string','name'].includes(t.kind))value=sign+t.value
  else fail(t,'Cần giá trị cụ thể, chưa hỗ trợ biểu thức “'+t.value+'”.')
  if(c.take('::')){
   c.name()
   if(c.key==='(')c.items()
  }
  c.finish()
  return value
 }
 function columnIndex(t,name,at){
  let i=t.cols.findIndex(col=>col.name===name)
  if(i<0)i=t.cols.findIndex(col=>lower(col.name)===lower(name))
  if(i<0)fail(at,'Không có cột “'+name+'” trong bảng “'+t.name+'”.')
  return i
 }
 function indices(t,names,at){
  const ids=names.map(name=>columnIndex(t,name,at))
  if(new Set(ids).size!==ids.length)fail(at,'Danh sách cột của “'+t.name+'” có tên bị lặp.')
  return ids
 }
 function sameColumns(a,b){return a.length===b.length&&a.every((v,i)=>v===b[i])}
 function addGroup(t,key,ids){
  const groups=t[key]??=[]
  if(!groups.some(group=>sameColumns(group,ids)))groups.push(ids)
 }


 const constraints=['PRIMARY','FOREIGN','UNIQUE','REFERENCES','NOT','NULL','DEFAULT','CHECK','CONSTRAINT','COLLATE','AUTO_INCREMENT','AUTOINCREMENT','IDENTITY','COMMENT','GENERATED','ON','KEY','ENCODE','SPARSE','ROWGUIDCOL','AS','INVISIBLE','VISIBLE']
 const statementStarts=['CREATE','INSERT','ALTER','SELECT','DROP','UPDATE','DELETE','TRUNCATE']
 const extraSince=(p,sql,start)=>sourceText(sql,p.tokens.slice(start,p.i))
 function deferrable(p){
  if(p.key==='NOT'&&p.peek(1)?.key==='DEFERRABLE')p.read()
  if(p.take('DEFERRABLE')&&p.take('INITIALLY'))p.id()
  if(p.key==='NOT'&&p.peek(1)?.key==='VALID'){p.read();p.read()}
 }
 function reference(p,source,at,sql,name=''){
  p.expect('REFERENCES')
  const parent=p.name(),target=p.key==='('?p.columns():null
  const start=p.i
  while(p.key==='ON'||p.key==='MATCH'){
   if(p.take('MATCH')){p.id();continue}
   p.expect('ON')
   if(!p.take('DELETE'))p.expect('UPDATE')
   if(p.take('SET')){
    if(!p.take('DEFAULT'))p.expect('NULL')
    if(p.key==='(')p.columns()
   }else if(p.take('NO'))p.expect('ACTION')
   else if(!p.take('CASCADE'))p.expect('RESTRICT')
  }
  deferrable(p)
  return {kind:'foreign',source,parent,target,at,name,extra:extraSince(p,sql,start)}
 }
 function checkConstraint(p,sql,name,source,at){
  const start=p.i
  const expression=p.items().flat()
  if(p.key==='NOT'&&p.peek(1)?.key==='ENFORCED')p.read()
  p.take('ENFORCED')
  deferrable(p)
  return {kind:'check',source,at,name,extra:extraSince(p,sql,start),expression,displayOnly:true}
 }
 // Keep DDL decorations separate from the lookup keys. A filtered index
 // or an expression cannot safely assert uniqueness of the entire column.
 function indexParts(p,sql){
  return p.items().map(tokens=>{
   const first=tokens[0]
   const prefix=tokens[1]?.key==='('&&tokens[2]?.kind==='number'&&tokens[3]?.key===')'
   if(!isID(first)||tokens[1]?.key==='('&&!prefix||tokens.slice(1).some(t=>['::','+','-','*','/','||','->','%'].includes(t.key))){
    return {expr:sourceText(sql,tokens),tokens}
   }
   const col=new Cursor(tokens),column=col.id()
   if(prefix)col.items()
   if(col.take('COLLATE'))col.name()
   if(isID(col.peek())&&(/_ops$/i.test(col.peek().value)||col.peek(1)?.key==='.'))col.name()
   col.take('ASC')||col.take('DESC')
   if(col.take('NULLS')&&!col.take('FIRST'))col.expect('LAST')
   col.finish()
   return {column,suffix:sourceText(sql,tokens.slice(1)),prefix}
  })
 }
 function indexDeclaration(p,sql,key){
  if(p.take('USING'))key.method=p.id()
  const parts=indexParts(p,sql)
  key.parts=parts
  key.source=parts.filter(part=>part.column).map(part=>part.column)
  if(parts.some(part=>part.expr||part.prefix)){
   if(key.kind==='primary'){
    if(parts.some(part=>part.expr))p.error('Khóa chính cần tên các cột.')
   }else key.displayOnly=true
  }
  if(p.take('USING'))key.method=p.id()
  const tail=p.i
  if(!p.end){
   if(!['INCLUDE','WHERE','NULLS','ON','WITH','TABLESPACE','COMMENT','KEY_BLOCK_SIZE','VISIBLE','INVISIBLE','ASC','DESC','DEFERRABLE','NOT','INITIALLY','PAD_INDEX','ALLOW_ROW_LOCKS','ALLOW_PAGE_LOCKS','GLOBAL','LOCAL','COMPRESS','PARALLEL','ONLINE','USING'].includes(p.key))p.finish()
   const options=p.until(statementStarts)
   if(options.some(t=>t.key==='WHERE')){
    if(key.kind==='primary')p.error('Không hỗ trợ điều kiện WHERE trên khóa chính.')
    key.displayOnly=true
   }
   if(options.some(t=>t.key==='NULLS')&&key.kind==='unique')key.displayOnly=true
   p.finish()
  }
  key.extra=extraSince(p,sql,tail)
  return key
 }
 function tableConstraint(p,sql){
  const at=p.peek()
  const constraintName=p.take('CONSTRAINT')&&!['PRIMARY','FOREIGN','UNIQUE','CHECK'].includes(p.key)?p.id():''
  if(p.take('CHECK'))return checkConstraint(p,sql,constraintName,[],at)
  if(p.take('FOREIGN')){
   p.expect('KEY')
   const indexName=p.key!=='('?p.id():''
   const source=p.columns()
   const key=reference(p,source,at,sql,constraintName||indexName)
   if(constraintName&&indexName)key.flavor='FOREIGN KEY '+indexName
   return key
  }
  const start=p.i
  let kind,displayOnly=false,asIndex=false
  if(p.take('PRIMARY')){kind='primary';p.expect('KEY')}
  else if(p.take('UNIQUE')){
   kind='unique'
   asIndex=p.take('KEY')||p.take('INDEX')
   if(p.take('NULLS')){if(p.take('NOT'))displayOnly=true;p.expect('DISTINCT')}
  }else if(p.take('FULLTEXT')||p.take('SPATIAL')){
   kind='index';displayOnly=true;asIndex=true
   p.take('KEY')||p.take('INDEX')
  }else if(p.take('KEY')||p.take('INDEX')){kind='index';asIndex=true}
  else return null
  p.take('CLUSTERED')||p.take('NONCLUSTERED')
  const flavor=extraSince(p,sql,start).toUpperCase()
  const name=p.key==='('||p.key==='USING'?'':p.id()
  return indexDeclaration(p,sql,{kind,at,name:name||constraintName,flavor,asIndex,displayOnly})
 }

 function generatedColumn(p,col,sql,warn){
  const start=p.i,option=p.read()
  if(option.key==='GENERATED'){
   if(!p.take('ALWAYS')){p.expect('BY');p.expect('DEFAULT')}
   p.expect('AS')
  }
  if(p.take('IDENTITY')){
   col.identity=[1,1]
   if(p.key==='('){
    const args=p.items().flat()
    for(const [n,tag] of ['START','INCREMENT'].entries()){
     let pos=args.findIndex(t=>t.key===tag)
     if(pos<0)continue
     pos++
     if(['WITH','BY'].includes(args[pos]?.key))pos++
     const sign=args[pos]?.key==='-'?-1:1
     if(['-','+'].includes(args[pos]?.key))pos++
     const v=sign*Number(args[pos]?.value)
     if(Number.isSafeInteger(v)&&(n===0||v!==0))col.identity[n]=v
    }
   }
   col.sqlIdentity=extraSince(p,sql,start)
  }else{
   p.items();p.take('VIRTUAL')||p.take('STORED')||p.take('PERSISTED')
   col.sqlGenerated=extraSince(p,sql,start)
   warn('Cột tính theo biểu thức được hiển thị theo SQL gốc. DataMap không tính lại giá trị.')
  }
 }

 function definition(tokens,table,sql,keys,warn){
  const p=new Cursor(tokens),at=p.peek()
  if(['CONSTRAINT','PRIMARY','FOREIGN','UNIQUE','CHECK','KEY','INDEX','FULLTEXT','SPATIAL'].includes(p.key)){
   const key=tableConstraint(p,sql)
   if(key){
    keys.push(key)
    p.finish()
   }else p.error('Chưa hỗ trợ ràng buộc này.')
   return
  }
  const name=p.id()
  if(table.cols.some(c=>lower(c.name)===lower(name)))fail(at,'Tên cột “'+name+'” bị trùng trong bảng “'+table.name+'”.')
  const parts=p.until(constraints)
  if(!parts.length&&p.key!=='AS')fail(at,'Thiếu kiểu dữ liệu cho cột “'+name+'”.')
  if(parts.length&&!isID(parts[0]))fail(parts[0],'Kiểu dữ liệu không hợp lệ cho “'+name+'”.')
  // Catch an omitted comma between two ordinary column declarations.
  const words=parts.filter(t=>t.kind==='word')
  const typeRE=/^(INT(EGER)?|SMALLINT|BIGINT|VARCHAR|NVARCHAR|TEXT|DATE|FLOAT|DECIMAL|NUMERIC|BOOLEAN|BOOL|SERIAL|BIT|DATETIME|TIMESTAMP|CHAR|REAL|UUID)$/i
  if(words.length>=3&&typeRE.test(words.at(-1).value)&&!['WITH','WITHOUT','ZONE','VARYING'].includes(words[1].key)){
   fail(words.at(-2),'Có thể thiếu dấu phẩy trước cột “'+words.at(-2).value+'”.')
  }
  const sqlType=sourceText(sql,parts)||'COMPUTED'
  const col={name,type:typeFor(sqlType),sqlType}
  const source=[name]
  let constraintName=''
  if(/^(SMALL|BIG)?SERIAL\b/i.test(sqlType))col.identity=[1,1]
  while(!p.end){
   const start=p.i,option=p.read()
   if(option.key==='CONSTRAINT'){constraintName=p.id();continue}
   const label=constraintName
   constraintName=''
   switch(option.key){
    case 'PRIMARY':
     p.expect('KEY');p.take('ASC')||p.take('DESC')
     keys.push({kind:'primary',source,at:option,name:label,parts:[{column:name,suffix:extraSince(p,sql,start+2)}]});break
    case 'UNIQUE':
     p.take('KEY');deferrable(p)
     keys.push({kind:'unique',source,at:option,name:label,extra:extraSince(p,sql,start+1)});break
    case 'REFERENCES':
     p.i--;keys.push(reference(p,source,option,sql,label));break
    case 'NOT':p.expect('NULL');col.notNull=true;if(label)col.sqlNullName=label;break
    case 'NULL':col.explicitNull=true;break
    case 'AUTO_INCREMENT':case 'AUTOINCREMENT':col.identity=[1,1];col.sqlIdentity=option.value;break
    case 'IDENTITY':{
     const args=p.key==='('?p.items().map(part=>Number(literal(part))):[1,1]
     if(args.length!==2||!args.every(Number.isSafeInteger)||args[1]===0)fail(option,'IDENTITY cần số bắt đầu và bước tăng hợp lệ.')
     col.identity=args;col.sqlIdentity=extraSince(p,sql,start);break
    }
    case 'GENERATED':case 'AS':
     p.i--;generatedColumn(p,col,sql,warn);break
    case 'DEFAULT':{
     const expr=p.until(constraints.filter(k=>k!=='NULL'&&k!=='DEFAULT'))
     if(!expr.length)fail(option,'Thiếu giá trị sau DEFAULT.')
     assignDefault(col,expr,table,warn,sql,label)
     break
    }
    case 'COLLATE':case 'ENCODE':p.name();(col.sqlExtras??=[]).push(extraSince(p,sql,start));break
    case 'COMMENT':col.sqlComment=p.read().value;break
    case 'ON':
     p.expect('UPDATE');p.read()
     if(p.take('(')){p.until([')']);p.expect(')')}
     col.sqlExtras??=[]
     col.sqlExtras.push(extraSince(p,sql,start))
     break
    case 'CHECK':keys.push(checkConstraint(p,sql,label,source,option));break
    case 'SPARSE':case 'ROWGUIDCOL':case 'VISIBLE':case 'INVISIBLE':(col.sqlExtras??=[]).push(option.value);break
    default:fail(option,'Chưa hỗ trợ thuộc tính “'+option.value+'” của cột “'+name+'”.')
   }
  }
  table.cols.push(col)
 }

 function recordDeclaration(table,key,ids,warn){
  const kind={primary:'PK',unique:'UQ',index:'IDX',foreign:'FK',check:'CHECK'}[key.kind]
  const info={kind,ids,name:key.name||''}
  for(const field of ['flavor','extra','method','asIndex','displayOnly'])if(key[field])info[field]=key[field]
  // For display-only expressions, identify columns for the corresponding
  // field badges, without treating function names or casts as key columns.
  function markColumns(tokens){
    tokens.forEach((token,n,list)=>{
     if(!isID(token)||list[n+1]?.key==='('||list[n+1]?.key==='.'||list[n-1]?.key==='::')return
     const id=table.cols.findIndex(c=>lower(c.name)===lower(token.value))
     if(id>=0&&!ids.includes(id))ids.push(id)
    })
  }
  if(key.expression)markColumns(key.expression)
  if(key.parts){
   info.parts=key.parts.map(part=>{
    if(!part.expr)return {id:columnIndex(table,part.column,key.at),suffix:part.suffix||''}
    markColumns(part.tokens)
    return {expr:part.expr}
   })
  }
  if(info.displayOnly){
   if(kind==='CHECK')warn('DataMap hiển thị CHECK để đối chiếu, không thực thi điều kiện này khi thêm dòng.')
   else warn('Chỉ mục có biểu thức, điều kiện, tiền tố hoặc kiểu đặc biệt được hiển thị theo SQL gốc. DataMap không áp dụng chúng để tra cứu hay kiểm tra trùng.')
  }
  table.sqlKeys??=[]
  table.sqlKeys.push(info)
 }
 function applyKeys(table,keys,refs,warn){
  let names
  for(const key of keys){
   if(key.name&&['index','unique'].includes(key.kind)){
    if(!names){
     names=new Set()
     for(const d of [...table.sqlKeys||[],...indexes.definitions(table)]){
      if(d.name&&['IDX','UQ'].includes(d.kind))names.add(lower(d.name))
     }
    }
    if(names.has(lower(key.name))){
     if(key.ifMissing)continue
     fail(key.at,'Tên chỉ mục “'+key.name+'” đã có trong bảng “'+table.name+'”.')
    }
    names.add(lower(key.name))
   }
   const ids=indices(table,key.source,key.at)
   recordDeclaration(table,key,ids,warn)
   if(key.displayOnly)continue
   if(key.kind==='primary'){
    const old=indexes.primary(table)
    if(old.length&&!sameColumns(old,ids))fail(key.at,'Bảng “'+table.name+'” có nhiều khai báo PRIMARY KEY. Hãy gộp các cột vào cùng một khóa.')
    for(const id of ids)table.cols[id].pk=true
    if(ids.length>1)table.primaryOrder=ids
   }else if(key.kind==='unique'){
    if(ids.length===1){
     table.cols[ids[0]].unique=true
     if(key.name)table.cols[ids[0]].uniqueName=key.name
    }
    else{
     addGroup(table,'uniqueGroups',ids)
     if(key.name)table.uniqueNames={...table.uniqueNames,[ids.join(',')]:key.name}
    }
   }else if(key.kind==='index'){
    if(ids.length===1){
     const c=table.cols[ids[0]]
     c.idx=true
     if(key.name&&!c.indexName)c.indexName=key.name
    }else{
     table.indexes??=[]
     if(!table.indexes.some(index=>sameColumns(index.ids,ids)))table.indexes.push({ids,name:key.name||''})
    }
   }else{
    // The local columns are already known. Expose their index to SELECT
    // in this batch even when the referenced table is declared later.
    for(const i of ids)table.cols[i].fk=true
    if(ids.length>1){
     if(table.fkGroups?.some(g=>g.some(i=>ids.includes(i))&&!sameColumns(g,ids)))fail(key.at,'Một cột đang thuộc nhiều nhóm khóa ngoại khác nhau.')
     addGroup(table,'fkGroups',ids)
    }
    refs.push({...key,table,ids})
   }
  }
 }

 function setReference(ref,lookup,warn){
  const {table,ids,parent,target,at}=ref
  const parentTable=lookup(parent,at,table.name)
  const targets=parentTable&&(target?indices(parentTable,target,at):indexes.primary(parentTable))
  if(target&&target.length!==ids.length)fail(at,'Số cột khóa ngoại không khớp khai báo REFERENCES.')
  if(!parentTable){
   if(ids.some(i=>table.cols[i].ref)||table.pendingRefs?.some(r=>r.ids.some(i=>ids.includes(i))))fail(at,'Một cột đang có nhiều đích FK.')
   warn('Chưa có bảng “'+parent+'”. DataMap sẽ tìm lại đích khi bạn nhập thêm SQL.')
   table.pendingRefs??=[]
   table.pendingRefs.push({ids,parent,target})
   if(ids.length>1&&table.fkGroups){
    table.fkGroups=table.fkGroups.filter(g=>!sameColumns(g,ids))
    if(!table.fkGroups.length)delete table.fkGroups
   }
   for(const i of ids)table.cols[i].fk=true
   return
  }
  if(targets.length!==ids.length)fail(at,'Số cột khóa ngoại không khớp khóa đích của “'+parent+'”.')
  if(table.pendingRefs){
   table.pendingRefs=table.pendingRefs.filter(r=>!r.ids.some(i=>ids.includes(i)))
   if(!table.pendingRefs.length)delete table.pendingRefs
  }
  ids.forEach((i,n)=>{
   const c=table.cols[i]
   c.fk=true
   const j=targets[n]
   if(table===parentTable&&i===j)fail(at,'Một cột không thể tham chiếu chính nó trong sơ đồ.')
   if(c.ref&&(c.ref[0]!==parentTable.id||c.ref[1]!==j))fail(at,'Mỗi cột chỉ có một đích FK trong DataMap. Hãy tạo thêm liên kết thủ công cho “'+c.name+'”.')
   c.ref=[parentTable.id,j]
  })
  if(ids.length>1){
   if(table.fkGroups?.some(g=>g.some(i=>ids.includes(i))&&!sameColumns(g,ids)))fail(at,'Một cột đang thuộc nhiều nhóm khóa ngoại khác nhau.')
   addGroup(table,'fkGroups',ids)
  }
 }


 function plan(raw,current=[],nextId=1,{structureOnly=false,skipUnsupported=false}={}){
  const text=raw.replace(/\r\n?/g,'\n')
  const all=[...current],changes=new Map(),refs=[],warnings=new Set(),accesses=[]
  const warn=note=>warnings.add(note)
  const skipped=new Map()
  function skip(kind){skipped.set(kind,(skipped.get(kind)||0)+1)}
  const identities=new Map()
  for(const t of current)nextId=Math.max(nextId,t.id+1)
  let statements=0,queryIndex=0
  function lookup(name,at,child=''){
   const dot=child.lastIndexOf('.')
   if(dot>=0&&!name.includes('.')){
    const local=all.find(t=>lower(t.name)===lower(child.slice(0,dot+1)+name))
    if(local)return local
   }
   const exact=all.find(t=>t.name===name)
   if(exact)return exact
   let matches=all.filter(t=>lower(t.name)===lower(name))
   if(!matches.length&&!name.includes('.'))matches=all.filter(t=>lower(t.name.split('.').at(-1))===lower(name))
   if(matches.length>1)fail(at,'Có nhiều bảng tên “'+name+'”. Hãy dùng tên đầy đủ có schema.')
   return matches[0]
  }
  function requireTable(name,at){
   const t=lookup(name,at)
   if(!t)fail(at,'Chưa có bảng “'+name+'”. Hãy tạo bảng bằng CREATE TABLE hoặc nhập CSV trước.')
   return t
  }
  function create(name,cols=[],query=false){
   const table={name,cols,rows:[],id:nextId++}
   changes.set(table.id,{table,isNew:true,query,added:0})
   all.push(table)
   return table
  }
  function edit(t){
   if(changes.has(t.id))return changes.get(t.id).table
   // Clone only the metadata that may change. Existing row arrays are read
   // only and shared until the first INSERT into that table.
   const table={...t,cols:t.cols.map(c=>({...c}))}
   for(const k of ['uniqueGroups','fkGroups','pendingRefs','indexes','sqlKeys','sqlDDL'])if(table[k])table[k]=table[k].slice()
   changes.set(t.id,{table,isNew:false,added:0})
   all[all.indexOf(t)]=table
   return table
  }
  function insertRow(t,order,values,at){
   if(values.length!==order.length)fail(at,'Bảng “'+t.name+'” nhận '+order.length+' giá trị mỗi dòng, nhưng dòng này có '+values.length+'.')
   const row=new Array(t.cols.length).fill(useDefault)
   order.forEach((i,n)=>{row[i]=values[n]})
   for(let i=0;i<row.length;i++){
    const col=t.cols[i]
    if(col.identity){
     if(!identities.has(col))identities.set(col,nextIdentity(t,i))
     const seq=identities.get(col)
     if(row[i]===useDefault||row[i]===''){
      if(!Number.isSafeInteger(seq.next))fail(at,'Giá trị tự tăng vượt phạm vi an toàn. Hãy ghi rõ mã trong INSERT.')
      row[i]=String(seq.next)
     }
     const value=Number(row[i])
     if(Number.isSafeInteger(value)&&(seq.step>0?value>=seq.next:value<=seq.next))seq.next=value+seq.step
    }
    if(row[i]===useDefault)row[i]=defaultValue(col)
   }
   const change=changes.get(t.id)
   if(!change.isNew&&!change.added)t.rows=t.rows.slice()
   t.rows.push(row);change.added++
  }
  function insert(p,at){
   p.expect('INTO')
   const name=p.name()
   const names=p.key==='('?p.columns():null
   const existing=lookup(name,at)
   let dest=existing?edit(existing):null,order
   const add=(values,token)=>{
    if(!dest){
     const labels=names||values.map((_,i)=>'cot_'+(i+1))
     if(!labels.length)fail(at,'Chưa có định nghĩa bảng “'+name+'”.')
     dest=create(name,labels.map(name=>({name,type:'TEXT'})))
     warn('Tự tạo bảng “'+name+'” từ INSERT vì chưa có trong sơ đồ. INSERT không khai báo khóa hay chỉ mục.'+(names?'':' Các cột được đặt tên lần lượt từ cot_1.'))
    }
    order??=names?indices(dest,names,at):dest.cols.map((_,i)=>i)
    insertRow(dest,order,values,token)
   }
   if(p.take('SELECT')){
    const result=query(p,requireTable,accesses)
    if(!dest)dest=create(name,names?names.map(name=>({name,type:'TEXT'})):result.cols)
    if((names||dest.cols).length!==result.cols.length)fail(at,'Số cột SELECT và INSERT không khớp.')
    for(const row of result.rows)add(row,at)
   }else if(p.take('DEFAULT')){
    p.expect('VALUES')
    if(!dest)fail(at,'DEFAULT VALUES cần một bảng có sẵn.')
    insertRow(dest,[],[],at)
   }else{
    if(!p.take('VALUE'))p.expect('VALUES')
    do{
     const token=p.peek()||at
     const values=p.items().map(literal)
     add(values,token)
    }while(p.take(','))
   }
   p.finish()
   if(!existing)dest.cols.forEach((c,i)=>{c.type=guess(dest.rows.slice(0,500).map(r=>r[i]).filter(Boolean))})
  }
  function createObject(p,at){
   p.take('TEMPORARY')||p.take('TEMP')
   p.take('UNLOGGED')
   const start=p.i
   const unique=p.take('UNIQUE')
   p.take('CLUSTERED')||p.take('NONCLUSTERED')
   const special=p.take('FULLTEXT')||p.take('SPATIAL')
   if(p.take('INDEX')){
    const flavor=extraSince(p,text,start).toUpperCase()
    p.take('CONCURRENTLY')
    const ifMissing=p.take('IF')
    if(ifMissing){p.expect('NOT');p.expect('EXISTS')}
    const name=p.key==='ON'?'':p.name()
    p.expect('ON');p.take('ONLY')
    const t=edit(requireTable(p.name(),at))
    const key=indexDeclaration(p,text,{kind:unique?'unique':'index',name,at,ifMissing,flavor,asIndex:true,displayOnly:special})
    const before=t.sqlKeys?.length||0
    applyKeys(t,[key],refs,warn)
    if(t.sqlKeys?.length>before)rememberDDL(t,p,text)
    p.finish();return
   }
   if(unique)p.error('Cần INDEX sau CREATE UNIQUE.')
   if(['SCHEMA','DATABASE','SEQUENCE','EXTENSION'].includes(p.key)){
    warn('Bỏ qua lệnh thiết lập cơ sở dữ liệu.');return
   }
   const view=p.take('VIEW')
   if(!view)p.expect('TABLE')
   const ifMissing=p.take('IF')
   if(ifMissing){p.expect('NOT');p.expect('EXISTS')}
   const name=p.name(),exists=all.find(t=>lower(t.name)===lower(name))
   if(structureOnly&&p.key==='AS'){skip('CREATE TABLE AS');return}
   if(exists){
    if(ifMissing){warn('Giữ nguyên bảng “'+name+'” đã có (IF NOT EXISTS).');return}
    fail(at,'Bảng “'+name+'” đã có. Hãy đổi tên hoặc dùng CREATE TABLE IF NOT EXISTS để giữ bảng cũ.')
   }
   if(p.take('AS')){
    const qStart=p.i
    p.expect('SELECT')
    const result=query(p,requireTable,accesses)
    const table=create(name,result.cols,true)
    table.rows=result.rows
    table.sqlQuery=sourceText(text,p.tokens.slice(qStart))
    rememberDDL(table,p,text)
    changes.get(table.id).added=table.rows.length
    return
   }
   if(view)p.error('CREATE VIEW cần AS SELECT.')
   const table=create(name),keys=[]
   for(const part of p.items())definition(part,table,text,keys,warn)
   if(!table.cols.length)fail(at,'Bảng “'+name+'” cần ít nhất một cột.')
   applyKeys(table,keys,refs,warn)
   if(!p.end){
    if(!['ENGINE','DEFAULT','CHARACTER','CHARSET','COLLATE','COMMENT','AUTO_INCREMENT','ON','WITHOUT','STRICT','WITH','TABLESPACE','PARTITION','ROW_FORMAT','TEXTIMAGE_ON','INHERITS'].includes(p.key))p.finish()
    const extras=p.until(statementStarts)
    table.sqlOptions=sourceText(text,extras)
    const auto=extras.findIndex(t=>t.key==='AUTO_INCREMENT')
    if(auto>=0){
     const seed=Number(extras[auto+(extras[auto+1]?.key==='='?2:1)]?.value)
     if(Number.isSafeInteger(seed))for(const col of table.cols)if(col.identity)col.identity[0]=seed
    }
    p.finish()
   }
   rememberDDL(table,p,text)
  }
  function alter(p,at){
   p.expect('TABLE');p.take('ONLY')
   const name=p.name()
   if(p.key==='CHECK'||p.key==='NOCHECK'||p.key==='OWNER'||p.key==='ENABLE'||p.key==='DISABLE'){
    warn('Bỏ qua lệnh quản trị ràng buộc và quyền sở hữu bảng.')
    return
   }
   const t=edit(requireTable(name,at)),keys=[]
   do{
    if(p.take('RENAME')){
     if(p.take('TO')){
      const newName=p.name()
      if(all.some(other=>other!==t&&lower(other.name)===lower(newName)))fail(at,'Bảng “'+newName+'” đã tồn tại.')
      t.name=newName
      continue
     }
     p.take('COLUMN')
     const i=columnIndex(t,p.id(),at)
     p.expect('TO')
     const newCol=p.id()
     if(t.cols.some((c,idx)=>idx!==i&&lower(c.name)===lower(newCol)))fail(at,'Cột “'+newCol+'” đã có trong bảng “'+t.name+'”.')
     t.cols[i].name=newCol
     continue
    }
    if(p.take('DROP')){
     if(p.take('COLUMN')||isID(p.peek())&&!['CONSTRAINT','PRIMARY','FOREIGN','INDEX','KEY'].includes(p.key)){
      const ifExists=p.take('IF')
      if(ifExists)p.expect('EXISTS')
      const colName=p.id()
      const idx=t.cols.findIndex(c=>lower(c.name)===lower(colName))
      if(idx<0){
       if(ifExists)continue
       fail(at,'Không có cột “'+colName+'” trong bảng “'+t.name+'”.')
      }
      if(t.cols.length<=1)fail(at,'Không thể xóa cột cuối cùng của bảng “'+t.name+'”.')
      const kept=t.cols.map((_,n)=>n).filter(n=>n!==idx)
      const mapPos=new Map(kept.map((old,n)=>[old,n]))
      const mapGrp=g=>g.every(n=>mapPos.has(n))?g.map(n=>mapPos.get(n)):null
      t.cols=kept.map(n=>t.cols[n])
      t.rows=t.rows.map(r=>kept.map(n=>r[n]??''))
      if(t.primaryOrder){const m=mapGrp(t.primaryOrder);if(m&&m.length>=2)t.primaryOrder=m;else delete t.primaryOrder}
      for(const k of Object.values(indexes.compound)){if(t[k]){t[k]=t[k].map(mapGrp).filter(Boolean);if(!t[k].length)delete t[k]}}
      if(t.indexes){t.indexes=t.indexes.map(x=>{const m=mapGrp(x.ids);return m?{...x,ids:m}:null}).filter(Boolean);if(!t.indexes.length)delete t.indexes}
      if(t.fkGroups){t.fkGroups=t.fkGroups.map(mapGrp).filter(Boolean);if(!t.fkGroups.length)delete t.fkGroups}
      if(t.sqlKeys){t.sqlKeys=t.sqlKeys.map(x=>{const m=mapGrp(x.ids);return m?{...x,ids:m}:null}).filter(Boolean);if(!t.sqlKeys.length)delete t.sqlKeys}
      continue
     }
     p.error('Chưa hỗ trợ DROP này trong ALTER TABLE.')
    }
    // phpMyAdmin often adds the primary key, indexes and AUTO_INCREMENT
    // in separate statements after loading the rows.
    if(p.take('MODIFY')){
     p.take('COLUMN')
     const part=p.until([','])
     const replacement={name:t.name,cols:[]}
     if(!part.length)p.error('Thiếu tên cột và kiểu dữ liệu sau MODIFY.')
     const i=columnIndex(t,new Cursor(part).id(),part[0]),old=t.cols[i]
     definition(part,replacement,text,keys,warn)
     const col=replacement.cols[0]
     if(!col)fail(part[0],'MODIFY cần khai báo kiểu dữ liệu của cột.')
     for(const [role] of indexes.types)if(old[role])col[role]=old[role]
     for(const prop of ['ref','indexName','uniqueName'])if(old[prop]!=null)col[prop]=old[prop]
     if(old.identity&&/^auto_increment$/i.test(col.sqlIdentity))col.identity=old.identity.slice()
     t.cols[i]=col
     continue
    }
    if(p.take('AUTO_INCREMENT')){
     p.take('=')
     const seed=integer(p)
     if(!seed)p.error('Giá trị AUTO_INCREMENT phải lớn hơn 0.')
     for(const col of t.cols)if(col.identity){
      col.identity=[seed,col.identity[1]]
      identities.delete(col)
     }
     const opts=[...scan(t.sqlOptions||'')]
     const pos=opts.findIndex(token=>token.key==='AUTO_INCREMENT')
     const prev=pos>=0&&opts[pos+(opts[pos+1]?.key==='='?2:1)]
     if(prev?.kind==='number')t.sqlOptions=t.sqlOptions.slice(0,prev.pos)+seed+t.sqlOptions.slice(prev.end)
     else t.sqlOptions=[t.sqlOptions,'AUTO_INCREMENT='+seed].filter(Boolean).join(' ')
     continue
    }
    if(p.take('ALTER')){
     p.take('COLUMN')
     const col=t.cols[columnIndex(t,p.id(),at)]
     if(p.take('ADD')){
      if(p.key!=='GENERATED')p.error('Cần GENERATED cho thuộc tính tự tăng.')
      generatedColumn(p,col,text,warn)
      identities.delete(col)
      continue
     }
     const drop=p.take('DROP')
     if(drop&&p.take('IDENTITY')){
      if(p.take('IF'))p.expect('EXISTS')
      delete col.sqlIdentity
      delete col.identity
      identities.delete(col)
      continue
     }
     if(!drop)p.expect('SET')
     if(p.take('DEFAULT')){
      if(drop){
       if(/^nextval\b/i.test(col.sqlDefault)&&!col.sqlIdentity)delete col.identity
       for(const key of ['sqlDefault','sqlDefaultName','defaultValue','defaultTime','timePrecision'])delete col[key]
      }else assignDefault(col,p.until([',']),t,warn,text)
     }else{
      p.expect('NOT');p.expect('NULL')
      col.notNull=!drop;col.explicitNull=drop
      delete col.sqlNullName
     }
     continue
    }
    p.take('WITH')&&(p.take('NOCHECK')||p.expect('CHECK'))
    p.expect('ADD');p.take('COLUMN')
    const part=p.until([','])
    if(!part.length)p.error('Thiếu tên cột hoặc khóa sau ADD.')
    // SQL Server can attach a default after creating the table.
    const def=new Cursor(part)
    const defaultName=def.take('CONSTRAINT')?def.id():''
    if(def.take('DEFAULT')){
     const expr=def.until(['FOR'])
     def.expect('FOR')
     const col=t.cols[columnIndex(t,def.id(),part[0])]
     def.finish()
     if(!expr.length)fail(part[0],'Thiếu giá trị sau DEFAULT.')
     assignDefault(col,expr,t,warn,text,defaultName)
     continue
    }
    const before=t.cols.length
    definition(part,t,text,keys,warn)
    if(t.cols.length>before&&t.rows.length){
     const c=t.cols[before]
     t.rows=t.rows.map((r,n)=>{
      const row=r.slice()
      while(row.length<before)row.push('')
      row.push(c.identity?String(c.identity[0]+n*c.identity[1]):defaultValue(c))
      return row
     })
    }
   }while(p.take(','))
   p.finish()
   applyKeys(t,keys,refs,warn)
   rememberDDL(t,p,text)
  }
  function comment(p,at){
   p.expect('ON')
   const type=p.read().key
   if(!['TABLE','COLUMN','INDEX','CONSTRAINT','VIEW'].includes(type)){
    warn('Chỉ lưu chú thích của bảng, cột, view, chỉ mục và ràng buộc.');return
   }
   const path=[p.id()]
   while(p.take('.'))path.push(p.id())
   let table,field
   if(type==='INDEX'){
    field=path.pop()
    const matches=all.filter(t=>(!path.length||lower(t.name).startsWith(lower(path.join('.'))+'.'))&&t.sqlKeys?.some(k=>lower(k.name)===lower(field)))
    if(matches.length===1)table=matches[0]
   }else if(type==='CONSTRAINT'){
    field=path.at(-1);p.expect('ON');table=lookup(p.name(),at)
   }else{
    if(type==='COLUMN')field=path.pop()
    table=lookup(path.join('.'),at)
   }
   p.expect('IS')
   const note=p.read()
   if(note.kind!=='string'&&note.key!=='NULL')fail(note,'Chú thích phải là chuỗi hoặc NULL.')
   p.finish()
   if(!table){warn('Không tìm được đối tượng để gắn chú thích “'+(field||path.join('.'))+'”.');return}
   const t=edit(table)
   let target=t
   if(type==='COLUMN')target=t.cols[columnIndex(t,field,at)]
   if(type==='INDEX'||type==='CONSTRAINT'){
    const n=t.sqlKeys?.findIndex(k=>lower(k.name)===lower(field))??-1
    if(n<0){warn('Không tìm thấy khóa “'+field+'” để gắn chú thích.');return}
    target=t.sqlKeys[n]={...t.sqlKeys[n]}
   }
   if(note.key==='NULL')delete target.sqlComment
   else target.sqlComment=note.value
   rememberDDL(t,p,text)
  }
  function updateStmt(p,at){
   const name=p.name(),orig=requireTable(name,at)
   const t=edit(orig)
   const alias=p.take('AS')||isID(p.peek())&&p.key!=='SET'?p.id():name
   const owners=[lower(alias),lower(name),lower(name.split('.').at(-1))]
   const cols=t.cols.map(({type,name,sqlType},i)=>({name,type,sqlType,index:i,owners}))
   p.expect('SET')
   const assignments=[]
   do{
    const colIdx=columnIndex(t,p.id(),p.peek())
    p.expect('=')
    const expr=p.until([',','WHERE'])
    if(!expr.length)p.error('Thiếu giá trị sau dấu =.')
    const val=literal(expr)
    assignments.push([colIdx,val===useDefault?defaultValue(t.cols[colIdx]):val])
   }while(p.take(','))
   const filter=p.take('WHERE')?predicate(p,cols):null
   p.finish()
   let modified=0
   t.rows=t.rows.map(row=>{
    if(filter&&!filter(row))return row
    modified++
    const copy=row.slice()
    for(const [idx,val] of assignments)copy[idx]=val
    return copy
   })
   const ch=changes.get(t.id)
   ch.updated=(ch.updated||0)+modified
  }
  function deleteStmt(p,at){
   p.expect('FROM')
   const name=p.name(),orig=requireTable(name,at)
   const t=edit(orig)
   const alias=p.take('AS')||isID(p.peek())&&p.key!=='WHERE'?p.id():name
   const owners=[lower(alias),lower(name),lower(name.split('.').at(-1))]
   const cols=t.cols.map(({type,name,sqlType},i)=>({name,type,sqlType,index:i,owners}))
   const filter=p.take('WHERE')?predicate(p,cols):null
   p.finish()
   const before=t.rows.length
   t.rows=filter?t.rows.filter(r=>!filter(r)):[]
   const ch=changes.get(t.id)
   ch.deleted=(ch.deleted||0)+(before-t.rows.length)
  }
  function process(tokens){
   if(!tokens.length)return
   statements++
   const p=new Cursor(tokens),at=p.read()
   if(structureOnly){
    if(at.key==='CREATE'){
     const head=tokens.slice(1,5).map(t=>t.key)
     if(!['TABLE','INDEX'].includes(head[0])&&
        !(['TEMPORARY','TEMP','UNLOGGED'].includes(head[0])&&head[1]==='TABLE')&&
        !(['UNIQUE','CLUSTERED','NONCLUSTERED','FULLTEXT','SPATIAL'].includes(head[0])&&head.includes('INDEX'))){
      skip('CREATE '+(head[0]||'…'));return
     }
    }else if(at.key==='ALTER'&&p.key!=='TABLE'){skip('ALTER '+(p.key||'…'));return}
    else if(!['ALTER','COMMENT'].includes(at.key)){skip(at.key||'khác');return}
   }
   try{
    switch(at.key){
     case 'CREATE':return createObject(p,at)
     case 'ALTER':return alter(p,at)
     case 'INSERT':return insert(p,at)
     case 'UPDATE':return updateStmt(p,at)
     case 'DELETE':return deleteStmt(p,at)
     case 'SELECT':{
      const result=query(p,requireTable,accesses)
      let name
      do{name='Kết quả '+(++queryIndex)}while(all.some(t=>lower(t.name)===lower(name)))
      const t=create(name,result.cols,true)
      t.rows=result.rows
      t.sqlQuery=sourceText(text,tokens)
      changes.get(t.id).added=t.rows.length
      return
     }
     case 'COMMENT':return comment(p,at)
     case 'BEGIN':case 'COMMIT':case 'START':case 'SET':case 'USE':case 'PRAGMA':case 'LOCK':case 'UNLOCK':
      warn('Bỏ qua lệnh thiết lập và điều khiển phiên SQL.');return
     case 'DROP':
      if(p.take('TABLE')&&p.take('IF')&&p.take('EXISTS')){
       warn('Bỏ qua DROP TABLE IF EXISTS. Các bảng đang có vẫn được giữ.');return
      }
      break
    }
    if(skipUnsupported){skip(at.key||'khác');return}
    fail(at,'Chưa hỗ trợ lệnh “'+at.value+'”. Bạn có thể dùng CREATE TABLE, ALTER TABLE, INSERT INTO, UPDATE, DELETE hoặc SELECT.')
   }catch(err){
    if(skipUnsupported&&!['CREATE','ALTER','INSERT','SELECT','UPDATE','DELETE','COMMENT'].includes(at.key)){
     skip(at.key||'khác');return
    }
    if(skipUnsupported&&at.key==='CREATE'&&['TRIGGER','FUNCTION','PROCEDURE','TYPE','DOMAIN','RULE','POLICY','SEQUENCE','EXTENSION','DATABASE','SCHEMA'].includes(tokens[1]?.key)){
     skip('CREATE '+tokens[1].key);return
    }
    throw err
   }
  }
  let statement=[]
  for(const token of scan(text,structureOnly)){
   if(token.key===';'){process(statement);statement=[]}
   // Avoid retaining a long VALUES list when the user only needs indexes.
   else if(!structureOnly||!statement.length||['CREATE','ALTER','COMMENT'].includes(statement[0].key))statement.push(token)
  }
  process(statement)
  if(skipped.size){
   const summary=[...skipped].map(([kind,n])=>n+' '+kind).join(', ')
   warn((structureOnly?'Chỉ nhập cấu trúc. ':'Bỏ qua lệnh chưa hỗ trợ. ')+'Đã bỏ qua các lệnh sau — '+summary+'.')
  }
  for(const ref of refs)setReference(ref,lookup,warn)
  // A schema can arrive in separate files. Resolve pending FKs in the
  // preview only when this batch supplies a compatible target.
  for(const t of current){
   for(const ref of t.pendingRefs||[]){
    const child=changes.get(t.id)?.table||t
    if(!child.pendingRefs?.includes(ref))continue
    let parent
    try{parent=lookup(ref.parent,null,child.name)}
    catch{warn('Có nhiều bảng đích tên “'+ref.parent+'”. Hãy chọn đích trong phần Khóa.');continue}
    if(!parent||parent.id===t.id||!changes.has(parent.id))continue
    const target=ref.target||indexes.primary(parent).map(i=>parent.cols[i].name)
    if(target.length!==ref.ids.length||!target.every(name=>parent.cols.some(c=>lower(c.name)===lower(name)))){
     warn('Chưa thể nối '+child.name+' với '+parent.name+' do cột đích chưa khớp.')
     continue
    }
    setReference({...ref,table:edit(child)},lookup,warn)
   }
  }
  return {changes:[...changes.values()],nextId,statements,warnings:[...warnings],accesses}
 }


 // SELECT materializes a snapshot for the canvas. DataMap stores all cells
 // as strings, so empty cells also stand in for SQL NULL in a query.
 const clauses=['FROM','WHERE','GROUP','HAVING','ORDER','LIMIT','OFFSET','JOIN','INNER','LEFT','RIGHT','FULL','CROSS','ON','UNION','FETCH']
 const aggregateNames=['COUNT','SUM','AVG','MIN','MAX']
 const numeric=c=>['INT','FLOAT'].includes(c.type)
 // Preserve integer IDs beyond Number.MAX_SAFE_INTEGER and sum decimal
 // amounts as scaled integers instead of accumulating floating point error.
 const power=n=>10n**BigInt(n)
 function decimal(value){
  const m=/^([+-]?)(\d*)(?:[.,](\d*))?(?:e([+-]?\d+))?$/i.exec(value.trim())
  if(!m||!m[2]&&!m[3])return null
  const scale=(m[3]||'').length-Number(m[4]||0)
  if(Math.abs(scale)>1000)return null
  const n=BigInt(m[1]+m[2]+(m[3]||''))
  return scale<0?{n:n*power(-scale),scale:0}:{n,scale}
 }
 function compareValues(a,b,col){
  if(a===b)return 0
  if(!a||!b)return !a?-1:1
  if(numeric(col)){
   const difference=Number(a)-Number(b)
   if(difference)return Math.sign(difference)
   const x=decimal(a),y=decimal(b)
   if(x&&y){
    const diff=x.n*power(y.scale)-y.n*power(x.scale)
    return diff===0n?0:diff>0n?1:-1
   }
  }
  return a<b?-1:1
 }
 function asDecimal(n,scale){
  const s=(n<0n?-n:n).toString().padStart(scale+1,'0')
  return (n<0n?'-':'')+(scale?s.slice(0,-scale)+'.'+s.slice(-scale):s)
 }
 function integer(p){
  const t=p.read(),n=Number(t.value)
  if(t.kind!=='number'||!Number.isSafeInteger(n)||n<0)fail(t,'Cần một số nguyên không âm.')
  return n
 }
 function resolveColumn(cols,p){
  const at=p.peek(),parts=[p.id()]
  while(p.take('.'))parts.push(p.id())
  const name=parts.join('.'),column=lower(parts.pop()),owner=lower(parts.join('.'))
  const found=cols.filter(c=>lower(c.name)===column&&(!owner||c.owners.includes(owner)))
  if(!found.length)fail(at,'Không tìm thấy cột “'+name+'” trong truy vấn.')
  if(found.length>1)fail(at,'Có nhiều cột “'+name+'”. Hãy ghi cả tên bảng hoặc bí danh.')
  return found[0]
 }
 function source(p,lookup,offset){
  const at=p.peek(),name=p.name(),table=lookup(name,at)
  const alias=p.take('AS')||isID(p.peek())&&!clauses.includes(p.key)?p.id():name
  const owners=[lower(alias),lower(name),lower(name.split('.').at(-1))]
  const cols=table.cols.map(({type,name,sqlType},i)=>({name,type,sqlType,index:offset+i,owners}))
  return {table,cols}
 }
 function join(p,lookup,columns){
  const at=p.peek()
  let kind='INNER'
  if(p.take('LEFT')){p.take('OUTER');kind='LEFT'}
  else if(p.take('RIGHT')){p.take('OUTER');kind='RIGHT'}
  else if(p.take('FULL')){p.take('OUTER');kind='FULL'}
  else if(p.take('CROSS'))kind='CROSS'
  else p.take('INNER')
  p.expect('JOIN')
  const right=source(p,lookup,columns.length),offset=columns.length
  columns.push(...right.cols)
  const table=right.table
  if(kind==='CROSS'){
   return (rows,accesses)=>{
    const result=[]
    const step=accessStep(table,'JOIN',null,[],null)
    step.probes=rows.length
    for(const row of rows){
     const base=row.length<offset?Array.from({length:offset},(_,i)=>row[i]??''):row
     if(result.length+table.rows.length>100000)fail(at,'JOIN tạo hơn 100.000 dòng. Hãy chọn các cột liên kết cụ thể hơn.')
     for(const r of table.rows)result.push(base.concat(r))
    }
    step.candidates=result.length
    accesses.push(step)
    return result
   }
  }
  p.expect('ON')
  const pairs=[]
  do{
   let a=resolveColumn(columns,p)
   p.expect('=')
   let b=resolveColumn(columns,p)
   if(a.index>=offset)[a,b]=[b,a]
   if(a.index>=offset||b.index<offset)fail(at,'ON cần so sánh cột của hai bảng khác nhau.')
   pairs.push([a.index,b.index-offset,a,b])
  }while(p.take('AND'))
  const target=pairs.map(([,to])=>to)
  const def=indexes.choose(table,target,true)
  const ids=def?.used||target
  const orderedPairs=def?ids.map(id=>pairs.find(([,to])=>to===id)):pairs
  const from=orderedPairs.map(([i])=>i)
  const needsNumeric=orderedPairs.some(([,,a,b])=>numeric(a)&&numeric(b))
  const leftJoin=kind==='LEFT'||kind==='FULL',rightJoin=kind==='RIGHT'||kind==='FULL'
  return (rows,accesses)=>{
   const map=indexes.lookup(table,ids,needsNumeric?'numeric':'raw',needsNumeric?numericKey:null,!!def)
   const result=[],blankRight=new Array(right.cols.length).fill(''),blankLeft=new Array(offset).fill('')
   const matchedRight=rightJoin?new Set():null
   const step=accessStep(table,'JOIN',def,ids,map)
   step.probes=rows.length
   accesses.push(step)
   for(const row of rows){
    const positions=map.positions(from.map(i=>row[i]))
    step.candidates+=positions.length
    if(!positions.length&&!leftJoin)continue
    if(result.length+Math.max(1,positions.length)>100000)fail(at,'JOIN tạo hơn 100.000 dòng. Hãy chọn các cột liên kết cụ thể hơn.')
    const base=row.length<offset?Array.from({length:offset},(_,i)=>row[i]??''):row
    if(!positions.length)result.push(base.concat(blankRight))
    else for(const i of positions){matchedRight?.add(i);result.push(base.concat(table.rows[i]))}
   }
   if(rightJoin){
    for(let i=0;i<table.rows.length;i++){
     if(matchedRight.has(i))continue
     if(result.length+1>100000)fail(at,'JOIN tạo hơn 100.000 dòng. Hãy chọn các cột liên kết cụ thể hơn.')
     result.push(blankLeft.concat(table.rows[i]))
    }
   }
   return result
  }
 }

 function accessStep(t,operation,def,ids,map){
  return {table:t.name,operation,columns:ids.map(i=>t.cols[i].name),kind:def?.kind||'',name:def?.name||'',
   reused:!!map?.reused,total:t.rows.length,candidates:0,probes:0}
 }
 function numericKey(value,type){
  if(type!=='INT'&&type!=='FLOAT')return value
  const num=decimal(value)
  if(!num)return 's'+value
  if(!num.n)return 'n0'
  let {n,scale}=num
  while(scale&&n%10n===0n){n/=10n;scale--}
  return 'n'+n+':'+scale
 }
 // Prune rows of the first table before doing any joins. The complete
 // predicate is still applied afterwards. An unindexed OR arm needs a scan.
 function candidates(t,test,accesses){
  const branches=test.branches.map(hints=>{
   const keys=new Map()
   for(const hint of hints)if(hint.id<t.cols.length&&hint.values.length)keys.set(hint.id,hint)
   const def=indexes.choose(t,[...keys.keys()],false,keys)
   return {def,keys}
  })
  if(branches.some(b=>!b.def)){
   const ids=branches.length===1?[...branches[0].keys.keys()]:[]
   const scan=accessStep(t,'WHERE',null,ids)
   scan.candidates=scan.total
   accesses.push(scan)
   return t.rows
  }
  const hits=new Set()
  for(let {def,keys} of branches){
   // Avoid a cross product of several large IN lists. A leading subset
   // still gives a safe candidate set for the final predicate.
   let combinations=[[]],ids=[]
   for(const i of def.used){
    const {values}=keys.get(i)
    if(ids.length&&combinations.length*values.length>2048)break
    ids.push(i)
    combinations=combinations.flatMap(parts=>values.map(v=>parts.concat(v)))
   }
   const needsNumeric=ids.some(i=>numeric(t.cols[i]))
   const map=indexes.lookup(t,ids,needsNumeric?'numeric':'raw',needsNumeric?numericKey:null)
   const step=accessStep(t,'WHERE',def,ids,map)
   step.probes=combinations.length
   // Distinct IN literals such as 1 and 1.00 can address the same bucket.
   // Count its rows once in the preview, even for duplicate data.
   const seen=combinations.length>1?new Set():null
   for(const tuple of combinations){
    const positions=map.positions(tuple)
    if(!positions.length||seen?.has(positions[0]))continue
    seen?.add(positions[0])
    for(const i of positions)hits.add(i)
    step.candidates+=positions.length
   }
   accesses.push(step)
  }
  return [...hits].sort((a,b)=>a-b).map(i=>t.rows[i])
 }

 function like(value,pattern){
  let i=0,j=0,star=-1,mark=0
  while(i<value.length){
   if(pattern[j]==='%'){star=j++;mark=i}
   else if(pattern[j]==='_'||value[i]===pattern[j]){i++;j++}
   else if(star>=0){j=star+1;i=++mark}
   else return false
  }
  while(pattern[j]==='%')j++
  return j===pattern.length
 }
 function predicate(p,cols,depth=0,resolver=null){
  if(depth>32)p.error('Điều kiện WHERE lồng quá sâu.')
  function readValue(col){
   if(isID(p.peek())&&!['TRUE','FALSE','NULL'].includes(p.key)){
    const other=resolver?resolver(p):{col:resolveColumn(cols,p)}
    return other.eval||(row=>row[other.col.index])
   }
   const tokens=[]
   if(p.key==='-'||p.key==='+')tokens.push(p.read())
   tokens.push(p.read())
   const value=literal(tokens)
   if(value===useDefault)p.error('Cần giá trị so sánh cụ thể.')
   const fn=()=>value
   fn.literal=value
   return fn
  }
  function atom(){
   if(p.take('NOT')){
    const inner=atom()
    return row=>!inner(row)
   }
   if(p.take('(')){
    const condition=predicate(p,cols,depth+1,resolver)
    p.expect(')')
    return condition
   }
   const resolved=resolver?resolver(p):{col:resolveColumn(cols,p)}
   const c=resolved.col
   const readLeft=resolved.eval||(row=>row[c.index])
   if(p.take('IS')){
    const not=p.take('NOT')
    p.expect('NULL')
    return row=>Boolean(readLeft(row))===not
   }
   const negate=p.take('NOT')
   if(p.take('IN')){
    const rawValues=p.items().map(literal)
    const num=numeric(c)
    const values=new Set(num?rawValues.map(v=>v?numericKey(v,c.type):''):rawValues)
    const test=row=>{
     const v=readLeft(row)
     if(!v)return false
     const k=num?numericKey(v,c.type):v
     return values.has(k)!==negate
    }
    if(!negate&&!resolved.eval)test.hints=[{id:c.index,values:rawValues.filter(v=>typeof v==='string')}]
    return test
   }
   if(p.take('BETWEEN')){
    const low=readValue(c)
    p.expect('AND')
    const high=readValue(c)
    return row=>{
     const v=readLeft(row),a=low(row),b=high(row)
     if(!v||!a||!b)return false
     const ok=compareValues(v,a,c)>=0&&compareValues(v,b,c)<=0
     return negate?!ok:ok
    }
   }
   const ilike=p.take('ILIKE')
   if(ilike||p.take('LIKE')){
    const pattern=literal([p.read()])
    if(typeof pattern!=='string')p.error((ilike?'ILIKE':'LIKE')+' cần một chuỗi.')
    const pat=ilike?pattern.toLowerCase():pattern
    return row=>{
     const v=readLeft(row)
     return !!v&&like(ilike?v.toLowerCase():v,pat)!==negate
    }
   }
   if(negate)p.error('Sau NOT cần có LIKE, ILIKE, BETWEEN hoặc IN.')
   const op=p.read()
   if(!['=','==','<>','!=','<','<=','>','>='].includes(op.key))fail(op,'Phép so sánh chưa được hỗ trợ.')
   const right=readValue(c)
   const hint=!resolved.eval&&right.literal!==undefined&&(op.key==='='||op.key==='==')?{id:c.index,values:[right.literal]}:null
   const test=row=>{
    const a=readLeft(row),b=right(row)
    if(!a||!b)return false
    const order=compareValues(a,b,c)
    switch(op.key){
     case '=':case '==':return order===0
     case '!=':case '<>':return order!==0
     case '<':return order<0
     case '<=':return order<=0
     case '>':return order>0
     case '>=':return order>=0
    }
   }
   if(hint)test.hints=[hint]
   return test
  }
  const groups=[]
  do{
   const and=[atom()]
   while(p.take('AND'))and.push(atom())
   groups.push(and)
  }while(p.take('OR'))
  const filter=row=>groups.some(and=>and.every(test=>test(row)))
  filter.branches=groups.map(and=>and.flatMap(test=>test.hints||[]))
  if(groups.length===1)filter.hints=filter.branches[0]
  return filter
 }

 function readOperand(p,cols){
  const at=p.peek()
  if(at.kind==='number'||at.kind==='string'||['TRUE','FALSE','NULL','-','+'].includes(at.key)){
   const list=[p.read()]
   if(['-','+'].includes(at.key))list.push(p.read())
   const value=literal(list)
   return {name:value||'NULL',type:guess([value]),eval:()=>value,deps:[]}
  }
  const col=resolveColumn(cols,p)
  return {name:col.name,type:col.type,sqlType:col.sqlType,index:col.index,eval:row=>row?.[col.index]??'',deps:[col.index]}
 }
 function projection(tokens,cols){
  const p=new Cursor(tokens),at=p.peek()
  if(!at)p.error('Cần ít nhất một cột sau SELECT.')
  if(p.take('*')){p.finish();return cols.map(c=>({...c,at}))}
  if(tokens.at(-1).key==='*'&&tokens.at(-2)?.key==='.'){
   const owner=new Cursor(tokens.slice(0,-2))
   const name=lower(owner.name());owner.finish()
   const chosen=cols.filter(c=>c.owners.includes(name))
   if(!chosen.length)fail(at,'Không tìm thấy bảng “'+name+'” trong phần FROM.')
   return chosen.map(c=>({...c,at}))
  }
  let item
  if(aggregateNames.includes(p.key)&&p.peek(1)?.key==='('){
   const fn=p.read().key
   p.expect('(')
   const distinct=p.take('DISTINCT')
   const col=fn==='COUNT'&&p.take('*')?null:resolveColumn(cols,p)
   p.expect(')')
   const name=fn+'('+(distinct?'DISTINCT ':'')+(col?.name||'*')+')'
   const type=fn==='COUNT'?'INT':['AVG','SUM'].includes(fn)?'FLOAT':col.type
   item={at,fn,name,type,distinct,index:col?.index}
  }else if(p.key==='COALESCE'&&p.peek(1)?.key==='('){
   p.read()
   const args=p.items().map(part=>{const sub=new Cursor(part);const op=readOperand(sub,cols);sub.finish();return op})
   const deps=[...new Set(args.flatMap(a=>a.deps))]
   item={at,name:'COALESCE',type:args[0]?.type||'TEXT',deps,compute:row=>{for(const a of args){const v=a.eval(row);if(v)return v}return ''}}
  }else{
   const left=readOperand(p,cols)
   if(['+','-','*','/'].includes(p.key)){
    const op=p.read().key
    const right=readOperand(p,cols)
    const deps=[...new Set([...left.deps,...right.deps])]
    item={at,name:left.name+'_'+op+'_'+right.name,type:'FLOAT',deps,compute:row=>{
     const a=left.eval(row),b=right.eval(row)
     if(!a||!b)return ''
     const x=Number(a.replace(',','.')),y=Number(b.replace(',','.'))
     if(!Number.isFinite(x)||!Number.isFinite(y))return ''
     if(op==='/'&&y===0)return ''
     const res=op==='+'?x+y:op==='-'?x-y:op==='*'?x*y:x/y
     return Number.isInteger(res)?String(res):String(Math.round(res*1e10)/1e10)
    }}
   }else if(left.index!==undefined){
    item={at,name:left.name,type:left.type,sqlType:left.sqlType,index:left.index}
   }else{
    item={at,name:left.name,type:left.type,value:left.eval()}
   }
  }
  if(p.take('AS')||!p.end)item.name=p.id()
  p.finish()
  return [item]
 }
 function aggregate(item,rows){
  let values=item.index===undefined?rows:rows.map(r=>r[item.index]).filter(Boolean)
  if(item.distinct)values=[...new Set(values)]
  if(item.fn==='COUNT')return String(values.length)
  if(!values.length)return ''
  if(item.fn==='MAX'||item.fn==='MIN'){
   const direction=item.fn==='MAX'?1:-1
   return values.reduce((a,b)=>compareValues(a,b,item)*direction>=0?a:b)
  }
  let sum=0n,scale=0
  for(const v of values){
   const value=decimal(v)
   if(!value)fail(item.at,item.fn+' cần cột có giá trị số hợp lệ.')
   if(value.scale>scale){sum*=power(value.scale-scale);scale=value.scale}
   sum+=value.n*power(scale-value.scale)
  }
  if(item.fn==='AVG'){
   const count=BigInt(values.length)
   for(let n=0;n<15&&sum%count!==0n;n++){sum*=10n;scale++}
   sum=(sum+(sum<0n?-1n:1n)*(count/2n))/count
  }
  return asDecimal(sum,scale)
 }


 function query(p,lookup,accesses,allowUnion=true){
  const distinct=p.take('DISTINCT')
  let limit=p.take('TOP')?integer(p):Infinity,offset=0
  const parts=[]
  do{
   const part=p.until([',',...clauses])
   if(!part.length)p.error('Thiếu cột trong SELECT.')
   parts.push(part)
  }while(p.take(','))
  let base=[],rows=[[]],table
  const joins=[]
  if(p.take('FROM')){
   const first=source(p,lookup,0)
   base=first.cols
   table=first.table
   rows=first.table.rows
   while(['JOIN','LEFT','RIGHT','FULL','INNER','CROSS'].includes(p.key))joins.push(join(p,lookup,base))
  }
  const items=parts.flatMap(part=>projection(part,base))
  if(!items.length)p.error('SELECT * cần tên bảng sau FROM.')
  const filter=p.take('WHERE')?predicate(p,base):null
  if(filter&&table)rows=candidates(table,filter,accesses)
  for(const run of joins)rows=run(rows,accesses)
  if(filter)rows=rows.filter(filter)
  const group=[]
  if(p.take('GROUP')){
   p.expect('BY')
   do{group.push(resolveColumn(base,p).index)}while(p.take(','))
  }
  const grouped=group.length||items.some(item=>item.fn)
  if(grouped)for(const item of items){
   if(!item.fn&&item.index!==undefined&&!group.includes(item.index))fail(item.at,'Cần thêm “'+item.name+'” vào GROUP BY.')
   if(!item.fn&&item.deps?.some(d=>!group.includes(d)))fail(item.at,'Cần thêm cột biểu thức “'+item.name+'” vào GROUP BY.')
  }
  const having=p.take('HAVING')?predicate(p,base,0,cursor=>{
   if(aggregateNames.includes(cursor.key)&&cursor.peek(1)?.key==='('){
    const at=cursor.peek(),fn=cursor.read().key
    cursor.expect('(')
    const d=cursor.take('DISTINCT')
    const col=fn==='COUNT'&&cursor.take('*')?null:resolveColumn(base,cursor)
    cursor.expect(')')
    const type=fn==='COUNT'?'INT':['AVG','SUM'].includes(fn)?'FLOAT':col.type
    const aggItem={at,fn,type,distinct:d,index:col?.index}
    return {col:{type},eval:groupSet=>aggregate(aggItem,groupSet)}
   }
   const at=cursor.peek()
   const outIdx=cursor.peek(1)?.key==='.'?-1:items.findIndex(c=>lower(c.name)===lower(at?.value||''))
   if(outIdx>=0){
    cursor.read()
    const item=items[outIdx]
    return {col:item,eval:groupSet=>item.fn?aggregate(item,groupSet):item.compute?item.compute(groupSet[0]):(item.value??groupSet[0]?.[item.index]??'')}
   }
   const col=resolveColumn(base,cursor)
   return {col,eval:groupSet=>groupSet[0]?.[col.index]??''}
  }):null
  const unionBranches=[]
  if(allowUnion){
   while(p.take('UNION')){
    const allUnion=p.take('ALL')
    p.expect('SELECT')
    unionBranches.push({all:allUnion,result:query(p,lookup,accesses,false)})
   }
  }
  const sort=[]
  if(p.take('ORDER')){
   p.expect('BY')
   do{
    const at=p.peek()
    let index=-1,sourceCol=null
    if(at?.kind==='number')index=integer(p)-1
    else{
     index=p.peek(1)?.key==='.'?-1:items.findIndex(c=>lower(c.name)===lower(at?.value||''))
     if(index>=0)p.read()
     else{
      sourceCol=resolveColumn(base,p)
      index=items.findIndex(c=>!c.fn&&c.index===sourceCol.index)
     }
    }
    if(index<0&&(!sourceCol||grouped||distinct||unionBranches.length))fail(at,'ORDER BY cần cột có trong kết quả SELECT.')
    const desc=p.take('DESC')
    if(!desc)p.take('ASC')
    sort.push({index,sourceCol,sign:desc?-1:1})
   }while(p.take(','))
  }
  if(p.take('LIMIT')){
   limit=integer(p)
   if(p.take(',')){offset=limit;limit=integer(p)}
  }
  if(p.take('OFFSET'))offset=integer(p)
  if(allowUnion)p.finish()
  let output
  const read=(item,row)=>item.compute?item.compute(row):item.value??row?.[item.index]??''
  const needsSourceSort=sort.some(s=>s.index<0&&s.sourceCol)
  if(grouped){
   const groups=new Map()
   if(!group.length)groups.set('',rows)
   else for(const row of rows){
    const key=JSON.stringify(group.map(i=>row[i]??''))
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(row)
   }
   let sets=Array.from(groups.values())
   if(having)sets=sets.filter(having)
   output=sets.map(set=>items.map(item=>item.fn?aggregate(item,set):read(item,set[0])))
  }else if(needsSourceSort){
   const paired=rows.map(r=>({out:items.map(item=>read(item,r)),raw:r}))
   paired.sort((a,b)=>{
    for(const {index,sourceCol,sign} of sort){
     const va=index>=0?a.out[index]:a.raw[sourceCol.index]
     const vb=index>=0?b.out[index]:b.raw[sourceCol.index]
     const order=compareValues(va,vb,index>=0?items[index]:sourceCol)
     if(order)return order*sign
    }
    return 0
   })
   output=paired.map(x=>x.out)
  }else output=rows.map(r=>items.map(item=>read(item,r)))
  if(distinct)output=[...new Map(output.map(r=>[JSON.stringify(r),r])).values()]
  for(const branch of unionBranches){
   if(branch.result.cols.length!==items.length)p.error('Các nhánh UNION phải có cùng số cột.')
   output=output.concat(branch.result.rows)
   if(!branch.all)output=[...new Map(output.map(r=>[JSON.stringify(r),r])).values()]
  }
  if(sort.length&&!needsSourceSort)output.sort((a,b)=>{
   for(const {index,sign} of sort){
    const order=compareValues(a[index],b[index],items[index])
    if(order)return order*sign
   }
   return 0
  })
  const used=new Set(),cols=items.map(item=>{
   let name=item.name,n=2
   while(used.has(lower(name)))name=item.name+'_'+n++
   used.add(lower(name))
   const col={name,type:item.type}
   if(item.sqlType)col.sqlType=item.sqlType
   return col
  })
  return {cols,rows:output.slice(offset,offset+limit)}
 }

 return {plan,defaultRow,compareValues}
}
const DataMapSQL=makeDataMapSQL()
if(typeof module!=='undefined')module.exports=DataMapSQL
