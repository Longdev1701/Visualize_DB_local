function detectDelimiter(s,override,skipRows=0){
 if(override&&override!=='auto')return override
 let start=0,skipped=0,inQ=false
 while(skipped<skipRows&&start<s.length){
  const c=s[start++]
  if(c==='"')inQ=!inQ
  else if(!inQ&&c==='\n')skipped++
 }
 let quoted=false,counts={',':0,';':0,'\t':0,'|':0},linesChecked=0
 for(let i=start;i<s.length;i++){
  const c=s[i]
  if(c==='"')quoted=!quoted
  else if(!quoted&&(c==='\r'||c==='\n')){
   if(c==='\r'&&s[i+1]==='\n')i++
   if(++linesChecked>=3||Object.values(counts).some(v=>v>0))break
  }
  else if(!quoted&&c in counts)counts[c]++
 }
 return Object.keys(counts).sort((a,b)=>counts[b]-counts[a])[0]
}
function buildColsFromRows(rawRows,opts={}){
 const skip=Math.max(0,Math.trunc(opts.skipRows||0))
 const rows=skip?rawRows.slice(skip):rawRows
 if(!rows.length)throw Error('Tệp trống')
 const hasHeader=opts.hasHeader!==false
 const head=hasHeader?rows.shift():[]
 if(Number.isFinite(opts.maxRows)&&opts.maxRows>=0&&rows.length>opts.maxRows)rows.length=opts.maxRows
 const sampleLimit=Math.min(rows.length,2000)
 let width=head.length
 for(let r=0;r<rows.length;r++)if(rows[r].length>width)width=rows[r].length
 const indices=Array.isArray(opts.selectedCols)&&opts.selectedCols.length?opts.selectedCols.filter(i=>i>=0&&i<width):Array.from({length:width},(_,i)=>i)
 const seen=new Set()
 const cols=indices.map((colIdx,outIdx)=>{
  let name=(hasHeader?head[colIdx]?.trim():'')||(hasHeader?'Cột '+(colIdx+1):'cot_'+(outIdx+1)),base=name,n=2
  while(seen.has(name))name=base+'_'+n++
  seen.add(name)
  const vals=[]
  for(let r=0;r<sampleLimit&&vals.length<500;r++){
   const v=rows[r][colIdx]?.trim()
   if(v)vals.push(v)
  }
  return {name,type:inferType(vals)}
 })
 const projected=indices.length===width&&indices.every((v,i)=>v===i)?rows:rows.map(r=>indices.map(i=>r[i]??''))
 return {cols,rows:projected,rawHeader:head,totalWidth:width}
}
// High-speed slice-based CSV scanner (5-10x faster on large files, zero char-by-char concat on unquoted cells)
function parseCSV(raw,opts={}){
 const cleaned=raw.replace(/^\uFEFF/,'').replace(/^(?:[ \t]*\r?\n)+/,'')
 const directive=!opts.delimiter||opts.delimiter==='auto'?cleaned.match(/^sep=([,;\t|])(?:\r\n|\r|\n)/i):null
 const s=directive?cleaned.slice(directive[0].length):cleaned
 const sep=directive?.[1]||detectDelimiter(s,opts.delimiter,opts.skipRows||0)
 const sepCode=sep.charCodeAt(0)
 const stopAt=Number.isFinite(opts.maxRows)&&opts.maxRows>=0?opts.maxRows+(opts.hasHeader===false?0:1)+Math.max(0,opts.skipRows||0):Infinity
 const len=s.length
 const rows=[]
 let row=[],i=0,active=false
 while(i<=len){
  if(i===len){
   if(active){row.push('');rows.push(row)}
   break
  }
  const ch=s.charCodeAt(i)
  if(ch===34){
   active=true;i++
   let value='',closed=false
   while(i<len){
    const q=s.indexOf('"',i)
    if(q<0)throw Error('Thiếu dấu ngoặc kép đóng')
    value+=s.slice(i,q)
    if(s.charCodeAt(q+1)===34){value+='"';i=q+2}
    else{i=q+1;closed=true;break}
   }
   if(!closed)throw Error('Thiếu dấu ngoặc kép đóng')
   while(i<len){
    const c=s.charCodeAt(i)
    if(c===sepCode||c===13||c===10)break
    if(c===34){
     i++;closed=false
     while(i<len){
      const q=s.indexOf('"',i)
      if(q<0)throw Error('Thiếu dấu ngoặc kép đóng')
      value+=s.slice(i,q)
      if(s.charCodeAt(q+1)===34){value+='"';i=q+2}
      else{i=q+1;closed=true;break}
     }
     if(!closed)throw Error('Thiếu dấu ngoặc kép đóng')
    }else{value+=s[i];i++}
   }
   row.push(value)
   if(i===len){rows.push(row);break}
   const next=s.charCodeAt(i)
   if(next===sepCode){i++;if(i===len){row.push('');rows.push(row);break};continue}
   rows.push(row)
   if(next===13&&s.charCodeAt(i+1)===10)i+=2;else i++
   row=[];active=false
   if(rows.length>=stopAt)break
  }else{
   let j=i
   while(j<len){
    const c=s.charCodeAt(j)
    if(c===sepCode||c===13||c===10)break
    j++
   }
   const val=j>i?s.slice(i,j):''
   if(j>i)active=true
   i=j
   if(i===len){
    if(active){row.push(val);rows.push(row)}
    break
   }
   const term=s.charCodeAt(i)
   if(term===sepCode){
    row.push(val);active=true;i++
    if(i===len){row.push('');rows.push(row);break}
    continue
   }
   if(active){row.push(val);rows.push(row)}
   if(term===13&&s.charCodeAt(i+1)===10)i+=2;else i++
   row=[];active=false
   if(rows.length>=stopAt)break
  }
 }
 return buildColsFromRows(rows,opts)
}

