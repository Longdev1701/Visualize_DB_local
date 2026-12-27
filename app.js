'use strict'
const $=id=>document.getElementById(id),board=$('board'),dialog=document.querySelector('dialog'),aside=document.querySelector('aside')
const clearWorkspace=$('clearWorkspace'),clearTarget=$('clearTarget')
const paths={
 index:'M4 5H7V8H4ZM4 11H7V14H4ZM4 17H7V20H4ZM11 6.5H20M11 12.5H20M11 18.5H20',
 compact:'M5 12H19M8 4L12 8L16 4M8 20L12 16L16 20',
 expand:'M5 12H19M8 7L12 3L16 7M8 17L12 21L16 17',
 sql:'M4 6C4 1 20 1 20 6S4 11 4 6ZM4 6V18C4 23 20 23 20 18V6M4 12C4 17 20 17 20 12',
 folder:'M2 6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2ZM2 10h20',
 download:'M12 3v13m-6-6 6 6 6-6M3 16v4h18v-4',
 trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
 panel:'M3 4H21V20H3ZM9 4V20',help:'M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12M9 9a3 3 0 1 1 5 2.2Q12 12 12 14M12 17h.01',
 upload:'M12 16V3M6 9l6-6 6 6M3 15v5h18v-5',layout:'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z',
 plus:'M4 12h16M12 4v16',minus:'M4 12h16',search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
 spark:'M10 3Q10 12 2 12Q10 12 10 21Q10 12 18 12Q10 12 10 3M19 2v6m-3-3h6',
 pointer:'M4 3l16 8-7 2-3 7Z',hand:'M7 12V5a1.6 1.6 0 0 1 3.2 0v5-7a1.6 1.6 0 0 1 3.2 0v7-5a1.6 1.6 0 0 1 3.2 0v6-3a1.6 1.6 0 0 1 3.2 0v7a7 7 0 0 1-7 7q-4 0-6-3l-4-6q-1-4 2-2L7 14Z',
 link:'M10 13a5 5 0 0 0 7 .2l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7-.2l-3 3a5 5 0 0 0 7 7l2-2',
 fit:'M3 9V4h6M15 4h6v5M21 15v5h-6M9 20H3v-5',table:'M3 4H21V20H3ZM3 9H21M3 14.5H21M9 9V20',
 check:'M20 7l-11 11-5-5',dots:'M5 12h.2M12 12h.2M19 12h.2',
 key:'M21 8a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 12l-9 9v-4m4 0h3M16 8h.1',
 TEXT:'M4 8V5h16v3M12 5v15M8 20h8',INT:'M10 3 6 21M18 3l-4 18M4 9h17M3 15h17',DATE:'M3 5h18v16H3ZM3 10h18M8 3v4M16 3v4',
 BOOL:'M8 6h8a6 6 0 0 1 0 12H8A6 6 0 0 1 8 6M8 11v2',
 eye:'M2 12Q12-4 22 12Q12 28 2 12M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 eyeOff:'M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10.7 10.7 0 0 1 12 5c5 0 9.3 3.1 10 7a11.6 11.6 0 0 1-4.1 5.2M6.2 6.2A11.4 11.4 0 0 0 2 12c.7 3.9 5 7 10 7a10.6 10.6 0 0 0 5.8-1.7',
 x:'M6 6l12 12M6 18 18 6',
 right:'M9 6l6 6-6 6',left:'M15 6l-6 6 6 6',
 undo:'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
 redo:'M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
 moon:'M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z',
 sun:'M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
 font:'M4 19L9 5l5 14M6 14h6M16 12h5M18.5 9.5v5',
 maximize:'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7',
 minimize:'M4 14h6v6M20 10h-6V4M10 14l-7 7M14 10l7-7',
 copy:'M9 9h10v10H9ZM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
 edit:'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z',
 refresh:'M21 12a9 9 0 1 1-2.6-6.4L21 8M21 3v5h-5',
 chart:'M4 20V10M10 20V4M16 20v-7M22 20H2',
 columns:'M3 4h18v16H3ZM9 4v16M15 4v16',
 up:'M6 15l6-6 6 6',down:'M6 9l6 6 6-6',
 sliders:'M4 7h10M18 7h2M14 5v4M4 17h4M12 17h8M8 15v4M4 12h14M20 12h0M18 10v4',
 note:'M5 3h10l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM14 3v6h6M8 13h8M8 17h5',
 filter:'M3 5h18l-7 8v5l-4 2v-7Z',
 pin:'M9 4h6l-1 6 3 3v2H7v-2l3-3ZM12 15v6',
 bolt:'M13 2 4 14h7l-1 8 9-12h-7Z',
 warn:'M12 3 2 20h20ZM12 9v5M12 17h.01',
 html:'M8 8l-5 4 5 4M16 8l5 4-5 4M13.5 5l-3 14'
}
const icon=(k,size=18)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${k==='dots'?3.6:1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]||paths.INT}"/></svg>`
document.querySelectorAll('[data-icon]').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon)))
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const lightPalette=[['#eeebff','#583fd6','#7d65ef'],['#def6f1','#08776e','#1da899'],['#ffeedf','#b45914','#eb9144'],['#e2efff','#285ec2','#5891ef'],['#fce7f1','#b33a75','#e66c9f']]
const darkPalette=[['#29234f','#cec3ff','#9e8aff'],['#143736','#7eeadd','#38ccb8'],['#3d2817','#ffc692','#f29e50'],['#182f52','#9dc5ff','#6ea6ff'],['#401f33','#ffb3d7','#f07ab2']]
const noteLight=['#fff8cc','#e8f8f3','#eef0ff','#ffeede','#fde8f2']
const noteDark=['#3a3314','#14362f','#24234a','#3c2717','#3d1e30']
const isDark=()=>document.documentElement.dataset.theme==='dark'
const paletteFor=()=>isDark()?darkPalette:lightPalette
const palette=lightPalette
const theme=t=>{let [bg,ink,tone]=paletteFor()[t.color]||paletteFor()[0];return `--bg:${bg};--ink:${ink};--tone:${tone}`}
let tables=[],links=[],notes=[],z=1,px=0,py=0,mode='pointer',pending=null,selected=null,drag=null,seq=4
const selectedIds=new Set()
let preview=false
let compact=false
let sidebarColorFilter=-1
let layoutSpacing='normal'
const records=new Map()
const sqlFolds=new WeakMap()
const expandedCells=new Set()
const cardFilters=new Map() // tableId -> { keysOnly: boolean, query: string, searchOpen: boolean }
const get=id=>tables.find(t=>t.id===+id),card=t=>$('t'+t.id)
const visibleTables=()=>tables.filter(t=>!t.hidden)
const fmt=n=>n.toLocaleString('vi-VN')
const fmtBytes=b=>b>=1048576?(b/1048576).toLocaleString('vi-VN',{maximumFractionDigits:1})+' MB':Math.max(1,Math.round(b/1024)).toLocaleString('vi-VN')+' KB'
const boxes=new WeakMap(),box=t=>boxes.get(t)
let frameMode='home'
let groupIds=[]
let timer

// Loading Progress & Cancel Overlay
let activeCancel=null
function showLoading(title,sub='',onCancel=null){
 activeCancel=onCancel
 $('loadingTitle').textContent=title
 $('loadingSub').textContent=sub
 $('loadingSub').hidden=!sub
 $('loadingBar').style.width='2%'
 $('loadingMeta').textContent='0%'
 $('loadingCancel').hidden=!onCancel
 $('loadingOverlay').hidden=false
}
function updateLoading(pct,metaText='',sub){
 if($('loadingOverlay').hidden)return
 if(pct!=null)$('loadingBar').style.width=Math.max(2,Math.min(100,pct))+'%'
 if(metaText)$('loadingMeta').textContent=metaText
 if(sub!==undefined){$('loadingSub').textContent=sub;$('loadingSub').hidden=!sub}
}
function hideLoading(){
 $('loadingOverlay').hidden=true
 activeCancel=null
}
$('loadingCancel').onclick=()=>{
 const fn=activeCancel
 hideLoading()
 fn?.()
}

// Theme & Font Scale preferences
function applyTheme(dark,persist=true){
 document.documentElement.dataset.theme=dark?'dark':'light'
 if(persist)try{localStorage.setItem('datamap-theme',dark?'dark':'light')}catch{}
 const btn=$('themeToggle')
 if(btn){
  btn.innerHTML=icon(dark?'sun':'moon')
  btn.title=dark?'Chuyển sang giao diện Sáng':'Chuyển sang giao diện Tối'
 }
}
const fontScales=['md','lg','xl']
const fontLabels={md:'Cỡ chữ: Vừa',lg:'Cỡ chữ: Lớn',xl:'Cỡ chữ: Rất lớn'}
function applyFontScale(scale){
 const s=fontScales.includes(scale)?scale:'md'
 document.documentElement.dataset.scale=s
 try{localStorage.setItem('datamap-scale',s)}catch{}
 const btn=$('fontSize')
 if(btn){
  btn.title=fontLabels[s]+' (bấm để đổi)'
  btn.classList.toggle('active',s!=='md')
 }
}
try{
 applyTheme(localStorage.getItem('datamap-theme')==='dark')
 applyFontScale(localStorage.getItem('datamap-scale')||'md')
}catch{applyTheme(false);applyFontScale('md')}

// Undo / Redo history (keeps row references intact when unmodified to save memory)
const undoStack=[],redoStack=[]
const MAX_HISTORY=50
function cloneSnapshot(){
 return {
  seq,
  notes:notes.map(n=>({...n})),
  links:links.map(e=>e.slice()),
  tables:tables.map(t=>{
   const copy={...t,cols:t.cols.map(c=>({...c,ref:c.ref?c.ref.slice():undefined,fed:c.fed?{...c.fed}:undefined,identity:c.identity?c.identity.slice():undefined,sqlExtras:c.sqlExtras?c.sqlExtras.slice():undefined}))}
   for(const k of ['primaryOrder','uniqueGroups','akGroups','ckGroups','nkGroups','fkGroups'])if(t[k])copy[k]=t[k].map(g=>Array.isArray(g)?g.slice():g)
   if(t.indexes)copy.indexes=t.indexes.map(x=>({ids:x.ids.slice(),name:x.name}))
   if(t.uniqueNames)copy.uniqueNames={...t.uniqueNames}
   if(t.pendingRefs)copy.pendingRefs=t.pendingRefs.map(r=>({...r,ids:r.ids.slice(),target:r.target?r.target.slice():null}))
   if(t.sqlKeys)copy.sqlKeys=t.sqlKeys.map(k=>({...k,ids:k.ids.slice(),parts:k.parts?k.parts.map(p=>({...p})):undefined}))
   if(t.sqlDDL)copy.sqlDDL=t.sqlDDL.slice()
   return copy
  })
 }
}
function updateHistoryButtons(){
 if($('undo'))$('undo').disabled=!undoStack.length
 if($('redo'))$('redo').disabled=!redoStack.length
}
function pushHistory(){
 undoStack.push(cloneSnapshot())
 if(undoStack.length>MAX_HISTORY)undoStack.shift()
 redoStack.length=0
 updateHistoryButtons()
}
function clearHistory(){
 undoStack.length=0;redoStack.length=0
 updateHistoryButtons()
}
function applySnapshot(snap){
 tables=snap.tables;links=snap.links;seq=snap.seq;notes=snap.notes||[]
 selected=null;selectedIds.clear()
 render(true);updateHistoryButtons()
}
function undo(){
 if(!undoStack.length)return
 redoStack.push(cloneSnapshot())
 applySnapshot(undoStack.pop())
 toast('Đã hoàn tác')
}
function redo(){
 if(!redoStack.length)return
 undoStack.push(cloneSnapshot())
 applySnapshot(redoStack.pop())
 toast('Đã làm lại')
}

function updateWorkspaceLabel(){
 const active=workspace.active()
 if($('workspaceName')&&active)$('workspaceName').textContent=active.name
}

function toast(s){$('toast').textContent=s;clearTimeout(timer);timer=setTimeout(()=>$('toast').textContent='',4500)}

let noteSaveTimer=null
function save(){
 return workspace.save(tables,links,seq,notes)
}
function saveDebounced(){
 clearTimeout(noteSaveTimer)
 noteSaveTimer=setTimeout(()=>save(),350)
}

function demo(){
 if(tables.length||notes.length)pushHistory()
 records.clear()
 tables=examples();links=[];notes=[];seq=4;arrange(false)
}

function arrange(recordUndo=true){
 if(recordUndo&&tables.length)pushHistory()
 render(true,true);home()
}

function moveCard(t,x,y){
 const b=box(t)
 b.x=x;b.y=y
 const el=card(t)
 if(el){el.style.left=x+'px';el.style.top=y+'px'}
}

function intersects(a,b,gap=0){
 return a.x<b.x+b.w+gap&&b.x<a.x+a.w+gap&&a.y<b.y+b.h+gap&&b.y<a.y+a.h+gap
}

