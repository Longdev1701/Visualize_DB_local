'use strict'

// Column positions are stable in DataMap. Keep the descriptors serializable
// and the lookup maps separate from the diagram and its JSON backups.
function makeDataIndexes(){
 const types=[
  ['pk','PK','Khóa chính','Chọn nhiều cột PK để tạo một khóa chính ghép.'],
  ['fk','FK','Khóa ngoại','Chọn bảng và cột đích để tạo liên kết.'],
  ['unique','UQ','Duy nhất','Kiểm tra giá trị trùng, bỏ qua ô trống.'],
  ['idx','IDX','Chỉ mục','Tăng tốc tra cứu bằng giá trị. Cho phép trùng.'],
  ['ak','AK','Khóa thay thế','Mã định danh khác PK, đủ giá trị và không trùng.'],
  ['fed','FED','Khóa liên nguồn','Nhóm mã chung, ghép nguồn với ID hoặc chỉ gắn nhãn.'],
  ['ck','CK','Khóa ứng viên','Đánh dấu bộ cột có thể làm khóa chính. Kiểm tra trống và trùng.'],
  ['nk','NK','Khóa tự nhiên','Định danh bằng thuộc tính nghiệp vụ. Kiểm tra trống và trùng.'],
  ['sk','SK','Khóa đại diện','Mã định danh nhân tạo. Kiểm tra trống và trùng, giữ nguyên dữ liệu.']
 ]
 const compound={UQ:'uniqueGroups',AK:'akGroups',CK:'ckGroups',NK:'nkGroups'}
 const same=(a,b)=>a.length===b.length&&a.every((id,i)=>id===b[i])
 const equivalent=(a,b)=>a.length===b.length&&a.every(id=>b.includes(id))
 function primary(t){
  const pk=t.cols.flatMap((c,i)=>c.pk?[i]:[])
  return t.primaryOrder&&equivalent(pk,t.primaryOrder)?t.primaryOrder:pk
 }
 function definitions(t){
  const defs=[]
  function add(kind,ids,name='',unique=false,required=false){
   defs.push({kind,ids,name,unique,required})
  }
  const pk=primary(t)
  if(pk.length)add('PK',pk,'',true,true)
  for(const [role,kind] of types){
   if(!['UQ','AK','CK','NK','SK'].includes(kind))continue
   t.cols.forEach((c,i)=>{if(c[role])add(kind,[i],c.uniqueName&&kind==='UQ'?c.uniqueName:'',true,kind!=='UQ')})
   if(!compound[kind])continue
   for(const ids of t[compound[kind]]||[]){
    const name=kind==='UQ'&&t.uniqueNames?.[ids.join(',')]
    add(kind,ids,name||'',true,kind!=='UQ')
   }
  }
  t.cols.forEach((c,i)=>{
   if(c.fed?.mode==='source'&&Number.isInteger(c.fed.source)&&c.fed.source!==i&&t.cols[c.fed.source])add('FED',[c.fed.source,i],'',true,true)
   if(c.fed?.mode==='shared'&&c.fed.group?.trim())add('FED',[i],c.fed.group)
   if(c.idx)add('IDX',[i],c.indexName||'')
  })
  for(const index of t.indexes||[])add('IDX',index.ids,index.name)
  t.cols.forEach((c,i)=>{
   if(!c.fk)return
   const group=t.fkGroups?.find(g=>g.includes(i))||t.pendingRefs?.find(g=>g.ids.includes(i))?.ids
   if(!group||i===group[0])add('FK',group||[i])
  })
  if(t.sqlKeys?.length){
   const names=new Map()
   for(const k of t.sqlKeys)if(k.kind==='PK'||k.kind==='FK')names.set(signature(k),k.name)
   for(const d of defs)if(d.kind==='PK'||d.kind==='FK')d.name=names.get(signature(d))||''
  }
  return defs
 }
 // Declarations keep their SQL order and names, even when two physical
 // indexes share one local lookup. Keys removed in the editor stay only
 // in the original DDL. Display-only entries never enter choose()/unique().
 const signature=d=>d.kind+'|'+d.ids.join(',')
 function reconcileSQL(t,previous){
  if(!t.sqlKeys?.length)return
  const active=new Set(definitions(t).map(signature))
  t.sqlKeys=t.sqlKeys.filter(key=>{
   if(key.displayOnly)return true
   if(!active.has(signature(key)))return false
   if(key.kind!=='FK')return true
   if(t.pendingRefs?.some(r=>same(r.ids,key.ids)))return true
   return key.ids.every(i=>{
    const ref=t.cols[i].ref,old=previous?.cols[i]?.ref
    return ref&&(!old||same(ref,old))
   })
  })
 }
 function schema(t,lookup=()=>null){
  const defs=definitions(t)
  const active=new Set(defs.map(signature))
  const declared=(t.sqlKeys||[]).filter(k=>k.displayOnly||active.has(signature(k)))
  const covered=new Set(declared.filter(k=>!k.displayOnly).map(signature))
  const entries=declared.concat(defs.filter(d=>!covered.has(signature(d))))
  const names=ids=>ids.map(i=>t.cols[i].name)
  return entries.map(entry=>{
   const {kind,ids,name,parts}=entry
   const isIndex=kind==='IDX'||!!entry.asIndex
   const fields=parts?parts.map(p=>p.expr||t.cols[p.id].name+(p.suffix?(p.suffix.startsWith('(')?'':' ')+p.suffix:'')):names(ids)
   let target=''
   if(kind==='FK'){
    const refs=ids.map(i=>t.cols[i].ref)
    const parent=refs[0]&&lookup(refs[0][0])
    const pending=t.pendingRefs?.find(r=>same(r.ids,ids))
    if(parent&&refs.every(r=>r?.[0]===parent.id))target=parent.name+' ('+refs.map(r=>parent.cols[r[1]].name).join(', ')+')'
    else if(pending)target=pending.parent+(pending.target?' ('+pending.target.join(', ')+')':'')+' · Chờ bảng đích'
    else target='Chưa chọn cột đích'
   }
   const flavor=entry.flavor||''
   const description=[
    flavor&&!['INDEX','KEY','PRIMARY KEY','UNIQUE'].includes(flavor)?flavor:'',
    entry.method?'USING '+entry.method:'',
    fields.length&&kind!=='CHECK'?'('+fields.join(', ')+')':'',
    target?'→ '+target:'',
    entry.extra||''
   ].filter(Boolean).join(' ')
   return {kind,ids,name,isIndex,description,displayOnly:!!entry.displayOnly,comment:entry.sqlComment||''}
  })
 }
 // An exact composite index can service all permutations of its columns.
 // Only the leading columns are eligible for a partial lookup.
 function choose(t,available,full=false,hints=null){
  let best
  for(const def of definitions(t)){
   const ids=[]
   for(const id of def.ids){
    if(!available.includes(id))break
    ids.push(id)
   }
   if(!ids.length||full&&ids.length!==available.length)continue
   // A single probe on a complete unique key usually narrows the search
   // further than an unrelated multi-column index (e.g. city + status).
   const complete=ids.length===def.ids.length
   const single=complete&&def.unique&&(!hints||ids.every(i=>hints.get(i).values.length===1))
   const score=single?-ids.length:ids.length*4+(complete?2:0)+(def.unique?1:0)
   if(!best||single&&!best.single||single===best.single&&score>best.score)best={...def,used:ids,single,score}
  }
  return best
 }
 function unique(t,ids){
  return definitions(t).some(d=>d.unique&&equivalent(d.ids,ids))
 }
 function sharedKey(c){
  return c?.fed?.mode==='shared'?c.fed.group.trim().normalize('NFC').toLowerCase():''
 }
 function federations(tables){
  const groups=new Map()
  for(const t of tables)t.cols.forEach((c,i)=>{
   const group=sharedKey(c)
   if(!group)return
   if(!groups.has(group))groups.set(group,[])
   groups.get(group).push({table:t,index:i})
  })
  return groups
 }
 function federatedCounts(members){
  const groups=new Map()
  members.forEach(({table,index},n)=>{
   const map=lookup(table,[index])
   for(const [value,count] of map.counts()){
    if(!groups.has(value))groups.set(value,[value,...members.map(()=>0)])
    groups.get(value)[n+1]=count
   }
  })
  return [...groups.values()]
 }

 // Rows are immutable between writes. A new array (or appending rows within
 // the same SQL batch) automatically invalidates all lookup positions.
 const cache=new WeakMap()
 const empty=[]
 function lookup(t,ids,mode='trim',convert=null,persistent=true){
  const rows=t.rows
  let state=cache.get(rows)
  if(!state||state.length!==rows.length){
   state={length:rows.length,maps:new Map()}
   if(persistent)cache.set(rows,state)
  }
  const signature=mode+'|'+ids.join(',')+(convert?'|'+ids.map(i=>t.cols[i].type).join(','):'')
  const maps=state.maps
  if(persistent&&maps.has(signature)){
   const found=maps.get(signature)
   maps.delete(signature);maps.set(signature,found)
   return {...found,reused:true}
  }
  const types=ids.map(i=>t.cols[i]?.type)
  function normalize(v,n){
   if(v==null||v==='')return ''
   if(convert)return convert(v,types[n])
   return mode==='trim'?v.trim():v
  }
  function key(values,isRow){
   if(ids.length===1)return normalize(values[isRow?ids[0]:0],0)
   const parts=[]
   for(let n=0;n<ids.length;n++){
    const v=normalize(values[isRow?ids[n]:n],n)
    if(!v)return ''
    parts.push(v)
   }
   return JSON.stringify(parts)
  }
  const buckets=new Map()
  let blanks=0,repeated=0
  for(let n=0;n<rows.length;n++){
   const value=key(rows[n],true)
   if(!value){blanks++;continue}
   const prev=buckets.get(value)
   if(prev===undefined)buckets.set(value,n)
   else{
    repeated++
    if(typeof prev==='number')buckets.set(value,[prev,n])
    else prev.push(n)
   }
  }
  const item={
   blanks,repeated,distinct:buckets.size,reused:false,
   positions(values){
    const found=buckets.get(key(values,false))
    return found===undefined?empty:typeof found==='number'?[found]:found
   },
   first(values){
    const found=buckets.get(key(values,false))
    return found===undefined?-1:typeof found==='number'?found:found[0]
   },
   countKey(k){
    const v=buckets.get(k)
    return v===undefined?0:typeof v==='number'?1:v.length
   },
   *counts(){for(const [k,v] of buckets)yield [k,typeof v==='number'?1:v.length]}
  }
  if(persistent){
   // Bound memory on wide, frequently edited tables.
   const limit=Math.max(4,Math.min(32,Math.floor(1500000/Math.max(rows.length,1))))
   if(maps.size>=limit)maps.delete(maps.keys().next().value)
   maps.set(signature,item)
  }
  return item
 }
 function invalidate(t){cache.delete(t.rows)}
 return {types,compound,definitions,primary,choose,unique,same,equivalent,lookup,invalidate,sharedKey,federations,federatedCounts,schema,reconcileSQL}
}
const DataIndexes=makeDataIndexes()
if(typeof module!=='undefined')module.exports=DataIndexes