// Streaming chunked CSV parser so 100MB+ files parse in 1-2MB slices with live progress
function createCSVChunkParser(opts={}){
 const rows=[]
 let carry='',sep=null,firstChunk=true
 const stopAt=Number.isFinite(opts.maxRows)&&opts.maxRows>=0?opts.maxRows+(opts.hasHeader===false?0:1)+Math.max(0,opts.skipRows||0):Infinity
 function findSafeSplit(buf){
  let quoted=false,lastNewline=-1
  for(let i=0;i<buf.length;i++){
   const c=buf.charCodeAt(i)
   if(c===34)quoted=!quoted
   else if(!quoted&&c===10)lastNewline=i
  }
  return lastNewline
 }
 function parseSegment(seg){
  if(!seg)return
  const sepCode=sep.charCodeAt(0),len=seg.length
  let row=[],i=0,active=false
  while(i<=len&&rows.length<stopAt){
   if(i===len){if(active){row.push('');rows.push(row)};break}
   const ch=seg.charCodeAt(i)
   if(ch===34){
    active=true;i++
    let value='',closed=false
    while(i<len){
     const q=seg.indexOf('"',i)
     if(q<0)throw Error('Thiếu dấu ngoặc kép đóng')
     value+=seg.slice(i,q)
     if(seg.charCodeAt(q+1)===34){value+='"';i=q+2}
     else{i=q+1;closed=true;break}
    }
    if(!closed)throw Error('Thiếu dấu ngoặc kép đóng')
    while(i<len){
     const c=seg.charCodeAt(i)
     if(c===sepCode||c===13||c===10)break
     if(c===34){
      i++;closed=false
      while(i<len){
       const q=seg.indexOf('"',i)
       if(q<0)throw Error('Thiếu dấu ngoặc kép đóng')
       value+=seg.slice(i,q)
       if(seg.charCodeAt(q+1)===34){value+='"';i=q+2}
       else{i=q+1;closed=true;break}
      }
      if(!closed)throw Error('Thiếu dấu ngoặc kép đóng')
     }else{value+=seg[i];i++}
    }
    row.push(value)
    if(i===len){rows.push(row);break}
    const next=seg.charCodeAt(i)
    if(next===sepCode){i++;if(i===len){row.push('');rows.push(row);break};continue}
    rows.push(row)
    if(next===13&&seg.charCodeAt(i+1)===10)i+=2;else i++
    row=[];active=false
   }else{
    let j=i
    while(j<len){
     const c=seg.charCodeAt(j)
     if(c===sepCode||c===13||c===10)break
     j++
    }
    const val=j>i?seg.slice(i,j):''
    if(j>i)active=true
    i=j
    if(i===len){if(active){row.push(val);rows.push(row)};break}
    const term=seg.charCodeAt(i)
    if(term===sepCode){row.push(val);active=true;i++;if(i===len){row.push('');rows.push(row);break};continue}
    if(active){row.push(val);rows.push(row)}
    if(term===13&&seg.charCodeAt(i+1)===10)i+=2;else i++
    row=[];active=false
   }
  }
 }
 return {
  get rowCount(){return Math.max(0,rows.length-1)},
  get done(){return rows.length>=stopAt},
  feed(chunk,isLast=false){
   if(rows.length>=stopAt)return
   let buf=carry+chunk
   if(firstChunk){
    buf=buf.replace(/^\uFEFF/,'').replace(/^(?:[ \t]*\r?\n)+/,'')
    if(!buf&&!isLast){carry='';return}
    const minLines=1+Math.max(0,opts.skipRows||0)
    let nlCount=0,inQ=false
    for(let k=0;k<buf.length&&nlCount<minLines;k++){
     if(buf[k]==='"')inQ=!inQ
     else if(!inQ&&buf[k]==='\n')nlCount++
    }
    if(!isLast&&nlCount<minLines){carry=buf;return}
    const directive=!opts.delimiter||opts.delimiter==='auto'?buf.match(/^sep=([,;\t|])(?:\r\n|\r|\n)/i):null
    if(directive){
     const after=buf.slice(directive[0].length)
     if(!isLast&&findSafeSplit(after)<0){carry=buf;return}
     buf=after
    }
    sep=directive?.[1]||detectDelimiter(buf,opts.delimiter,opts.skipRows||0)
    firstChunk=false
   }
   if(isLast){carry='';parseSegment(buf);return}
   const split=findSafeSplit(buf)
   if(split<0){carry=buf;return}
   carry=buf.slice(split+1)
   parseSegment(buf.slice(0,split+1))
  },
  finish(){
   if(carry){parseSegment(carry);carry=''}
   return buildColsFromRows(rows,opts)
  }
 }
}
function inferType(values){
 if(!values.length)return 'TEXT'
 if(values.every(v=>/^-?(0|[1-9]\d*)$/.test(v)))return 'INT'
 if(values.every(v=>/^-?(0|[1-9]\d*)([.,]\d+)?([eE][+-]?\d+)?$/.test(v)))return 'FLOAT'
 if(values.every(v=>/^\d{4}[-/]\d\d?[-/]\d\d?($|[ T])|^\d\d?[-/]\d\d?[-/]\d{4}$/.test(v)))return 'DATE'
 if(values.every(v=>/^(true|false)$/i.test(v)))return 'BOOL'
 return 'TEXT'
}
const indexStore=typeof module==='undefined'?DataIndexes:require('./indexes.js')
function parseDateValue(raw){
 const s=String(raw??'').trim()
 if(!s)return null
 let m=/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.(\d+))?)?)?$/.exec(s)
 if(m){
  const [,y,mo,d,h=0,mi=0,se=0,ms=0]=m
  const t=Date.UTC(+y,+mo-1,+d,+h,+mi,+se,+String(ms).slice(0,3).padEnd(3,'0'))
  return Number.isNaN(t)?null:t
 }
 m=/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/.exec(s)
 if(m){
  const [,d,mo,y,h=0,mi=0,se=0]=m
  if(+mo>12||+d>31)return null
  const t=Date.UTC(+y,+mo-1,+d,+h,+mi,+se)
  return Number.isNaN(t)?null:t
 }
 return null
}
function canonicalNumber(v){
 const m=/^([+-]?)(\d*)(?:[.,](\d*))?(?:e([+-]?\d+))?$/i.exec(v.trim())
 if(!m||!m[2]&&!m[3])return null
 const scale=(m[3]||'').length-Number(m[4]||0)
 if(Math.abs(scale)>1000)return null
 let n=BigInt(m[1]+m[2]+(m[3]||''))
 if(n===0n)return '0'
 let s=scale
 if(s<0){n*=10n**BigInt(-s);s=0}
 while(s>0&&n%10n===0n){n/=10n;s--}
 const str=(n<0n?-n:n).toString().padStart(s+1,'0')
 return (n<0n?'-':'')+(s?str.slice(0,-s)+'.'+str.slice(-s):str)
}
const BLANK_KEY='\u0000__DATAMAP_BLANK__'
function compareNormalize(raw,opts={}){
 const trimmed=String(raw??'').trim()
 if(!trimmed)return opts.includeBlanks?BLANK_KEY:''
 if(opts.normalizeNumbers){
  const num=canonicalNumber(trimmed)
  if(num!==null)return num
 }
 return opts.ignoreCase?trimmed.toLowerCase():trimmed
}
function compareTuple(row,ids,opts={}){
 if(ids.length===1)return compareNormalize(row[ids[0]],opts)
 const parts=[]
 for(const id of ids){
  const v=compareNormalize(row[id],opts)
  if(!v)return ''
  parts.push(v)
 }
 return JSON.stringify(parts)
}
function compare(a,i,b,j,opts){
 const leftIds=Array.isArray(i)?i:[i],rightIds=Array.isArray(j)?j:[j]
 const custom=opts&&(opts.ignoreCase||opts.normalizeNumbers||opts.includeBlanks)
 if(!custom){
  const left=indexStore.lookup(a,leftIds),right=indexStore.lookup(b,rightIds),groups=[[],[],[]]
  for(const [key,n] of left.counts()){
   const matches=right.countKey(key)
   groups[matches?0:1].push([key,n,matches])
  }
  for(const [key,n] of right.counts())if(!left.countKey(key))groups[2].push([key,0,n])
  return groups
 }
 const countMap=(t,ids)=>{
  const map=new Map()
  for(const row of t.rows){
   const k=compareTuple(row,ids,opts)
   if(!k)continue
   map.set(k,(map.get(k)||0)+1)
  }
  return map
 }
 const left=countMap(a,leftIds),right=countMap(b,rightIds),groups=[[],[],[]]
 for(const [key,n] of left){
  const m=right.get(key)||0
  groups[m?0:1].push([key,n,m])
 }
 for(const [key,n] of right)if(!left.has(key))groups[2].push([key,0,n])
 return groups
}
function matchComparedRows(t,i,key,opts){
 const ids=Array.isArray(i)?i:[i]
 const custom=opts&&(opts.ignoreCase||opts.normalizeNumbers||opts.includeBlanks)
 if(!custom){
  const parts=ids.length>1?JSON.parse(key):[key]
  return indexStore.lookup(t,ids).positions(parts).map(n=>t.rows[n])
 }
 return t.rows.filter(row=>compareTuple(row,ids,opts)===key)
}
function toCSV(cols,rows,sep=','){
 const names=cols.map(c=>typeof c==='string'?c:c.name)
 const cell=v=>{
  const s=String(v??'')
  return s.includes(sep)||s.includes('"')||s.includes('\n')||s.includes('\r')?'"'+s.replaceAll('"','""')+'"':s
 }
 return '\uFEFF'+[names.map(cell).join(sep),...rows.map(r=>names.map((_,i)=>cell(r[i])).join(sep))].join('\r\n')
}
const cardinalityCache=new WeakMap()
function linkCardinality(left,leftIds,right,rightIds,fastOnly=false){
 const lIds=Array.isArray(leftIds)?leftIds:[leftIds]
 const rIds=Array.isArray(rightIds)?rightIds:[rightIds]
 const schemaLeftUnique=indexStore.unique(left,lIds)
 const schemaRightUnique=indexStore.unique(right,rIds)
 const sig=lIds.join(',')+'|'+rIds.join(',')+'|'+(schemaLeftUnique?1:0)+':'+(schemaRightUnique?1:0)
 let rightMap=cardinalityCache.get(left.rows)
 if(!rightMap){rightMap=new WeakMap();cardinalityCache.set(left.rows,rightMap)}
 let sigMap=rightMap.get(right.rows)
 if(!sigMap){sigMap=new Map();rightMap.set(right.rows,sigMap)}
 const cached=sigMap.get(sig)
 if(cached&&(!cached.approx||fastOnly))return cached

 let leftUnique=schemaLeftUnique,rightUnique=schemaRightUnique
 let inferred=false,approx=false
 const sampleUnique=(t,ids)=>{
  const limit=Math.min(t.rows.length,2500)
  const seen=new Set()
  let nonEmpty=0
  for(let r=0;r<limit;r++){
   const k=ids.length===1?(t.rows[r][ids[0]]?.trim()||''):JSON.stringify(ids.map(i=>t.rows[r][i]?.trim()||''))
   if(!k||ids.length>1&&k.includes('""'))continue
   nonEmpty++
   if(seen.has(k))return false
   seen.add(k)
  }
  return nonEmpty>0
 }
 if(!leftUnique&&left.rows.length>0){
  if(fastOnly&&left.rows.length>25000){leftUnique=sampleUnique(left,lIds);inferred=true;approx=true}
  else{const lMap=indexStore.lookup(left,lIds);if(lMap.distinct>0&&lMap.repeated===0){leftUnique=true;inferred=true}}
 }
 if(!rightUnique&&right.rows.length>0){
  if(fastOnly&&right.rows.length>25000){rightUnique=sampleUnique(right,rIds);inferred=true;approx=true}
  else{const rMap=indexStore.lookup(right,rIds);if(rMap.distinct>0&&rMap.repeated===0){rightUnique=true;inferred=true}}
 }
 const label=leftUnique&&rightUnique?'1:1':leftUnique?'1:N':rightUnique?'N:1':'N:M'
 const res={label,leftMany:!leftUnique,rightMany:!rightUnique,inferred,approx}
 sigMap.set(sig,res)
 return res
}
function profileTable(table){
 const total=table.rows.length
 return table.cols.map((col,i)=>{
  const map=indexStore.lookup(table,[i])
  const nonEmpty=total-map.blanks
  const entries=[]
  let min=null,max=null,sum=0,numCount=0,minNum=Infinity,maxNum=-Infinity,minDate=Infinity,maxDate=-Infinity,minLen=Infinity,maxLen=0
  for(const [val,count] of map.counts()){
   entries.push([val,count])
   if(val.length<minLen)minLen=val.length
   if(val.length>maxLen)maxLen=val.length
   if(col.type==='INT'||col.type==='FLOAT'){
    const n=Number(val.replace(',','.'))
    if(Number.isFinite(n)){
     if(n<minNum){minNum=n;min=val}
     if(n>maxNum){maxNum=n;max=val}
     sum+=n*count;numCount+=count
    }
   }else if(col.type==='DATE'){
    const ts=parseDateValue(val)
    if(ts!==null){
     if(ts<minDate){minDate=ts;min=val}
     if(ts>maxDate){maxDate=ts;max=val}
    }
   }
  }
  entries.sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'vi'))
  return {
   index:i,name:col.name,type:col.type,sqlType:col.sqlType||col.type,
   total,nonEmpty,blanks:map.blanks,blankPct:total?Math.round(map.blanks/total*1000)/10:0,
   distinct:map.distinct,uniquePct:nonEmpty?Math.round(map.distinct/nonEmpty*1000)/10:0,
   repeated:map.repeated,
   min,max,avg:numCount?Math.round(sum/numCount*100)/100:null,
   minLen:nonEmpty?minLen:0,maxLen:nonEmpty?maxLen:0,
   top:entries.slice(0,5)
  }
 })
}
function suggestRelationships(tables,links){
 const norm=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d').replace(/[^a-z0-9]/g,'')
 const sameName=(a,b)=>norm(a)===norm(b)
 const isMeasureOrAttr=name=>{
  const n=norm(name)
  return /^(ten|hoten|fullname|name|firstname|lastname|nguoinhan|mota|description|ghichu|note|notes|comment|status|trangthai|state|soluong|sodon|sohoadon|qty|quantity|count|amount|total|tongtien|tongchi|thanhtien|dongia|price|cost|salary|tonkho|stock|city|thanhpho|region|address|diachi|ngay|date|created|updated|createdat|updatedat|danhmuc|category)$/.test(n)
 }
 const isKeyLike=(col)=>{
  if(col.pk||col.unique||col.fk||col.ak||col.sk||col.nk)return true
  const raw=String(col.name||'').toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d')
  return /^(id|ma|code|key|sku|uuid|guid|email)$|(^|_|-)(id|ma|code|key|sku|ref|no)$|^(id|ma|code)(_|-)/.test(raw)
 }
 const relatedName=(a,b,tableA,tableB)=>{
  const na=norm(a),nb=norm(b),ta=norm(tableA),tb=norm(tableB)
  // Never match generic primary key 'id' <-> 'id' across two different tables
  if(na==='id'&&nb==='id')return false
  if(na===nb&&na.length>=2)return true
  const stems=t=>{
   const out=[t]
   if(t.length>=4&&t.endsWith('ies'))out.push(t.slice(0,-3)+'y')
   if(t.length>=4&&t.endsWith('es'))out.push(t.slice(0,-2))
   if(t.length>=3&&t.endsWith('s'))out.push(t.slice(0,-1))
   return out.filter(s=>s.length>=2)
  }
  const matchesId=(idCol,fkCol,parentTable)=>idCol==='id'&&fkCol.endsWith('id')&&stems(parentTable).some(s=>fkCol.includes(s))
  if(matchesId(na,nb,ta)||matchesId(nb,na,tb))return true
  return false
 }
 const results=[],seen=new Set()
 for(let aIdx=0;aIdx<tables.length;aIdx++){
  for(let bIdx=aIdx+1;bIdx<tables.length;bIdx++){
   const A=tables[aIdx],B=tables[bIdx]
   for(let i=0;i<A.cols.length;i++){
    for(let j=0;j<B.cols.length;j++){
     if(links.some(e=>sameLink(e,A.id,i,B.id,j)))continue
     const cA=A.cols[i],cB=B.cols[j]
     if(cA.type==='BOOL'||cB.type==='BOOL')continue
     // Skip generic 'id' <-> 'id' and sibling FK columns that already reference a parent table
     if(norm(cA.name)==='id'&&norm(cB.name)==='id')continue
     if(cA.ref&&cB.ref)continue
     if((cA.ref&&!cB.pk&&!cB.unique)||(cB.ref&&!cA.pk&&!cA.unique))continue
     if(cA.pk&&cB.pk&&norm(cA.name)!==norm(cB.name))continue
     if((isMeasureOrAttr(cA.name)&&!cA.pk&&!cA.unique&&!cA.fk)||(isMeasureOrAttr(cB.name)&&!cB.pk&&!cB.unique&&!cB.fk))continue
     const nameMatch=relatedName(cA.name,cB.name,A.name,B.name)
     const keyPair=isKeyLike(cA)&&isKeyLike(cB)
     if(!nameMatch&&!keyPair)continue
     const compatible=cA.type===cB.type||(['INT','TEXT'].includes(cA.type)&&['INT','TEXT'].includes(cB.type))
     if(!compatible)continue
     const mapA=indexStore.lookup(A,[i]),mapB=indexStore.lookup(B,[j])
     if(!mapA.distinct||!mapB.distinct){
      if(nameMatch&&(cA.pk||cB.pk||keyPair)){
       const aParent=cA.pk&&!cB.pk
       const parent=aParent?A:B,pCol=aParent?i:j,child=aParent?B:A,cCol=aParent?j:i
       const key=[parent.id,pCol,child.id,cCol].join(':')
       if(!seen.has(key)){
        seen.add(key)
        results.push({parent,pCol,child,cCol,kind:'FK',score:72,overlap:0,childDistinct:0,reason:'Trùng tên cột & khóa cấu trúc (chưa có dữ liệu)'})
       }
      }
      continue
     }
     let overlap=0
     const [small,big]=mapA.distinct<=mapB.distinct?[mapA,mapB]:[mapB,mapA]
     for(const [k] of small.counts())if(big.countKey(k))overlap++
     if(!overlap)continue
     const covA=overlap/mapA.distinct,covB=overlap/mapB.distinct
     const aUnique=indexStore.unique(A,[i])||mapA.repeated===0
     const bUnique=indexStore.unique(B,[j])||mapB.repeated===0
     if(!nameMatch&&(Math.max(covA,covB)<0.8||overlap<2))continue
     if(nameMatch&&Math.max(covA,covB)<0.3)continue
     if(!cA.pk&&!cB.pk&&!cA.unique&&!cB.unique&&overlap<2)continue
     if(cA.type==='DATE'&&!nameMatch)continue
     let parent=A,pCol=i,child=B,cCol=j,kind='FK',cov=covB
     if(cB.pk&&!cA.pk){parent=B;pCol=j;child=A;cCol=i;cov=covA}
     else if(cA.pk&&!cB.pk){parent=A;pCol=i;child=B;cCol=j;cov=covB}
     else if(bUnique&&!aUnique){parent=B;pCol=j;child=A;cCol=i;cov=covA}
     else if(aUnique&&bUnique){
      if(covA>covB){parent=B;pCol=j;child=A;cCol=i;cov=covA}
     }else if(!aUnique&&!bUnique){
      kind='FED';cov=Math.max(covA,covB)
     }
     const parentExplicitKey=!!(parent.cols[pCol].pk||parent.cols[pCol].unique)
     const score=Math.min(99,Math.round((cov*68)+(nameMatch?25:(keyPair&&parentExplicitKey?12:0))+(aUnique||bUnique?6:0)))
     if(score<55)continue
     const key=[parent.id,pCol,child.id,cCol].join(':')
     if(seen.has(key))continue
     seen.add(key)
     const pct=Math.round(cov*100)
     results.push({
      parent,pCol,child,cCol,kind,score,overlap,
      childDistinct:child===A?mapA.distinct:mapB.distinct,
      reason:(nameMatch?'Tên cột tương đồng · ':keyPair?'Cặp cột khóa · ':'')+'Khớp '+overlap.toLocaleString('vi-VN')+' giá trị ('+pct+'%)'
     })
    }
   }
  }
 }
 return results.sort((a,b)=>b.score-a.score||b.overlap-a.overlap).slice(0,25)
}
function exportSQL(tables,dialect='postgres'){
 const quote=name=>{
  const parts=String(name).split('.')
  if(dialect==='mysql')return parts.map(p=>'`'+p.replaceAll('`','``')+'`').join('.')
  if(dialect==='mssql')return parts.map(p=>'['+p.replaceAll(']',']]')+']').join('.')
  return parts.map(p=>'"'+p.replaceAll('"','""')+'"').join('.')
 }
 const mapType=c=>{
  if(c.sqlType)return c.sqlType
  if(dialect==='mysql')return {INT:'INT',FLOAT:'DECIMAL(18,4)',BOOL:'TINYINT(1)',DATE:'DATE',TEXT:'VARCHAR(255)'}[c.type]||'TEXT'
  if(dialect==='mssql')return {INT:'INT',FLOAT:'DECIMAL(18,4)',BOOL:'BIT',DATE:'DATE',TEXT:'NVARCHAR(255)'}[c.type]||'NVARCHAR(MAX)'
  return {INT:'INTEGER',FLOAT:'NUMERIC(18,4)',BOOL:'BOOLEAN',DATE:'DATE',TEXT:'TEXT'}[c.type]||'TEXT'
 }
 const escStr=s=>"'"+String(s).replaceAll("'","''")+"'"
 const byId=new Map(tables.map(t=>[t.id,t]))
 const blocks=[],fks=[],comments=[]
 for(const t of tables){
  const lines=[]
  const pk=indexStore.primary(t)
  t.cols.forEach((c,i)=>{
   const parts=[quote(c.name),mapType(c)]
   if(c.notNull||(pk.length===1&&pk[0]===i))parts.push('NOT NULL')
   if(c.sqlIdentity)parts.push(c.sqlIdentity)
   else if(c.identity){
    if(dialect==='mysql')parts.push('AUTO_INCREMENT')
    else if(dialect==='mssql')parts.push(`IDENTITY(${c.identity[0]},${c.identity[1]})`)
    else parts.push(`GENERATED BY DEFAULT AS IDENTITY (START WITH ${c.identity[0]} INCREMENT BY ${c.identity[1]})`)
   }
   if(c.sqlDefault)parts.push('DEFAULT '+c.sqlDefault)
   else if(c.defaultTime)parts.push('DEFAULT CURRENT_'+c.defaultTime)
   else if(c.defaultValue!=null&&c.defaultValue!=='')parts.push('DEFAULT '+(/^-?\d+(\.\d+)?$/.test(c.defaultValue)&&['INT','FLOAT'].includes(c.type)?c.defaultValue:escStr(c.defaultValue)))
   if(c.sqlGenerated)parts.push(c.sqlGenerated)
   if(c.sqlComment&&dialect==='mysql')parts.push('COMMENT '+escStr(c.sqlComment))
   lines.push('  '+parts.join(' '))
   if(c.sqlComment&&dialect==='postgres')comments.push(`COMMENT ON COLUMN ${quote(t.name)}.${quote(c.name)} IS ${escStr(c.sqlComment)};`)
  })
  if(pk.length)lines.push(`  PRIMARY KEY (${pk.map(i=>quote(t.cols[i].name)).join(', ')})`)
  const seenUQ=new Set()
  const addUQ=(ids,name)=>{
   const sig=ids.join(',')
   if(seenUQ.has(sig))return
   seenUQ.add(sig)
   const prefix=name?`CONSTRAINT ${quote(name)} `:''
   lines.push(`  ${prefix}UNIQUE (${ids.map(i=>quote(t.cols[i].name)).join(', ')})`)
  }
  t.cols.forEach((c,i)=>{if(c.unique||c.ak)addUQ([i],c.uniqueName)})
  for(const g of [...(t.uniqueGroups||[]),...(t.akGroups||[])])addUQ(g,t.uniqueNames?.[g.join(',')])
  for(const k of t.sqlKeys||[])if(k.kind==='CHECK'&&k.extra){
   lines.push(`  ${k.name?`CONSTRAINT ${quote(k.name)} `:''}CHECK ${k.extra}`)
  }
  const suffix=dialect==='mysql'&&t.sqlComment?' COMMENT='+escStr(t.sqlComment):''
  blocks.push(`CREATE TABLE ${quote(t.name)} (\n${lines.join(',\n')}\n)${suffix};`)
  if(t.sqlComment&&dialect==='postgres')comments.push(`COMMENT ON TABLE ${quote(t.name)} IS ${escStr(t.sqlComment)};`)
  const seenIdx=new Set()
  const emitIdx=(ids,name)=>{
   const sig=ids.join(',')
   if(seenIdx.has(sig))return
   seenIdx.add(sig)
   const idxName=name||`idx_${t.name.replace(/[^\p{L}\p{N}_]/gu,'_')}_${ids.map(i=>t.cols[i].name.replace(/[^\p{L}\p{N}_]/gu,'_')).join('_')}`
   blocks.push(`CREATE INDEX ${quote(idxName)} ON ${quote(t.name)} (${ids.map(i=>quote(t.cols[i].name)).join(', ')});`)
  }
  t.cols.forEach((c,i)=>{if(c.idx)emitIdx([i],c.indexName)})
  for(const idx of t.indexes||[])emitIdx(idx.ids,idx.name)
  const emittedFK=new Set()
  t.cols.forEach((c,i)=>{
   if(!c.fk||!c.ref)return
   const group=foreignGroup(t,i)
   if(i!==group[0])return
   const sig=group.join(',')
   if(emittedFK.has(sig))return
   emittedFK.add(sig)
   const parent=byId.get(c.ref[0])
   if(!parent)return
   const targetCols=group.map(n=>parent.cols[t.cols[n].ref[1]]?.name).filter(Boolean)
   if(targetCols.length!==group.length)return
   const sqlFk=t.sqlKeys?.find(k=>k.kind==='FK'&&indexStore.same(k.ids,group))
   const fkName=sqlFk?.name||`fk_${t.name.replace(/[^\p{L}\p{N}_]/gu,'_')}_${group.map(n=>t.cols[n].name.replace(/[^\p{L}\p{N}_]/gu,'_')).join('_')}`
   const extra=sqlFk?.extra?' '+sqlFk.extra:''
   fks.push(`ALTER TABLE ${quote(t.name)} ADD CONSTRAINT ${quote(fkName)} FOREIGN KEY (${group.map(n=>quote(t.cols[n].name)).join(', ')}) REFERENCES ${quote(parent.name)} (${targetCols.map(quote).join(', ')})${extra};`)
  })
 }
 return [...blocks,...fks,...comments].join('\n\n')
}
function exportMermaid(tables,links){
 const id=s=>String(s).replace(/[^\p{L}\p{N}_]/gu,'_')
 const byId=new Map(tables.map(t=>[t.id,t]))
 const out=['erDiagram']
 for(const t of tables){
  out.push(`  ${id(t.name)} {`)
  t.cols.forEach((c,i)=>{
   const marks=[]
   if(c.pk)marks.push('PK')
   if(c.fk)marks.push('FK')
   if(c.unique||c.ak)marks.push('UK')
   const typ=(c.sqlType||c.type).replace(/\s+/g,'_')
   const comment=c.sqlComment?` "${c.sqlComment.replaceAll('"','\'')}"`:''
   out.push(`    ${typ} ${id(c.name)}${marks.length?' '+marks.join(','):''}${comment}`)
  })
  out.push('  }')
 }
 for(const [a,i,b,j,kind] of links){
  const left=byId.get(a),right=byId.get(b)
  if(!left||!right)continue
  const card=linkCardinality(left,[i],right,[j])
  const arrow=card.label==='1:1'?'||--||':card.label==='1:N'?'||--o{':card.label==='N:1'?'}o--||':'}o--o{'
  const label=kind==='FED'?'FED · '+(left.cols[i].fed?.group||left.cols[i].name):`${left.cols[i].name} = ${right.cols[j].name}`
  out.push(`  ${id(left.name)} ${arrow} ${id(right.name)} : "${label.replaceAll('"','\'')}"`)
 }
 return out.join('\n')
}
function remapColumns(tables,links,tableId,oldIndices){
 const t=tables.find(x=>x.id===tableId)
 if(!t)return links
 const posMap=new Map()
 oldIndices.forEach((oldIdx,newIdx)=>{if(oldIdx!=null&&oldIdx>=0)posMap.set(oldIdx,newIdx)})
 const mapId=n=>posMap.get(n)
 const mapGroup=g=>g.every(n=>posMap.has(n))?g.map(mapId):null
 t.cols=oldIndices.map(oldIdx=>oldIdx==null?{name:'',type:'TEXT'}:{...t.cols[oldIdx]})
 t.cols.forEach(c=>{
  if(c.fed?.mode==='source'){
   if(posMap.has(c.fed.source))c.fed={...c.fed,source:posMap.get(c.fed.source)}
   else c.fed={mode:'label'}
  }
 })
 t.rows=t.rows.map(r=>oldIndices.map(oldIdx=>oldIdx==null?'':(r[oldIdx]??'')))
 if(t.primaryOrder){
  const mapped=mapGroup(t.primaryOrder)
  if(mapped&&mapped.length>=2)t.primaryOrder=mapped
  else delete t.primaryOrder
 }
 for(const key of Object.values(indexStore.compound)){
  if(!t[key])continue
  t[key]=t[key].map(mapGroup).filter(Boolean)
  if(!t[key].length)delete t[key]
 }
 if(t.uniqueNames){
  const next={}
  for(const [k,name] of Object.entries(t.uniqueNames)){
   const mapped=mapGroup(k.split(',').map(Number))
   if(mapped)next[mapped.join(',')]=name
  }
  if(Object.keys(next).length)t.uniqueNames=next
  else delete t.uniqueNames
 }
 if(t.indexes){
  t.indexes=t.indexes.map(idx=>{const ids=mapGroup(idx.ids);return ids?{...idx,ids}:null}).filter(Boolean)
  if(!t.indexes.length)delete t.indexes
 }
 if(t.fkGroups){
  t.fkGroups=t.fkGroups.map(mapGroup).filter(Boolean)
  if(!t.fkGroups.length)delete t.fkGroups
 }
 if(t.pendingRefs){
  t.pendingRefs=t.pendingRefs.map(ref=>{const ids=mapGroup(ref.ids);return ids?{...ref,ids}:null}).filter(Boolean)
  if(!t.pendingRefs.length)delete t.pendingRefs
 }
 if(t.sqlKeys){
  t.sqlKeys=t.sqlKeys.map(k=>{
   const ids=k.displayOnly?k.ids.filter(n=>posMap.has(n)).map(mapId):mapGroup(k.ids)
   if(!ids)return null
   const copy={...k,ids}
   if(k.parts){
    const parts=k.parts.map(p=>p.expr?p:(posMap.has(p.id)?{...p,id:mapId(p.id)}:null))
    if(parts.some(p=>!p))return null
    copy.parts=parts
   }
   return copy
  }).filter(Boolean)
  if(!t.sqlKeys.length)delete t.sqlKeys
 }
 for(const other of tables){
  for(const c of other.cols){
   if(c.ref&&c.ref[0]===tableId){
    if(posMap.has(c.ref[1]))c.ref=[tableId,posMap.get(c.ref[1])]
    else delete c.ref
   }
  }
  keepForeignGroups(other)
 }
 indexStore.invalidate(t)
 return links.map(edge=>{
  const [a,i,b,j,kind]=edge
  const ni=a===tableId?mapId(i):i
  const nj=b===tableId?mapId(j):j
  if(ni===undefined||nj===undefined)return null
  return kind?[a,ni,b,nj,kind]:[a,ni,b,nj]
 }).filter(Boolean)
}
function examples(){
 const customers=['Minh Anh','Phương Linh','Hoàng Nam','Hải Yến','Quang Huy','Lan Chi','Minh Đức','Mai Anh','Gia Bảo','Ngọc Hà','Bảo Anh','Hà My']
 const products=['Bàn phím','Chuột','Màn hình','Tai nghe','Loa','Webcam','Bàn làm việc','Ghế']
 const prices=[590000,320000,4100000,890000,1200000,520000,2050000,1750000]
 const samples=[
 ['Khách hàng','ma_kh,ho_ten,email,thanh_pho,ngay_dang_ky',customers.map((v,i)=>[i+1,v,'kh'+(i+1)+'@example.com',['Hà Nội','Đà Nẵng','TP. HCM'][i%3],'2025-03-'+(10+i)])],
 ['Đơn hàng','ma_don,ma_kh,ma_sp,so_luong,ngay_dat,tong_tien,trang_thai',Array.from({length:36},(_,i)=>[1001+i,i%11+1,i%8+1,i%3+1,'2026-01-'+(10+i%20),prices[i%8]*(i%3+1),['Đã giao','Đang giao','Đã giao','Chờ xử lý'][i%4]])],
 ['Sản phẩm','ma_sp,ten_sp,danh_muc,don_gia,ton_kho',products.map((v,i)=>[i+1,v,i<6?'Thiết bị':'Nội thất',prices[i],20+i*3])]
 ].map(([name,h,rows],i)=>({id:i+1,name,demo:true,color:i,...parseCSV(h+'\n'+rows.join('\n'))}))
 for(const table of samples)table.cols[0].pk=true
 samples[0].cols[2].unique=true
 samples[1].cols[1].fk=true
 samples[1].cols[1].ref=[1,0]
 samples[1].cols[2].fk=true
 samples[1].cols[2].ref=[3,0]
 return samples
}