function connectedOrder(list){
 if(list.length<=2)return list
 const adj=new Map(list.map(t=>[t.id,new Set()]))
 for(const [a,,b] of links){
  if(a===b||!adj.has(a)||!adj.has(b))continue
  adj.get(a).add(b);adj.get(b).add(a)
 }
 const byDegree=(a,b)=>adj.get(b.id).size-adj.get(a.id).size
 const pool=new Map([...list].sort(byDegree).map(t=>[t.id,t]))
 const order=[]
 while(pool.size){
  const hub=pool.values().next().value
  const cluster=[hub],queue=[hub]
  pool.delete(hub.id)
  for(const t of queue){
   const adjacent=[...adj.get(t.id)].map(id=>pool.get(id)).filter(Boolean).sort(byDegree)
   for(const next of adjacent){
    const i=cluster.indexOf(t)
    cluster.splice(i+(i<cluster.length/2?0:1),0,next)
    pool.delete(next.id);queue.push(next)
   }
  }
  order.push(...cluster)
 }
 return order
}

function layeredArrange(list,baseGapX,baseGapY){
 const byId=new Map(list.map(t=>[t.id,t]))
 const undir=new Map(list.map(t=>[t.id,new Set()]))
 const validLinks=[]
 for(const edge of links){
  const [a,,b]=edge
  if(a===b||!byId.has(a)||!byId.has(b))continue
  undir.get(a).add(b);undir.get(b).add(a)
  validLinks.push(edge)
 }
 const visited=new Set(),clusters=[],isolated=[]
 for(const t of list){
  if(visited.has(t.id))continue
  const comp=[],q=[t];visited.add(t.id)
  while(q.length){
   const cur=q.shift();comp.push(cur)
   for(const nbId of undir.get(cur.id))if(!visited.has(nbId)){visited.add(nbId);q.push(byId.get(nbId))}
  }
  if(comp.length===1)isolated.push(comp[0])
  else clusters.push(comp)
 }
 clusters.sort((a,b)=>b.length-a.length||a[0].id-b[0].id)
 const placed=new Map()
 let cursorY=0
 for(const comp of clusters){
  const compIds=new Set(comp.map(t=>t.id))
  const compEdges=validLinks.filter(([a,,b])=>compIds.has(a)&&compIds.has(b))
  const outAdj=new Map(comp.map(t=>[t.id,new Set()]))
  const inAdj=new Map(comp.map(t=>[t.id,new Set()]))
  const rawPairs=new Set()
  for(const [a,i,b,j] of compEdges){
   const ta=byId.get(a),tb=byId.get(b)
   let from=a,to=b
   if(tb.cols[j]?.ref?.[0]===a){from=a;to=b}
   else if(ta.cols[i]?.ref?.[0]===b){from=b;to=a}
   else if(undir.get(b).size>undir.get(a).size){from=b;to=a}
   rawPairs.add(from+'->'+to)
  }
  const tempOut=new Map(comp.map(t=>[t.id,[]]))
  for(const k of rawPairs){const [u,v]=k.split('->').map(Number);tempOut.get(u).push(v)}
  const color=new Map(),back=new Set()
  const dfs=u=>{
   color.set(u,1)
   for(const v of tempOut.get(u)){
    const st=color.get(v)||0
    if(st===1)back.add(u+'->'+v)
    else if(st===0)dfs(v)
   }
   color.set(u,2)
  }
  for(const t of [...comp].sort((a,b)=>tempOut.get(b.id).length-tempOut.get(a.id).length||a.id-b.id))if(!color.get(t.id))dfs(t.id)
  for(const k of rawPairs){
   if(back.has(k))continue
   const [u,v]=k.split('->').map(Number)
   if(u!==v){outAdj.get(u).add(v);inAdj.get(v).add(u)}
  }
  const indeg=new Map(comp.map(t=>[t.id,inAdj.get(t.id).size]))
  const topo=[],q=comp.filter(t=>indeg.get(t.id)===0).map(t=>t.id)
  while(q.length){
   const u=q.shift();topo.push(u)
   for(const v of outAdj.get(u)){const d=indeg.get(v)-1;indeg.set(v,d);if(d===0)q.push(v)}
  }
  for(const t of comp)if(!topo.includes(t.id))topo.push(t.id)
  const layerOf=new Map()
  for(const u of topo){
   let lv=0
   for(const p of inAdj.get(u))lv=Math.max(lv,(layerOf.get(p)??0)+1)
   layerOf.set(u,lv)
  }
  for(const u of topo){
   if(inAdj.get(u).size===0&&outAdj.get(u).size>0){
    const minC=Math.min(...[...outAdj.get(u)].map(c=>layerOf.get(c)))
    if(Number.isFinite(minC)&&minC>1)layerOf.set(u,minC-1)
   }
  }
  const minL=Math.min(...layerOf.values()),maxL=Math.max(...layerOf.values())-minL
  const layers=Array.from({length:maxL+1},()=>[])
  for(const t of comp){const lv=layerOf.get(t.id)-minL;layerOf.set(t.id,lv);layers[lv].push(t)}
  for(const row of layers)row.sort((a,b)=>undir.get(b.id).size-undir.get(a.id).size||a.id-b.id)
  const indexMap=()=>{const m=new Map();for(const r of layers)r.forEach((t,i)=>m.set(t.id,i));return m}
  for(let sweep=0;sweep<6;sweep++){
   for(let l=1;l<layers.length;l++){
    const idx=indexMap(),wt=new Map()
    layers[l].forEach((t,pos)=>{
     const nbs=[...undir.get(t.id)].filter(id=>layerOf.get(id)===l-1)
     wt.set(t.id,nbs.length?nbs.reduce((s,id)=>s+idx.get(id),0)/nbs.length:pos)
    })
    layers[l].sort((a,b)=>wt.get(a.id)-wt.get(b.id)||idx.get(a.id)-idx.get(b.id))
   }
   for(let l=layers.length-2;l>=0;l--){
    const idx=indexMap(),wt=new Map()
    layers[l].forEach((t,pos)=>{
     const nbs=[...undir.get(t.id)].filter(id=>layerOf.get(id)===l+1)
     wt.set(t.id,nbs.length?nbs.reduce((s,id)=>s+idx.get(id),0)/nbs.length:pos)
    })
    layers[l].sort((a,b)=>wt.get(a.id)-wt.get(b.id)||idx.get(a.id)-idx.get(b.id))
   }
  }
  const density=Array(Math.max(0,layers.length-1)).fill(0)
  for(const [a,,b] of compEdges){
   const lo=Math.min(layerOf.get(a),layerOf.get(b)),hi=Math.max(layerOf.get(a),layerOf.get(b))
   for(let k=lo;k<hi;k++)density[k]++
  }
  const widths=layers.map(r=>Math.max(260,...r.map(t=>box(t).w)))
  const heights=layers.map(r=>r.reduce((s,t,i)=>s+box(t).h+(i?baseGapY:0),0))
  const maxH=Math.max(200,...heights)
  let lx=0
  for(let l=0;l<layers.length;l++){
   let y=cursorY+Math.round((maxH-heights[l])/2)
   for(const t of layers[l]){
    const b=box(t)
    placed.set(t.id,{x:Math.round(lx+(widths[l]-b.w)/2),y:Math.round(y)})
    y+=b.h+baseGapY
   }
   lx+=widths[l]+baseGapX+(l<density.length?Math.min(180,Math.max(0,density[l]-2)*18):0)
  }
  cursorY+=maxH+baseGapY+48
 }
 if(isolated.length){
  const cols=Math.max(2,Math.min(4,Math.ceil(Math.sqrt(isolated.length*1.5))))
  let ix=0,iy=cursorY,col=0,rowH=0
  for(const t of isolated){
   const b=box(t)
   if(col>=cols){ix=0;iy+=rowH+baseGapY;col=0;rowH=0}
   placed.set(t.id,{x:Math.round(ix),y:Math.round(iy)})
   ix+=b.w+Math.round(baseGapX*.75);rowH=Math.max(rowH,b.h);col++
  }
 }
 return placed
}

function measureCards(repack=false,separate=false){
 const vis=visibleTables()
 const narrow=board.clientWidth<620
 const wideSpace=layoutSpacing==='wide'
 const gapX=compact?92:(wideSpace?196:Math.round(Math.min(180,Math.max(138,board.clientWidth*.125))))
 const gapY=compact?78:(wideSpace?114:104)
 const limit=narrow?1:Math.max(3,Math.ceil(Math.sqrt(Math.max(1,vis.length)*1.5)))
 const maxRowWidth=Math.max(board.clientWidth*1.24,limit*((compact?305:365)+gapX)-gapX)
 const fields=vis.map(t=>card(t).querySelector('.fields'))
 const scroll=fields.map(el=>el.scrollTop)
 for(const t of vis){
  const el=card(t)
  const cf=cardFilters.get(t.id)
  const activeFilter=cf&&(cf.keysOnly||cf.query)
  const richSchema=vis.length===1&&t.sqlKeys?.length>=4
  const split=!compact&&!activeFilter&&board.clientWidth>=760&&t.cols.length>=(richSchema?6:preview&&t.rows.length?11:14)
  el.classList.toggle('split',split)
  if(split)el.style.setProperty('--half',Math.ceil(t.cols.length/2))
 }
 if(!narrow&&vis.length>=2){
  const across=Math.min(3,vis.length)
  const cap=compact?420:Math.max(460,Math.min(640,Math.floor(board.clientWidth/across*1.32)))
  $('cards').style.setProperty('--card-limit',cap+'px')
 }else $('cards').style.removeProperty('--card-limit')
 for(const el of fields)el.parentElement.classList.remove('many')
 const overflow=fields.map(el=>compact&&el.scrollHeight>el.clientHeight+1)
 fields.forEach((el,i)=>el.parentElement.classList.toggle('many',overflow[i]))
 fields.forEach((el,i)=>{if(scroll[i])el.scrollTop=scroll[i]})
 for(const t of vis){
  const el=card(t)
  boxes.set(t,{x:t.x,y:t.y,w:el.offsetWidth,h:el.offsetHeight})
 }
 for(const t of tables)if(t.hidden&&!boxes.has(t))boxes.set(t,{x:t.x||0,y:t.y||0,w:300,h:200})
 if(!vis.length)return
 const occupied=[]
 const existing=repack?[]:vis.filter(t=>Number.isFinite(t.x)&&Number.isFinite(t.y))
 for(const t of existing.sort((a,b)=>a.x-b.x||a.y-b.y)){
  const rect=box(t)
  let hit
  while((hit=occupied.find(other=>intersects(rect,other,compact?26:78)))){
   if(Math.abs(rect.x-hit.x)<Math.min(rect.w,hit.w)*.52&&rect.y>hit.y)
    rect.y=hit.y+hit.h+gapY
   else rect.x=hit.x+hit.w+gapX
  }
  occupied.push(rect)
 }
 const incoming=existing.length?vis.filter(t=>!Number.isFinite(t.x)||!Number.isFinite(t.y)):vis
 const useLayered=!narrow&&incoming.length>=3&&links.some(([a,,b])=>a!==b&&incoming.some(t=>t.id===a)&&incoming.some(t=>t.id===b))
 if(incoming.length&&useLayered&&(repack||!existing.length)){
  const layered=layeredArrange(incoming,gapX,gapY)
  const baseY=occupied.length?Math.max(...occupied.map(b=>b.y+b.h))+Math.max(120,gapY):0
  for(const t of incoming){
   const pos=layered.get(t.id),rect=box(t)
   rect.x=pos.x;rect.y=pos.y+baseY
   t.x=rect.x;t.y=rect.y
   occupied.push(rect)
  }
 }else{
  let x=0,y=0,col=0
  if(separate&&occupied.length)y=Math.max(...occupied.map(b=>b.y+b.h))+Math.max(150,board.clientHeight*.41)
  for(const t of repack||separate?connectedOrder(incoming):incoming){
   const rect=box(t)
   while(true){
    if(col>=limit||x>0&&x+rect.w>maxRowWidth){
     x=0;col=0;y=Math.max(...occupied.map(b=>b.y+b.h))+gapY
    }
    rect.x=x;rect.y=y+(repack&&col%2&&!narrow?62:0)
    const hit=occupied.find(b=>intersects(rect,b,compact?52:96))
    if(!hit)break
    x=hit.x+hit.w+gapX;col++
   }
   t.x=rect.x;t.y=rect.y
   occupied.push(rect)
   x+=rect.w+gapX;col++
  }
 }
 for(const t of vis)moveCard(t,box(t).x,box(t).y)
}

function bounds(group=visibleTables()){
 const list=group.filter(t=>!t.hidden&&box(t))
 if(!list.length)return {x:0,y:0,w:320,h:200}
 const rects=list.map(box)
 const x=Math.min(...rects.map(b=>b.x)),y=Math.min(...rects.map(b=>b.y))
 return {x,y,w:Math.max(...rects.map(b=>b.x+b.w))-x,h:Math.max(...rects.map(b=>b.y+b.h))-y}
}

function fit(){
 frameMode='fit'
 frameTables(visibleTables())
}

function focusGroup(group){
 groupIds=group.map(t=>t.id)
 frameMode='group'
 frameTables(group.filter(t=>!t.hidden))
}