function federatedExamples(group='Khách hàng mẫu'){
 const shared={mode:'shared',group}
 const make=(name,color,csv)=>({name,color,demo:true,...parseCSV(csv)})
 const customers=make('Khách CRM',0,`ma_chung,ho_ten,email,thanh_pho,ma_cu
KH01,Minh Anh,anh@example.com,Hà Nội,C12
KH02,Hoàng Nam,nam@example.com,Đà Nẵng,C17
KH03,Lan Chi,chi@example.com,Hà Nội,C28
KH05,Gia Bảo,bao@example.com,TP. HCM,C31`)
 const orders=make('Bán hàng',1,`ma_don,nguon,id_noi_bo,ma_chung,ngay_dat,thanh_tien
101,Web,01,KH01,2026-12-01,480000
102,POS,01,KH02,2026-12-01,325000
103,Web,02,KH01,2026-12-02,120000
104,POS,02,KH04,2026-12-02,390000`)
 const support=make('Hỗ trợ',3,`ma_phieu,ma_chung,kenh,trang_thai,ma_tra_cuu
P01,KH01,Chat,Đã xử lý,HD501
P02,KH03,Email,Đang mở,HD503
P03,KH04,Chat,Đã xử lý,HD504`)
 for(const t of [customers,orders,support]){
  t.cols[0].pk=true
  t.cols.find(c=>c.name==='ma_chung').fed={...shared}
 }
 Object.assign(customers.cols[2],{ak:true,nk:true})
 customers.cols[3].idx=true
 customers.cols[4].fed={mode:'label'}
 orders.cols[0].sk=true
 orders.cols[2].fed={mode:'source',source:1}
 orders.indexes=[{ids:[4,1],name:'idx_ngay_nguon'}]
 support.cols[2].idx=true
 support.cols[4].ck=true
 return [customers,orders,support]
}