function frameTables(group){
 const vis=group.filter(t=>!t.hidden)
 if(!vis.length)return
 const {x,y,w,h}=bounds(vis),bw=board.clientWidth,bh=board.clientHeight
 const widthFit=Math.min(1,(bw-Math.min(56,bw*.09))/w)
 z=Math.max(.05,Math.min(widthFit,(bh-163)/h))
 px=(bw-w*z)/2-x*z;py=(bh-h*z)/2-y*z-5
 if(frameMode!=='fit'&&!compact&&z<.70&&widthFit>=.70){
  z=widthFit;px=(bw-w*z)/2-x*z;py=84-y*z
 }else if(frameMode!=='fit'&&!compact&&z<.70){
  const b=box(vis[0])
  z=Math.min(1,(bw-32)/b.w)
  px=(bw-Math.min(b.w*z,bw-48))/2-b.x*z
  py=Math.max(84,(bh-b.h*z)/2)-b.y*z
 }
 view()
}

function home(){
 frameMode='home'
 const vis=visibleTables()
 frameTables(vis)
 if(compact&&vis.length&&board.clientWidth<620&&z<.72){
  const b=box(vis[0])
  z=Math.min(1,(board.clientWidth-32)/b.w)
  px=(board.clientWidth-b.w*z)/2-b.x*z
  py=86-b.y*z
  view()
 }
}

let wasLodOverview=false
function view(){
 $('world').style.transform=`translate(${px}px,${py}px) scale(${z})`
 board.style.backgroundPosition=px+'px '+py+'px'
 board.style.backgroundSize=20*Math.max(.6,z)+'px '+20*Math.max(.6,z)+'px'
 $('scale').textContent=Math.round(z*100)+'%'
 const lod=z<0.46&&visibleTables().length>=4&&!preview
 if(lod!==wasLodOverview){
  wasLodOverview=lod
  board.classList.toggle('lod-overview',lod)
  draw()
  return
 }
 mini()
}

function mini(){
 const vis=visibleTables()
 if(!vis.length){$('map').setAttribute('hidden','');return}
 let {x,y,w,h}=bounds(vis),vx=-px/z,vy=-py/z,vw=board.clientWidth/z,vh=board.clientHeight/z
 const inside=vis.length===1&&x>=vx&&y>=vy&&x+w<=vx+vw&&y+h<=vy+vh
 $('map').toggleAttribute('hidden',inside)
 if(inside)return
 let l=Math.min(x,vx),u=Math.min(y,vy),a=Math.max(x+w,vx+vw)-l,b=Math.max(y+h,vy+vh)-u
 const f=Math.min(150/a,88/b),dx=(160-a*f)/2-l*f,dy=(96-b*f)/2-u*f
 const pal=paletteFor()
 const vpFill=isDark()?'#232842':'#f6f5ff'
 const vpStroke=isDark()?'#7d73cc':'#b8aff2'
 $('map').innerHTML=`<g transform="translate(${dx} ${dy}) scale(${f})"><rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" rx="34" fill="${vpFill}" stroke="${vpStroke}" stroke-width="${1/f}"/>${vis.map(t=>`<rect x="${box(t).x}" y="${box(t).y}" width="${box(t).w}" height="${box(t).h}" rx="22" fill="${pal[t.color][2]}" opacity=".7"/>`).join('')}</g>`
 $('map').onclick=e=>{
  frameMode='manual'
  const p=new DOMPoint(e.clientX,e.clientY).matrixTransform($('map').getScreenCTM().inverse())
  px=board.clientWidth/2-(p.x-dx)/f*z;py=board.clientHeight/2-(p.y-dy)/f*z;view()
 }
}

function zoom(n,x=board.clientWidth/2,y=board.clientHeight/2){
 frameMode='manual'
 n=Math.min(2.5,Math.max(.05,n));px=x-(x-px)*n/z;py=y-(y-py)*n/z;z=n;view()
}

function setMode(m){
 mode=m;pending=null
 for(const k of ['pointer','hand','connect']){
  $(k).classList.toggle('active',m===k)
  $(k).setAttribute('aria-pressed',String(m===k))
 }
 board.classList.toggle('connecting',m==='connect')
 document.querySelector('.picked')?.classList.remove('picked')
 $('hint').textContent=m==='connect'?'Chọn cột đầu tiên · Esc để hủy':''
}

function updateFocusDimming(){
 const visCount=visibleTables().length
 const focus=selectedIds.size>0&&visCount>=3
 const connected=new Set(selectedIds)
 if(focus){
  for(const [a,,b] of links){
   if(selectedIds.has(a))connected.add(b)
   if(selectedIds.has(b))connected.add(a)
  }
 }
 document.querySelectorAll('.card').forEach(el=>{
  const id=+el.dataset.id
  el.classList.toggle('selected',selectedIds.has(id))
  el.classList.toggle('dimmed',focus&&!connected.has(id))
 })
 document.querySelectorAll('.wire').forEach(el=>{
  const [a,,b]=links[+el.dataset.rel]||[]
  const active=selectedIds.has(a)||selectedIds.has(b)
  el.classList.toggle('highlight',focus&&active)
  el.classList.toggle('dimmed',focus&&!active)
 })
}

function select(t,additive=false){
 if(!t){
  selected=null;selectedIds.clear()
 }else if(additive){
  if(selectedIds.has(t.id)){
   selectedIds.delete(t.id)
   selected=selectedIds.size?[...selectedIds].at(-1):null
  }else{
   selectedIds.add(t.id);selected=t.id
  }
 }else{
  selectedIds.clear();selectedIds.add(t.id);selected=t.id
 }
 updateFocusDimming()
}

function sidebar(){
 $('count').textContent=tables.length;$('total').textContent=links.length
 $('demo').hidden=!tables.some(t=>t.demo)
 const usedColors=[...new Set(tables.map(t=>t.color))].sort()
 const hiddenCount=tables.filter(t=>t.hidden).length
 const gf=$('groupFilters')
 if(gf){
  if(usedColors.length>1||hiddenCount>0){
   const pal=paletteFor()
   gf.hidden=false
   gf.innerHTML=(usedColors.length>1?`<button type="button" class="grp-chip${sidebarColorFilter<0?' active':''}" data-color-filter="-1">Tất cả</button>`+
    usedColors.map(c=>`<button type="button" class="grp-swatch${sidebarColorFilter===c?' active':''}" data-color-filter="${c}" style="background:${pal[c][2]}" title="Lọc theo nhóm màu"></button>`).join(''):'')+
    (hiddenCount?`<button type="button" class="grp-chip show-all-btn" data-show-all title="Hiện lại ${hiddenCount} bảng đang ẩn">${icon('eye',13)} Hiện ${hiddenCount} ẩn</button>`:'')
  }else{
   gf.hidden=true
   sidebarColorFilter=-1
  }
 }
 const q=$('find').value.trim().toLowerCase()
 $('tables').innerHTML=tables.filter(t=>(sidebarColorFilter<0||t.color===sidebarColorFilter)&&(!q||[t.name,...t.cols.map(c=>c.name),...(t.sqlKeys||[]).map(k=>k.name),...(t.indexes||[]).map(k=>k.name),...t.cols.map(c=>c.indexName||c.uniqueName||'')].some(s=>s.toLowerCase().includes(q)))).map(t=>`<div class="list-row${t.hidden?' is-hidden':''}" style="${theme(t)}"><button class="list" data-id="${t.id}" title="${esc(t.name)} (${fmt(t.rows.length)} dòng · ${t.cols.length} cột)"><i class="badge">${icon('table')}</i><span class="tbl-name">${esc(t.name)}</span><small>${fmt(t.rows.length)}</small></button><button type="button" class="vis-btn" data-toggle-vis="${t.id}" title="${t.hidden?'Hiện bảng trên sơ đồ':'Ẩn tạm bảng khỏi sơ đồ'}">${icon(t.hidden?'eyeOff':'eye',15)}</button></div>`).join('')||'<p>Không có bảng phù hợp</p>'
 $('links').innerHTML=links.map(([a,i,b,j,kind],k)=>{
  const left=get(a),right=get(b)
  if(!left||!right)return ''
  const label=(t,c)=>`<span class="endpoint" title="${esc(t.name+'.'+t.cols[c].name)}"><i style="${theme(t)}"></i><span class="ep-text"><span class="ep-table">${esc(t.name)}</span><span class="ep-col">.${esc(t.cols[c].name)}</span></span></span>`
  return `<button class="rel" data-rel="${k}" title="Đối chiếu ${esc(left.name+'.'+left.cols[i].name)} ↔ ${esc(right.name+'.'+right.cols[j].name)}">${kind==='FED'?'<b class="key-badge fed">FED</b>':icon('link',16)}<span class="rel-endpoints">${label(left,i)}${label(right,j)}</span>${icon('right',15)}</button>`
 }).join('')||'<p>Chọn hai cột ở hai bảng để nối.</p>'
}

$('groupFilters').onclick=e=>{
 const cf=e.target.closest('[data-color-filter]')
 if(cf){sidebarColorFilter=+cf.dataset.colorFilter;sidebar();return}
 if(e.target.closest('[data-show-all]')){
  pushHistory()
  for(const t of tables)delete t.hidden
  render(true);fit()
 }
}

const sourceColumns=new WeakMap()
function fedSources(cols){
 if(!sourceColumns.has(cols)){
  const map=new Map()
  for(const c of cols)if(c.fed?.mode==='source'){
   const id=c.fed.source
   if(!map.has(id))map.set(id,[])
   map.get(id).push(c.name)
  }
  sourceColumns.set(cols,map)
 }
 return sourceColumns.get(cols)
}
const sqlColumns=new WeakMap()
function sqlColumnKeys(table,i){
 const keys=table.sqlKeys
 if(!keys?.length)return []
 if(!sqlColumns.has(keys)){
  const columns=new Map()
  for(const k of keys)for(const id of k.ids){
   if(!columns.has(id))columns.set(id,[])
   columns.get(id).push(k)
  }
  sqlColumns.set(keys,columns)
 }
 return sqlColumns.get(keys).get(i)||[]
}
function keyBadges(table,i,lookup=get){
 const c=table.cols[i]
 const metadata=sqlColumnKeys(table,i)
 const fields=group=>group.map(n=>table.cols[n].name).join(', ')
 const tags=[]
 if(c.pk){
  const pk=DataIndexes.primary(table)
  const title=[metadata.find(k=>k.kind==='PK')?.name,pk.length>1?'Khóa chính ghép ('+fields(pk)+')':'Khóa chính'].filter(Boolean).join(' · ')
  tags.push(`<span class="key-badge pk" title="${esc(title)}">PK</span>`)
 }
 if(c.fk){
  const parent=c.ref&&lookup(c.ref[0])
  const group=foreignGroup(table,i)
  const hint=group.length>1?'Khóa ngoại ghép ('+fields(group)+') · ':''
  const fk=metadata.find(k=>k.kind==='FK')
  const label=[fk?.name,parent?hint+'Tham chiếu '+parent.name+'.'+parent.cols[c.ref[1]].name:'Chưa chọn cột tham chiếu',fk?.extra].filter(Boolean).join(' · ')
  tags.push(`<span class="key-badge fk" title="${esc(label)}">FK${parent?'':'?'}</span>`)
 }
 for(const [role,tag,label] of DataIndexes.types.slice(2)){
  const titles=[]
  if(c[role]){
   if(role==='fed'){
    const f=c.fed
    titles.push(f.mode==='shared'?'Mã chung · '+f.group:f.mode==='source'?'Định danh liên nguồn · '+fields([f.source,i]):'Khóa liên nguồn · Chỉ gắn nhãn')
   }else{
    const name=role==='idx'?c.indexName:role==='unique'?c.uniqueName:''
    titles.push(label+(name?' · '+name:''))
   }
  }
  if(DataIndexes.compound[tag])for(const group of table[DataIndexes.compound[tag]]||[])if(group.includes(i)){
   const name=tag==='UQ'&&table.uniqueNames?.[group.join(',')]
   titles.push((name||label+' theo nhóm')+' ('+fields(group)+')')
  }
  if(role==='idx')for(const index of table.indexes||[])if(index.ids.includes(i))titles.push((index.name||'Chỉ mục ghép')+' ('+fields(index.ids)+')')
  if(role==='fed')for(const name of fedSources(table.cols).get(i)||[])titles.push('Cột nguồn của '+name)
  let direct=!!c[role],displayOnly=false
  if(role==='idx'){
   const sqlIndexes=metadata.filter(k=>k.asIndex)
   displayOnly=!titles.length&&sqlIndexes.length>0&&sqlIndexes.every(k=>k.displayOnly)
   for(const k of sqlIndexes){
    if(k.ids.length===1)direct=true
    if(k.displayOnly||k.kind==='UQ')titles.push([k.flavor,k.name,k.extra,k.displayOnly?'Chỉ hiển thị':''].filter(Boolean).join(' · '))
   }
  }
  if(titles.length)tags.push(`<span class="key-badge ${tag.toLowerCase()}${displayOnly?' sql-only':''}" title="${esc(titles.join(' · '))}">${tag}${direct?'':'*'}</span>`)
 }
 const checks=metadata.filter(k=>k.kind==='CHECK')
 if(checks.length)tags.push(`<span class="key-badge check" title="${esc(checks.map(k=>[k.name,k.extra].filter(Boolean).join(' ')).join(' · '))}">CHECK</span>`)
 return tags.join('')
}

function columnNotesText(c){
 const notesList=[]
 if(c.notNull)notesList.push((c.sqlNullName?c.sqlNullName+' · ':'')+'NOT NULL')
 else if(c.explicitNull)notesList.push('NULL')
 if(c.sqlIdentity)notesList.push(c.sqlIdentity)
 else if(c.identity)notesList.push('Tự tăng '+c.identity.join(', '))
 if(c.sqlDefault)notesList.push((c.sqlDefaultName?c.sqlDefaultName+' · ':'')+'DEFAULT '+c.sqlDefault)
 else if(c.defaultValue!=null||c.defaultTime)notesList.push('DEFAULT '+(c.defaultTime?'CURRENT_'+c.defaultTime:c.defaultValue||'∅'))
 if(c.sqlGenerated)notesList.push(c.sqlGenerated)
 if(c.sqlExtras)notesList.push(...c.sqlExtras)
 if(c.sqlComment)notesList.push(c.sqlComment)
 if(c.fed?.mode==='shared')notesList.push('FED · '+c.fed.group)
 return notesList.join(' · ')
}
function describeColumn(c){
 const text=columnNotesText(c)
 return text?'<small class="field-note">'+esc(text)+'</small>':''
}

// Deferred background key & cardinality validation so 200k+ row imports paint in < 30ms
const keyChecks=new WeakMap()
const bgCheckQueue=new Set()
let bgCheckTimer=null

function keyDependencies(t){
 const dependencies=[t.rows,t.cols]
 for(const c of t.cols){
  if(!c.ref)continue
  const parent=get(c.ref[0])
  dependencies.push(parent?.name,parent?.cols,parent?.rows)
 }
 return dependencies
}
function formatKeyButton(issues){
 const count=issues.length
 const title=count?count+' cảnh báo về khóa · '+issues.join(' '):'Chọn loại khóa'
 return `<button title="${esc(title)}" data-keys>${icon('key',15)}Khóa${count?`<span class="key-count">${count}</span>`:''}</button>`
}
function scheduleBackgroundChecks(){
 if(bgCheckTimer||!bgCheckQueue.size)return
 bgCheckTimer=setTimeout(()=>{
  bgCheckTimer=null
  const nextId=bgCheckQueue.values().next().value
  bgCheckQueue.delete(nextId)
  const t=get(nextId)
  if(t){
   const dependencies=keyDependencies(t)
   const issues=checkKeys(t,tables)
   keyChecks.set(t,{dependencies,issues})
   const btn=card(t)?.querySelector('[data-keys]')
   if(btn)btn.outerHTML=formatKeyButton(issues)
   // Upgrade approximate cardinality badges for wires touching this large table
   links.forEach(([a,i,b,j,kind],k)=>{
    if(kind==='FED'||a!==t.id&&b!==t.id)return
    const left=get(a),right=get(b)
    if(!left||!right)return
    const pairs=linkedColumns(a,i,b,j)
    const exact=linkCardinality(left,pairs.map(([m])=>m),right,pairs.map(([,n])=>n),false)
    const textEl=document.querySelector(`.wire[data-rel="${k}"] .wire-badge text`)
    if(textEl&&textEl.textContent!==exact.label)textEl.textContent=exact.label
   })
  }
  if(bgCheckQueue.size)scheduleBackgroundChecks()
 },35)
}
function keyControl(t){
 const dependencies=keyDependencies(t)
 let last=keyChecks.get(t)
 const stale=!last||last.dependencies.length!==dependencies.length||dependencies.some((x,i)=>x!==last.dependencies[i])
 if(stale){
  if(t.rows.length>25000){
   bgCheckQueue.add(t.id)
   scheduleBackgroundChecks()
   return `<button title="Đang kiểm tra khóa ngầm trên ${fmt(t.rows.length)} dòng…" data-keys>${icon('key',15)}Khóa<span class="key-count">…</span></button>`
  }
  last={dependencies,issues:checkKeys(t,tables)}
  keyChecks.set(t,last)
 }
 return formatKeyButton(last.issues)
}

// Live update handler when chunked IndexedDB tables stream remaining rows after initial load
workspace.setStreamHandler((t,done)=>{
 const el=card(t)
 if(el){
  const footSmall=el.querySelector('.foot small')
  if(footSmall)footSmall.textContent=`${fmt(t.rows.length)} dòng · ${t.cols.length} cột${done?'':' (đang nạp…)'}`
 }
 const sideSmall=document.querySelector(`#tables [data-id="${t.id}"] small`)
 if(sideSmall)sideSmall.textContent=fmt(t.rows.length)
 if(done){
  bgCheckQueue.add(t.id)
  scheduleBackgroundChecks()
 }
})

function refreshQueryTable(t){
 if(!t?.sqlQuery)return
 try{
  const others=tables.filter(x=>x.id!==t.id)
  const proposed=DataMapSQL.plan(t.sqlQuery,others,seq)
  const res=proposed.changes.at(-1)?.table
  if(!res)throw Error('Không tạo được kết quả mới.')
  pushHistory()
  t.cols=res.cols;t.rows=res.rows
  DataIndexes.invalidate(t)
  records.set(t.id,0)
  render(true)
  toast('Đã làm mới “'+t.name+'” ('+fmt(t.rows.length)+' dòng).')
 }catch(e){
  toast('Không thể làm mới truy vấn: '+e.message)
 }
}

// Sticky Notes on Canvas
function renderNotes(){
 const pal=isDark()?noteDark:noteLight
 $('notes').innerHTML=notes.map(n=>`<aside class="sticky-note" id="n${n.id}" data-note="${n.id}" style="left:${n.x}px;top:${n.y}px;background:${pal[n.color%pal.length]}">
  <div class="note-head">
   <span class="note-grip">${icon('note',14)} Ghi chú</span>
   <button type="button" data-note-color title="Đổi màu ghi chú"></button>
   <button type="button" data-note-del title="Xóa ghi chú">${icon('x',14)}</button>
  </div>
  <textarea class="note-text" placeholder="Nhập ghi chú nghiệp vụ, quy tắc đối chiếu…" aria-label="Nội dung ghi chú">${esc(n.text)}</textarea>
 </aside>`).join('')
}
function addStickyNote(){
 pushHistory()
 const cx=Math.round((board.clientWidth/2-px)/z-110)
 const cy=Math.round((board.clientHeight/2-py)/z-65)
 const note={id:seq++,x:cx,y:cy,text:'',color:notes.length%5}
 notes.push(note)
 renderNotes();save()
 $('n'+note.id)?.querySelector('textarea')?.focus()
}
$('notes').oninput=e=>{
 const ta=e.target.closest('.note-text')
 if(!ta)return
 const id=+ta.closest('[data-note]').dataset.note
 const note=notes.find(n=>n.id===id)
 if(note){note.text=ta.value;saveDebounced()}
}
$('notes').onclick=e=>{
 const wrap=e.target.closest('[data-note]')
 if(!wrap)return
 const id=+wrap.dataset.note
 const note=notes.find(n=>n.id===id)
 if(!note)return
 if(e.target.closest('[data-note-color]')){
  pushHistory()
  note.color=(note.color+1)%5
  renderNotes();save()
 }else if(e.target.closest('[data-note-del]')){
  pushHistory()
  notes=notes.filter(n=>n.id!==id)
  renderNotes();save()
 }
}

function applyCardRowFilter(t){
 const el=card(t)
 if(!el)return
 const cf=cardFilters.get(t.id)
 const q=(cf?.query||'').trim().toLowerCase()
 const keysOnly=!!cf?.keysOnly
 el.querySelectorAll('.row').forEach(row=>{
  const idx=+row.dataset.index
  const col=t.cols[idx]
  const isKey=row.classList.contains('is-key')
  const matchQuery=!q||col.name.toLowerCase().includes(q)||(col.sqlType||col.type).toLowerCase().includes(q)
  const show=(!keysOnly||isKey)&&matchQuery
  row.classList.toggle('filtered-out',!show)
 })
}

function render(persist=true,repack=false,separate=false){
 links=syncKeyLinks(tables,links)
 setMode('pointer');sidebar()
 const vis=visibleTables()
 const scrolls=new Map(vis.map(t=>[t.id,card(t)?.querySelector('.fields')?.scrollTop||0]))
 $('empty').hidden=!!(tables.length||notes.length)
 clearWorkspace.hidden=!(tables.length||notes.length)
 // Precompute linked columns per table so Semantic Zoom & Key-Only filter keep wire anchors crisp
 const linkedColSet=new Map()
 for(const [a,i,b,j] of links){
  if(!linkedColSet.has(a))linkedColSet.set(a,new Set())
  if(!linkedColSet.has(b))linkedColSet.set(b,new Set())
  linkedColSet.get(a).add(i);linkedColSet.get(b).add(j)
 }
 renderNotes()
 $('cards').innerHTML=vis.map(t=>{
 const items=hasSQLInfo(t)?DataIndexes.schema(t,get):null
 const idx=items?indexTotal(items):0
 const sql=items?`<button class="schema-shortcut" data-schema title="Thuộc tính SQL và chỉ mục" aria-label="Xem thuộc tính SQL của ${esc(t.name)}">${idx?fmt(idx)+' IDX':'SQL'}</button>`:''
 const refreshBtn=t.sqlQuery?`<button class="schema-shortcut" data-refresh-query title="Chạy lại truy vấn SQL để làm mới dữ liệu">${icon('refresh',14)}</button>`:''
 const cf=cardFilters.get(t.id)||{keysOnly:false,query:'',searchOpen:false}
 const hasManyCols=t.cols.length>=6
 const tLinked=linkedColSet.get(t.id)
 return `<article class="card${selectedIds.has(t.id)?' selected':''}" id="t${t.id}" data-id="${t.id}" style="${theme(t)}">
 <div class="head">${icon('table',20)}<b title="${esc(t.name)}">${esc(t.name)}</b><span class="lod-count">${fmt(t.rows.length)} dòng</span>${refreshBtn}${sql}${keyControl(t)}<button title="Tùy chọn bảng" data-menu>${icon('dots',19)}</button></div>
 ${hasManyCols?`<div class="card-subbar">
  <button type="button" class="sub-chip${cf.keysOnly?' active':''}" data-card-keysonly title="Chỉ hiện các cột khóa và cột có liên kết">${icon('key',12)} Chỉ khóa</button>
  <button type="button" class="sub-chip${cf.searchOpen||cf.query?' active':''}" data-card-searchbtn title="Tìm nhanh cột trong bảng này">${icon('search',12)} Lọc cột</button>
  <input type="search" class="card-col-search" data-card-colquery placeholder="Tìm tên cột…" value="${esc(cf.query)}" ${cf.searchOpen||cf.query?'':'hidden'}>
 </div>`:''}
 <div class="fields">${t.cols.map(({name,type},i)=>{
  const tags=keyBadges(t,i)
  const isKey=!!(tags||tLinked?.has(i))
  const typeLabel=esc(t.cols[i].sqlType||type)
  const notesStr=columnNotesText(t.cols[i])
  const half=i<Math.ceil(t.cols.length/2)?'first':'second'
  const showDataCell=preview&&t.rows.length
  const tip=[name,t.cols[i].sqlType||type,notesStr,'Chọn để nối'].filter(Boolean).join(' · ')
  return `<div class="row ${half}${isKey?' is-key':''}${showDataCell?' has-data':''}" data-index="${i}" title="${esc(tip)}" tabindex="0" role="button"><i class="dot"></i><span class="col-icon" aria-hidden="true">${icon(type,15)}</span><span class="row-info"><span class="field-line"><span class="field">${esc(name)}</span>${tags?`<span class="marks">${tags}</span>`:''}<span class="type">${typeLabel}</span></span>${describeColumn(t.cols[i])}${showDataCell?`<div class="cell-wrap"><span class="cell"></span><button type="button" class="cell-toggle" data-expand-cell hidden>Xem thêm</button><button type="button" class="cell-copy" data-copy-cell title="Sao chép giá trị">${icon('copy',13)}</button></div>`:''}</span><i class="dot right"></i></div>`
 }).join('')}</div>
 ${preview&&t.rows.length?`<div class="stepper"><button data-step="-1" title="Dòng trước">${icon('left',16)}</button><label class="step-jump">Dòng <input type="number" data-step-input min="1" max="${t.rows.length}" value="${current(t)+1}" aria-label="Tới dòng"> / ${fmt(t.rows.length)}</label><button data-step="1" title="Dòng sau">${icon('right',16)}</button></div>`:''}
 ${items?schemaProperties(t,items,true):''}
 <div class="foot"><small>${fmt(t.rows.length)} dòng · ${t.cols.length} cột</small><button data-indexes title="Quản lý chỉ mục và khóa ghép">${icon('index',15)}Chỉ mục</button><button data-view>${icon('eye',15)} Xem dữ liệu</button></div></article>`
 }).join('')
 for(const t of vis)if(cardFilters.has(t.id))applyCardRowFilter(t)
 if(preview)paintRecords()
 measureCards(repack,separate)
 for(const t of vis){
  const el=card(t).querySelector('.fields')
  el.scrollTop=scrolls.get(t.id)||0
  el.onscroll=draw
 }
 refreshView()
 updateFocusDimming()
 if(persist)save()
}

function refreshView(){
 draw()
 if(frameMode==='home')home()
 else if(frameMode==='fit')fit()
 else if(frameMode==='group'){
  const group=groupIds.map(get).filter(t=>t&&!t.hidden)
  if(!group.length)home()
  else if(board.clientWidth<620)focusTable(group[0])
  else frameTables(group)
 }
 else if(frameMode==='focus'&&get(selected)&&!get(selected).hidden)focusTable(get(selected))
 else view()
}