// Manual links survive changes to key settings. Derived links have a fifth
// field so they can be recomputed without changing a user's comparisons.
function sameLink(edge,a,i,b,j){
 const [x,m,y,n]=edge
 return (x===a&&i===m&&y===b&&j===n)||(x===b&&m===j&&y===a&&n===i)
}

function syncKeyLinks(tables,links){
 const result=links.filter(edge=>edge.length===4)
 for(const t of tables){
  t.cols.forEach((c,i)=>{
   if(!c.fk||!c.ref)return
   const [target,j]=c.ref
   if(result.some(edge=>sameLink(edge,target,j,t.id,i)))return
   result.push([target,j,t.id,i,'FK'])
  })
 }
 for(const members of indexStore.federations(tables).values()){
  const hub=members.find(m=>indexStore.unique(m.table,[m.index]))||members[0]
  for(const {table,index} of members){
   if(table.id===hub.table.id)continue
   const pair=[hub.table.id,hub.index,table.id,index]
   if(!result.some(edge=>sameLink(edge,...pair)))result.push([...pair,'FED'])
  }
 }
 return result
}

function upgradeSampleKeys(tables,links){
 const legacy=tables.filter(t=>t.demo&&t.cols[0].pk===undefined)
 for(const t of legacy){
  t.cols[0].pk=true
  if(t.id===1&&t.cols[2]?.name==='email')t.cols[2].unique=true
  if(t.id!==2)continue
  for(const [i,parent] of [[1,1],[2,3]]){
   if(tables.some(s=>s.id===parent&&s.demo)&&links.some(e=>sameLink(e,parent,0,2,i))){
    t.cols[i].fk=true
    t.cols[i].ref=[parent,0]
   }
  }
 }
}