function refreshRecords(t){
 followRecord(t)
 paintRecords()
 measureCards()
 refreshView()
}

function current(t){
 const n=records.get(t.id)??0
 return Math.max(0,Math.min(n,Math.max(0,t.rows.length-1)))
}

function fieldValue(t,c){return t.rows[current(t)]?.[c]?.trim()||''}

function linkedColumns(a,i,b,j){
 const t=get(a),s=get(b)
 if(s.cols[j].ref?.[0]===a&&s.cols[j].ref[1]===i){
  return foreignGroup(s,j).map(n=>[s.cols[n].ref[1],n])
 }
 if(t.cols[i].ref?.[0]===b&&t.cols[i].ref[1]===j){
  return foreignGroup(t,i).map(n=>[n,t.cols[n].ref[1]])
 }
 return [[i,j]]
}
function matches(a,i,b,j){
 const left=get(a),right=get(b),pairs=linkedColumns(a,i,b,j)
 if(a===b){
  return DataIndexes.lookup(left,pairs.map(([m])=>m)).first(pairs.map(([,n])=>fieldValue(right,n)))>=0
 }
 return pairs.every(([m,n])=>fieldValue(left,m)&&fieldValue(left,m)===fieldValue(right,n))
}

function followRecord(root){
 const visited=new Set([root.id]),queue=[root]
 const shared=DataIndexes.federations(tables),handled=new Set()
 function follow(other,ids,values){
  if(visited.has(other.id)||!values.every(Boolean))return
  const match=ids.every((id,n)=>fieldValue(other,id)===values[n])
  const row=match?current(other):DataIndexes.lookup(other,ids).first(values)
  if(row<0)return
  records.set(other.id,row);visited.add(other.id);queue.push(other)
 }
 for(const t of queue){
  t.cols.forEach((c,i)=>{
   const key=DataIndexes.sharedKey(c)
   const value=key&&fieldValue(t,i)
   if(!value||handled.has(key))return
   handled.add(key)
   for(const member of shared.get(key))follow(member.table,[member.index],[value])
  })
  for(const [a,i,b,j,kind] of links){
   if(kind==='FED')continue
   if(a!==t.id&&b!==t.id)continue
   const other=get(t.id===a?b:a)
   if(visited.has(other.id))continue
   const pairs=t.id===a?linkedColumns(a,i,b,j):linkedColumns(b,j,a,i)
   follow(other,pairs.map(([,to])=>to),pairs.map(([from])=>fieldValue(t,from)))
  }
 }
}

function paintRecords(){
 for(const t of visibleTables()){
  if(!t.rows.length)continue
  const n=current(t),el=card(t)
  const stepInput=el.querySelector('[data-step-input]')
  if(stepInput){stepInput.value=n+1;stepInput.max=t.rows.length}
  el.querySelector('[data-step="-1"]').disabled=n===0
  el.querySelector('[data-step="1"]').disabled=n===t.rows.length-1
  el.querySelectorAll('.row').forEach((row,i)=>{
   const wrap=row.querySelector('.cell-wrap')
   const cell=row.querySelector('.cell')
   const toggle=row.querySelector('.cell-toggle')
   const copyBtn=row.querySelector('.cell-copy')
   const value=t.rows[n]?.[i]??''
   const cellKey=t.id+':'+n+':'+i
   const isLong=value.length>95||(value.match(/\n/g)?.length||0)>=2
   const isOpen=expandedCells.has(cellKey)
   wrap.className='cell-wrap'
   if(!value){
    cell.innerHTML='<span class="null-pill">NULL</span>'
    cell.title='Ô trống (NULL)'
    cell.className='cell is-null'
    toggle.hidden=true
    copyBtn.hidden=true
   }else{
    cell.textContent=value
    cell.title=value
    cell.className='cell'+(isLong&&!isOpen?' clamped':'')
    if(t.cols[i].type==='INT'||t.cols[i].type==='FLOAT')cell.classList.add('is-num')
    if(t.cols[i].type==='BOOL')cell.classList.add('is-bool',value.toLowerCase()==='true'?'bool-true':'bool-false')
    toggle.hidden=!isLong
    toggle.textContent=isOpen?'Thu gọn':'Xem thêm'
    copyBtn.hidden=false
   }
   const notesStr=columnNotesText(t.cols[i])
   row.title=[t.cols[i].name,t.cols[i].sqlType||t.cols[i].type,notesStr].filter(Boolean).join(' · ')
  })
 }
 for(const [a,i,b,j] of links){
  const left=get(a),right=get(b)
  if(!left||!right||left.hidden||right.hidden)continue
  const equal=matches(a,i,b,j)
  for(const [id,col] of [[a,i],[b,j]]){
   const wrap=card(get(id))?.querySelectorAll('.row')[col]?.querySelector('.cell-wrap')
   const el=wrap?.querySelector('.cell')
   if(wrap&&el){
    wrap.classList.add(equal?'equal':'different')
    el.title+=' · '+(equal?'Khớp':'Không khớp với dòng đang hiện')
   }
  }
 }
}
function setPreview(value){
 preview=value
 if(preview){wasLodOverview=false;board.classList.remove('lod-overview')}
 $('preview').innerHTML=icon('eye')+(preview?'Ẩn dữ liệu':'Hiện dữ liệu')
 $('preview').classList.toggle('active',preview)
 $('preview').setAttribute('aria-pressed',String(preview))
}
$('preview').onclick=()=>{
 setPreview(!preview)
 if(preview&&visibleTables().length){
  followRecord(get(selected)||visibleTables()[0])
  toast('Đổi dòng để xem bản ghi liên quan. Nét đứt báo hai giá trị chưa khớp.')
 }
 render(false)
}

function scrollToColumn(fields,index){
 const t=get(fields.closest('article').dataset.id)
 const row=fields.children[index]
 if(row.classList.contains('filtered-out')){
  cardFilters.delete(t.id)
  applyCardRowFilter(t)
  const searchInput=card(t).querySelector('[data-card-colquery]')
  if(searchInput)searchInput.value=''
  card(t).querySelector('[data-card-keysonly]')?.classList.remove('active')
  measureCards();draw()
 }
 if(!compact){
  const center=box(t).y+fields.offsetTop+row.offsetTop+Math.min(row.offsetHeight/2,board.clientHeight*.3/z)
  if(py+center*z>board.clientHeight-100||py+center*z<88)py=board.clientHeight/2-center*z
  view()
  return
 }
 fields.scrollTop=row.offsetTop-Math.max(0,(fields.clientHeight-row.offsetHeight)/2)
}

function rowPosition(t,index){
 const fields=card(t).querySelector('.fields')
 const row=fields.children[index]
 const h=fields.clientHeight
 if(row.offsetHeight===0){
  // Filtered out by inline column search
  const cy=fields.offsetTop+Math.max(10,h/2)
  return {fields,cy,hidden:1}
 }
 const top=row.offsetTop-fields.scrollTop,bottom=top+row.offsetHeight
 const center=(Math.max(top,0)+Math.min(bottom,h))/2
 const cy=fields.offsetTop+Math.min(Math.max(7,h-7),Math.max(7,center))
 return {fields,cy,hidden:bottom<=0?-1:top>=h?1:0}
}

function port(t,index,right){
 const {fields,cy,hidden}=rowPosition(t,index)
 if(!hidden){
  const dot=document.createElement('i')
  dot.className='dot anchor'+(right?' right':'')
  dot.style.top=cy+'px'
  card(t).append(dot)
 }
 else{
  const marker=document.createElement('button')
  marker.className='more-port'
  marker.textContent=hidden<0?'↑':'↓'
  marker.style.top=cy-10+'px';marker.style[right?'right':'left']='-9px'
  marker.title='Tới cột '+t.cols[index].name
  marker.onclick=()=>scrollToColumn(fields,index)
  card(t).append(marker)
 }
 return box(t).y+cy+card(t).clientTop
}

function rightEdge(t,index,fallback){
 return card(t).classList.contains('split')?index>=Math.ceil(t.cols.length/2):fallback
}
function allocWireTrack(map,bucket,step=15,outward=false){
 const count=map.get(bucket)||0
 map.set(bucket,count+1)
 if(outward)return count*step
 if(count===0)return 0
 const rank=Math.ceil(count/2)
 return (count%2===1?1:-1)*rank*step
}
function samplePolyline(pts){
 const segs=[];let total=0
 for(let i=1;i<pts.length;i++){
  const len=Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1])
  if(len>.1){segs.push({a:pts[i-1],b:pts[i],start:total,len});total+=len}
 }
 return t=>{
  if(!segs.length)return pts[0]
  const target=Math.max(0,Math.min(1,t))*total
  const seg=segs.find(s=>target<=s.start+s.len)||segs.at(-1)
  const f=seg.len?(target-seg.start)/seg.len:0
  return [seg.a[0]+(seg.b[0]-seg.a[0])*f,seg.a[1]+(seg.b[1]-seg.a[1])*f]
 }
}
function sampleCubic(x0,y0,c1x,c1y,c2x,c2y,x1,y1){
 return t=>{
  const u=1-t
  return [u**3*x0+3*u*u*t*c1x+3*u*t*t*c2x+t**3*x1,u**3*y0+3*u*u*t*c1y+3*u*t*t*c2y+t**3*y1]
 }
}
function placeWebBadge(sample,pillW,pillH,placedBadges,cardBoxes){
 const ts=[.5,.38,.62,.28,.72,.2,.8,.44,.56,.33,.67]
 const dys=[0,-18,18,-34,34]
 const ok=(cx,cy)=>{
  const r={x:cx-pillW/2,y:cy-pillH/2,w:pillW,h:pillH}
  for(const c of cardBoxes)if(intersects(r,c,5))return false
  for(const p of placedBadges)if(intersects(r,p,4))return false
  return true
 }
 for(const dy of dys){
  for(const t of ts){
   const [x,y]=sample(t),cy=y+dy
   if(ok(x,cy)){placedBadges.push({x:x-pillW/2,y:cy-pillH/2,w:pillW,h:pillH});return [x,cy]}
  }
 }
 const [fx,fy]=sample(.5)
 for(let step=1;step<=10;step++){
  for(const s of [1,-1]){
   const cy=fy+s*step*(pillH+4)
   const r={x:fx-pillW/2,y:cy-pillH/2,w:pillW,h:pillH}
   if(!placedBadges.some(p=>intersects(r,p,3))){placedBadges.push(r);return [fx,cy]}
  }
 }
 placedBadges.push({x:fx-pillW/2,y:fy-pillH/2,w:pillW,h:pillH})
 return [fx,fy]
}
function route(t,s,x,y,X,Y,same,r,e,laneOffset=0,trackers=null){
 const vis=visibleTables()
 const tr=trackers||{hTracks:new Map(),vTracks:new Map(),midTracks:new Map()}
 const bend=Math.min(90,Math.max(16,(board.clientWidth-Math.max(box(t).w,box(s).w))/2))
 const midShift=allocWireTrack(tr.midTracks,'m:'+Math.round((x+X)/100),12,false)
 const mid=(x+X)/2+laneOffset+midShift*.45
 const direct=`M${x} ${y} C${mid} ${y} ${mid} ${Y} ${X} ${Y}`
 const directSample=sampleCubic(x,y,mid,y,mid,Y,X,Y)
 if(same&&r===e){
  const side=r?1:-1
  let edge=r?Math.max(x,X):Math.min(x,X)
  const vTrack=allocWireTrack(tr.vTracks,(r?'R:':'L:')+Math.round(edge/60),16,true)
  const span=(board.clientWidth<620?16:Math.min(54,bend))+Math.abs(laneOffset)+vTrack
  const low=Math.min(y,Y),high=Math.max(y,Y)
  for(const c of vis){
   const b=box(c)
   if(b.y>=high||b.y+b.h<=low||b.x>edge+span||b.x+b.w<edge-span)continue
   edge=r?Math.max(edge,b.x+b.w):Math.min(edge,b.x)
  }
  const m=edge+side*span
  const pts=[[x,y],[m,y],[m,Y],[X,Y]]
  return {d:roundedPath(pts),mid:[m,(y+Y)/2],sample:samplePolyline(pts)}
 }
 const outside=same||r===e||r!==(X>x)
 const stubA=allocWireTrack(tr.vTracks,'pa:'+t.id+':'+(r?1:0),10,true)
 const stubB=allocWireTrack(tr.vTracks,'pb:'+s.id+':'+(e?1:0),10,true)
 const start=x+(r?28+stubA:-28-stubA),end=X+(e?28+stubB:-28-stubB)
 const obstacles=vis.filter(c=>outside||c!==s&&c!==t).map(box).filter(c=>c.x<Math.max(start,end)+12&&c.x+c.w>Math.min(start,end)-12)
 if(!obstacles.length)return {d:direct,mid:directSample(.5),sample:directSample}
 const blocked=outside||obstacles.some(c=>{
  for(let i=1;i<24;i++){
   const [cx,cy]=directSample(i/24)
   if(cx>c.x-10&&cx<c.x+c.w+10&&cy>c.y-10&&cy<c.y+c.h+10)return true
  }
  return false
 })
 if(!blocked)return {d:direct,mid:directSample(.5),sample:directSample}
 const options=obstacles.flatMap(c=>[c.y-28,c.y+c.h+28])
 const distance=h=>Math.abs(h-y)+Math.abs(h-Y)
 const baseGap=options.sort((a,b)=>distance(a)-distance(b)).find(h=>obstacles.every(c=>h<=c.y-12||h>=c.y+c.h+12))
 if(baseGap===undefined)return {d:direct,mid:directSample(.5),sample:directSample}
 const hOff=allocWireTrack(tr.hTracks,'h:'+Math.round(baseGap/40),14,false)
 const candGap=baseGap+hOff
 const gap=obstacles.every(c=>candGap<=c.y-10||candGap>=c.y+c.h+10)?candGap:baseGap
 const pts=[[x,y],[start,y],[start,gap],[end,gap],[end,Y],[X,Y]]
 return {d:roundedPath(pts),mid:[(start+end)/2,gap],sample:samplePolyline(pts)}
}
function roundedPath(path){
 const [x,y]=path[0],[X,Y]=path.at(-1)
 let d=`M${x} ${y}`
 for(let i=1;i<path.length-1;i++){
  const [a,b]=path[i], [p,q]=path[i-1], [r,u]=path[i+1]
  const radius=Math.min(18,Math.hypot(a-p,b-q)/2,Math.hypot(r-a,u-b)/2)
  d+=` L${a+Math.sign(p-a)*radius} ${b+Math.sign(q-b)*radius} Q${a} ${b} ${a+Math.sign(r-a)*radius} ${b+Math.sign(u-b)*radius}`
 }
 return d+` L${X} ${Y}`
}