// Composite SQL keys keep their column order. The canvas still has one
// connection per column, but matching and validation use the whole tuple.
function foreignGroup(table,index){
 return table.fkGroups?.find(group=>group.includes(index))||[index]
}
function keepForeignGroups(table,previous){
 if(table.pendingRefs){
  table.pendingRefs=table.pendingRefs.filter(ref=>ref.ids.every(i=>table.cols[i]?.fk&&!table.cols[i].ref))
  if(!table.pendingRefs.length)delete table.pendingRefs
 }
 if(table.fkGroups){
  table.fkGroups=table.fkGroups.filter(g=>{
   const parent=table.cols[g[0]]?.ref?.[0]
   return parent!=null&&g.every(i=>table.cols[i]?.ref?.[0]===parent)
  })
  if(!table.fkGroups.length)delete table.fkGroups
 }
 indexStore.reconcileSQL(table,previous)
}
function checkKeys(table,tables){
 const issues=[]
 const primary=indexStore.primary(table)
 const checked=new Map(),alreadyRequired=new Set()
 for(const {kind,ids,unique,required} of indexStore.definitions(table)){
  if(!unique)continue
  const label=(kind==='UQ'?'UNIQUE':kind)+' ('+ids.map(i=>table.cols[i].name).join(', ')+')'
  if(kind==='AK'&&indexStore.equivalent(ids,primary))issues.push(label+' trùng với khóa chính. Hãy dùng một định danh khác cho AK.')
  const signature=ids.slice().sort((a,b)=>a-b).join(',')
  const old=checked.get(signature)
  if(required)ids.forEach(i=>alreadyRequired.add(i))
  if(old&&(!required||old.required))continue
  const {blanks,repeated}=indexStore.lookup(table,ids)
  if(required&&blanks)issues.push(label+' có '+blanks.toLocaleString('vi-VN')+' dòng thiếu giá trị.')
  if(!old&&repeated)issues.push(label+' có '+repeated.toLocaleString('vi-VN')+' dòng trùng với dòng trước.')
  checked.set(signature,{required})
 }
 const shared=new Set()
 table.cols.forEach((c,i)=>{
  if(c.fed?.mode==='shared'){
   const group=indexStore.sharedKey(c)
   if(!group)issues.push('FED '+c.name+' cần tên nhóm đối chiếu.')
   else if(shared.has(group))issues.push('Mỗi bảng chỉ chọn một cột mã chung cho nhóm '+c.fed.group+'.')
   shared.add(group)
  }
  if(c.fed?.mode==='source'&&(!table.cols[c.fed.source]||c.fed.source===i))issues.push('FED '+c.name+' cần một cột nguồn khác cột ID.')
  if(c.notNull&&!alreadyRequired.has(i)){
   const missing=indexStore.lookup(table,[i]).blanks
   if(missing)issues.push(c.name+' có '+missing.toLocaleString('vi-VN')+' ô trống (NOT NULL).')
  }
  if(!c.fk)return
  const parent=c.ref&&tables.find(t=>t.id===c.ref[0])
  const target=parent?.cols[c.ref[1]]
  if(!target){
   const pending=table.pendingRefs?.find(ref=>ref.ids.includes(i))
   issues.push(pending?'FK '+c.name+' đang chờ bảng '+pending.parent+'.':'FK '+c.name+' chưa chọn cột tham chiếu.')
   return
  }
  const group=foreignGroup(table,i)
  if(i!==group[0])return
  const targets=group.map(n=>table.cols[n].ref[1])
  const label=group.length===1?parent.name+'.'+target.name:parent.name+' ('+targets.map(n=>parent.cols[n].name).join(', ')+')'
  if(!indexStore.unique(parent,targets)){
   issues.push(label+(group.length===1?' chưa được đặt làm PK đơn, UNIQUE hoặc khóa định danh duy nhất.':' chưa có khóa ghép duy nhất tương ứng.'))
  }
  const keys=indexStore.lookup(parent,targets)
  let missing=0
  for(const [value,count] of indexStore.lookup(table,group).counts())if(!keys.countKey(value))missing+=count
  if(missing)issues.push('FK '+(group.length===1?c.name:'ghép')+' có '+missing.toLocaleString('vi-VN')+' dòng không khớp với '+label+'.')
 })
 return issues
}

function parseProject(raw){
 const invalid=()=>{throw Error('Tệp sơ đồ DataMap không hợp lệ.')}
 const data=JSON.parse(raw.replace(/^\uFEFF/,''))
 if(data?.format!=='DataMap/1'||!Array.isArray(data.tables)||!Array.isArray(data.links))invalid()
 const validText=s=>typeof s==='string'&&s.trim().length>0
 function copyText(dest,source,keys){
  for(const k of keys)if(source[k]!=null){
   if(typeof source[k]!=='string')invalid()
   dest[k]=source[k]
  }
 }
 function copyList(dest,source,key){
  if(source[key]==null)return
  if(!Array.isArray(source[key])||!source[key].every(validText))invalid()
  dest[key]=source[key]
 }
 const pos=n=>Number.isFinite(n)&&Math.abs(n)<10000000
 const ids=new Map()
 const tables=data.tables.map(t=>{
  if(!t||!Number.isSafeInteger(t.id)||ids.has(t.id)||!validText(t.name)||!pos(t.x)||!pos(t.y))invalid()
  if(!Array.isArray(t.cols)||!t.cols.length||!Array.isArray(t.rows))invalid()
  const cols=t.cols.map(c=>{
   if(!c||!validText(c.name)||!['INT','FLOAT','BOOL','TEXT','DATE'].includes(c.type))invalid()
   for(const key of ['pk','unique','fk'])if(c[key]!==undefined&&typeof c[key]!=='boolean')invalid()
   const col={name:c.name,type:c.type,pk:!!c.pk,unique:!!c.unique,fk:!!c.fk}
   for(const role of ['ak','ck','nk','sk','idx']){
    if(c[role]!=null&&typeof c[role]!=='boolean')invalid()
    if(c[role])col[role]=true
   }
   if(c.nk&&c.sk)invalid()
   for(const tag of ['indexName','uniqueName']){
    if(c[tag]==null)continue
    if(!validText(c[tag])||!col[tag==='indexName'?'idx':'unique'])invalid()
    col[tag]=c[tag]
   }
   if(c.fed!=null){
    const {mode,group,source}=c.fed
    if(mode==='source'&&Number.isSafeInteger(source)&&source>=0&&source<t.cols.length&&t.cols[source]!==c)col.fed={mode,source}
    else if(mode==='shared'&&validText(group))col.fed={mode,group:group.trim()}
    else if(mode==='label')col.fed={mode}
    else invalid()
   }
   if(c.sqlType!=null){
    if(!validText(c.sqlType))invalid()
    col.sqlType=c.sqlType
   }
   if(c.notNull===true)col.notNull=true
   if(c.explicitNull!=null){
    if(typeof c.explicitNull!=='boolean')invalid()
    col.explicitNull=c.explicitNull
   }
   copyText(col,c,['sqlComment','sqlDefault','sqlDefaultName','sqlNullName','sqlIdentity','sqlGenerated'])
   copyList(col,c,'sqlExtras')
   if(c.defaultTime!=null){
    if(!['DATE','TIME','TIMESTAMP'].includes(c.defaultTime))invalid()
    col.defaultTime=c.defaultTime
    if(c.timePrecision!=null){
     if(!Number.isInteger(c.timePrecision)||c.timePrecision<0||c.timePrecision>9)invalid()
     col.timePrecision=c.timePrecision
    }
   }
   if(c.defaultValue!=null){
    if(typeof c.defaultValue!=='string')invalid()
    col.defaultValue=c.defaultValue
   }
   if(c.identity!=null){
    if(!Array.isArray(c.identity)||c.identity.length!==2||!c.identity.every(Number.isSafeInteger)||c.identity[1]===0)invalid()
    col.identity=c.identity
   }
   if(c.ref!=null){
    if(!c.fk||!Array.isArray(c.ref)||c.ref.length!==2||!c.ref.every(Number.isSafeInteger))invalid()
    col.ref=c.ref
   }
   return col
  })
  if(t.rows.some(r=>!Array.isArray(r)||r.length>cols.length||r.some(s=>typeof s!=='string')))invalid()
  if(!Number.isInteger(t.color)||t.color<0||t.color>=5)invalid()
  ids.set(t.id,cols)
  const table={name:t.name,cols,rows:t.rows,x:t.x,y:t.y,color:t.color,id:t.id}
  copyList(table,t,'sqlDDL')
  copyText(table,t,['sqlComment','sqlOptions','sqlQuery'])
  if(t.sqlKeys!=null){
   if(!Array.isArray(t.sqlKeys))invalid()
   table.sqlKeys=t.sqlKeys.map(entry=>{
    if(!entry||!['PK','FK','IDX','UQ','CHECK'].includes(entry.kind)||typeof entry.name!=='string')invalid()
    if(!Array.isArray(entry.ids)||new Set(entry.ids).size!==entry.ids.length||!entry.ids.every(n=>Number.isSafeInteger(n)&&cols[n]))invalid()
    const key={kind:entry.kind,ids:entry.ids,name:entry.name}
    for(const k of ['displayOnly','asIndex'])if(entry[k]!=null){
     if(typeof entry[k]!=='boolean')invalid()
     key[k]=entry[k]
    }
    if(!key.ids.length&&!key.displayOnly||key.displayOnly&&['PK','FK'].includes(key.kind))invalid()
    if(key.kind==='CHECK'&&(!key.displayOnly||!validText(entry.extra)))invalid()
    copyText(key,entry,['flavor','extra','method','sqlComment'])
    if(entry.parts!=null){
     if(!Array.isArray(entry.parts)||!entry.parts.length)invalid()
     key.parts=entry.parts.map(part=>{
      if(part&&validText(part.expr)&&key.displayOnly)return {expr:part.expr}
      if(!part||!key.ids.includes(part.id)||typeof part.suffix!=='string')invalid()
      return {id:part.id,suffix:part.suffix}
     })
     if(!key.displayOnly&&!indexStore.same(key.parts.map(p=>p.id),key.ids))invalid()
    }
    return key
   })
  }
  const validList=ids=>Array.isArray(ids)&&ids.length>=2&&new Set(ids).size===ids.length&&ids.every(n=>Number.isSafeInteger(n)&&cols[n])
  if(t.primaryOrder!=null){
   if(!validList(t.primaryOrder)||!indexStore.equivalent(t.primaryOrder,indexStore.primary(table)))invalid()
   table.primaryOrder=t.primaryOrder
  }
  if(t.indexes!=null){
   if(!Array.isArray(t.indexes))invalid()
   const seen=new Set()
   table.indexes=t.indexes.map(index=>{
    if(!index||!validList(index.ids)||typeof index.name!=='string'||seen.has(index.ids.join(',')))invalid()
    seen.add(index.ids.join(','))
    return {ids:index.ids,name:index.name}
   })
  }
  const groups=cols.map(indexStore.sharedKey).filter(Boolean)
  if(new Set(groups).size!==groups.length)invalid()
  if(t.pendingRefs!=null){
   if(!Array.isArray(t.pendingRefs))invalid()
   const waiting=new Set()
   table.pendingRefs=t.pendingRefs.map(ref=>{
    if(!ref||!validText(ref.parent)||!Array.isArray(ref.ids)||!ref.ids.length)invalid()
    for(const i of ref.ids){
     if(!Number.isSafeInteger(i)||!cols[i]?.fk||cols[i].ref||waiting.has(i))invalid()
     waiting.add(i)
    }
    if(ref.target!==null&&(!Array.isArray(ref.target)||ref.target.length!==ref.ids.length||!ref.target.every(validText)))invalid()
    return {parent:ref.parent,ids:ref.ids,target:ref.target}
   })
  }
  for(const key of [...Object.values(indexStore.compound),'fkGroups']){
   if(t[key]==null)continue
   if(!Array.isArray(t[key]))invalid()
   const seen=new Set()
   for(const group of t[key]){
    if(!Array.isArray(group)||group.length<2||new Set(group).size!==group.length)invalid()
    for(const n of group){
     if(!Number.isSafeInteger(n)||!cols[n])invalid()
     if(key==='fkGroups'&&(!cols[n].ref||seen.has(n)||cols[n].ref[0]!==cols[group[0]].ref[0]))invalid()
     seen.add(n)
    }
   }
   if(t[key].length)table[key]=t[key]
  }
  if(t.uniqueNames!=null){
   if(typeof t.uniqueNames!=='object'||Array.isArray(t.uniqueNames))invalid()
   const allowed=new Set(table.uniqueGroups?.map(g=>g.join(',')))
   table.uniqueNames={}
   for(const [key,name] of Object.entries(t.uniqueNames)){
    if(!allowed.has(key)||!validText(name))invalid()
    table.uniqueNames[key]=name
   }
  }
  if(t.hidden===true)table.hidden=true
  if(t.demo===true&&t.cols[0].pk===undefined){
   table.demo=true
   delete table.cols[0].pk
  }
  return table
 })
 const notes=[]
 if(data.notes!=null){
  if(!Array.isArray(data.notes))invalid()
  const noteIds=new Set()
  for(const n of data.notes){
   if(!n||!Number.isSafeInteger(n.id)||noteIds.has(n.id)||!pos(n.x)||!pos(n.y)||typeof n.text!=='string')invalid()
   const color=Number.isInteger(n.color)&&n.color>=0&&n.color<5?n.color:0
   noteIds.add(n.id)
   notes.push({id:n.id,x:n.x,y:n.y,text:n.text.slice(0,10000),color})
  }
 }
 for(const edge of data.links){
  if(!Array.isArray(edge)||!(edge.length===4||edge.length===5&&['FK','FED'].includes(edge[4]))||!edge.slice(0,4).every(Number.isSafeInteger))invalid()
  const [a,i,b,j]=edge
  if(a===b&&(i===j||edge[4]!=='FK')||!ids.get(a)?.[i]||!ids.get(b)?.[j])invalid()
  if(edge[4]==='FK'){
   const ref=ids.get(b)[j].ref
   if(!ref||ref[0]!==a||ref[1]!==i)invalid()
  }
  if(edge[4]==='FED'){
   const group=indexStore.sharedKey(ids.get(a)[i])
   if(!group||group!==indexStore.sharedKey(ids.get(b)[j]))invalid()
  }
 }
 upgradeSampleKeys(tables,data.links)
 for(const t of tables){
  delete t.demo
  t.cols.forEach((c,i)=>{
   if(!c.ref)return
   if(!ids.get(c.ref[0])?.[c.ref[1]])invalid()
   if(c.ref[0]===t.id&&!data.links.some(edge=>edge[4]==='FK'&&sameLink(edge,t.id,i,...c.ref)))invalid()
  })
 }
 return {tables,links:data.links,notes}
}