function draw(){
 const draft=$('draft')
 document.querySelectorAll('.more-port,.anchor').forEach(el=>el.remove())
 const pal=paletteFor()
 const vis=visibleTables()
 const cardBoxes=vis.map(box).filter(Boolean)
 const trackers={hTracks:new Map(),vTracks:new Map(),midTracks:new Map()}
 const placedBadges=[]
 const pairCounts=new Map(),pairSeen=new Map()
 for(const [a,,b] of links){
  const ta=get(a),tb=get(b)
  if(!ta||!tb||ta.hidden||tb.hidden)continue
  const key=Math.min(a,b)+':'+Math.max(a,b)
  pairCounts.set(key,(pairCounts.get(key)||0)+1)
 }
 $('lines').innerHTML=links.map(([a,i,b,j,kind],k)=>{
  const t=get(a),s=get(b)
  if(!t||!s||t.hidden||s.hidden)return ''
  const left=box(t),right=box(s)
  const same=left.x+left.w>right.x-20&&right.x+right.w>left.x-20
  const r=rightEdge(t,i,same||right.x>left.x),e=rightEdge(s,j,same||left.x>right.x)
  const x=left.x+(r?left.w:0),y=port(t,i,r),X=right.x+(e?right.w:0),Y=port(s,j,e)
  const key=Math.min(a,b)+':'+Math.max(a,b)
  const idxInPair=pairSeen.get(key)||0
  pairSeen.set(key,idxInPair+1)
  const totalInPair=pairCounts.get(key)||1
  const laneOffset=totalInPair>1?(idxInPair-(totalInPair-1)/2)*22:0
  const {d,sample}=route(t,s,x,y,X,Y,same,r,e,laneOffset,trackers)
  const stroke=kind==='FED'?(isDark()?'#38c9db':'#1795ad'):pal[t.color][2]
  const pairs=linkedColumns(a,i,b,j)
  const cardRes=kind==='FED'?{label:'FED'}:linkCardinality(t,pairs.map(([m])=>m),s,pairs.map(([,n])=>n),true)
  if(cardRes.approx){bgCheckQueue.add(t.id);bgCheckQueue.add(s.id);scheduleBackgroundChecks()}
  const cardLabel=cardRes.label
  const pillW=cardLabel.length*7+14
  const [mx,my]=placeWebBadge(sample,pillW,20,placedBadges,cardBoxes)
  return `<g class="wire" data-rel="${k}" fill="none"><path d="${d}" stroke="transparent" stroke-width="16"/><path class="halo" d="${d}"/><path class="stroke" d="${d}" stroke="${stroke}" stroke-width="2.4" ${preview&&!matches(a,i,b,j)?'stroke-dasharray="5 5"':''}/><g class="wire-badge" transform="translate(${mx.toFixed(1)} ${my.toFixed(1)})"><rect x="${-pillW/2}" y="-10" width="${pillW}" height="20" rx="10" stroke="${stroke}" stroke-width="1.2"/><text text-anchor="middle" dy="3.5" fill="${stroke}">${esc(cardLabel)}</text></g></g>`
 }).join('')
 if(draft)$('lines').append(draft)
 updateFocusDimming()
 mini()
}

function exportDiagramSVG(){
 const vis=visibleTables()
 if(!vis.length)return ''
 const pad=48
 const b=bounds(vis)
 const W=Math.ceil(b.w+pad*2),H=Math.ceil(b.h+pad*2)
 const ox=pad-b.x,oy=pad-b.y
 const dark=isDark(),pal=paletteFor()
 const bgColor=dark?'#0f121d':'#f8f9fd'
 const cardBg=dark?'#181c2c':'#ffffff'
 const borderColor=dark?'#2d334c':'#dcdfea'
 const textColor=dark?'#e8ecf8':'#22263b'
 const muteColor=dark?'#9aa3be':'#5c657e'
 const escXml=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
 const cardBoxes=vis.map(box).filter(Boolean)
 const trackers={hTracks:new Map(),vTracks:new Map(),midTracks:new Map()}
 const placedBadges=[]
 const pairCounts=new Map(),pairSeen=new Map()
 for(const [a,,bId] of links){
  const ta=get(a),tb=get(bId)
  if(!ta||!tb||ta.hidden||tb.hidden)continue
  const key=Math.min(a,bId)+':'+Math.max(a,bId)
  pairCounts.set(key,(pairCounts.get(key)||0)+1)
 }
 const wiresXml=links.map(([a,i,bId,j,kind])=>{
  const t=get(a),s=get(bId)
  if(!t||!s||t.hidden||s.hidden)return ''
  const left=box(t),right=box(s)
  const same=left.x+left.w>right.x-20&&right.x+right.w>left.x-20
  const r=rightEdge(t,i,same||right.x>left.x),e=rightEdge(s,j,same||left.x>right.x)
  const x=left.x+(r?left.w:0),y=left.y+rowPosition(t,i).cy
  const X=right.x+(e?right.w:0),Y=right.y+rowPosition(s,j).cy
  const key=Math.min(a,bId)+':'+Math.max(a,bId)
  const idxInPair=pairSeen.get(key)||0
  pairSeen.set(key,idxInPair+1)
  const totalInPair=pairCounts.get(key)||1
  const laneOffset=totalInPair>1?(idxInPair-(totalInPair-1)/2)*22:0
  const {d,sample}=route(t,s,x,y,X,Y,same,r,e,laneOffset,trackers)
  const stroke=kind==='FED'?(dark?'#38c9db':'#1795ad'):pal[t.color][2]
  const pairs=linkedColumns(a,i,bId,j)
  const lbl=kind==='FED'?'FED':linkCardinality(t,pairs.map(([m])=>m),s,pairs.map(([,n])=>n),true).label
  const pw=lbl.length*7+14
  const [mx,my]=placeWebBadge(sample,pw,20,placedBadges,cardBoxes)
  return `<path d="${d}" fill="none" stroke="${bgColor}" stroke-width="6" stroke-linecap="round" opacity=".92"/><path d="${d}" fill="none" stroke="${stroke}" stroke-width="2.4"/><g transform="translate(${mx.toFixed(1)} ${my.toFixed(1)})"><rect x="${-pw/2}" y="-10" width="${pw}" height="20" rx="10" fill="${cardBg}" stroke="${stroke}" stroke-width="1.2"/><text font-family="Segoe UI,Arial,sans-serif" font-size="10.5" font-weight="700" text-anchor="middle" dy="3.5" fill="${stroke}">${escXml(lbl)}</text></g>`
 }).join('')
 const cardsXml=vis.map(t=>{
  const r=box(t),[hBg,hInk]=pal[t.color]
  const headH=54
  const rowsXml=t.cols.map((c,i)=>{
   const rp=rowPosition(t,i)
   if(rp.hidden&&card(t).querySelectorAll('.row')[i]?.classList.contains('filtered-out'))return ''
   const ry=rp.cy
   const badges=[]
   if(c.pk)badges.push('PK')
   if(c.fk)badges.push('FK')
   if(c.unique)badges.push('UQ')
   if(c.idx)badges.push('IDX')
   if(c.ak)badges.push('AK')
   if(c.fed)badges.push('FED')
   const rightText=(badges.length?badges.join(' ')+' · ':'')+(c.sqlType||c.type)
   const val=preview&&t.rows.length?(t.rows[current(t)]?.[i]||''):''
   return `<line x1="0" y1="${ry-16}" x2="${r.w}" y2="${ry-16}" stroke="${borderColor}" stroke-opacity=".5"/>
   <text x="16" y="${ry+(val?-3:4)}" font-family="Segoe UI,Arial,sans-serif" font-size="13.5" font-weight="600" fill="${textColor}">${escXml(c.name.slice(0,38))}</text>
   <text x="${r.w-14}" y="${ry+(val?-3:4)}" font-family="Consolas,monospace" font-size="11" text-anchor="end" fill="${muteColor}">${escXml(rightText.slice(0,28))}</text>
   ${val?`<text x="16" y="${ry+13}" font-family="Segoe UI,Arial,sans-serif" font-size="12" fill="${hInk}">${escXml(val.replace(/\s+/g,' ').slice(0,48))}</text>`:''}`
  }).join('')
  return `<g transform="translate(${r.x} ${r.y})">
   <rect width="${r.w}" height="${r.h}" rx="14" fill="${cardBg}" stroke="${borderColor}" stroke-width="1.2"/>
   <path d="M14 0H${r.w-14}A14 14 0 0 1 ${r.w} 14V${headH}H0V14A14 14 0 0 1 14 0Z" fill="${hBg}"/>
   <text x="16" y="33" font-family="Segoe UI,Arial,sans-serif" font-size="15.5" font-weight="700" fill="${hInk}">${escXml(t.name)}</text>
   <text x="${r.w-14}" y="32" font-family="Segoe UI,Arial,sans-serif" font-size="11.5" text-anchor="end" fill="${muteColor}">${fmt(t.rows.length)} dòng</text>
   ${rowsXml}
  </g>`
 }).join('')
 return `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="100%" height="100%" fill="${bgColor}"/><g transform="translate(${ox} ${oy})">${wiresXml}${cardsXml}</g></svg>`
}

function exportDiagramPNG(){
 const svg=exportDiagramSVG()
 if(!svg)return
 const img=new Image()
 const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}))
 img.onload=()=>{
  const scale=Math.min(2,Math.max(1,4096/Math.max(img.width,img.height,1)))
  const canvas=document.createElement('canvas')
  canvas.width=Math.round(img.width*scale);canvas.height=Math.round(img.height*scale)
  const ctx=canvas.getContext('2d')
  ctx.scale(scale,scale)
  ctx.drawImage(img,0,0)
  URL.revokeObjectURL(url)
  canvas.toBlob(blob=>{
   if(!blob)return toast('Không tạo được ảnh PNG.')
   const a=document.createElement('a')
   const out=URL.createObjectURL(blob)
   a.href=out;a.download=(workspace.active()?.name||'DataMap')+'.png';a.click()
   setTimeout(()=>URL.revokeObjectURL(out),30000)
  },'image/png')
 }
 img.onerror=()=>{URL.revokeObjectURL(url);toast('Không thể kết xuất PNG.')}
 img.src=url
}