// Per-row & per-cell key violation locator for highlighting bad rows inside Data Grid
function findKeyIssueRows(table,tables){
 const byRow=new Map()
 const addIssue=(rowIdx,colIds,msg)=>{
  let cellMap=byRow.get(rowIdx)
  if(!cellMap){cellMap=new Map();byRow.set(rowIdx,cellMap)}
  for(const c of colIds){
   let list=cellMap.get(c)
   if(!list){list=[];cellMap.set(c,list)}
   if(!list.includes(msg))list.push(msg)
  }
 }
 const checked=new Map(),alreadyRequired=new Set()
 for(const {kind,ids,unique,required} of indexStore.definitions(table)){
  if(!unique)continue
  const label=(kind==='UQ'?'UNIQUE':kind)+' ('+ids.map(i=>table.cols[i].name).join(', ')+')'
  const sig=ids.slice().sort((a,b)=>a-b).join(',')
  const old=checked.get(sig)
  if(required)ids.forEach(i=>alreadyRequired.add(i))
  if(old&&(!required||old.required))continue
  const seen=new Map()
  for(let r=0;r<table.rows.length;r++){
   const row=table.rows[r]
   const vals=ids.map(i=>row[i]?.trim()||'')
   if(vals.some(v=>!v)){
    if(required){
     const missingCols=ids.filter(i=>!(row[i]?.trim()))
     addIssue(r,missingCols.length?missingCols:ids,label+': Thiếu giá trị bắt buộc')
    }
    continue
   }
   if(old)continue
   const k=ids.length===1?vals[0]:JSON.stringify(vals)
   const firstRow=seen.get(k)
   if(firstRow===undefined)seen.set(k,r)
   else{
    addIssue(firstRow,ids,label+': Giá trị bị trùng lặp')
    addIssue(r,ids,label+': Trùng với dòng #'+(firstRow+1))
   }
  }
  checked.set(sig,{required})
 }
 table.cols.forEach((c,i)=>{
  if(c.notNull&&!alreadyRequired.has(i)){
   for(let r=0;r<table.rows.length;r++){
    if(!(table.rows[r][i]?.trim()))addIssue(r,[i],c.name+': Trống (vi phạm NOT NULL)')
   }
  }
  if(!c.fk||!c.ref)return
  const parent=tables.find(t=>t.id===c.ref[0])
  if(!parent?.cols[c.ref[1]])return
  const group=foreignGroup(table,i)
  if(i!==group[0])return
  const targets=group.map(n=>table.cols[n].ref[1])
  const parentKeys=indexStore.lookup(parent,targets)
  const label=group.length===1?parent.name+'.'+parent.cols[targets[0]].name:parent.name+' ('+targets.map(n=>parent.cols[n].name).join(', ')+')'
  for(let r=0;r<table.rows.length;r++){
   const vals=group.map(n=>table.rows[r][n]?.trim()||'')
   if(vals.some(v=>!v))continue
   if(parentKeys.first(vals)<0)addIssue(r,group,'FK không tồn tại bên '+label)
  }
 })
 return {totalRows:byRow.size,byRow}
}

// Batch data cleaning transformations (immutable, returns new rows + stats)
function cleanTableData(table,action,opts={}){
 const colIdx=opts.colIndex!=null&&opts.colIndex>=0?+opts.colIndex:-1
 const targetCols=colIdx>=0?[colIdx]:table.cols.map((_,i)=>i)
 let changed=0
 if(action==='trim'){
  const rows=table.rows.map(r=>{
   let mod=false
   const copy=r.slice()
   for(const i of targetCols){
    const old=copy[i]??'',trimmed=old.trim()
    if(trimmed!==old){copy[i]=trimmed;mod=true}
   }
   if(mod)changed++
   return mod?copy:r
  })
  return {rows,changed,message:'Đã cắt khoảng trắng thừa trên '+changed.toLocaleString('vi-VN')+' dòng.'}
 }
 if(action==='removeEmpty'){
  const rows=table.rows.filter(r=>{
   const keep=targetCols.some(i=>Boolean(r[i]?.trim()))
   if(!keep)changed++
   return keep
  })
  return {rows,changed,message:'Đã xóa '+changed.toLocaleString('vi-VN')+' dòng trống.'}
 }
 if(action==='dedupe'){
  const seen=new Set()
  const rows=table.rows.filter(r=>{
   const key=JSON.stringify(targetCols.map(i=>r[i]?.trim()||''))
   if(seen.has(key)){changed++;return false}
   seen.add(key);return true
  })
  return {rows,changed,message:'Đã loại bỏ '+changed.toLocaleString('vi-VN')+' dòng trùng lặp.'}
 }
 if(action==='fillEmpty'){
  const fill=String(opts.fillValue??'')
  const rows=table.rows.map(r=>{
   let mod=false
   const copy=r.slice()
   for(const i of targetCols){
    if(!(copy[i]?.trim())){copy[i]=fill;mod=true}
   }
   if(mod)changed++
   return mod?copy:r
  })
  return {rows,changed,message:'Đã điền giá trị cho '+changed.toLocaleString('vi-VN')+' dòng có ô trống.'}
 }
 if(action==='replace'){
  const findStr=String(opts.findValue??'')
  if(!findStr)return {rows:table.rows,changed:0,message:'Chưa nhập chuỗi cần tìm.'}
  const repStr=String(opts.replaceValue??'')
  const re=opts.ignoreCase?new RegExp(findStr.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi'):null
  const rows=table.rows.map(r=>{
   let mod=false
   const copy=r.slice()
   for(const i of targetCols){
    const old=copy[i]??''
    const next=re?old.replace(re,repStr):old.replaceAll(findStr,repStr)
    if(next!==old){copy[i]=next;mod=true}
   }
   if(mod)changed++
   return mod?copy:r
  })
  return {rows,changed,message:'Đã thay thế trên '+changed.toLocaleString('vi-VN')+' dòng.'}
 }
 if(action==='case'){
  const mode=opts.caseMode||'upper'
  const toTitle=s=>s.toLowerCase().replace(/(?:^|\s)\S/gu,ch=>ch.toUpperCase())
  const rows=table.rows.map(r=>{
   let mod=false
   const copy=r.slice()
   for(const i of targetCols){
    const old=copy[i]??''
    if(!old)continue
    const next=mode==='upper'?old.toUpperCase():mode==='lower'?old.toLowerCase():toTitle(old)
    if(next!==old){copy[i]=next;mod=true}
   }
   if(mod)changed++
   return mod?copy:r
  })
  return {rows,changed,message:'Đã chuẩn hóa chữ trên '+changed.toLocaleString('vi-VN')+' dòng.'}
 }
 return {rows:table.rows,changed:0,message:'Không có thay đổi.'}
}

// Parse JSON array, wrapped API JSON ({data:[...]}), or NDJSON/JSONL into {cols, rows}
function parseJSONData(raw,opts={}){
 const trimmed=raw.replace(/^\uFEFF/,'').trim()
 if(!trimmed)throw Error('Tệp JSON trống')
 let records=[]
 const maxRows=Number.isFinite(opts.maxRows)&&opts.maxRows>=0?opts.maxRows:Infinity
 if(trimmed.startsWith('[')||trimmed.startsWith('{')){
  let parsed
  try{parsed=JSON.parse(trimmed)}
  catch{
   const lines=trimmed.split(/\r?\n/)
   for(const line of lines){
    const s=line.trim()
    if(!s)continue
    records.push(JSON.parse(s))
    if(records.length>=maxRows)break
   }
  }
  if(parsed!==undefined){
   if(parsed?.format==='DataMap/1')throw Error('IS_DATAMAP_PROJECT')
   if(Array.isArray(parsed)){
    if(parsed.length&&Array.isArray(parsed[0]))return buildColsFromRows(parsed.map(r=>r.map(v=>v==null?'':typeof v==='object'?JSON.stringify(v):String(v))),opts)
    records=parsed.slice(0,maxRows)
   }else if(parsed&&typeof parsed==='object'){
    const arrKey=['data','rows','items','results','records'].find(k=>Array.isArray(parsed[k]))
    if(arrKey)records=parsed[arrKey].slice(0,maxRows)
    else records=[parsed]
   }
  }
 }else{
  for(const line of trimmed.split(/\r?\n/)){
   const s=line.trim()
   if(!s)continue
   records.push(JSON.parse(s))
   if(records.length>=maxRows)break
  }
 }
 if(!records.length)throw Error('Không tìm thấy bản ghi nào trong tệp JSON.')
 const keys=[],keySet=new Set()
 for(const rec of records){
  if(rec&&typeof rec==='object'&&!Array.isArray(rec)){
   for(const k of Object.keys(rec))if(!keySet.has(k)){keySet.add(k);keys.push(k)}
  }
 }
 if(!keys.length)throw Error('Cấu trúc JSON không phải danh sách bản ghi.')
 const rows=records.map(rec=>keys.map(k=>{
  const v=rec?.[k]
  return v==null?'':typeof v==='object'?JSON.stringify(v):String(v)
 }))
 const sampleLimit=Math.min(rows.length,500)
 const cols=keys.map((name,i)=>{
  const vals=[]
  for(let r=0;r<sampleLimit;r++){const v=rows[r][i]?.trim();if(v)vals.push(v)}
  return {name,type:inferType(vals)}
 })
 return {cols,rows}
}

// Zero-dependency .xlsx multi-sheet parser using Web API DecompressionStream('deflate-raw')
function decodeXMLEntities(s){
 return s.replace(/&(?:#(\d+)|#x([0-9a-fA-F]+)|(amp|lt|gt|quot|apos));/g,(_,dec,hex,named)=>{
  if(dec)return String.fromCodePoint(+dec)
  if(hex)return String.fromCodePoint(parseInt(hex,16))
  return {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}[named]||_
 })
}
function excelSerialToDate(serial){
 const days=Math.floor(serial)
 const utcDays=days-(days>59?25569:25568)
 const ms=utcDays*86400000+Math.round((serial-days)*86400000)
 const d=new Date(ms)
 if(Number.isNaN(d.getTime()))return String(serial)
 const iso=d.toISOString()
 return serial%1===0?iso.slice(0,10):iso.slice(0,19).replace('T',' ')
}
async function inflateRawBytes(bytes){
 if(typeof DecompressionStream==='undefined'&&typeof require==='function'){
  return new Uint8Array(require('node:zlib').inflateRawSync(bytes))
 }
 const ds=new DecompressionStream('deflate-raw')
 const writer=ds.writable.getWriter()
 writer.write(bytes).catch(()=>{})
 writer.close().catch(()=>{})
 const chunks=[]
 const reader=ds.readable.getReader()
 let total=0
 while(true){
  const {done,value}=await reader.read()
  if(done)break
  chunks.push(value);total+=value.byteLength
 }
 const out=new Uint8Array(total)
 let offset=0
 for(const c of chunks){out.set(c,offset);offset+=c.byteLength}
 return out
}
async function unzipEntries(buffer){
 const u8=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer)
 const dv=new DataView(u8.buffer,u8.byteOffset,u8.byteLength)
 let eocd=-1
 for(let i=u8.length-22;i>=Math.max(0,u8.length-65558);i--){
  if(dv.getUint32(i,true)===0x06054b50){eocd=i;break}
 }
 if(eocd<0)throw Error('Tệp .xlsx không đúng định dạng ZIP.')
 const count=dv.getUint16(eocd+10,true)
 let cdPos=dv.getUint32(eocd+16,true)
 const dec=new TextDecoder('utf-8')
 const files=new Map()
 for(let n=0;n<count;n++){
  if(dv.getUint32(cdPos,true)!==0x02014b50)break
  const method=dv.getUint16(cdPos+10,true)
  const compSize=dv.getUint32(cdPos+20,true)
  const nameLen=dv.getUint16(cdPos+28,true)
  const extraLen=dv.getUint16(cdPos+30,true)
  const commentLen=dv.getUint16(cdPos+32,true)
  const localOffset=dv.getUint32(cdPos+42,true)
  const name=dec.decode(u8.subarray(cdPos+46,cdPos+46+nameLen))
  cdPos+=46+nameLen+extraLen+commentLen
  const lNameLen=dv.getUint16(localOffset+26,true)
  const lExtraLen=dv.getUint16(localOffset+28,true)
  const dataStart=localOffset+30+lNameLen+lExtraLen
  const slice=u8.subarray(dataStart,dataStart+compSize)
  files.set(name,{method,slice})
 }
 async function readText(name){
  const entry=files.get(name)
  if(!entry)return null
  const raw=entry.method===0?entry.slice:entry.method===8?await inflateRawBytes(entry.slice):null
  if(!raw)throw Error('Phương thức nén ZIP không được hỗ trợ trong '+name)
  return dec.decode(raw)
 }
 return {files,readText}
}
function colLettersToIndex(ref){
 let col=0
 for(let i=0;i<ref.length;i++){
  const code=ref.charCodeAt(i)
  if(code>=65&&code<=90)col=col*26+(code-64)
  else if(code>=97&&code<=122)col=col*26+(code-96)
  else break
 }
 return col>0?col-1:0
}
async function parseXLSX(arrayBuffer,opts={}){
 const {files,readText}=await unzipEntries(arrayBuffer)
 const shared=[]
 const ssXml=await readText('xl/sharedStrings.xml')
 if(ssXml){
  const siRe=/<si\b[^>]*>([\s\S]*?)<\/si>/g
  let m
  while((m=siRe.exec(ssXml))){
   const tRe=/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g
   let parts='',tm
   while((tm=tRe.exec(m[1])))parts+=decodeXMLEntities(tm[1])
   shared.push(parts)
  }
 }
 const dateStyles=new Set()
 const stylesXml=await readText('xl/styles.xml')
 if(stylesXml){
  const customDates=new Set()
  const fmtRe=/<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g
  let fm
  while((fm=fmtRe.exec(stylesXml))){
   const code=decodeXMLEntities(fm[2]).replace(/\[[^\]]*\]/g,'').replace(/"[^"]*"/g,'')
   if(/[dmyhs]/i.test(code)&&!/[#0]/.test(code))customDates.add(+fm[1])
  }
  const xfsSection=/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml)?.[1]||''
  const xfRe=/<xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/g
  let xm,xfIdx=0
  while((xm=xfRe.exec(xfsSection))){
   const idMatch=/numFmtId="(\d+)"/.exec(xm[1])
   const id=idMatch?+idMatch[1]:0
   if((id>=14&&id<=22)||(id>=45&&id<=47)||customDates.has(id))dateStyles.add(xfIdx)
   xfIdx++
  }
 }
 const relMap=new Map()
 const relsXml=await readText('xl/_rels/workbook.xml.rels')
 if(relsXml){
  const relRe=/<Relationship\b[^>]*>/g
  let rm
  while((rm=relRe.exec(relsXml))){
   const id=/\bId="([^"]+)"/.exec(rm[0])?.[1]
   const target=/\bTarget="([^"]+)"/.exec(rm[0])?.[1]
   if(id&&target)relMap.set(id,target.startsWith('/')?target.slice(1):target.startsWith('xl/')?target:'xl/'+target.replace(/^\.\//,''))
  }
 }
 const sheetDefs=[]
 const wbXml=await readText('xl/workbook.xml')
 if(wbXml){
  const shRe=/<sheet\b[^>]*>/g
  let sm
  while((sm=shRe.exec(wbXml))){
   const state=/\bstate="([^"]+)"/.exec(sm[0])?.[1]
   if(state==='veryHidden')continue
   const name=decodeXMLEntities(/\bname="([^"]+)"/.exec(sm[0])?.[1]||'Sheet')
   const rid=/\br:id="([^"]+)"/.exec(sm[0])?.[1]
   const path=rid&&relMap.get(rid)
   if(path)sheetDefs.push({name,path})
  }
 }
 if(!sheetDefs.length){
  for(const k of files.keys())if(/^xl\/worksheets\/sheet\d+\.xml$/i.test(k))sheetDefs.push({name:k.split('/').pop().replace(/\.xml$/i,''),path:k})
 }
 const stopAt=Number.isFinite(opts.maxRows)&&opts.maxRows>=0?opts.maxRows+(opts.hasHeader===false?0:1)+Math.max(0,opts.skipRows||0):Infinity
 const tablesOut=[]
 for(const {name,path} of sheetDefs){
  const xml=await readText(path)
  if(!xml)continue
  const rawRows=[]
  const rowRe=/<row\b[^>]*>([\s\S]*?)<\/row>/g
  let rm
  while((rm=rowRe.exec(xml))){
   if(rawRows.length>=stopAt)break
   const row=[],cellRe=/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
   let cm,nextCol=0,hasVal=false
   while((cm=cellRe.exec(rm[1]))){
    const attrs=cm[1],inner=cm[2]||''
    const ref=/\br="([A-Za-z]+)\d+"/.exec(attrs)?.[1]
    const colIdx=ref?colLettersToIndex(ref):nextCol
    nextCol=colIdx+1
    while(row.length<colIdx)row.push('')
    const type=/\bt="([^"]+)"/.exec(attrs)?.[1]||''
    const styleIdx=+(/\bs="(\d+)"/.exec(attrs)?.[1]||-1)
    let val=''
    if(type==='inlineStr'){
     const tRe=/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g
     let tm
     while((tm=tRe.exec(inner)))val+=decodeXMLEntities(tm[1])
    }else{
     const vRaw=/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(inner)?.[1]
     if(vRaw!==undefined){
      const decoded=decodeXMLEntities(vRaw)
      if(type==='s')val=shared[+decoded]??''
      else if(type==='b')val=decoded==='1'?'true':'false'
      else if((!type||type==='n')&&dateStyles.has(styleIdx)&&/^-?\d+(\.\d+)?$/.test(decoded))val=excelSerialToDate(+decoded)
      else val=decoded
     }
    }
    if(val!=='')hasVal=true
    row[colIdx]=val
   }
   if(hasVal)rawRows.push(row)
  }
  if(!rawRows.length)continue
  try{
   const built=buildColsFromRows(rawRows,opts)
   tablesOut.push({name,...built})
  }catch{}
 }
 if(!tablesOut.length)throw Error('Tệp Excel không có dữ liệu bảng hợp lệ.')
 return tablesOut
}

// The parser is also exercised with Node's built-in test runner.
if(typeof module!=='undefined')module.exports={parseCSV,createCSVChunkParser,parseJSONData,parseXLSX,findKeyIssueRows,cleanTableData,inferType,compare,matchComparedRows,BLANK_KEY,parseDateValue,toCSV,exportSQL,exportMermaid,linkCardinality,profileTable,suggestRelationships,remapColumns,examples,federatedExamples,parseProject,syncKeyLinks,checkKeys,upgradeSampleKeys,sameLink}