function focusTable(t){
 if(!t)return
 if(t.hidden){delete t.hidden;render(true)}
 frameMode='focus'
 aside.classList.remove('open')
 select(t)
 const query=$('find').value.trim().toLowerCase()
 const key=query&&[...card(t).querySelectorAll('.property-row strong')].find(e=>e.textContent.toLowerCase().includes(query))?.closest('.property-row')
 const toggle=card(t).querySelector('[data-props-toggle]')
 if(key&&toggle?.getAttribute('aria-expanded')==='false'){
  sqlFolds.set(t,true)
  toggle.setAttribute('aria-expanded','true')
  card(t).querySelector('.property-list').hidden=false
  measureCards();draw()
 }
 const b=box(t)
 const heightFit=t.sqlKeys?.length&&board.clientWidth>=760?Math.max(.8,(board.clientHeight-165)/b.h):1
 z=Math.min(1,(board.clientWidth-32)/b.w,heightFit)
 px=(board.clientWidth-b.w*z)/2-b.x*z
 py=Math.max(86,(board.clientHeight-b.h*z)/2)-b.y*z
 const fields=card(t).querySelector('.fields')
 const match=t.cols.findIndex(c=>c.name.toLowerCase().includes(query))
 if(key&&(match<0||key.querySelector('strong').textContent.toLowerCase()===query)){
  const center=py+(b.y+key.offsetTop+key.offsetHeight/2)*z
  if(center>board.clientHeight-110||center<88)py+=board.clientHeight/2-center
  key.classList.add('target')
  setTimeout(()=>key.classList.remove('target'),1800)
 }else if(query&&match>=0){
  scrollToColumn(fields,match)
  const row=fields.children[match]
  row.classList.add('target')
  setTimeout(()=>row.classList.remove('target'),1800)
 }
 view()
}
$('cards').onkeydown=e=>{
 if((e.key==='Enter'||e.key===' ')&&e.target.matches('.row')){
  e.preventDefault();e.target.click()
 }
}
$('cards').oninput=e=>{
 const sq=e.target.closest('[data-card-colquery]')
 if(!sq)return
 const t=get(sq.closest('article')?.dataset.id)
 if(!t)return
 const cur=cardFilters.get(t.id)||{keysOnly:false,query:'',searchOpen:true}
 cur.query=sq.value
 cardFilters.set(t.id,cur)
 applyCardRowFilter(t)
 measureCards();draw()
}
$('cards').onchange=e=>{
 const input=e.target.closest('[data-step-input]')
 if(!input)return
 const t=get(input.closest('article')?.dataset.id)
 if(!t)return
 const target=Math.max(0,Math.min(t.rows.length-1,Math.trunc(+input.value||1)-1))
 records.set(t.id,target)
 refreshRecords(t)
}
$('tables').onclick=e=>{
 const visBtn=e.target.closest('[data-toggle-vis]')
 if(visBtn){
  const t=get(visBtn.dataset.toggleVis)
  if(!t)return
  pushHistory()
  if(t.hidden)delete t.hidden
  else{t.hidden=true;selectedIds.delete(t.id);if(selected===t.id)selected=null}
  render(true)
  return
 }
 const el=e.target.closest('[data-id]')
 if(el)focusTable(get(el.dataset.id))
}
$('lines').onclick=$('links').onclick=e=>{
 const el=e.target.closest('[data-rel]')
 if(el)showRelation(+el.dataset.rel)
}
$('lines').onpointerover=e=>{
 const w=e.target.closest('.wire')
 if(!w)return
 $('lines').classList.add('hovering')
 $('lines').querySelectorAll('.wire.hovered').forEach(el=>el.classList.remove('hovered'))
 w.classList.add('hovered')
}
$('lines').onpointerout=e=>{
 if(!e.relatedTarget?.closest?.('.wire')){
  $('lines').classList.remove('hovering')
  $('lines').querySelectorAll('.wire.hovered').forEach(el=>el.classList.remove('hovered'))
 }
}
$('cards').onclick=e=>{
 const t=get(e.target.closest('article')?.dataset.id)
 if(!t)return
 if(e.target.closest('[data-step-input],[data-card-colquery]'))return
 if(e.target.closest('[data-card-keysonly]')){
  const cur=cardFilters.get(t.id)||{keysOnly:false,query:'',searchOpen:false}
  cur.keysOnly=!cur.keysOnly
  cardFilters.set(t.id,cur)
  e.target.closest('[data-card-keysonly]').classList.toggle('active',cur.keysOnly)
  applyCardRowFilter(t)
  measureCards();draw()
  return
 }
 if(e.target.closest('[data-card-searchbtn]')){
  const cur=cardFilters.get(t.id)||{keysOnly:false,query:'',searchOpen:false}
  cur.searchOpen=!cur.searchOpen
  if(!cur.searchOpen)cur.query=''
  cardFilters.set(t.id,cur)
  const inp=card(t).querySelector('[data-card-colquery]')
  inp.hidden=!cur.searchOpen
  if(!cur.searchOpen)inp.value=''
  else inp.focus()
  e.target.closest('[data-card-searchbtn]').classList.toggle('active',cur.searchOpen)
  applyCardRowFilter(t)
  measureCards();draw()
  return
 }
 const copyBtn=e.target.closest('[data-copy-cell]')
 if(copyBtn){
  e.stopPropagation()
  const rowEl=copyBtn.closest('.row')
  const val=t.rows[current(t)]?.[+rowEl.dataset.index]??''
  navigator.clipboard?.writeText(val).then(()=>toast('Đã sao chép giá trị.')).catch(()=>toast('Không thể sao chép.'))
  return
 }
 const expBtn=e.target.closest('[data-expand-cell]')
 if(expBtn){
  e.stopPropagation()
  const rowEl=expBtn.closest('.row')
  const key=t.id+':'+current(t)+':'+rowEl.dataset.index
  if(expandedCells.has(key))expandedCells.delete(key)
  else expandedCells.add(key)
  paintRecords();measureCards();draw()
  return
 }
 const row=e.target.closest('.row')
 const step=e.target.closest('[data-step]')
 if(step){
  records.set(t.id,current(t)+Number(step.dataset.step))
  refreshRecords(t)
 }else if(e.target.closest('[data-refresh-query]'))refreshQueryTable(t)
 else if(e.target.closest('[data-props-toggle]')){
  const btn=e.target.closest('[data-props-toggle]')
  const next=btn.getAttribute('aria-expanded')!=='true'
  sqlFolds.set(t,next)
  btn.setAttribute('aria-expanded',String(next))
  card(t).querySelector('.property-list').hidden=!next
  measureCards();refreshView()
 }else if(e.target.closest('[data-schema]'))showSchema(t)
 else if(e.target.closest('[data-keys]'))tableOptions(t,true)
 else if(e.target.closest('[data-indexes]'))tableOptions(t,true,true)
 else if(e.target.closest('[data-menu]'))tableOptions(t)
 else if(e.target.closest('[data-view]'))showData(t)
 else if(row&&mode!=='hand')pick(t,+row.dataset.index,row)
}
function confirmClearWorkspace(){
 if(!tables.length&&!notes.length)return
 const ids=tables.map(t=>t.id)
 confirmAction('Xóa toàn bộ sơ đồ?',`Thao tác này sẽ xóa ${fmt(ids.length)} bảng, ${fmt(notes.length)} ghi chú cùng toàn bộ liên kết trong DataMap. Bạn có thể nhấn Ctrl+Z để hoàn tác.`,()=>{
  select(null)
  pushHistory()
  notes=[]
  records.clear();tables=[];links=[]
  render();home()
  if(!tables.length)$('start').focus()
 })
}

function overClearTarget(e){
 return !clearTarget.hidden&&clearTarget.contains(document.elementFromPoint(e.clientX,e.clientY))
}

function endClearDrag(){
 drag=null
 clearWorkspace.classList.remove('moving')
 clearWorkspace.style.removeProperty('transform')
 clearTarget.hidden=true
 clearTarget.classList.remove('over')
 board.classList.remove('grabbing')
}

clearWorkspace.onpointerdown=e=>{
 if(e.button!==0||drag)return
 drag={clear:true,x:e.clientX,y:e.clientY,id:e.pointerId}
 board.setPointerCapture(e.pointerId)
 board.classList.add('grabbing')
}
clearWorkspace.onclick=e=>{
 if(e.detail===0)confirmClearWorkspace()
}

// Track active touch pointers for pinch-to-zoom
const touches=new Map()
let pinch=null

board.onpointerdown=e=>{
 if(e.pointerType==='touch'){
  touches.set(e.pointerId,{x:e.clientX,y:e.clientY})
  if(touches.size===2){
   const pts=[...touches.values()]
   pinch={dist:Math.hypot(pts[1].x-pts[0].x,pts[1].y-pts[0].y),z}
   drag=null
   return
  }
 }
 if(e.target.closest('.float,button,input,textarea,.wire,#empty')||e.button>1||drag)return
 aside.classList.remove('open')
 const noteEl=e.target.closest('[data-note]')
 if(noteEl&&mode!=='hand'&&e.button===0){
  const noteObj=notes.find(n=>n.id===+noteEl.dataset.note)
  if(noteObj){
   drag={note:noteObj,noteEl,x:e.clientX,y:e.clientY,left:noteObj.x,top:noteObj.y,id:e.pointerId}
   board.setPointerCapture(e.pointerId)
   board.classList.add('grabbing')
   return
  }
 }
 const t=get(e.target.closest('article')?.dataset.id)
 const pan=mode==='hand'||e.button===1||!t
 const row=e.target.closest('.row')
 if(!pan&&row){
  drag={source:t,index:+row.dataset.index,x:e.clientX,y:e.clientY,id:e.pointerId}
  row.setPointerCapture(e.pointerId)
  return
 }
 if(!pan&&!e.target.closest('.head'))return
 if(!pan||mode!=='hand'){
  if(t&&e.shiftKey)select(t,true)
  else if(t&&!selectedIds.has(t.id))select(t,false)
  else if(!t)select(null)
 }
 const group=t?(selectedIds.has(t.id)?[...selectedIds].map(get).filter(x=>x&&!x.hidden):[t]):[]
 drag={
  t:pan?null:t,
  group:group.map(item=>({item,left:box(item).x,top:box(item).y})),
  x:e.clientX,y:e.clientY,left:pan?px:box(t).x,top:pan?py:box(t).y,id:e.pointerId
 }
 board.setPointerCapture(e.pointerId)
 board.classList.add('grabbing')
}
board.onpointermove=e=>{
 if(e.pointerType==='touch'&&touches.has(e.pointerId)){
  touches.set(e.pointerId,{x:e.clientX,y:e.clientY})
  if(pinch&&touches.size===2){
   const pts=[...touches.values()]
   const dist=Math.hypot(pts[1].x-pts[0].x,pts[1].y-pts[0].y)
   const rect=board.getBoundingClientRect()
   const mx=(pts[0].x+pts[1].x)/2-rect.left,my=(pts[0].y+pts[1].y)/2-rect.top
   if(pinch.dist>0)zoom(pinch.z*(dist/pinch.dist),mx,my)
   return
  }
 }
 if(!drag||drag.id!==e.pointerId)return
 const dx=e.clientX-drag.x,dy=e.clientY-drag.y,t=drag.t
 if(drag.clear){
  if(clearTarget.hidden&&Math.hypot(dx,dy)<5)return
  clearTarget.hidden=false
  clearWorkspace.classList.add('moving')
  clearWorkspace.style.transform=`translate(${dx}px,${dy}px)`
  clearTarget.classList.toggle('over',overClearTarget(e))
  return
 }
 if(drag.note){
  const nx=Math.round(drag.left+dx/z),ny=Math.round(drag.top+dy/z)
  drag.noteEl.style.left=nx+'px';drag.noteEl.style.top=ny+'px'
  drag.nx=nx;drag.ny=ny
  return
 }
 if(drag.source){
  if(!drag.moved&&Math.hypot(dx,dy)<5)return
  if(!drag.moved){
   drag.moved=true
   setMode('connect')
   board.setPointerCapture(e.pointerId)
   $('hint').textContent='Thả vào cột ở bảng khác để nối'
   $('lines').insertAdjacentHTML('beforeend','<path id="draft" fill="none" stroke-width="2.5" stroke-dasharray="6 4" pointer-events="none"/>')
  }
  const rect=board.getBoundingClientRect(),s=drag.source
  const X=(e.clientX-rect.left-px)/z,Y=(e.clientY-rect.top-py)/z
  const b=box(s)
  const x=b.x+(rightEdge(s,drag.index,X>b.x+b.w/2)?b.w:0),y=b.y+rowPosition(s,drag.index).cy+card(s).clientTop
  $('draft').setAttribute('d',`M${x} ${y} C${(x+X)/2} ${y} ${(x+X)/2} ${Y} ${X} ${Y}`)
  $('draft').setAttribute('stroke',paletteFor()[s.color][2])
  document.querySelector('.target')?.classList.remove('target')
  const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('.row')
  if(target&&!card(s).contains(target))target.classList.add('target')
  return
 }
 if(dx||dy)frameMode='manual'
 if(t){
  for(const g of drag.group)moveCard(g.item,g.left+dx/z,g.top+dy/z)
  draw()
 }else{px=drag.left+dx;py=drag.top+dy;view()}
}
board.onpointerup=board.onpointercancel=board.onlostpointercapture=e=>{
 if(e.pointerType==='touch'){
  touches.delete(e.pointerId)
  if(touches.size<2)pinch=null
 }
 if(drag?.id!==e.pointerId)return
 if(e.type==='lostpointercapture'&&board.hasPointerCapture(e.pointerId))return
 if(drag.clear){
  const dropped=e.type==='pointerup'&&overClearTarget(e)
  endClearDrag()
  if(dropped)confirmClearWorkspace()
  return
 }
 if(drag.note){
  if(drag.nx!==undefined&&(drag.nx!==drag.left||drag.ny!==drag.top)){
   pushHistory()
   drag.note.x=drag.nx;drag.note.y=drag.ny
   save()
  }
  drag=null;board.classList.remove('grabbing')
  return
 }
 if(drag.source&&drag.moved){
  const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('.row')
  $('draft')?.remove()
  document.querySelector('.target')?.classList.remove('target')
  setMode('pointer')
  if(e.type==='pointerup'&&target)link(drag.source.id,drag.index,+target.closest('.card').dataset.id,+target.dataset.index)
 }
 if(drag.t){
  const moved=drag.group.some(g=>box(g.item).x!==g.left||box(g.item).y!==g.top)
  if(moved){
   pushHistory()
   for(const g of drag.group){
    const pos=box(g.item)
    g.item.x=pos.x;g.item.y=pos.y
   }
   save()
  }
 }
 drag=null;board.classList.remove('grabbing')
}
board.addEventListener('wheel',e=>{
 const title=e.target.closest('.head b')
 if((e.target.closest('.many .fields,.note-text')||title&&title.scrollHeight>title.clientHeight)&&!e.ctrlKey&&!drag)return
 e.preventDefault()
 if(drag)return
 const panel=e.target.closest('article')
 if(!compact&&!e.ctrlKey&&panel&&panel.offsetHeight*z>board.clientHeight-164){
  frameMode='manual'
  if(e.shiftKey)px-=e.deltaY||e.deltaX
  else{px-=e.deltaX;py-=e.deltaY*(e.deltaMode===1?18:1)}
  view();return
 }
 const rect=board.getBoundingClientRect()
 zoom(z*Math.exp(-Math.sign(e.deltaY)*.12),e.clientX-rect.left,e.clientY-rect.top)
},{passive:false})
window.ondragover=e=>{
 e.preventDefault()
 if(!dialog.open&&$('loadingOverlay').hidden&&e.dataTransfer.types.includes('Files'))board.classList.add('drag')
}
window.ondragleave=e=>{if(!e.relatedTarget)board.classList.remove('drag')}
window.ondrop=e=>{
 e.preventDefault();board.classList.remove('drag')
 if(dialog.open||!$('loadingOverlay').hidden)return
 const files=[...e.dataTransfer.files]
 if(files.some(f=>/\.sql$/i.test(f.name)))openSQL(files)
 else importFiles(files)
}
$('workspaceBtn').onclick=workspacePanel
$('project').onclick=projectPanel
$('undo').onclick=undo
$('redo').onclick=redo
$('addNote').onclick=addStickyNote
$('themeToggle').onclick=()=>{applyTheme(!isDark());render(false)}
$('fontSize').onclick=()=>{
 const cur=document.documentElement.dataset.scale||'md'
 const next=fontScales[(fontScales.indexOf(cur)+1)%fontScales.length]
 applyFontScale(next)
 measureCards();draw()
 toast(fontLabels[next])
}
$('suggestLinks').onclick=suggestLinksPanel
$('find').oninput=sidebar
$('toggle').onclick=()=>{
 if(window.innerWidth<=900){aside.classList.toggle('open');return}
 aside.classList.toggle('collapsed')
 measureCards();refreshView()
}
$('density').onclick=()=>{
 compact=!compact
 board.classList.toggle('compact',compact)
 const button=$('density')
 button.innerHTML=icon(compact?'expand':'compact')+'<span>'+(compact?'Đầy đủ':'Thu gọn')+'</span>'
 button.title=compact?'Hiện đầy đủ các cột':'Thu gọn các bảng dài'
 button.setAttribute('aria-label',button.title)
 button.setAttribute('aria-pressed',String(compact))
 button.classList.toggle('active',compact)
 for(const t of visibleTables()){
  const btn=card(t).querySelector('[data-props-toggle]')
  if(!btn)continue
  sqlFolds.delete(t)
  btn.setAttribute('aria-expanded','false')
  card(t).querySelector('.property-list').hidden=true
 }
 measureCards();refreshView()
}
$('create').onclick=()=>tableOptions()
$('add').onclick=newRelation
$('import').onclick=$('start').onclick=()=>chooseFiles()
$('csvWizardBtn').onclick=()=>chooseWizardFile()
$('sql').onclick=$('startSQL').onclick=()=>openSQL()
$('clearDemo').onclick=()=>confirmAction('Xóa các bảng mẫu?','Các bảng mẫu, dữ liệu thêm vào chúng và liên kết liên quan sẽ bị xóa. Các bảng riêng của bạn được giữ lại.',()=>deleteTables(tables.filter(t=>t.demo).map(t=>t.id)))
$('restore').onclick=demo
$('arrange').onclick=()=>arrange(true)
$('fit').onclick=fit
$('scale').onclick=()=>zoom(1)
$('plus').onclick=()=>zoom(z*1.2)
$('minus').onclick=()=>zoom(z/1.2)
for(const k of ['pointer','hand','connect'])$(k).onclick=()=>setMode(mode===k?'pointer':k)
window.onkeydown=e=>{
 if(!($('loadingOverlay').hidden)&&e.key==='Escape'){
  e.preventDefault();$('loadingCancel').click();return
 }
 if(dialog.open)return
 const mod=e.ctrlKey||e.metaKey
 if(mod&&!e.altKey){
  const k=e.key.toLowerCase()
  if(k==='z'&&!e.target.matches('input,select,textarea')){e.preventDefault();if(e.shiftKey)redo();else undo();return}
  if(k==='y'&&!e.target.matches('input,select,textarea')){e.preventDefault();redo();return}
  if(k==='f'){e.preventDefault();aside.classList.remove('collapsed');aside.classList.add('open');$('find').focus();$('find').select();return}
  return
 }
 if(e.target.matches('input,select,textarea')||e.altKey)return
 if(drag){
  if(e.key==='Escape'){
   if(drag.clear){
    const id=drag.id
    endClearDrag()
    if(board.hasPointerCapture(id))board.releasePointerCapture(id)
    return
   }
   if(drag.note){drag.noteEl.style.left=drag.left+'px';drag.noteEl.style.top=drag.top+'px'}
   else if(drag.t)for(const g of drag.group)moveCard(g.item,g.left,g.top)
   else if(!drag.t&&!drag.source){px=drag.left;py=drag.top}
   drag=null
   board.classList.remove('grabbing')
   $('draft')?.remove()
   render(false)
  }
  return
 }
 switch(e.key.toLowerCase()){
  case 'escape':setMode('pointer');select(null);aside.classList.remove('open');break
  case 'f':fit();break
  case 'c':setMode('connect');break
  case 'v':setMode('pointer');break
  case 'h':setMode('hand');break
  case 'n':addStickyNote();break
  case '=':case '+':zoom(z*1.2);break
  case '-':zoom(z/1.2);break
  case '0':zoom(1);break
  case 'delete':case 'backspace':
   if(selectedIds.size){
    const ids=[...selectedIds]
    const label=ids.length===1?'“'+get(ids[0]).name+'”':fmt(ids.length)+' bảng đã chọn'
    confirmAction('Xóa '+label+'?','Các bảng và liên kết liên quan sẽ bị xóa khỏi sơ đồ. Bạn có thể nhấn Ctrl+Z để hoàn tác.',()=>{select(null);deleteTables(ids)})
   }
   break
 }
}
$('help').onclick=()=>openPanel('Sử dụng DataMap & Phím tắt',`<p><b>Nhập tệp lớn & Đa định dạng</b> · Hỗ trợ CSV, TSV, TXT, Excel nhiều Sheet (<code>.xlsx</code>), JSON / NDJSON và SQL. Tệp lớn được đọc phân luồng qua Web Worker kèm thanh tiến độ & nút Hủy. Bấm biểu tượng ⚙ cạnh Nhập tệp để mở <b>Trình tùy chỉnh CSV</b> (bỏ dòng tiêu đề thừa, chọn cột, chọn dấu phân cách & giới hạn dòng).</p>
<p><b>Sơ đồ lớn & Ghi chú</b> · Khi thu nhỏ dưới 46%, sơ đồ tự chuyển sang <b>Chế độ Tổng quan</b> dễ nhìn. Trên bảng nhiều cột có nút <b>Chỉ khóa</b> và <b>Lọc cột</b>. Có thể ẩn/hiện từng bảng hoặc lọc theo màu ở thanh bên, và đặt <b>Ghi chú dán (N)</b> lên sơ đồ.</p>
<p><b>Xem dữ liệu, Lọc lỗi khóa & Làm sạch</b> · Lọc riêng trên từng cột, <b>Ghim cột</b> bên trái, bấm nút <b>Dòng lỗi khóa</b> để lọc & tô màu đúng các ô bị trùng/thiếu/lệch FK, dùng <b>Làm sạch</b> để cắt khoảng trắng, xóa trùng, điền NULL hàng loạt, và bấm phím ↑ / ↓ trong khung chi tiết để duyệt nhanh từng dòng.</p>
<p><b>Xuất báo cáo</b> · Xuất CSV, SQL DDL (PostgreSQL / MySQL / SQL Server), ảnh PNG / SVG, Mermaid ERD, bản sao JSON hoặc <b>Báo cáo HTML độc lập 1 tệp</b> gửi cho đồng nghiệp mở xem trực tiếp.</p>
<p><b>Phím tắt</b> · <b>V</b> Chọn · <b>H</b> Kéo nền · <b>C</b> Nối cột · <b>N</b> Ghi chú mới · <b>F</b> Vừa màn hình · <b>+ / - / 0</b> Thu phóng · <b>Shift + Click</b> Chọn nhiều bảng · <b>Ctrl+Z / Ctrl+Y</b> Hoàn tác / Làm lại · <b>Ctrl+F</b> Tìm nhanh · <b>Delete</b> Xóa bảng chọn · <b>Esc</b> Hủy.</p>`)
window.onresize=()=>{
 if(!visibleTables().length)return
 measureCards()
 if(frameMode==='group'||frameMode==='focus'&&get(selected))refreshView()
 else{draw();home()}
}

function applyCompactState(next){
 compact=!!next
 board.classList.toggle('compact',compact)
 const button=$('density')
 if(!button)return
 button.innerHTML=icon(compact?'expand':'compact')+'<span>'+(compact?'Đầy đủ':'Thu gọn')+'</span>'
 button.title=compact?'Hiện đầy đủ các cột':'Thu gọn các bảng dài'
 button.setAttribute('aria-label',button.title)
 button.setAttribute('aria-pressed',String(compact))
 button.classList.toggle('active',compact)
}

function hydrateExternalState(payload,opts={}){
 const data=payload?.data||payload
 if(!data||!Array.isArray(data.tables))return false
 if(payload.theme==='dark'||payload.theme==='light')applyTheme(payload.theme==='dark',false)
 if(payload.compact!=null)applyCompactState(!!payload.compact)
 if(payload.preview!=null)setPreview(!!payload.preview)
 if(payload.title){
  document.title=payload.title+' • DataMap'
  if(workspace.active())workspace.active().name=payload.title
  updateWorkspaceLabel()
 }
 clearHistory();records.clear();cardFilters.clear();selected=null;selectedIds.clear()
 tables=data.tables.map(t=>({...t}))
 links=Array.isArray(data.links)?data.links.map(e=>e.slice()):[]
 notes=Array.isArray(data.notes)?data.notes.map(n=>({...n})):[]
 seq=data.seq||(Math.max(0,...tables.map(t=>t.id||0),...notes.map(n=>n.id||0))+1)
 if(payload.spacing==='wide'||payload.spacing==='normal')layoutSpacing=payload.spacing
 upgradeSampleKeys(tables,links)
 for(const t of tables)DataIndexes.invalidate(t)
 render(false,!!payload.autoLayout)
 if(!opts.keepView||frameMode!=='manual')home()
 return true
}

function connectLiveServer(){
 if(typeof EventSource==='undefined')return
 const es=new EventSource('/api/events')
 es.addEventListener('update',async e=>{
  try{
   const res=await fetch('/api/state',{cache:'no-store'})
   if(!res.ok)return
   const state=await res.json()
   hydrateExternalState(state,{keepView:true})
   $('saved').innerHTML=icon('check',16)+'Đồng bộ Live'
   const info=e.data?JSON.parse(e.data):null
   toast(info?.message||('Đã cập nhật sơ đồ trực tiếp ('+fmt(tables.length)+' bảng).'))
  }catch(err){console.error(err)}
 })
 es.onerror=()=>{
  if($('saved'))$('saved').textContent='Đang kết nối lại Live…'
 }
 es.onopen=()=>{
  if($('saved'))$('saved').innerHTML=icon('check',16)+'Đồng bộ Live'
 }
}

async function init(){
 document.body.inert=true
 try{
  if(window.__DATAMAP_LIVE__){
   workspace.setEphemeral(true,window.__DATAMAP_LIVE__.title||'DataMap Live','Đồng bộ Live')
   updateWorkspaceLabel()
   const res=await fetch('/api/state',{cache:'no-store'})
   if(res.ok){
    const state=await res.json()
    hydrateExternalState(state)
   }
   $('saved').innerHTML=icon('check',16)+'Đồng bộ Live'
   connectLiveServer()
   return
  }
  if(window.__DATAMAP_PRELOAD__){
   const pre=window.__DATAMAP_PRELOAD__
   if(pre.readonlyStorage!==false)workspace.setEphemeral(true,pre.title||'DataMap','Bản chụp độc lập')
   hydrateExternalState(pre)
   $('saved').innerHTML=icon('check',16)+'Bản chụp độc lập'
   if(pre.truncatedTables?.length){
    const summary=pre.truncatedTables.map(x=>x.name+' ('+fmt(x.embeddedRows)+'/'+fmt(x.originalRows)+')').join(', ')
    toast('Một số bảng lớn đã rút gọn khi nhúng HTML: '+summary)
   }
   return
  }
  const data=await workspace.load()
  updateWorkspaceLabel()
  if(data){
   tables=data.tables;links=data.links;seq=data.seq;notes=data.notes||[]
   upgradeSampleKeys(tables,links)
   render(false);home()
   $('saved').innerHTML=icon('check',16)+'Đã lưu cục bộ'
  }else demo()
 }catch(e){
  console.error(e)
  $('saved').textContent='Không mở được dữ liệu'
  toast('Không mở được sơ đồ đã lưu. Hãy thử tải lại trang.')
 }finally{document.body.inert=false}
}
init()
