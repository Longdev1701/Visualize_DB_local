'use strict'

const gridPrefs={formatNumbers:true}
const SQL_HISTORY_KEY='datamap-sql-history'
const LARGE_FILE_PROMPT_BYTES=20*1024*1024 // 20 MB
const LARGE_SQL_CHARS=1500000 // 1.5 MB text

function openPanel(title,body,wide=false){
 aside.classList.remove('open')
 dialog.className=wide?'wide':''
 dialog.innerHTML=`<div class="bar"><h2>${esc(title)}</h2>${wide?`<button id="toggleFullscreen" title="Mở rộng toàn màn hình" aria-pressed="false">${icon('maximize',18)}</button>`:''}<button id="closePanel" title="Đóng" autofocus>${icon('x',22)}</button></div>${body}`
 $('closePanel').onclick=()=>dialog.close()
 if($('toggleFullscreen')){
  $('toggleFullscreen').onclick=e=>{
   const full=dialog.classList.toggle('fullscreen')
   const btn=e.currentTarget
   btn.setAttribute('aria-pressed',String(full))
   btn.title=full?'Thu nhỏ cửa sổ':'Mở rộng toàn màn hình'
   btn.innerHTML=icon(full?'minimize':'maximize',18)
  }
 }
 if(!dialog.open)dialog.showModal()
 dialog.scrollTop=0
}

function confirmAction(title,detail,action,confirmLabel='Xóa'){
 openPanel(title,`<p>${esc(detail)}</p><div class="actions"><button id="cancel">Hủy</button><button id="confirm" class="remove">${esc(confirmLabel)}</button></div>`)
 $('cancel').onclick=()=>dialog.close()
 $('confirm').onclick=()=>{dialog.close();action()}
 $('cancel').focus()
}

function isIdentifierColumn(col){
 if(!col)return false
 if(col.pk||col.fk||col.sk)return true
 return /(^|_)(id|ma|code|year|nam|zip|phone|sdt)$|^(ma_|id_)/i.test(col.name)
}
function formatDisplayCell(value,colType,colMeta=null){
 if(value==null||value==='')return '<span class="null-pill">NULL</span>'
 const str=String(value)
 if(colType==='BOOL'){
  const low=str.trim().toLowerCase()
  if(low==='true'||low==='false')return `<span class="bool-pill ${low==='true'?'is-true':'is-false'}">${esc(str)}</span>`
 }
 if(gridPrefs.formatNumbers&&(colType==='INT'||colType==='FLOAT')&&!isIdentifierColumn(colMeta)){
  const trimmed=str.trim()
  if(/^-?\d+$/.test(trimmed)&&trimmed.length<=15&&!/^-?0\d/.test(trimmed)){
   return esc(Number(trimmed).toLocaleString('vi-VN'))
  }
  if(/^-?\d+\.\d+$/.test(trimmed)&&trimmed.length<=16){
   const [intPart,decPart]=trimmed.split('.')
   return esc(Number(intPart).toLocaleString('vi-VN')+','+decPart)
  }
 }
 return esc(str)
}

function tryPrettyJSON(value){
 const s=String(value??'').trim()
 if(!s||!(s.startsWith('{')&&s.endsWith('}')||s.startsWith('[')&&s.endsWith(']')))return null
 try{return JSON.stringify(JSON.parse(s),null,2)}
 catch{return null}
}

function evalColumnFilter(rawVal,colType,rule){
 const v=String(rawVal??'').trim()
 if(rule.op==='empty')return v===''
 if(rule.op==='notEmpty')return v!==''
 const target=rule.val.trim()
 if(rule.op==='contains')return v.toLowerCase().includes(target.toLowerCase())
 if(rule.op==='eq'){
  if(colType==='INT'||colType==='FLOAT')return v!==''&&DataMapSQL.compareValues(v,target,{type:'FLOAT'})===0
  return v.toLowerCase()===target.toLowerCase()
 }
 if(rule.op==='neq'){
  if(colType==='INT'||colType==='FLOAT')return v===''||DataMapSQL.compareValues(v,target,{type:'FLOAT'})!==0
  return v.toLowerCase()!==target.toLowerCase()
 }
 if(!v)return false
 if(colType==='DATE'){
  const da=parseDateValue(v),db=parseDateValue(target)
  if(da!==null&&db!==null)return rule.op==='gt'?da>db:da<db
 }
 const order=DataMapSQL.compareValues(v,target,{type:colType==='INT'||colType==='FLOAT'?'FLOAT':'TEXT'})
 return rule.op==='gt'?order>0:order<0
}

// High-performance index-based Data Grid (zero indexOf scans, async chunked filtering on 100k+ rows,
// per-column filters, pinned columns, and direct key-violation cell highlighting)
function grid(names,rows,drill,source,displayValue=value=>value,opts={}){
 const pageSize=50,collator=new Intl.Collator('vi',{numeric:true})
 let order=-1,sign=1,page=0,filterTimer=null,activeRowIdx=-1,activeColIdx=-1,filterJob=0
 let filteredIdx=Array.from({length:rows.length},(_,i)=>i)
 let onlyIssues=!!opts.onlyIssues
 let issueInfo=opts.issueInfo||null
 const hiddenCols=new Set()
 const pinnedCols=new Set()
 const colFilters=new Map() // colIdx -> { op, val }
 const colWidths=new Map()
 const colTypes=source?source.cols.map(c=>c.type):names.map((_,i)=>drill&&i>0?'INT':'TEXT')
 const exportName=opts.exportName||(source?source.name:'doi-chieu')
 const hasKeyWarnings=source&&(issueInfo?issueInfo.totalRows>0:checkKeys(source,tables).length>0)

 $('grid').innerHTML=`<div class="bar grid-toolbar">
  <label class="search">${icon('search')}<input type="search" id="filter" placeholder="Tìm toàn bảng..." value="${esc(opts.initialFilter||'')}"></label>
  <small id="matches"></small>
  ${hasKeyWarnings?`<button type="button" id="filterIssuesBtn" class="tool-chip issue-chip${onlyIssues?' active':''}" title="Chỉ hiển thị và tô màu các dòng vi phạm ràng buộc khóa (PK, UQ, FK, NOT NULL)">${icon('warn',14)} <span id="issueBtnText">${issueInfo?fmt(issueInfo.totalRows)+' dòng lỗi khóa':'Tìm dòng lỗi khóa'}</span></button>`:''}
  <div class="space"></div>
  ${source?`<button type="button" id="toggleFmtNum" class="tool-chip${gridPrefs.formatNumbers?' active':''}" title="Bật/tắt dấu phân tách hàng nghìn cho cột số">1.000</button>
  <div class="col-picker-wrap"><button type="button" id="colPickerBtn" class="tool-chip" title="Ẩn hoặc hiện cột">${icon('columns',15)} Cột <span id="colPickerCount"></span></button><div id="colPickerMenu" class="popover-menu" hidden></div></div>`:''}
  <button type="button" id="exportGridCSV" class="tool-chip" title="Xuất dữ liệu đang lọc ra tệp CSV">${icon('download',15)} Xuất CSV</button>
 </div>
 <div id="activeColFilters" class="active-filters" hidden></div>
 <div class="grid-workspace">
  <div class="grid-main">
   <div class="grid"><table><thead></thead><tbody></tbody></table></div>
   <div id="colActionPopover" class="popover-menu col-action-popover" hidden></div>
   <div class="pager"><small class="grid-tip">${source?'Bấm ô xem chi tiết · Phễu để lọc/ghim cột':''}</small><div class="space"></div><button id="prev" title="Trang trước">${icon('left')}</button>Trang <input id="jump" type="number" aria-label="Tới trang" min="1" value="1"><span id="page"></span><button id="next" title="Trang sau">${icon('right')}</button></div>
  </div>
  <aside id="rowInspector" class="row-inspector" hidden></aside>
 </div>`
 const section=dialog.querySelector('.grid')
 const inspector=$('rowInspector')
 const colPopover=$('colActionPopover')
 section.classList.toggle('matrix',!!drill)

 function visibleCols(){
  // Pinned columns appear first in order, followed by remaining visible columns
  const all=names.map((_,i)=>i).filter(i=>!hiddenCols.has(i))
  if(!pinnedCols.size)return all
  return [...all.filter(i=>pinnedCols.has(i)),...all.filter(i=>!pinnedCols.has(i))]
 }
 function updateScrollShadows(){
  section.classList.toggle('scroll-left',section.scrollLeft>4)
  section.classList.toggle('scroll-right',section.scrollLeft+section.clientWidth<section.scrollWidth-4)
 }
 section.onscroll=updateScrollShadows

 function renderActiveFilterChips(){
  const bar=$('activeColFilters')
  if(!colFilters.size&&!pinnedCols.size){bar.hidden=true;bar.innerHTML='';return}
  const opLabels={contains:'chứa',eq:'=',neq:'≠',gt:'>',lt:'<',empty:'là NULL',notEmpty:'có dữ liệu'}
  const chips=[]
  for(const c of pinnedCols){
   chips.push(`<span class="filter-pill pin-pill">${icon('pin',12)} Ghim: <b>${esc(names[c])}</b><button type="button" data-unpin="${c}" title="Bỏ ghim">${icon('x',12)}</button></span>`)
  }
  for(const [c,rule] of colFilters.entries()){
   const desc=rule.op==='empty'||rule.op==='notEmpty'?opLabels[rule.op]:`${opLabels[rule.op]} “${rule.val}”`
   chips.push(`<span class="filter-pill">${icon('filter',12)} <b>${esc(names[c])}</b> ${esc(desc)}<button type="button" data-clear-cf="${c}" title="Bỏ lọc cột này">${icon('x',12)}</button></span>`)
  }
  if(colFilters.size>1)chips.push(`<button type="button" class="clear-all-cf" data-clear-all-cf>Xóa tất cả bộ lọc</button>`)
  bar.hidden=false
  bar.innerHTML=chips.join('')
 }
 $('activeColFilters').onclick=e=>{
  const unpin=e.target.closest('[data-unpin]')
  if(unpin){pinnedCols.delete(+unpin.dataset.unpin);renderActiveFilterChips();paint();return}
  const clr=e.target.closest('[data-clear-cf]')
  if(clr){colFilters.delete(+clr.dataset.clearCf);renderActiveFilterChips();update();return}
  if(e.target.closest('[data-clear-all-cf]')){colFilters.clear();renderActiveFilterChips();update()}
 }

 function cell(value,j,visOffset){
  if(!drill){
   const html=formatDisplayCell(value,colTypes[j],source?.cols[j])
   return `<div class="grid-cell-text">${html}</div>`
  }
  if(!j)return `<button class="value" data-drill="${visOffset}">${esc(displayValue(value))}</button>`
  return `<span class="occurrences${value===0?' missing':''}" title="${value===0?'Không có ở nguồn này':fmt(value)+' dòng'}">${fmt(value)}</span>`
 }

 function stepInspectorRow(delta){
  if(!source||activeRowIdx<0||inspector.hidden)return
  const posInFiltered=filteredIdx.indexOf(activeRowIdx)
  const nextPos=posInFiltered>=0?posInFiltered+delta:0
  if(nextPos<0||nextPos>=filteredIdx.length)return
  const nextRowIdx=filteredIdx[nextPos]
  const targetPage=Math.floor(nextPos/pageSize)
  if(targetPage!==page)page=targetPage
  openInspector(nextRowIdx,activeColIdx)
  paint()
 }

 function openInspector(sourceRowIdx,focusCol){
  if(!source||sourceRowIdx<0||!source.rows[sourceRowIdx])return
  activeRowIdx=sourceRowIdx;activeColIdx=focusCol
  const row=source.rows[sourceRowIdx]
  const focusVal=focusCol>=0?(row[focusCol]??''):''
  const pretty=focusCol>=0?tryPrettyJSON(focusVal):null
  const rowIssues=issueInfo?.byRow.get(sourceRowIdx)
  const posInFiltered=filteredIdx.indexOf(sourceRowIdx)
  inspector.hidden=false
  inspector.innerHTML=`
   <div class="inspector-head">
    <strong>Dòng #${fmt(sourceRowIdx+1)}</strong>
    <button type="button" id="inspPrev" title="Dòng trước (Phím ↑)" ${posInFiltered<=0?'disabled':''}>${icon('up',14)}</button>
    <button type="button" id="inspNext" title="Dòng tiếp theo (Phím ↓)" ${posInFiltered<0||posInFiltered>=filteredIdx.length-1?'disabled':''}>${icon('down',14)}</button>
    <div class="space"></div>
    <button type="button" id="inspJump" title="Xem dòng này trên sơ đồ">${icon('eye',15)}</button>
    <button type="button" id="inspEdit" title="Sửa dòng này">${icon('edit',15)} Sửa</button>
    <button type="button" id="inspDelete" class="danger" title="Xóa dòng này">${icon('trash',15)}</button>
    <button type="button" id="inspClose" title="Đóng khung chi tiết">${icon('x',16)}</button>
   </div>
   ${rowIssues?`<div class="inspector-issues">${[...rowIssues.entries()].flatMap(([cIdx,msgs])=>msgs.map(m=>`<div><b>${esc(source.cols[cIdx]?.name||'Khóa')}:</b> ${esc(m)}</div>`)).join('')}</div>`:''}
   ${focusCol>=0?`<div class="inspector-focus">
    <div class="inspector-focus-bar">
     <b>${esc(source.cols[focusCol].name)}</b>
     <span class="type">${esc(source.cols[focusCol].sqlType||source.cols[focusCol].type)}</span>
     <div class="space"></div>
     <small>${focusVal?fmt(focusVal.length)+' ký tự':'NULL'}</small>
     ${focusVal?`<button type="button" data-copy-text="${esc(focusVal)}" title="Sao chép">${icon('copy',14)} Chép</button>`:''}
    </div>
    ${pretty?`<pre class="inspector-json"><code>${esc(pretty)}</code></pre>`:`<div class="inspector-full-val">${focusVal?esc(focusVal):'<span class="null-pill">NULL</span>'}</div>`}
   </div>`:''}
   <div class="inspector-fields">${source.cols.map((c,i)=>{
    const v=row[i]??''
    const cellWarn=rowIssues?.get(i)
    return `<div class="inspector-item${i===focusCol?' active':''}${cellWarn?' has-issue':''}" data-insp-col="${i}">
     <div class="inspector-item-head"><span>${esc(c.name)}</span>${keyBadges(source,i)}<span class="type">${esc(c.sqlType||c.type)}</span>${v?`<button type="button" class="mini-copy" data-copy-text="${esc(v)}" title="Sao chép">${icon('copy',12)}</button>`:''}</div>
     <div class="inspector-item-val">${v?esc(v):'<span class="null-pill">NULL</span>'}</div>
     ${cellWarn?`<small class="inspector-warn-note">${esc(cellWarn.join(' · '))}</small>`:''}
    </div>`
   }).join('')}</div>`
  $('inspPrev').onclick=()=>stepInspectorRow(-1)
  $('inspNext').onclick=()=>stepInspectorRow(1)
  $('inspClose').onclick=()=>{inspector.hidden=true;activeRowIdx=-1;paint()}
  $('inspJump').onclick=()=>{
   dialog.close()
   records.set(source.id,sourceRowIdx)
   select(source)
   if(!preview)$('preview').click()
   else refreshRecords(source)
   fit()
   if(z<.65)focusTable(source)
   else select(source)
  }
  $('inspEdit').onclick=()=>editRow(source,sourceRowIdx)
  $('inspDelete').onclick=()=>confirmAction('Xóa dòng #'+fmt(sourceRowIdx+1)+'?','Dòng dữ liệu này sẽ bị xóa khỏi bảng “'+source.name+'”. Bạn có thể nhấn Ctrl+Z để hoàn tác.',()=>{
   pushHistory()
   source.rows=source.rows.filter((_,idx)=>idx!==sourceRowIdx)
   DataIndexes.invalidate(source)
   render();showData(source)
   toast('Đã xóa dòng #'+fmt(sourceRowIdx+1))
  })
  inspector.onclick=e=>{
   const cp=e.target.closest('[data-copy-text]')
   if(cp){
    e.stopPropagation()
    navigator.clipboard?.writeText(cp.dataset.copyText).then(()=>toast('Đã sao chép.')).catch(()=>toast('Không thể sao chép.'))
    return
   }
   const item=e.target.closest('[data-insp-col]')
   if(item)openInspector(sourceRowIdx,+item.dataset.inspCol)
  }
 }

 function openColPopover(colIdx,anchorBtn){
  const cur=colFilters.get(colIdx)||{op:'contains',val:''}
  const isPinned=pinnedCols.has(colIdx)
  colPopover.hidden=false
  const hostRect=dialog.querySelector('.grid-main').getBoundingClientRect()
  const btnRect=anchorBtn.getBoundingClientRect()
  colPopover.style.top=Math.max(4,btnRect.bottom-hostRect.top+4)+'px'
  colPopover.style.left=Math.max(8,Math.min(hostRect.width-250,btnRect.left-hostRect.left-120))+'px'
  colPopover.innerHTML=`
   <div class="col-pop-title"><strong>${esc(names[colIdx])}</strong><span class="type">${esc(colTypes[colIdx])}</span></div>
   <button type="button" id="popPinBtn" class="pop-pin-btn${isPinned?' active':''}">${icon('pin',14)} ${isPinned?'Bỏ ghim cột này':'Ghim cột bên trái'}</button>
   <div class="pop-filter-form">
    <small>Lọc theo điều kiện cột</small>
    <select id="popFilterOp">
     <option value="contains" ${cur.op==='contains'?'selected':''}>Chứa chuỗi</option>
     <option value="eq" ${cur.op==='eq'?'selected':''}>Bằng (=)</option>
     <option value="neq" ${cur.op==='neq'?'selected':''}>Khác (≠)</option>
     <option value="gt" ${cur.op==='gt'?'selected':''}>Lớn hơn (&gt;)</option>
     <option value="lt" ${cur.op==='lt'?'selected':''}>Nhỏ hơn (&lt;)</option>
     <option value="empty" ${cur.op==='empty'?'selected':''}>Chỉ ô trống (NULL)</option>
     <option value="notEmpty" ${cur.op==='notEmpty'?'selected':''}>Chỉ ô có dữ liệu</option>
    </select>
    <input type="text" id="popFilterVal" placeholder="Giá trị lọc…" value="${esc(cur.val)}" ${cur.op==='empty'||cur.op==='notEmpty'?'hidden':''}>
    <div class="pop-actions">
     ${colFilters.has(colIdx)?`<button type="button" id="popClearBtn" class="danger">Bỏ lọc</button>`:''}
     <div class="space"></div>
     <button type="button" id="popApplyBtn" class="primary">Áp dụng</button>
    </div>
   </div>`
  $('popPinBtn').onclick=()=>{
   if(pinnedCols.has(colIdx))pinnedCols.delete(colIdx)
   else pinnedCols.add(colIdx)
   colPopover.hidden=true
   renderActiveFilterChips();paint()
  }
  $('popFilterOp').onchange=e=>{
   $('popFilterVal').hidden=e.target.value==='empty'||e.target.value==='notEmpty'
   if(!$('popFilterVal').hidden)$('popFilterVal').focus()
  }
  const applyColFilter=()=>{
   const op=$('popFilterOp').value,val=$('popFilterVal').value
   if(op!=='empty'&&op!=='notEmpty'&&!val.trim())colFilters.delete(colIdx)
   else colFilters.set(colIdx,{op,val})
   colPopover.hidden=true
   renderActiveFilterChips();update()
  }
  $('popApplyBtn').onclick=applyColFilter
  $('popFilterVal').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();applyColFilter()}}
  if($('popClearBtn'))$('popClearBtn').onclick=()=>{
   colFilters.delete(colIdx);colPopover.hidden=true
   renderActiveFilterChips();update()
  }
  if(!$('popFilterVal').hidden)$('popFilterVal').focus()
 }

 function paint(){
  const cols=visibleCols()
  const n=Math.max(1,Math.ceil(filteredIdx.length/pageSize))
  if(page>=n)page=n-1
  const sliceIdx=filteredIdx.slice(page*pageSize,(page+1)*pageSize)
  const sizes=names.map((name,i)=>{
   const size=sliceIdx.reduce((max,rIdx)=>Math.max(max,String(rows[rIdx][i]??'').length),name.length)
   return size>32?'long-text':size>15?'medium-text':''
  })
  $('prev').disabled=!page;$('next').disabled=page+1===n
  $('page').textContent='/ '+fmt(n);$('jump').value=page+1;$('jump').max=n
  $('matches').textContent=fmt(filteredIdx.length)+' dòng'+(filteredIdx.length!==rows.length?' / '+fmt(rows.length):'')
  if($('colPickerCount'))$('colPickerCount').textContent=hiddenCols.size?(cols.length+'/'+names.length):''

  // Compute sticky left offsets for pinned columns (starting after '#' column width 48px)
  const pinLeft=new Map()
  let accLeft=48
  for(const c of cols){
   if(!pinnedCols.has(c))continue
   pinLeft.set(c,accLeft)
   accLeft+=colWidths.get(c)||(sizes[c]==='long-text'?230:sizes[c]==='medium-text'?175:155)
  }

  section.querySelector('thead').innerHTML='<tr><th>#</th>'+cols.map(i=>{
   const isNum=(colTypes[i]==='INT'||colTypes[i]==='FLOAT')&&!drill
   const isPinned=pinLeft.has(i)
   const hasCF=colFilters.has(i)
   const w=colWidths.get(i)||(isPinned?(sizes[i]==='long-text'?230:sizes[i]==='medium-text'?175:155):null)
   const styles=[]
   if(w)styles.push(`width:${w}px;min-width:${w}px;max-width:${w}px`)
   if(isPinned)styles.push(`left:${pinLeft.get(i)}px`)
   const styleAttr=styles.length?` style="${styles.join(';')}"`:''
   return `<th class="${sizes[i]}${isNum?' num-col':''}${isPinned?' pinned-col':''}" data-col="${i}"${styleAttr} title="Bấm tiêu đề để sắp xếp · Bấm phễu để lọc/ghim cột"><div class="column-title"><span class="th-label">${esc(names[i])}${i===order?sign>0?' ↑':' ↓':''}</span>${source?keyBadges(source,i):''}${!drill?`<button type="button" class="col-menu-btn${hasCF||isPinned?' active':''}" data-col-menu="${i}" title="Lọc hoặc ghim cột ${esc(names[i])}">${icon(isPinned?'pin':'filter',12)}</button>`:''}</div><span class="col-resize" data-resize="${i}"></span></th>`
  }).join('')+'</tr>'

  section.querySelector('tbody').innerHTML=sliceIdx.map((line,i)=>{
   const r=rows[line]
   const visOffset=page*pageSize+i
   const rowIssues=source&&issueInfo?.byRow.get(line)
   const rowTitle=source?`<button class="value" data-record="${line}" title="Xem dòng trên sơ đồ">${line+1}</button>`:line+1
   const trClasses=[]
   if(source&&line===activeRowIdx)trClasses.push('row-selected')
   if(rowIssues)trClasses.push('row-has-issue')
   const clsAttr=trClasses.length?` class="${trClasses.join(' ')}"`:''
   return `<tr${clsAttr} data-line="${line}"><td class="num">${rowTitle}</td>${cols.map(j=>{
    const isNum=(colTypes[j]==='INT'||colTypes[j]==='FLOAT')&&!drill
    const isPinned=pinLeft.has(j)
    const cellWarn=rowIssues?.get(j)
    const w=colWidths.get(j)||(isPinned?(sizes[j]==='long-text'?230:sizes[j]==='medium-text'?175:155):null)
    const styles=[]
    if(w)styles.push(`width:${w}px;max-width:${w}px`)
    if(isPinned)styles.push(`left:${pinLeft.get(j)}px`)
    const styleAttr=styles.length?` style="${styles.join(';')}"`:''
    const tdClasses=[]
    if(isNum)tdClasses.push('num-col')
    if(isPinned)tdClasses.push('pinned-col')
    if(source&&line===activeRowIdx&&j===activeColIdx)tdClasses.push('cell-selected')
    if(cellWarn)tdClasses.push('cell-issue')
    const tipAttr=cellWarn?` title="${esc(cellWarn.join(' · '))}"`:''
    return `<td class="${tdClasses.join(' ')}" data-cell-col="${j}"${styleAttr}${tipAttr}>${cell(r[j],j,visOffset)}</td>`
   }).join('')}</tr>`
  }).join('')||`<tr><td colspan="${cols.length+1}" class="empty-row">Không có dòng nào phù hợp</td></tr>`
  section.scrollTop=0
  requestAnimationFrame(updateScrollShadows)
 }

 async function update(){
  const jobId=++filterJob
  const q=$('filter').value.trim().toLowerCase()
  const rules=[...colFilters.entries()]
  const needFilter=Boolean(q||rules.length||onlyIssues)
  let nextIdx=[]
  if(!needFilter){
   nextIdx=Array.from({length:rows.length},(_,i)=>i)
  }else{
   const baseIndices=onlyIssues&&issueInfo?[...issueInfo.byRow.keys()]:null
   const total=baseIndices?baseIndices.length:rows.length
   const CHUNK=25000
   for(let s=0;s<total;s+=CHUNK){
    if(jobId!==filterJob)return
    const end=Math.min(total,s+CHUNK)
    for(let k=s;k<end;k++){
     const rIdx=baseIndices?baseIndices[k]:k
     const r=rows[rIdx]
     if(q&&!r.some(v=>String(v??'').toLowerCase().includes(q)))continue
     if(rules.length&&!rules.every(([cIdx,rule])=>evalColumnFilter(r[cIdx],colTypes[cIdx],rule)))continue
     nextIdx.push(rIdx)
    }
    if(end<total){
     $('matches').textContent=`Đang lọc ${Math.round(end/total*100)}%…`
     await new Promise(res=>setTimeout(res,0))
    }
   }
  }
  if(jobId!==filterJob)return
  if(order!==-1){
   const isDate=colTypes[order]==='DATE'
   const isNumeric=colTypes[order]==='INT'||colTypes[order]==='FLOAT'
   const numberType={type:'FLOAT'}
   nextIdx.sort((ia,ib)=>{
    const va=String(rows[ia][order]??'').trim(),vb=String(rows[ib][order]??'').trim()
    if(!va&&!vb)return 0
    if(!va)return 1
    if(!vb)return -1
    if(isNumeric)return sign*DataMapSQL.compareValues(va,vb,numberType)
    if(isDate){
     const da=parseDateValue(va),db=parseDateValue(vb)
     if(da!==null&&db!==null)return sign*(da-db)
    }
    return sign*collator.compare(va,vb)
   })
  }
  filteredIdx=nextIdx
  page=0;paint()
 }

 if($('filterIssuesBtn'))$('filterIssuesBtn').onclick=()=>{
  if(!issueInfo){
   $('issueBtnText').textContent='Đang quét lỗi…'
   setTimeout(()=>{
    issueInfo=findKeyIssueRows(source,tables)
    onlyIssues=issueInfo.totalRows>0
    $('filterIssuesBtn').classList.toggle('active',onlyIssues)
    $('issueBtnText').textContent=fmt(issueInfo.totalRows)+' dòng lỗi khóa'
    update()
   },15)
   return
  }
  onlyIssues=!onlyIssues
  $('filterIssuesBtn').classList.toggle('active',onlyIssues)
  update()
 }

 // Column resizing via pointer drag
 let resizing=null
 section.onpointerdown=e=>{
  const handle=e.target.closest('[data-resize]')
  if(!handle)return
  e.preventDefault();e.stopPropagation()
  const th=handle.closest('th')
  resizing={col:+handle.dataset.resize,startX:e.clientX,startW:th.offsetWidth}
  handle.setPointerCapture(e.pointerId)
 }
 section.onpointermove=e=>{
  if(!resizing)return
  const nextW=Math.max(72,Math.min(720,resizing.startW+(e.clientX-resizing.startX)))
  colWidths.set(resizing.col,nextW)
  const th=section.querySelector(`th[data-col="${resizing.col}"]`)
  if(th){th.style.width=th.style.minWidth=th.style.maxWidth=nextW+'px'}
  section.querySelectorAll(`td[data-cell-col="${resizing.col}"]`).forEach(td=>{td.style.width=td.style.maxWidth=nextW+'px'})
 }
 section.onpointerup=section.onpointercancel=()=>{if(resizing)setTimeout(()=>{resizing=null},50)}

 section.onclick=e=>{
  if(resizing||e.target.closest('[data-resize]'))return
  const menuBtn=e.target.closest('[data-col-menu]')
  if(menuBtn){
   e.stopPropagation()
   openColPopover(+menuBtn.dataset.colMenu,menuBtn)
   return
  }
  const col=e.target.closest('th[data-col]'),drillCell=e.target.closest('[data-drill]')
  if(col){const i=+col.dataset.col;sign=order===i?-sign:1;order=i;update();return}
  if(drillCell){
   const rIdx=filteredIdx[+drillCell.dataset.drill]
   if(rIdx!==undefined)drill(rows[rIdx][0])
   return
  }
  if(e.target.hasAttribute('data-record')){
   dialog.close()
   records.set(source.id,+e.target.dataset.record)
   select(source)
   if(!preview)$('preview').click()
   else refreshRecords(source)
   fit()
   if(z<.65)focusTable(source)
   else select(source)
   return
  }
  const td=e.target.closest('td[data-cell-col]')
  if(td&&source){
   const tr=td.closest('tr')
   openInspector(+tr.dataset.line,+td.dataset.cellCol)
   paint()
  }
 }

 // Keyboard Up / Down arrow navigation when Row Inspector is open
 dialog.onkeydown=e=>{
  if(inspector.hidden||e.target.matches('input,select,textarea'))return
  if(e.key==='ArrowDown'){e.preventDefault();stepInspectorRow(1)}
  else if(e.key==='ArrowUp'){e.preventDefault();stepInspectorRow(-1)}
 }

 if($('toggleFmtNum'))$('toggleFmtNum').onclick=e=>{
  gridPrefs.formatNumbers=!gridPrefs.formatNumbers
  e.currentTarget.classList.toggle('active',gridPrefs.formatNumbers)
  paint()
 }

 if($('colPickerBtn')){
  const menu=$('colPickerMenu')
  function buildMenu(){
   menu.innerHTML=`<div class="popover-actions"><button type="button" data-col-all>Hiện tất cả</button><small>${visibleCols().length}/${names.length}</small></div>`+
    names.map((name,i)=>`<label><input type="checkbox" data-col-vis="${i}" ${hiddenCols.has(i)?'':'checked'}><span>${esc(name)}</span></label>`).join('')
  }
  $('colPickerBtn').onclick=e=>{
   e.stopPropagation()
   colPopover.hidden=true
   if(menu.hidden)buildMenu()
   menu.hidden=!menu.hidden
  }
  menu.onchange=e=>{
   const cb=e.target.closest('[data-col-vis]')
   if(!cb)return
   const i=+cb.dataset.colVis
   if(cb.checked)hiddenCols.delete(i)
   else if(visibleCols().length>1)hiddenCols.add(i)
   else{cb.checked=true;return}
   paint()
   buildMenu()
  }
  menu.onclick=e=>{
   if(e.target.hasAttribute('data-col-all')){hiddenCols.clear();paint();buildMenu()}
  }
 }
 dialog.onclick=e=>{
  if($('colPickerMenu')&&!e.target.closest('.col-picker-wrap'))$('colPickerMenu').hidden=true
  if(colPopover&&!e.target.closest('.col-action-popover,[data-col-menu]'))colPopover.hidden=true
 }

 $('exportGridCSV').onclick=()=>{
  const cols=visibleCols()
  const outHeaders=cols.map(i=>names[i])
  const outRows=filteredIdx.map(rIdx=>{
   const r=rows[rIdx]
   return cols.map((i,idx)=>drill&&idx===0?displayValue(r[i]):(r[i]??''))
  })
  download(exportName.replace(/[\\/:*?"<>|]+/g,'_')+'.csv',toCSV(outHeaders,outRows),'text/csv;charset=utf-8')
  toast('Đã xuất '+fmt(outRows.length)+' dòng ra tệp CSV.')
 }

 $('filter').oninput=()=>{
  clearTimeout(filterTimer)
  filterTimer=setTimeout(update,rows.length>5000?180:60)
 }
 $('prev').onclick=()=>{page--;paint()}
 $('next').onclick=()=>{page++;paint()}
 $('jump').onchange=()=>{
  page=Math.max(0,Math.min(Math.trunc(+$('jump').value)-1,+$('jump').max-1))
  paint()
 }
 $('jump').onkeydown=e=>{if(e.key==='Enter')e.target.blur()}
 if(opts.initialFilter||onlyIssues)update()
 else paint()
}

async function renderProfile(t){
 const container=$('grid')
 if(t.rows.length>35000){
  container.innerHTML=`<div class="profile-loading">Đang thống kê ${fmt(t.rows.length)} dòng trên ${t.cols.length} cột…</div>`
  await new Promise(r=>setTimeout(r,20))
 }
 if(!dialog.open)return
 const stats=profileTable(t)
 container.innerHTML=`<div class="profile-grid">${stats.map(s=>{
  const fillPct=s.total?Math.round(s.nonEmpty/s.total*1000)/10:0
  const maxTop=s.top[0]?.[1]||1
  return `<article class="profile-card">
   <div class="profile-head">
    <strong>${esc(s.name)}</strong>
    ${keyBadges(t,s.index)}
    <span class="type">${esc(s.sqlType)}</span>
   </div>
   <div class="profile-bar" title="Có dữ liệu: ${fillPct}% · Trống: ${s.blankPct}%">
    <div class="profile-bar-fill" style="width:${fillPct}%"></div>
   </div>
   <div class="profile-metrics">
    <span><b>${fmt(s.nonEmpty)}</b> có dữ liệu (${fillPct}%)</span>
    <span class="${s.blanks?'metric-warn':''}"><b>${fmt(s.blanks)}</b> trống (${s.blankPct}%)</span>
    <span><b>${fmt(s.distinct)}</b> duy nhất (${s.uniquePct}%)</span>
    <span><b>${fmt(s.repeated)}</b> trùng</span>
   </div>
   ${s.min!=null||s.avg!=null?`<div class="profile-range">
    ${s.min!=null?`<span>Min: <code>${esc(s.min)}</code></span>`:''}
    ${s.max!=null?`<span>Max: <code>${esc(s.max)}</code></span>`:''}
    ${s.avg!=null?`<span>TB: <code>${esc(fmt(s.avg))}</code></span>`:''}
   </div>`:s.nonEmpty?`<div class="profile-range"><span>Độ dài: <code>${s.minLen} – ${s.maxLen}</code> ký tự</span></div>`:''}
   ${s.top.length?`<div class="profile-top"><small>Giá trị phổ biến (bấm để lọc)</small>${s.top.map(([val,cnt])=>`
    <button type="button" class="top-val-row" data-filter-val="${esc(val)}" title="${esc(val)} (${fmt(cnt)} dòng)">
     <span class="top-val-bar" style="width:${Math.max(4,Math.round(cnt/maxTop*100))}%"></span>
     <span class="top-val-text">${esc(val)}</span>
     <small>${fmt(cnt)}</small>
    </button>`).join('')}</div>`:'<small class="profile-empty">Cột chưa có dữ liệu</small>'}
  </article>`
 }).join('')}</div>`
 container.onclick=e=>{
  const btn=e.target.closest('[data-filter-val]')
  if(btn)showData(t,'data',btn.dataset.filterVal)
 }
}

function cleanDataPanel(t){
 openPanel('Làm sạch dữ liệu · '+t.name,`<form id="cleanForm" class="clean-form">
  <p>Tất cả thao tác làm sạch chỉ áp dụng trên bản sao trong DataMap và có thể hoàn tác bằng <b>Ctrl+Z</b>.</p>
  <label for="cleanCol">Phạm vi áp dụng</label>
  <select id="cleanCol">
   <option value="-1">Tất cả các cột (${t.cols.length} cột)</option>
   ${t.cols.map((c,i)=>`<option value="${i}">${esc(c.name)} (${esc(c.sqlType||c.type)})</option>`).join('')}
  </select>
  <label for="cleanAction">Thao tác làm sạch</label>
  <select id="cleanAction">
   <option value="trim">Cắt khoảng trắng thừa ở 2 đầu (Trim)</option>
   <option value="dedupe">Xóa các dòng trùng lặp (giữ dòng đầu tiên)</option>
   <option value="removeEmpty">Xóa các dòng hoàn toàn trống</option>
   <option value="fillEmpty">Điền giá trị cho các ô trống (NULL)</option>
   <option value="replace">Tìm và thay thế chuỗi</option>
   <option value="case">Chuẩn hóa chữ HOA / thường / Viết Hoa Đầu Từ</option>
  </select>
  <div id="cleanFillBox" hidden>
   <label for="cleanFillVal">Giá trị điền vào ô trống</label>
   <input type="text" id="cleanFillVal" placeholder="VD: Chưa rõ, 0, N/A…">
  </div>
  <div id="cleanReplaceBox" hidden>
   <label for="cleanFindVal">Chuỗi cần tìm</label>
   <input type="text" id="cleanFindVal" placeholder="Nhập chuỗi cần tìm…">
   <label for="cleanRepVal">Thay thế bằng</label>
   <input type="text" id="cleanRepVal" placeholder="Để trống nếu muốn xóa chuỗi đó">
   <label class="inline-check" style="margin-top:8px!important"><input type="checkbox" id="cleanIgnoreCase"> Không phân biệt chữ hoa / thường</label>
  </div>
  <div id="cleanCaseBox" hidden>
   <label for="cleanCaseMode">Kiểu chữ</label>
   <select id="cleanCaseMode">
    <option value="upper">CHỮ IN HOA (UPPERCASE)</option>
    <option value="lower">chữ thường (lowercase)</option>
    <option value="title">Viết Hoa Đầu Từ (Title Case)</option>
   </select>
  </div>
  <div class="actions">
   <button type="button" id="cancelClean">Quay lại</button>
   <button class="primary">${icon('bolt',15)} Thực hiện</button>
  </div>
 </form>`)
 $('cancelClean').onclick=()=>showData(t)
 $('cleanAction').onchange=e=>{
  const v=e.target.value
  $('cleanFillBox').hidden=v!=='fillEmpty'
  $('cleanReplaceBox').hidden=v!=='replace'
  $('cleanCaseBox').hidden=v!=='case'
 }
 $('cleanForm').onsubmit=e=>{
  e.preventDefault()
  const action=$('cleanAction').value
  const res=cleanTableData(t,action,{
   colIndex:+$('cleanCol').value,
   fillValue:$('cleanFillVal').value,
   findValue:$('cleanFindVal').value,
   replaceValue:$('cleanRepVal').value,
   ignoreCase:$('cleanIgnoreCase').checked,
   caseMode:$('cleanCaseMode').value
  })
  if(!res.changed){toast(res.message);return}
  pushHistory()
  t.rows=res.rows
  DataIndexes.invalidate(t)
  render();showData(t)
  toast(res.message)
 }
}

function showData(t,tab='data',initialFilter='',onlyIssues=false){
 const issueInfo=tab==='data'&&t.rows.length<=120000?findKeyIssueRows(t,tables):null
 openPanel(t.name,`<div class="bar data-bar">
  <div class="tabs inline-tabs">
   <button id="tabData" class="${tab==='data'?'active':''}">${icon('table',15)} Dữ liệu (${fmt(t.rows.length)})</button>
   <button id="tabProfile" class="${tab==='profile'?'active':''}">${icon('chart',15)} Thống kê cột (${t.cols.length})</button>
  </div>
  <div class="space"></div>
  ${t.sqlQuery?`<button id="refreshSQL" class="outline" title="Chạy lại truy vấn SQL gốc">${icon('refresh',15)}Làm mới</button>`:''}
  <button id="cleanDataBtn" class="outline" title="Cắt khoảng trắng, xóa trùng, điền NULL hoặc chuẩn hóa chữ">${icon('bolt',15)}Làm sạch</button>
  <button id="editKeys">${icon('key',15)}Khóa</button>
  <button class="outline" id="append">${icon('upload',15)}Thêm tệp</button>
  <button id="insert" class="primary">${icon('plus',15)}Thêm dòng</button>
 </div><div id="grid"></div>`,true)
 $('tabData').onclick=()=>showData(t,'data')
 $('tabProfile').onclick=()=>showData(t,'profile')
 if($('refreshSQL'))$('refreshSQL').onclick=()=>{refreshQueryTable(t);showData(t,tab)}
 $('cleanDataBtn').onclick=()=>cleanDataPanel(t)
 $('editKeys').onclick=()=>tableOptions(t,true)
 $('insert').onclick=()=>insertRow(t)
 $('append').onclick=()=>chooseFiles(t)
 if(tab==='profile')renderProfile(t)
 else grid(t.cols.map(c=>c.name),t.rows,null,t,v=>v,{initialFilter,exportName:t.name,issueInfo,onlyIssues})
}

function insertRow(t){
 openPanel('Thêm dòng vào '+t.name,`<form class="row-form">${t.cols.map((c,i)=>`<label for="v${i}">${esc(c.name)} ${keyBadges(t,i)} <small>${esc(c.sqlType||c.type)}</small></label><textarea rows="1" id="v${i}" autocomplete="off"></textarea>`).join('')}<div class="actions"><button type="button" id="cancel">Quay lại</button><button class="primary">Thêm dòng</button></div></form>`)
 const defaults=DataMapSQL.defaultRow(t)
 defaults.forEach((value,i)=>{$('v'+i).value=value})
 $('cancel').onclick=()=>showData(t)
 dialog.querySelector('form').onsubmit=e=>{
  e.preventDefault()
  const r=t.cols.map((_,i)=>$('v'+i).value)
  if(!r.some(v=>v.trim())){$('v0').focus();return}
  pushHistory()
  t.rows=t.rows.concat([r]);render();showData(t)
 }
 $('v'+Math.max(0,defaults.findIndex(v=>!v))).focus()
}

function editRow(t,rowIndex){
 const existing=t.rows[rowIndex]
 if(!existing)return
 openPanel('Sửa dòng #'+fmt(rowIndex+1)+' · '+t.name,`<form class="row-form">${t.cols.map((c,i)=>`<label for="v${i}">${esc(c.name)} ${keyBadges(t,i)} <small>${esc(c.sqlType||c.type)}</small></label><textarea rows="1" id="v${i}" autocomplete="off"></textarea>`).join('')}<div class="actions"><button type="button" id="deleteThisRow" class="danger">Xóa dòng</button><div class="space"></div><button type="button" id="cancel">Quay lại</button><button class="primary">Lưu thay đổi</button></div></form>`)
 t.cols.forEach((_,i)=>{$('v'+i).value=existing[i]??''})
 $('cancel').onclick=()=>showData(t)
 $('deleteThisRow').onclick=()=>confirmAction('Xóa dòng #'+fmt(rowIndex+1)+'?','Dòng dữ liệu này sẽ bị xóa khỏi bảng “'+t.name+'”.',()=>{
  pushHistory()
  t.rows=t.rows.filter((_,idx)=>idx!==rowIndex)
  DataIndexes.invalidate(t)
  render();showData(t)
 })
 dialog.querySelector('form').onsubmit=e=>{
  e.preventDefault()
  const updated=t.cols.map((_,i)=>$('v'+i).value)
  pushHistory()
  t.rows=t.rows.map((r,idx)=>idx===rowIndex?updated:r)
  DataIndexes.invalidate(t)
  render();showData(t)
  toast('Đã cập nhật dòng #'+fmt(rowIndex+1))
 }
 $('v0')?.focus()
}

function showFederation(key,k){
 const members=DataIndexes.federations(tables).get(key)
 const rows=DataIndexes.federatedCounts(members)
 const group=members[0].table.cols[members[0].index].fed.group
 const headers=['Mã chung',...members.map(m=>m.table.name+'.'+m.table.cols[m.index].name)]
 openPanel('Đối chiếu FED · '+group,`<div class="panel-nav"><button id="back" class="outline">${icon('left',16)} Đối chiếu hai bảng</button><span class="nav-note">Mỗi cột cho biết số dòng có mã này ở từng nguồn. Chọn mã để xem các dòng gốc.</span></div>
 <div class="tabs" id="tabs"></div><div id="grid"></div>`,true)
 $('back').onclick=()=>showRelation(k)
 const complete=r=>r.slice(1).every(Boolean)
 const sets=[rows,rows.filter(complete),rows.filter(r=>!complete(r))]
 const tabNames=['Tất cả','Đủ các nguồn','Thiếu nguồn']
 function display(n){
  $('tabs').innerHTML=tabNames.map((name,i)=>`<button data-tab="${i}" class="${i===n?'active':''}">${name} (${fmt(sets[i].length)})</button>`).join('')
  grid(headers,sets[n],value=>{
   const groups=members.map(m=>matchComparedRows(m.table,m.index,value))
   openPanel('FED · '+value,`<div class="panel-nav"><button id="back" class="outline">${icon('left',16)} Quay lại nhóm</button></div><div class="tabs" id="switch"></div><div id="grid"></div>`,true)
   $('back').onclick=()=>showFederation(key,k)
   function show(m){
    $('switch').innerHTML=members.map(({table},i)=>`<button data-tab="${i}" class="${m===i?'active':''}">${esc(table.name)} (${fmt(groups[i].length)})</button>`).join('')
    const t=members[m].table
    grid(t.cols.map(c=>c.name),groups[m],null,t,v=>v,{exportName:t.name+'_'+value})
   }
   $('switch').onclick=e=>{if(e.target.dataset.tab)show(+e.target.dataset.tab)}
   show(groups.findIndex(g=>g.length))
  },null,v=>v,{exportName:'FED_'+group+'_'+tabNames[n]})
 }
 $('tabs').onclick=e=>{if(e.target.dataset.tab)display(+e.target.dataset.tab)}
 display(0)
}

function showRelation(k,tab=0,whole=true,opts={ignoreCase:false,normalizeNumbers:false,includeBlanks:false}){
 const [a,i,b,j,kind]=links[k],left=get(a),right=get(b)
 const pairs=linkedColumns(a,i,b,j)
 const grouped=whole&&pairs.length>1
 const leftIds=grouped?pairs.map(([m])=>m):[i]
 const rightIds=grouped?pairs.map(([,n])=>n):[j]
 const sets=compare(left,leftIds,right,rightIds,opts)
 const cardInfo=linkCardinality(left,leftIds,right,rightIds,true)
 const formatKey=v=>{
  if(v===BLANK_KEY)return '(Trống)'
  return grouped?JSON.parse(v).map(s=>s===BLANK_KEY?'(Trống)':JSON.stringify(s)).join(' · '):v
 }
 const fed=DataIndexes.sharedKey(left.cols[i])
 const sameGroup=fed&&fed===DataIndexes.sharedKey(right.cols[j])
 const fkColumns=[left.cols[i],right.cols[j]].filter((c,n)=>c.ref&&c.ref[0]===(n?a:b)&&c.ref[1]===(n?i:j))
 const label=(t,ids)=>`<b style="${theme(t)}" class="label">${esc(t.name)}.${esc(grouped?'('+ids.map(n=>t.cols[n].name).join(', ')+')':t.cols[ids[0]].name)}</b>`
 openPanel(grouped?'Đối chiếu khóa ghép':'Đối chiếu cột',`<div class="bar">${label(left,leftIds)}<span class="card-pill">${kind==='FED'?'FED':cardInfo.label}</span>${label(right,rightIds)}<div class="space"></div><button class="danger" id="unlink">Xóa liên kết</button></div>
 <div class="compare-options">
  <label><input type="checkbox" id="optIgnoreCase" ${opts.ignoreCase?'checked':''}>Bỏ qua hoa/thường</label>
  <label><input type="checkbox" id="optNormNum" ${opts.normalizeNumbers?'checked':''}>Chuẩn hóa số (001 = 1.00)</label>
  <label><input type="checkbox" id="optBlanks" ${opts.includeBlanks?'checked':''}>Tính cả ô trống</label>
  <div class="space"></div>
  ${pairs.length>1?'<button id="compareTuple" class="outline">'+(grouped?'Chỉ so cặp cột đã chọn':'Đối chiếu cả khóa ghép')+'</button>':''}
  ${sameGroup?'<button id="fedCompare" class="outline">Đối chiếu cả nhóm FED</button>':''}
  ${sameGroup&&kind!=='FED'?'<button class="danger" id="detachFED">Tách bảng 2 khỏi FED</button>':''}
 </div>
 <div class="tabs" id="tabs"></div><div id="grid"></div>`,true)
 const reloadOpts=()=>showRelation(k,tab,whole,{
  ignoreCase:$('optIgnoreCase').checked,
  normalizeNumbers:$('optNormNum').checked,
  includeBlanks:$('optBlanks').checked
 })
 $('optIgnoreCase').onchange=$('optNormNum').onchange=$('optBlanks').onchange=reloadOpts
 if(sameGroup)$('fedCompare').onclick=()=>showFederation(fed,k)
 if(pairs.length>1)$('compareTuple').onclick=()=>showRelation(k,0,!whole,opts)
 const tabTitles=['Trùng nhau','Chỉ ở '+left.name,'Chỉ ở '+right.name]
 function display(n){
  tab=n
  $('tabs').innerHTML=tabTitles.map((name,index)=>`<button class="${index===n?'active':''}" data-tab="${index}">${esc(name)} (${fmt(sets[index].length)})</button>`).join('')
  grid([grouped?'Bộ giá trị':'Giá trị','Số dòng · '+left.name,'Số dòng · '+right.name],sets[n],value=>{
   const groups=[matchComparedRows(left,leftIds,value,opts),matchComparedRows(right,rightIds,value,opts)]
   openPanel(grouped?'Khóa ghép · '+formatKey(value):'Giá trị “'+formatKey(value)+'”',`<div class="panel-nav"><button id="back" class="outline">${icon('left',16)} Quay lại đối chiếu</button></div><div class="tabs" id="switch"></div><div id="grid"></div>`,true)
   $('back').onclick=()=>showRelation(k,n,whole,opts)
   function switchTable(m){
    $('switch').innerHTML=[left,right].map((t,index)=>`<button class="${index===m?'active':''}" data-tab="${index}">${esc(t.name)} (${fmt(groups[index].length)})</button>`).join('')
    grid([left,right][m].cols.map(c=>c.name),groups[m],null,[left,right][m],v=>v,{exportName:[left,right][m].name+'_'+formatKey(value)})
   }
   $('switch').onclick=e=>{if(e.target.dataset.tab)switchTable(+e.target.dataset.tab)}
   switchTable(n===2?1:0)
  },null,formatKey,{exportName:`${left.name}_vs_${right.name}_${tabTitles[n]}`})
 }
 $('tabs').onclick=e=>{if(e.target.dataset.tab)display(+e.target.dataset.tab)}
 if(fkColumns.length)$('unlink').textContent=kind?'Gỡ liên kết FK':'Gỡ FK và liên kết thủ công'
 else if(sameGroup)$('unlink').textContent='Gỡ liên kết thủ công'
 if(grouped)$('unlink').hidden=true
 function detach(){
  pushHistory()
  right.cols=right.cols.map((c,n)=>n===j?{...c,fed:{mode:'label'}}:c)
  dialog.close();render();toast('Đã tách '+right.name+' khỏi nhóm FED.')
 }
 if($('detachFED')){
  $('detachFED').onclick=detach
  $('detachFED').title=right.name
 }
 if(kind==='FED'){
  $('unlink').textContent='Tách bảng thứ hai khỏi nhóm FED'
  $('unlink').title=right.name
 }
 $('unlink').onclick=()=>{
  if(kind==='FED')return detach()
  pushHistory()
  for(const c of fkColumns)delete c.ref
  keepForeignGroups(left);keepForeignGroups(right)
  links.splice(k,1);dialog.close();render()
  const note=fkColumns.length?'Đã gỡ tham chiếu. Cột FK đang chờ chọn đích.':'Đã xóa liên kết thủ công.'
  toast(note+(sameGroup?' Hai cột vẫn thuộc cùng nhóm FED.':''))
 }
 display(tab)
}

function link(a,i,b,j){
 if(a===b){toast('Hãy chọn một cột ở bảng khác.');return}
 const k=links.findIndex(edge=>sameLink(edge,a,i,b,j))
 if(k>=0){setMode('pointer');showRelation(k);return}
 pushHistory()
 links.push([a,i,b,j]);render();toast('Đã nối hai cột. Bấm vào đường nối để đối chiếu.')
}

function pick(t,i,row){
 if(!pending){
  setMode('connect')
  pending=[t.id,i];row.classList.add('picked')
  const label=t.name+'.'+t.cols[i].name
  $('hint').textContent=(label.length>90?'Đã chọn cột đầu tiên':label)+' · Chọn cột ở bảng khác · Esc để hủy'
 }else if(t.id===pending[0]&&i===pending[1])setMode('pointer')
 else link(...pending,t.id,i)
}

function newRelation(){
 if(tables.length<2)return toast('Cần ít nhất hai bảng để tạo liên kết.')
 openPanel('Tạo liên kết',`<form>${['a','b'].map((id,n)=>`<label for="${id}">${n?'Bảng đối chiếu':'Bảng nguồn'}</label><div class="pair"><select id="${id}">${tables.map(t=>`<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select><select aria-label="Cột" id="${id}col"></select></div>`).join('')}<p id="err"></p><div class="actions"><button class="primary">${icon('link')}Nối cột</button></div></form>`)
 for(const [n,id] of ['a','b'].entries()){
  $(id).selectedIndex=n
  $(id).onchange=()=>{$(id+'col').innerHTML=get($(id).value).cols.map((c,i)=>`<option value="${i}">${esc(c.name)}</option>`).join('')}
  $(id).onchange()
 }
 dialog.querySelector('form').onsubmit=e=>{
  e.preventDefault()
  if($('a').value===$('b').value){$('err').textContent='Hãy chọn hai bảng khác nhau.';return}
  dialog.close();link(+$('a').value,+$('acol').value,+$('b').value,+$('bcol').value)
 }
}

function suggestLinksPanel(){
 if(tables.length<2)return toast('Cần ít nhất hai bảng để gợi ý liên kết.')
 const suggestions=suggestRelationships(tables,links)
 openPanel('Gợi ý liên kết tự động',suggestions.length?`
  <p>DataMap phân tích tên cột, kiểu dữ liệu và độ trùng khớp giá trị thực tế giữa các bảng chưa nối.</p>
  <div class="suggest-list">${suggestions.map((s,idx)=>`
   <div class="suggest-item">
    <div class="suggest-main">
     <span class="score-pill">${s.score}%</span>
     <b class="key-badge ${s.kind.toLowerCase()}">${s.kind}</b>
     <div class="suggest-pair">
      <strong>${esc(s.child.name)}.${esc(s.child.cols[s.cCol].name)}</strong> → <strong>${esc(s.parent.name)}.${esc(s.parent.cols[s.pCol].name)}</strong>
      <small>${esc(s.reason)}</small>
     </div>
    </div>
    <div class="suggest-actions">
     <button type="button" class="outline" data-apply-link="${idx}" data-as="manual">Nối</button>
     ${s.kind==='FK'?`<button type="button" class="primary" data-apply-link="${idx}" data-as="fk">Đặt FK</button>`:''}
    </div>
   </div>`).join('')}</div>
  <div class="actions">
   <button type="button" id="applyHigh" class="primary">${icon('spark',16)} Áp dụng tất cả (≥ 80%)</button>
  </div>`:`<p>Không tìm thấy gợi ý liên kết mới nào có độ tin cậy cao giữa các bảng hiện tại.</p>`,false)
 dialog.classList.add('suggest-dialog')
 if(!suggestions.length)return
 function applySuggestion(s,asFk){
  if(asFk&&!s.child.cols[s.cCol].ref){
   s.child.cols[s.cCol].fk=true
   s.child.cols[s.cCol].ref=[s.parent.id,s.pCol]
  }else if(!links.some(e=>sameLink(e,s.parent.id,s.pCol,s.child.id,s.cCol))){
   links.push([s.parent.id,s.pCol,s.child.id,s.cCol])
  }
 }
 dialog.querySelectorAll('[data-apply-link]').forEach(btn=>btn.onclick=()=>{
  const s=suggestions[+btn.dataset.applyLink]
  pushHistory()
  applySuggestion(s,btn.dataset.as==='fk')
  render()
  suggestLinksPanel()
  toast('Đã tạo liên kết '+s.child.name+'.'+s.child.cols[s.cCol].name+' → '+s.parent.name+'.'+s.parent.cols[s.pCol].name)
 })
 $('applyHigh').onclick=()=>{
  const high=suggestions.filter(s=>s.score>=80)
  if(!high.length)return toast('Không có gợi ý nào đạt từ 80% trở lên.')
  pushHistory()
  for(const s of high)applySuggestion(s,s.kind==='FK')
  dialog.close();render()
  toast('Đã tạo '+fmt(high.length)+' liên kết tự động.')
 }
}

function deleteTables(ids){
 pushHistory()
 for(const id of ids){records.delete(id);cardFilters.delete(id)}
 tables=tables.filter(t=>!ids.includes(t.id))
 for(const t of tables)for(const c of t.cols)if(c.ref&&ids.includes(c.ref[0]))delete c.ref
 for(const t of tables)keepForeignGroups(t)
 links=links.filter(([a,,b])=>get(a)&&get(b))
 render();home()
}

function uniqueName(name,except){
 let s=name,i=2
 while(tables.some(t=>t!==except&&t.name===s))s=name+' ('+(i++)+')'
 return s
}

function place(t){
 t.id=seq++
 t.color??=tables.length%palette.length
 t.name=uniqueName(t.name)
 tables.push(t)
}

function tableOptions(t,focusKeys=false,openIndexes=false){
 let color=t?.color??tables.length%palette.length
 const {types,compound}=DataIndexes
 const names={pk:'Primary Key',fk:'Foreign Key',unique:'Unique',idx:'Index',ak:'Alternate Key / Alternative Key',fed:'Federated Key',ck:'Candidate Key',nk:'Natural Key',sk:'Surrogate Key'}
 const coreRoles=['pk','fk','unique','idx']
 const hasAdvanced=!!t&&(t.cols.some(c=>c.ak||c.fed||c.ck||c.nk||c.sk)||t.akGroups?.length||t.ckGroups?.length||t.nkGroups?.length)
 let showAdvanced=hasAdvanced
 const roles=types.map(([role,tag,label,help])=>`<button type="button" data-info="${role}" class="${coreRoles.includes(role)?'':'adv-role'}" title="${names[role]} · ${help}"><b class="key-badge ${tag.toLowerCase()}">${tag}</b>${label}</button>`).join('')
 const groups=[]
 for(const [kind,field] of Object.entries(compound)){
  for(const ids of t?.[field]||[])groups.push({kind,ids:[...ids],name:kind==='UQ'?t.uniqueNames?.[ids.join(',')]:''})
 }
 for(const g of t?.indexes||[])groups.push({kind:'IDX',ids:[...g.ids],name:g.name})
 for(const ids of t?.fkGroups||[])groups.push({kind:'FK',ids:[...ids]})
 let primaryOrder=t?.primaryOrder
 const existingGroups=[...DataIndexes.federations(tables).values()].map(group=>{
  const {table,index}=group[0]
  return `<option value="${esc(table.cols[index].fed.group)}"></option>`
 }).join('')
 openPanel(!t?'Tạo bảng trống':focusKeys?'Thiết lập khóa và chỉ mục':'Tùy chọn bảng',`<form id="schemaForm">
 <div class="schema-meta">
  <div><label for="name">Tên bảng</label><input type="text" id="name" placeholder="Tên bảng" value="${esc(t?.name||'')}" required></div>
  <div><label>Màu bảng</label><div class="swatches">${paletteFor().map(([bg,ink,tone],i)=>`<button type="button" style="background:${tone}" title="${['Tím','Xanh ngọc','Cam','Xanh dương','Hồng'][i]}" data-color="${i}"></button>`).join('')}</div></div>
 </div>
 <div class="schema-tabs">
  <button type="button" id="fieldsTab" class="active" aria-pressed="true">${icon('table',16)} Cột và khóa</button>
  <button type="button" id="indexesTab" aria-pressed="false">${icon('index',16)} Chỉ mục và khóa ghép <span id="indexCount"></span></button>
  <div class="space"></div>
  <button type="button" id="toggleAdvKeys" class="tool-chip${showAdvanced?' active':''}" title="Hiện/ẩn các loại khóa nâng cao (AK, FED, CK, NK, SK)">Khóa nâng cao</button>
 </div>
 <div id="keyFields" class="${showAdvanced?'show-adv':''}">
  <div class="key-legend">${roles}</div>
  <p class="key-hint" id="roleHelp">Chọn một hoặc nhiều nhãn trên từng cột. Dùng ↑/↓ để đổi thứ tự cột hoặc bấm ⚙ để sửa NOT NULL, DEFAULT và ghi chú.</p>
  <div class="column-head"><span>Tên cột</span><span>Kiểu dữ liệu</span><span>Loại khóa và chỉ mục</span><span></span></div>
  <div id="columns"></div>
  <button id="addCol" type="button">${icon('plus')} Thêm cột</button>
  <datalist id="fedGroups">${existingGroups}</datalist>
 </div>
 <div id="keyIndexes" hidden>
  <div class="index-builder">
   <div class="index-controls"><select id="indexKind" aria-label="Loại chỉ mục">
    <option value="IDX">IDX · Chỉ mục</option><option value="AK">AK · Khóa thay thế</option>
    <option value="PK">PK · Khóa chính</option><option value="FK">FK · Khóa ngoại ghép</option>
    <option value="UQ">UQ · Duy nhất</option><option value="CK">CK · Khóa ứng viên</option><option value="NK">NK · Khóa tự nhiên</option>
   </select><input id="indexName" placeholder="Tên chỉ mục (tùy chọn)" aria-label="Tên chỉ mục"><button id="addIndex" type="button" class="outline">${icon('plus',16)} Thêm</button></div>
   <small id="indexHint">Chọn cột theo thứ tự tra cứu. Đặt cột thường lọc riêng ở đầu chỉ mục.</small>
   <div id="indexChoices"></div>
   <p id="indexError" role="alert"></p>
  </div>
  <div id="indexList"></div>
 </div>
 <div id="keyReport" aria-live="polite"></div>
 <p id="err" role="alert"></p>
 <div class="actions">${t?'<button type="button" id="remove" class="danger">Xóa bảng</button>':''}<div class="space"></div><button type="button" id="cancel">Hủy</button><button class="primary">${t?'Lưu thay đổi':'Tạo bảng'}</button></div></form>`)
 dialog.classList.add('key-editor')
 $('cancel').onclick=()=>dialog.close()
 $('toggleAdvKeys').onclick=e=>{
  showAdvanced=!showAdvanced
  e.currentTarget.classList.toggle('active',showAdvanced)
  $('keyFields').classList.toggle('show-adv',showAdvanced)
 }
 const rows=()=>[...$('columns').children]
 const labelAt=(row,i)=>row.querySelector('.column-name').value.trim()||'Cột '+(i+1)
 const pressed=(row,key)=>row.querySelector('[data-key="'+key+'"]').getAttribute('aria-pressed')==='true'
 let serial=0,picked=[]
 const removedDeclarations=new Set()
 function help(role){
  const [,tag,label,tip]=types.find(([r])=>r===role)
  $('roleHelp').textContent=tag+' · '+names[role]+' · '+tip
 }
 dialog.querySelectorAll('[data-info]').forEach(button=>button.onclick=()=>help(button.dataset.info))

 function collect(){
  const fields=rows()
  return fields.map(row=>{
   const oldIdx=row.dataset.oldIndex!==''&&row.dataset.oldIndex!=null?+row.dataset.oldIndex:-1
   const old=oldIdx>=0?t?.cols[oldIdx]:null
   const c={name:row.querySelector('.column-name').value.trim(),type:row.querySelector('.column-type').value}
   if(old?.type===c.type){
    for(const key of ['sqlType','defaultTime','timePrecision','identity','sqlDefaultName','sqlIdentity','sqlGenerated','sqlExtras'])if(old[key]!=null)c[key]=old[key]
   }
   if(old)for(const key of ['explicitNull','sqlNullName'])if(old[key]!=null)c[key]=old[key]
   if(row.querySelector('.col-notnull').checked)c.notNull=true
   const defVal=row.querySelector('.col-default').value
   if(defVal!==''){
    c.defaultValue=defVal
    if(old?.sqlDefault&&defVal===old.defaultValue)c.sqlDefault=old.sqlDefault
   }else if(old?.sqlDefault&&old.defaultValue==null&&!row.dataset.defaultTouched){
    c.sqlDefault=old.sqlDefault
   }
   const commentVal=row.querySelector('.col-comment').value.trim()
   if(commentVal)c.sqlComment=commentVal
   for(const [role] of types)if(role!=='fed'&&pressed(row,role))c[role]=true
   c.pk=!!c.pk
   if(c.idx&&row.dataset.indexName)c.indexName=row.dataset.indexName
   if(c.unique&&old?.uniqueName)c.uniqueName=old.uniqueName
   if(pressed(row,'fed')){
    const mode=row.querySelector('.fed-mode').value
    c.fed={mode}
    if(mode==='source')c.fed.source=fields.findIndex(r=>r.dataset.cid===row.querySelector('.fed-source').value)
    if(mode==='shared')c.fed.group=row.querySelector('.fed-group').value.trim()
   }
   const target=row.querySelector('.ref-table').value
   const index=row.querySelector('.ref-column').value
   if(c.fk&&target!==''&&index!=='')c.ref=[+target,+index]
   return c
  })
 }
 function oldIndicesOrder(){
  return rows().map(r=>r.dataset.oldIndex!==''&&r.dataset.oldIndex!=null?+r.dataset.oldIndex:null)
 }
 function proposed(includeAllRows=false){
  const cols=collect()
  const order=oldIndicesOrder()
  // Avoid cloning 200k rows on every toggle click inside the modal
  const identityOrder=t&&order.length===t.cols.length&&order.every((idx,i)=>idx===i)
  const sourceRows=t?((!includeAllRows&&t.rows.length>30000)?t.rows.slice(0,5000):t.rows):[]
  const previewRows=!t?[]:identityOrder?sourceRows:sourceRows.map(r=>order.map(idx=>idx==null?'':(r[idx]??'')))
  const table={...t,cols,rows:previewRows}
  if(removedDeclarations.size&&t?.sqlKeys)table.sqlKeys=t.sqlKeys.filter(key=>!removedDeclarations.has(key))
  for(const [kind,field] of Object.entries(compound))table[field]=groups.filter(g=>g.kind===kind).map(g=>g.ids)
  table.uniqueNames=Object.fromEntries(groups.filter(g=>g.kind==='UQ'&&g.name).map(g=>[g.ids.join(','),g.name]))
  table.indexes=groups.filter(g=>g.kind==='IDX').map(g=>({ids:g.ids,name:g.name||''}))
  table.fkGroups=groups.filter(g=>g.kind==='FK').map(g=>g.ids)
  if(primaryOrder&&DataIndexes.equivalent(primaryOrder,table.cols.flatMap((c,i)=>c.pk?[i]:[])))table.primaryOrder=primaryOrder
  else delete table.primaryOrder
  keepForeignGroups(table,t)
  return table
 }
 function report(){
  const candidate=proposed(false),defs=DataIndexes.definitions(candidate)
  const sampled=t&&t.rows.length>30000
  const issues=checkKeys(candidate,tables.map(other=>other===t?candidate:other))
  const details=defs.filter(d=>d.ids.length>1).map(d=>d.kind+' ghép ('+d.ids.map(n=>candidate.cols[n]?.name||'…').join(', ')+')')
  const count=new Set(defs.map(d=>d.ids.join(','))).size
  $('indexCount').textContent=count
  $('indexCount').title='Số bộ cột được lập chỉ mục. Các khóa cùng bộ cột và thứ tự dùng chung chỉ mục.'
  const result=$('keyReport')
  result.hidden=!count&&!issues.length
  result.className=issues.length?'warning':'valid'
  const summary=details.length?details.join(' · ')+' · ':''
  if(issues.length){
   result.innerHTML='<strong>'+esc(summary)+'Có thể lưu với các cảnh báo sau'+(sampled?' (trên 5.000 dòng mẫu đầu)':'')+'</strong><ul>'+issues.map(m=>'<li>'+esc(m)+'</li>').join('')+'</ul>'
  }else{
   const shared=count<defs.length?' · Các khóa trên cùng bộ cột dùng chung chỉ mục. ':' · '
   result.textContent=summary+count+' chỉ mục'+shared+(candidate.rows.length?'Đã kiểm tra '+(sampled?'nhanh 5.000 / '+fmt(t.rows.length):fmt(candidate.rows.length))+' dòng, chưa thấy lỗi khóa.':'Chưa có dữ liệu để kiểm tra khóa.')
  }
 }
 function swapIndexesInState(i,j){
  const swap=n=>n===i?j:n===j?i:n
  if(primaryOrder)primaryOrder=primaryOrder.map(swap)
  for(const g of groups)g.ids=g.ids.map(swap)
  picked=picked.map(swap)
 }
 function updateSources(){
  const fields=rows()
  for(const row of fields){
   const source=row.querySelector('.fed-source')
   if(!pressed(row,'fed')||row.querySelector('.fed-mode').value!=='source')continue
   const selectedVal=source.value||row.dataset.source
   source.replaceChildren(new Option('Chọn cột nguồn',''))
   fields.forEach((r,n)=>{if(r!==row)source.add(new Option(labelAt(r,n),r.dataset.cid))})
   if(selectedVal&&fields.some(r=>r.dataset.cid===selectedVal&&r!==row))source.value=selectedVal
   else{
    const guess=fields.find(r=>r!==row&&/^(nguon|nguồn|source|source_id|tenant|tenant_id|system_id|he_thong)$/i.test(r.querySelector('.column-name').value.trim()))
    if(guess)source.value=guess.dataset.cid
   }
   delete row.dataset.source
  }
 }
 function addCol(c={name:'',type:'TEXT'},oldIdx=null){
  const col=document.createElement('div')
  col.dataset.cid=String(serial++)
  col.dataset.oldIndex=oldIdx!=null?String(oldIdx):''
  if(c.indexName)col.dataset.indexName=c.indexName
  if(c.fed?.mode==='source')col.dataset.source=String(c.fed.source)
  col.className='column-item'
  const hasExtra=!!(c.notNull||c.defaultValue||c.sqlComment)
  col.innerHTML=`<div class="column-edit">
  <input type="text" class="column-name" aria-label="Tên cột" required placeholder="Tên cột" value="${esc(c.name)}">
  <select class="column-type" aria-label="Kiểu dữ liệu">${['TEXT','INT','FLOAT','DATE','BOOL'].map(type=>`<option value="${type}" ${type===c.type?'selected':''}>${esc(type===c.type?c.sqlType||type:type)}</option>`).join('')}</select>
  <div class="key-toggles">${types.map(([role,tag,label,tip])=>`<button type="button" class="key-badge ${tag.toLowerCase()}${coreRoles.includes(role)?'':' adv-role'}" data-key="${role}" aria-pressed="${!!c[role]}" title="${names[role]} · ${tip}" aria-label="${label} · ${esc(c.name||'Cột mới')}">${tag}</button>`).join('')}</div>
  <div class="col-row-actions">
   <button type="button" class="col-extra-btn${hasExtra?' active':''}" title="Thuộc tính cột (NOT NULL, DEFAULT, ghi chú)">${icon('sliders',14)}</button>
   <button type="button" class="col-up" title="Chuyển cột lên">${icon('up',14)}</button>
   <button type="button" class="col-down" title="Chuyển cột xuống">${icon('down',14)}</button>
   <button type="button" class="drop-col" title="Xóa cột">${icon('x',15)}</button>
  </div></div>
  <div class="col-extras" hidden>
   <label class="inline-check"><input type="checkbox" class="col-notnull" ${c.notNull?'checked':''}>NOT NULL</label>
   <input type="text" class="col-default" placeholder="Giá trị mặc định (DEFAULT)" value="${esc(c.defaultValue??'')}">
   <input type="text" class="col-comment" placeholder="Ghi chú cột (COMMENT)" value="${esc(c.sqlComment??'')}">
  </div>
  <div class="reference" ${c.fk?'':'hidden'}><span>${icon('link',15)} Tham chiếu</span>
  <select aria-label="Bảng tham chiếu" class="ref-table"><option value="">${tables.length?'Chọn bảng':'Chưa có bảng khác'}</option>${tables.map(p=>`<option value="${p.id}">${esc(p.name)}${p===t?' (bảng này)':''}</option>`).join('')}</select>
  <select aria-label="Cột tham chiếu" class="ref-column"></select></div>
  <div class="federated" ${c.fed?'':'hidden'}><strong>FED</strong>
  <select class="fed-mode" aria-label="Cách dùng khóa liên nguồn">
   <option value="label">Chỉ gắn nhãn</option><option value="source">Ghép nguồn + ID</option><option value="shared">Mã chung nhiều bảng</option>
  </select>
  <select class="fed-source" aria-label="Cột chứa mã nguồn" hidden></select>
  <input class="fed-group" aria-label="Tên nhóm FED" list="fedGroups" placeholder="Tên nhóm chung" value="${esc(c.fed?.group||'')}" hidden>
  <small></small></div>`
  const extrasPanel=col.querySelector('.col-extras')
  const extraBtn=col.querySelector('.col-extra-btn')
  extraBtn.onclick=()=>{
   extrasPanel.hidden=!extrasPanel.hidden
   extraBtn.classList.toggle('active',!extrasPanel.hidden||col.querySelector('.col-notnull').checked||!!col.querySelector('.col-default').value||!!col.querySelector('.col-comment').value)
  }
  col.querySelector('.col-default').oninput=()=>{col.dataset.defaultTouched='1'}
  col.querySelector('.col-notnull').onchange=report
  col.querySelector('.col-up').onclick=()=>{
   const idx=rows().indexOf(col)
   if(idx<=0)return
   col.previousElementSibling.before(col)
   swapIndexesInState(idx,idx-1);updateSources();report()
  }
  col.querySelector('.col-down').onclick=()=>{
   const list=rows(),idx=list.indexOf(col)
   if(idx<0||idx>=list.length-1)return
   col.nextElementSibling.after(col)
   swapIndexesInState(idx,idx+1);updateSources();report()
  }
  col.querySelector('.drop-col').onclick=()=>{
   if(rows().length<=1)return toast('Bảng cần có ít nhất một cột.')
   const id=rows().indexOf(col)
   if(primaryOrder)primaryOrder=primaryOrder.includes(id)?undefined:primaryOrder.map(n=>n>id?n-1:n)
   for(let i=groups.length-1;i>=0;i--){
    const g=groups[i]
    if(g.ids.includes(id))groups.splice(i,1)
    else g.ids=g.ids.map(n=>n>id?n-1:n)
   }
   col.remove();picked=[];updateSources();report()
  }
  const fed=col.querySelector('.federated'),fedMode=col.querySelector('.fed-mode')
  const fedGroup=col.querySelector('.fed-group'),fedSource=col.querySelector('.fed-source')
  fedMode.value=c.fed?.mode||'label'
  function updateFed(){
   const mode=fedMode.value
   fedSource.hidden=mode!=='source'
   fedGroup.hidden=mode!=='shared'
   if(mode==='shared'&&!fedGroup.value)fedGroup.value=col.querySelector('.column-name').value.trim()
   fed.querySelector('small').textContent=mode==='shared'?'Dùng cùng tên nhóm ở các bảng để tự nối và đối chiếu mã.':mode==='source'?'Cặp nguồn và ID phải có đủ giá trị và không trùng nhau.':'Chỉ mô tả cột, không tạo ràng buộc hoặc liên kết.'
  }
  updateFed()
  fedMode.onchange=()=>{updateFed();updateSources();report()}
  fedGroup.onchange=fedSource.onchange=report
  const refTable=col.querySelector('.ref-table'),refColumn=col.querySelector('.ref-column')
  function showTargets(index){
   const parent=tables.find(s=>String(s.id)===refTable.value)
   refColumn.disabled=!parent
   refColumn.innerHTML='<option value="">Chọn cột</option>'
   if(!parent)return
   const keys=DataIndexes.definitions(parent).filter(d=>d.unique&&d.ids.length===1)
   parent.cols.forEach((field,i)=>{
    if(parent===t&&i===rows().indexOf(col))return
    const role=keys.find(d=>d.ids[0]===i)?.kind
    refColumn.add(new Option(field.name+(role?' · '+role:''),String(i)))
   })
   const byName=parent.cols.findIndex((field,i)=>(parent!==t||i!==rows().indexOf(col))&&field.name===col.querySelector('.column-name').value.trim())
   const choice=index??(byName>=0?byName:keys[0]?.ids[0]??-1)
   refColumn.value=choice>=0?String(choice):''
  }
  $('columns').append(col)
  if(c.ref)refTable.value=String(c.ref[0])
  showTargets(c.ref?.[1])
  refTable.onchange=()=>{showTargets();report()}
  refColumn.onchange=report
  col.querySelector('.column-name').onchange=()=>{updateSources();report()}
  for(const button of col.querySelectorAll('[data-key]')){
   button.onclick=()=>{
    const role=button.dataset.key,active=!pressed(col,role)
    help(role)
    button.setAttribute('aria-pressed',String(active))
    if(active&&(role==='sk'||role==='nk'))col.querySelector('[data-key="'+(role==='sk'?'nk':'sk')+'"]').setAttribute('aria-pressed','false')
    if(role==='fed'){fed.hidden=!active;updateSources()}
    if(role==='fk'){
     col.querySelector('.reference').hidden=!active
     if(active&&oldIdx!=null&&!refTable.value){
      const related=links.filter(([a,i,b,j,kind])=>kind!=='FED'&&(a===t.id&&i===oldIdx||b===t.id&&j===oldIdx))
      if(related.length===1){
       const [a,i,b,j]=related[0]
       refTable.value=String(a===t.id?b:a)
       showTargets(a===t.id?j:i)
      }
     }
    }
    report()
    col.scrollIntoView({block:'nearest'})
   }
  }
 }
 function choices(){
  $('indexChoices').innerHTML=rows().map((r,i)=>{
   const n=picked.indexOf(i)
   return `<button type="button" data-pick="${i}" aria-pressed="${n>=0}">${n>=0?'<b>'+(n+1)+'</b>':''}${esc(labelAt(r,i))}</button>`
  }).join('')
  $('addIndex').disabled=!picked.length
  const pk=$('indexKind').value==='PK'
  $('addIndex').innerHTML=pk?'Đặt PK':icon('plus',16)+' Thêm'
  $('indexName').hidden=$('indexKind').value!=='IDX'
  $('indexError').textContent=''
 }
 function listIndexes(){
  const table=proposed(false),defs=DataIndexes.definitions(table)
  const entries=DataIndexes.schema(table,get)
  const fields=rows()
  const list=defs.map(({ids,name,kind,unique},n)=>{
   const group=groups.findIndex(g=>g.kind===kind&&DataIndexes.same(g.ids,ids))
   const removable=group>=0||kind==='IDX'
   const matches=entries.filter(k=>!k.displayOnly&&k.kind===kind&&DataIndexes.same(k.ids,ids))
   const label=table.sqlKeys?.length?matches.map(k=>[k.name,k.description,k.comment].filter(Boolean).join(' · ')).join('\n'):[name,ids.map(i=>labelAt(fields[i],i)).join(' → ')].filter(Boolean).join(' · ')
   const existing=defs.slice(0,n).find(d=>DataIndexes.same(d.ids,ids))
   const detail=existing?'Dùng chung với '+existing.kind:kind==='IDX'?'Tra cứu bằng giá trị':unique?'Duy nhất':'Tra cứu liên kết'
   return `<div class="index-entry"><b class="key-badge ${kind.toLowerCase()}">${kind}</b><span>${esc(label)}</span><small>${detail}</small>${removable?`<button type="button" class="danger" data-unindex="${n}" title="Bỏ bộ cột này khỏi sơ đồ">Bỏ</button>`:'<small>Tự động</small>'}</div>`
  })
  for(const entry of entries.filter(k=>k.displayOnly&&k.isIndex)){
   list.push(`<div class="index-entry"><b class="key-badge idx sql-only">IDX</b><span>${esc([entry.name,entry.description,entry.comment].filter(Boolean).join(' · '))}</span><small>SQL gốc</small><small>Chỉ hiển thị</small></div>`)
  }
  const suggested=new Set()
  if(t)for(const [a,i,b,j,kind] of links){
   if(kind||a!==t.id&&b!==t.id)continue
   const id=a===t.id?i:j
   if(id<fields.length&&!DataIndexes.choose(table,[id]))suggested.add(id)
  }
  const tips=[...suggested].map(i=>`<div class="index-entry suggest"><b class="key-badge idx">IDX</b><span>${esc(labelAt(fields[i],i))}</span><small>Cột nối thủ công</small><button type="button" data-suggest="${i}">Thêm IDX</button></div>`)
  $('indexList').innerHTML=tips.join('')+(list.join('')||'<p>Chưa có chỉ mục. Chọn cột phía trên hoặc đặt khóa ở tab Cột và khóa.</p>')
  $('indexList').onclick=e=>{
   const btn=e.target.closest('button')
   if(!btn)return
   if(btn.hasAttribute('data-suggest')){
    fields[+btn.dataset.suggest].querySelector('[data-key="idx"]').setAttribute('aria-pressed','true')
   }else{
    const {kind,ids}=defs[+btn.dataset.unindex]
    for(const key of t?.sqlKeys||[]){
     if(!key.displayOnly&&key.kind===kind&&DataIndexes.same(key.ids,ids))removedDeclarations.add(key)
    }
    if(ids.length===1){
     fields[ids[0]].querySelector('[data-key="idx"]').setAttribute('aria-pressed','false')
     delete fields[ids[0]].dataset.indexName
    }else groups.splice(groups.findIndex(g=>g.kind===kind&&DataIndexes.same(g.ids,ids)),1)
   }
   listIndexes();report()
  }
 }
 function tab(indexes){
  $('keyFields').hidden=indexes
  $('keyIndexes').hidden=!indexes
  $('toggleAdvKeys').hidden=indexes
  for(const [id,on] of [['indexesTab',indexes],['fieldsTab',!indexes]]){
   $(id).classList.toggle('active',on)
   $(id).setAttribute('aria-pressed',String(on))
  }
  if(indexes){choices();listIndexes()}
  else updateSources()
 }
 $('fieldsTab').onclick=()=>tab(false)
 $('indexesTab').onclick=()=>tab(true)
 $('indexChoices').onclick=e=>{
  const b=e.target.closest('[data-pick]')
  if(!b)return
  const i=+b.dataset.pick
  if(picked.includes(i))picked=picked.filter(n=>n!==i)
  else picked.push(i)
  choices()
 }
 $('indexKind').onchange=()=>{
  const hints={
   IDX:'Chọn cột theo thứ tự tra cứu. Đặt cột thường lọc riêng ở đầu chỉ mục.',
   PK:'Chọn các cột theo thứ tự mong muốn. Đặt PK sẽ thay khóa chính hiện tại của bảng.',
   FK:'Trong Cột và khóa, đặt FK cho từng cột cùng trỏ đến một bảng. Sau đó chọn ít nhất hai cột ở đây để đối chiếu theo cả bộ.'
  }
  $('indexHint').textContent=hints[$('indexKind').value]||'Chọn các cột tạo thành một bộ giá trị duy nhất.'
  choices()
 }
 $('addIndex').onclick=()=>{
  if(!picked.length)return
  const ids=[...picked],kind=$('indexKind').value
  const name=kind==='IDX'?$('indexName').value.trim():''
  const table=proposed(false),defs=DataIndexes.definitions(table)
  const same=defs.find(d=>kind==='IDX'?DataIndexes.same(d.ids,ids):d.kind===kind&&(kind==='PK'?DataIndexes.same(d.ids,ids):DataIndexes.equivalent(d.ids,ids)))
  if(same){$('indexError').textContent='Bộ cột này đã có '+same.kind+'.';return}
  if(name&&DataIndexes.schema(table,get).some(d=>['IDX','UQ'].includes(d.kind)&&d.name.toLowerCase()===name.toLowerCase())){$('indexError').textContent='Tên chỉ mục đã được dùng.';return}
  if(kind==='PK'){
   rows().forEach((field,i)=>field.querySelector('[data-key="pk"]').setAttribute('aria-pressed',String(ids.includes(i))))
   primaryOrder=ids.length>1?ids:undefined
  }else if(kind==='FK'){
   const refs=ids.map(i=>table.cols[i].ref)
   if(ids.length<2||!refs.every(r=>r&&r[0]===refs[0][0])||new Set(refs.map(r=>r[1])).size!==ids.length){
    $('indexError').textContent='Chọn ít nhất hai cột FK tham chiếu các cột khác nhau trên cùng một bảng đích.'
    return
   }
   if(table.fkGroups?.some(g=>g.some(i=>ids.includes(i)))){
    $('indexError').textContent='Cột đã nằm trong một FK ghép. Bỏ nhóm cũ trước khi gộp lại.'
    return
   }
   for(let i=groups.length-1;i>=0;i--)if(groups[i].kind==='FK'&&groups[i].ids.some(n=>ids.includes(n)))groups.splice(i,1)
   groups.push({kind,ids})
  }else if(ids.length===1){
   const field=rows()[ids[0]]
   const role=types.find(([,tag])=>tag===kind)[0]
   field.querySelector('[data-key="'+role+'"]').setAttribute('aria-pressed','true')
   if(role==='nk')field.querySelector('[data-key="sk"]').setAttribute('aria-pressed','false')
   if(role==='idx')field.dataset.indexName=name
  }else groups.push({kind,ids,name})
  picked=[];$('indexName').value=''
  choices();listIndexes();report()
 }
 function paint(){
  dialog.querySelectorAll('[data-color]').forEach(el=>{
   el.innerHTML=color===+el.dataset.color?icon('check',16):''
   el.onclick=()=>{color=+el.dataset.color;paint()}
  })
 }
 paint()
 if(t){
  t.cols.forEach((c,i)=>addCol(c,i))
  $('remove').onclick=()=>confirmAction('Xóa bảng “'+t.name+'”?','Bảng và các liên kết liên quan sẽ bị xóa khỏi sơ đồ. Bạn có thể nhấn Ctrl+Z để hoàn tác.',()=>deleteTables([t.id]))
 }else addCol({name:'id',type:'INT'})
 updateSources()
 report()
 if(openIndexes)tab(true)
 $('addCol').onclick=()=>{addCol();updateSources();$('columns').lastChild.querySelector('.column-name').focus()}
 $('schemaForm').noValidate=true
 $('schemaForm').onsubmit=e=>{
  e.preventDefault()
  if(!$('keyIndexes').hidden&&picked.length){
   $('addIndex').click()
   if(picked.length)return
  }
  const name=$('name').value.trim()
  const candidate=proposed(true),cols=candidate.cols
  function invalid(message,element){
   tab(false);$('err').textContent=message
   element?.focus()
  }
  if(!name||!cols.length||cols.some(c=>!c.name))return invalid('Cần nhập tên bảng và ít nhất một tên cột.',!name?$('name'):rows()[cols.findIndex(c=>!c.name)]?.querySelector('.column-name'))
  if(uniqueName(name,t)!==name||new Set(cols.map(c=>c.name)).size!==cols.length)return invalid('Tên bảng hoặc tên cột bị trùng.')
  const assigned=new Set()
  for(const [i,c] of cols.entries()){
   if(c.fed?.mode==='shared'){
    const group=DataIndexes.sharedKey(c)
    if(!group||assigned.has(group))return invalid('Đặt tên nhóm FED và dùng một mã chung cho mỗi nhóm trong bảng.',rows()[i].querySelector('.fed-group'))
    assigned.add(group)
   }
   if(c.fed?.mode==='source'&&(c.fed.source===i||!cols[c.fed.source]))return invalid('Chọn một cột khác chứa mã nguồn cho FED.',rows()[i].querySelector('.fed-source'))
  }
  pushHistory()
  Object.assign(candidate,{name,color})
  if(t){
   const order=oldIndicesOrder()
   const structureChanged=order.length!==t.cols.length||order.some((oldIdx,i)=>oldIdx!==i)
   if(structureChanged){
    links=remapColumns(tables,links,t.id,order)
    const posMap=new Map()
    order.forEach((oldIdx,newIdx)=>{if(oldIdx!=null)posMap.set(oldIdx,newIdx)})
    for(const c of candidate.cols){
     if(c.ref&&c.ref[0]===t.id){
      if(posMap.has(c.ref[1]))c.ref=[t.id,posMap.get(c.ref[1])]
      else delete c.ref
     }
    }
   }
   for(const field of ['pendingRefs','fkGroups','primaryOrder','uniqueGroups','akGroups','ckGroups','nkGroups','uniqueNames','indexes'])if(!candidate[field]||Array.isArray(candidate[field])&&!candidate[field].length)delete t[field]
   Object.assign(t,candidate)
   DataIndexes.invalidate(t)
  }else place(candidate)
  dialog.close();render()
  if(!t)focusTable(tables.at(-1))
 }
 if(!focusKeys&&!openIndexes)$('name').focus()
}

// File Import: CSV / TSV / TXT / Excel (.xlsx) / JSON / NDJSON + Smart Large File Prompt + CSV Import Wizard
function chooseFiles(t){
 const input=$('files')
 input.value=''
 input.onchange=()=>importFiles([...input.files],t)
 input.click()
}
function chooseWizardFile(){
 const input=$('wizardFile')
 input.value=''
 input.onchange=()=>{if(input.files[0])openCSVWizard(input.files[0])}
 input.click()
}

async function readTextFile(file){
 const bytes=new Uint8Array(await file.arrayBuffer())
 if(bytes[0]===255&&bytes[1]===254)return new TextDecoder('utf-16le',{fatal:true}).decode(bytes)
 if(bytes[0]===254&&bytes[1]===255)return new TextDecoder('utf-16be',{fatal:true}).decode(bytes)
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
 catch{
  for(const enc of ['windows-1258','windows-1252']){
   try{
    const text=new TextDecoder(enc).decode(bytes)
    toast('Đã tự động đọc “'+file.name+'” bằng bảng mã '+enc.toUpperCase()+'.')
    return text
   }catch{}
  }
  throw Error('Hãy lưu tệp ở định dạng UTF-8 hoặc UTF-16.')
 }
}

async function openCSVWizard(file){
 openPanel('Tùy chỉnh nhập CSV · '+file.name,`<div class="wizard-layout">
  <div class="wizard-controls">
   <div><label for="wizName">Tên bảng</label><input type="text" id="wizName" value="${esc(file.name.replace(/\.[^.]+$/,'')||'Bảng mới')}"></div>
   <div><label for="wizEnc">Bảng mã (Encoding)</label><select id="wizEnc">
    <option value="auto">Tự động nhận diện</option>
    <option value="utf-8">UTF-8</option>
    <option value="windows-1258">Windows-1258 (Tiếng Việt)</option>
    <option value="windows-1252">Windows-1252 (Latin)</option>
    <option value="utf-16le">UTF-16 LE</option>
   </select></div>
   <div><label for="wizSep">Dấu phân cách</label><select id="wizSep">
    <option value="auto">Tự động</option>
    <option value=",">Dấu phẩy (,)</option>
    <option value=";">Chấm phẩy (;)</option>
    <option value="&#9;">Tab (\\t)</option>
    <option value="|">Gạch đứng (|)</option>
   </select></div>
   <div><label for="wizSkip">Bỏ qua dòng đầu</label><input type="number" id="wizSkip" min="0" max="100" value="0" title="Số dòng tiêu đề báo cáo thừa ở đầu tệp cần bỏ qua"></div>
   <div><label for="wizMax">Giới hạn số dòng nạp</label><select id="wizMax">
    <option value="">Toàn bộ tệp (${fmtBytes(file.size)})</option>
    <option value="100000">100.000 dòng đầu</option>
    <option value="50000">50.000 dòng đầu</option>
    <option value="10000">10.000 dòng đầu</option>
    <option value="0">Chỉ lấy cấu trúc cột (0 dòng)</option>
   </select></div>
   <label class="inline-check" style="align-self:end;padding-bottom:8px"><input type="checkbox" id="wizHeader" checked> Dòng đầu là tên cột</label>
  </div>
  <div class="wizard-cols-bar">
   <strong>Chọn các cột cần nhập</strong>
   <button type="button" id="wizAllCols" class="outline" style="padding:3px 8px;font-size:12px">Chọn tất cả</button>
   <button type="button" id="wizNoneCols" class="outline" style="padding:3px 8px;font-size:12px">Bỏ chọn</button>
   <div id="wizColChecks" class="wiz-col-checks"></div>
  </div>
  <div id="wizPreview" class="wiz-preview"></div>
  <p id="wizErr" role="alert"></p>
  <div class="actions">
   <button type="button" id="wizCancel">Hủy</button>
   <button type="button" id="wizSubmit" class="primary">${icon('upload',16)} Nhập vào sơ đồ</button>
  </div>
 </div>`,true)
 $('wizCancel').onclick=()=>dialog.close()
 let selectedCols=null,totalCols=0

 async function refreshPreview(){
  $('wizErr').textContent=''
  try{
   const opts={
    encoding:$('wizEnc').value,
    delimiter:$('wizSep').value,
    skipRows:Math.max(0,+$('wizSkip').value||0),
    hasHeader:$('wizHeader').checked
   }
   const {parsed}=await DataLoader.inspectCSVSample(file,opts)
   if(parsed.cols.length!==totalCols){
    totalCols=parsed.cols.length
    selectedCols=new Set(parsed.cols.map((_,i)=>i))
   }
   $('wizColChecks').innerHTML=parsed.cols.map((c,i)=>`<label><input type="checkbox" data-wiz-col="${i}" ${selectedCols.has(i)?'checked':''}><span>${esc(c.name)} <small>(${c.type})</small></span></label>`).join('')
   const activeIdx=[...selectedCols].sort((a,b)=>a-b)
   $('wizPreview').innerHTML=`<small>Xem trước ${parsed.rows.length} dòng đầu (${activeIdx.length}/${parsed.cols.length} cột được chọn)</small>
    <div class="sql-rows" style="max-height:260px"><table><thead><tr>${activeIdx.map(i=>`<th>${esc(parsed.cols[i].name)} <span class="type">${parsed.cols[i].type}</span></th>`).join('')}</tr></thead>
    <tbody>${parsed.rows.map(r=>`<tr>${activeIdx.map(i=>`<td>${r[i]?esc(r[i]):'<span class="null-pill">NULL</span>'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
   $('wizSubmit').disabled=!activeIdx.length
  }catch(err){
   $('wizErr').textContent=err.message
   $('wizPreview').innerHTML=''
   $('wizSubmit').disabled=true
  }
 }
 for(const id of ['wizEnc','wizSep','wizSkip','wizHeader'])$(id).onchange=refreshPreview
 $('wizColChecks').onchange=e=>{
  const cb=e.target.closest('[data-wiz-col]')
  if(!cb)return
  const i=+cb.dataset.wizCol
  if(cb.checked)selectedCols.add(i);else selectedCols.delete(i)
  refreshPreview()
 }
 $('wizAllCols').onclick=()=>{selectedCols=new Set(Array.from({length:totalCols},(_,i)=>i));refreshPreview()}
 $('wizNoneCols').onclick=()=>{selectedCols=new Set();refreshPreview()}
 $('wizSubmit').onclick=()=>{
  const activeIdx=[...selectedCols].sort((a,b)=>a-b)
  if(!activeIdx.length)return
  const maxVal=$('wizMax').value
  const customName=$('wizName').value.trim()
  dialog.close()
  importFiles([file],null,{
   customName,
   encoding:$('wizEnc').value,
   delimiter:$('wizSep').value,
   skipRows:Math.max(0,+$('wizSkip').value||0),
   hasHeader:$('wizHeader').checked,
   maxRows:maxVal===''?undefined:+maxVal,
   selectedCols:activeIdx.length===totalCols?undefined:activeIdx
  })
 }
 refreshPreview()
}

function promptLargeImport(files,target){
 const totalBytes=files.reduce((s,f)=>s+f.size,0)
 const singleCSV=files.length===1&&!target&&/\.(csv|tsv|txt)$/i.test(files[0].name)
 openPanel('Tối ưu nạp tệp dung lượng lớn ('+fmtBytes(totalBytes)+')',`
  <p>Bạn đang mở <b>${files.length===1?esc(files[0].name):files.length+' tệp'}</b> (${fmtBytes(totalBytes)}). DataMap sẽ đọc luồng qua <b>Web Worker</b> để không làm treo trình duyệt. Bạn muốn nạp theo chế độ nào?</p>
  <div class="large-file-choices">
   <button type="button" id="lfFull" class="choice-card primary-choice">
    <strong>Nạp toàn bộ dữ liệu</strong>
    <small>Đọc đầy đủ tất cả các dòng theo từng phân đoạn 1,5 MB ở luồng nền.</small>
   </button>
   <button type="button" id="lfSample" class="choice-card">
    <strong>Khám phá nhanh (50.000 dòng đầu)</strong>
    <small>Mở tức thì trong tích tắc để xem sơ đồ, thống kê mẫu và truy vấn thử.</small>
   </button>
   <button type="button" id="lfSchema" class="choice-card">
    <strong>Chỉ lấy cấu trúc bảng & cột (0 dòng)</strong>
    <small>Chỉ dựng sơ đồ ERD và tên/kiểu cột mà không tốn bộ nhớ lưu dữ liệu.</small>
   </button>
   ${singleCSV?`<button type="button" id="lfWizard" class="choice-card">
    <strong>Mở trình tùy chỉnh CSV nâng cao…</strong>
    <small>Chọn sẵn các cột cần thiết, bỏ dòng đầu hoặc đổi dấu phân cách trước khi nạp.</small>
   </button>`:''}
  </div>
  <div class="actions"><button type="button" id="lfCancel">Hủy</button></div>`)
 $('lfCancel').onclick=()=>dialog.close()
 $('lfFull').onclick=()=>{dialog.close();importFiles(files,target,{prompted:true})}
 $('lfSample').onclick=()=>{dialog.close();importFiles(files,target,{prompted:true,maxRows:50000})}
 $('lfSchema').onclick=()=>{dialog.close();importFiles(files,target,{prompted:true,maxRows:0})}
 if($('lfWizard'))$('lfWizard').onclick=()=>{dialog.close();openCSVWizard(files[0])}
}

async function importFiles(files,target,customOpts=null){
 if(!files.length)return
 const totalBytes=files.reduce((s,f)=>s+(f.size||0),0)
 if(!customOpts&&totalBytes>=LARGE_FILE_PROMPT_BYTES){
  promptLargeImport(files,target)
  return
 }
 const controller=new AbortController()
 const showOverlay=totalBytes>700*1024||files.some(f=>/\.xlsx$/i.test(f.name))
 if(showOverlay){
  showLoading('Đang nạp dữ liệu…',files[0].name+' ('+fmtBytes(files[0].size)+')',()=>controller.abort())
 }
 const errors=[],incoming=[]
 let added=0,aborted=false
 try{
  for(let fIdx=0;fIdx<files.length;fIdx++){
   const file=files[fIdx]
   if(controller.signal.aborted){aborted=true;break}
   try{
    if(!/\.(csv|txt|tsv|xlsx|json|ndjson|jsonl)$/i.test(file.name)){
     throw Error('Hỗ trợ các tệp CSV, TSV, TXT, Excel (.xlsx) và JSON / NDJSON')
    }
    const prefix=files.length>1?`[${fIdx+1}/${files.length}] `:'';
    if(showOverlay)updateLoading(Math.round(fIdx/files.length*100),'0%',prefix+file.name+' ('+fmtBytes(file.size)+')')
    const res=await DataLoader.parseFile(file,customOpts||{},prog=>{
     const overallPct=Math.round(((fIdx+(prog.pct||0)/100)/files.length)*100)
     const meta=prog.stage||(overallPct+'%'+(prog.rows?` · ${fmt(prog.rows)} dòng`:''))
     updateLoading(overallPct,meta)
    },controller.signal)
    if(res.fallbackEncoding)toast('Đã tự động đọc “'+file.name+'” bằng bảng mã '+res.fallbackEncoding.toUpperCase()+'.')
    const parsedTables=res.multi?res.tables:[{name:customOpts?.customName||file.name.replace(/\.[^.]+$/,'')||'Bảng mới',...res.data}]
    for(const data of parsedTables){
     if(target){
      const map=target.cols.map(c=>data.cols.findIndex(other=>other.name===c.name))
      if(map.includes(-1)||target.cols.length!==data.cols.length)throw Error('Tên và số cột của '+data.name+' phải giống với bảng '+target.name)
      if(!added)pushHistory()
      // Avoid stack overflow / huge intermediate arrays by appending in loops
      const nextRows=target.rows.slice()
      for(let r=0;r<data.rows.length;r++){
       const row=data.rows[r]
       nextRows.push(map.map(i=>row[i]??''))
      }
      target.rows=nextRows
      DataIndexes.invalidate(target)
      added+=data.rows.length
     }else{
      const baseName=res.multi&&files.length>1?file.name.replace(/\.[^.]+$/,'')+' · '+data.name:data.name
      incoming.push({name:baseName,cols:data.cols,rows:data.rows})
      added++
     }
    }
   }catch(e){
    if(e.name==='AbortError'){aborted=true;break}
    if(e.message==='IS_DATAMAP_PROJECT'){
     try{
      const proj=parseProject(await file.text())
      hideLoading()
      addProject(proj,false)
      toast('Đã mở '+proj.tables.length+' bảng từ bản sao sơ đồ DataMap.')
      return
     }catch(pe){errors.push(file.name+' — '+pe.message);continue}
    }
    errors.push(file.name+' — '+e.message)
   }
  }
 }finally{
  hideLoading()
 }
 if(aborted){toast('Đã hủy quá trình nạp tệp.');return}
 if(added){
  if(!target)pushHistory()
  for(const table of incoming)place(table)
  $('find').value='';render()
  if(target)showData(target)
  else{
   aside.classList.remove('open')
   if(board.clientWidth<620||incoming.length===1)focusTable(incoming[0])
   else focusGroup(incoming)
  }
  const totalIncomingRows=incoming.reduce((s,t)=>s+t.rows.length,0)
  toast('Đã thêm '+fmt(added)+(target?' dòng':' bảng ('+fmt(totalIncomingRows)+' dòng)'))
 }
 if(errors.length)openPanel('Không thể nhập '+errors.length+' tệp',errors.map(s=>'<p>'+esc(s)+'</p>').join(''))
}

function download(name,body,type){
 const url=URL.createObjectURL(new Blob([body],{type}))
 const el=document.createElement('a')
 el.href=url;el.download=name;el.click()
 setTimeout(()=>URL.revokeObjectURL(url),30000)
}

function addProject(data,replace=false){
 if(!data.tables.length&&!data.notes?.length)throw Error('Sơ đồ không có bảng nào.')
 pushHistory()
 if(replace){
  records.clear();cardFilters.clear()
  tables=[];links=[];notes=[];seq=1
 }
 const ids=new Map()
 const vis=visibleTables()
 const offset=vis.length?Math.max(...vis.map(t=>box(t).x+box(t).w))+100-Math.min(...data.tables.map(t=>t.x)):0
 for(const t of data.tables)ids.set(t.id,seq++)
 for(const t of data.tables){
  const cols=t.cols.map(c=>c.ref?{...c,ref:[ids.get(c.ref[0]),c.ref[1]]}:{...c})
  tables.push({...t,cols,name:uniqueName(t.name),id:ids.get(t.id),x:t.x+offset})
 }
 for(const [a,i,b,j,kind] of data.links)if(!kind)links.push([ids.get(a),i,ids.get(b),j])
 for(const n of data.notes||[])notes.push({...n,id:seq++,x:n.x+offset})
 $('find').value=''
 render()
 const added=tables.slice(-data.tables.length)
 if(replace||!added.length)home()
 else if(board.clientWidth<620||added.length===1)focusTable(added[0])
 else focusGroup(added)
}

// Standalone single-file Interactive HTML Report generator
function exportStandaloneHTML(){
 const wsTitle=workspace.active()?.name||'DataMap'
 const svgDiagram=exportDiagramSVG()
 const snapshotTables=visibleTables().map(t=>({
  id:t.id,name:t.name,rowCount:t.rows.length,
  comment:t.sqlComment||'',
  cols:t.cols.map((c,i)=>({
   name:c.name,type:c.sqlType||c.type,
   keys:[c.pk?'PK':'',c.fk?'FK':'',c.unique?'UQ':'',c.idx?'IDX':'',c.ak?'AK':'',c.fed?'FED':''].filter(Boolean),
   note:columnNotesText(c)
  })),
  sample:t.rows.slice(0,100)
 }))
 const payloadJson=JSON.stringify(snapshotTables).replaceAll('</script>','<\\/script>')
 return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(wsTitle)} • Báo cáo DataMap</title>
<style>
*{box-sizing:border-box}body{margin:0;font:14px "Segoe UI",system-ui,sans-serif;background:#f5f7fc;color:#1c2136;display:flex;flex-direction:column;height:100dvh;overflow:hidden}
body.dark{background:#0e111c;color:#e8edf9}
header{height:56px;padding:0 18px;display:flex;align-items:center;gap:12px;background:#fff;border-bottom:1px solid #d9dde9}
body.dark header{background:#171b2b;border-color:#303854}
main{flex:1;display:grid;grid-template-columns:280px 1fr;min-height:0}
aside{background:#fff;border-right:1px solid #d9dde9;display:flex;flex-direction:column;overflow:auto;padding:12px}
body.dark aside{background:#171b2b;border-color:#303854}
input{width:100%;padding:8px 10px;border:1px solid #d9dde9;border-radius:8px;background:inherit;color:inherit;margin-bottom:10px}
.tbtn{display:flex;justify-content:space-between;align-items:center;width:100%;padding:9px 10px;border:0;border-radius:8px;background:transparent;color:inherit;cursor:pointer;text-align:left;font:600 13.5px inherit}
.tbtn:hover,.tbtn.active{background:#eeebff;color:#5f4be0}
body.dark .tbtn:hover,body.dark .tbtn.active{background:#2b2554;color:#b6a6ff}
#stage{display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden}
#canvasWrap{flex:1;overflow:auto;display:grid;place-items:center;padding:20px;cursor:grab}
#canvasWrap svg{max-width:100%;height:auto;border-radius:12px;box-shadow:0 4px 20px #00000014}
#detail{height:44%;border-top:1px solid #d9dde9;background:#fff;overflow:auto;padding:14px 18px}
body.dark #detail{background:#171b2b;border-color:#303854}
table{border-collapse:collapse;width:100%;font-size:13px;margin-top:8px}
th,td{border:1px solid #e2e5f0;padding:7px 10px;text-align:left;vertical-align:top;max-width:340px;overflow-wrap:anywhere}
body.dark th,body.dark td{border-color:#2d3450}
th{background:#f0f2f9;position:sticky;top:0}body.dark th{background:#222840}
.pill{display:inline-block;padding:1px 6px;border-radius:4px;font:700 10.5px sans-serif;background:#eeebff;color:#5f4be0;margin-right:4px}
button.act{padding:6px 12px;border-radius:7px;border:1px solid #d9dde9;background:transparent;color:inherit;cursor:pointer;font-weight:600}
</style></head><body>
<header><strong>${esc(wsTitle)}</strong><small style="opacity:.7">${snapshotTables.length} bảng · Xuất từ DataMap</small><div style="flex:1"></div>
<button class="act" onclick="document.getElementById('detail').hidden=!document.getElementById('detail').hidden">Ẩn/Hiện chi tiết bảng</button>
<button class="act" onclick="document.body.classList.toggle('dark')">Sáng / Tối</button></header>
<main><aside><input id="q" placeholder="Tìm bảng hoặc cột…" oninput="renderList()"><div id="list"></div></aside>
<div id="stage"><div id="canvasWrap">${svgDiagram}</div><div id="detail"></div></div></main>
<script>
const DATA=${payloadJson};
let cur=DATA[0]?.id;
const esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
function renderList(){
 const q=document.getElementById('q').value.trim().toLowerCase();
 document.getElementById('list').innerHTML=DATA.filter(t=>!q||t.name.toLowerCase().includes(q)||t.cols.some(c=>c.name.toLowerCase().includes(q))).map(t=>
  '<button class="tbtn'+(t.id===cur?' active':'')+'" onclick="pick('+t.id+')"><span>'+esc(t.name)+'</span><small>'+t.rowCount.toLocaleString('vi-VN')+'</small></button>'
 ).join('');
}
function pick(id){
 cur=id;renderList();
 const t=DATA.find(x=>x.id===id);if(!t)return;
 const d=document.getElementById('detail');d.hidden=false;
 d.innerHTML='<h3 style="margin:0 0 6px">'+esc(t.name)+' <small style="font-weight:400;opacity:.7">('+t.cols.length+' cột · '+t.rowCount.toLocaleString('vi-VN')+' dòng'+(t.rowCount>t.sample.length?', hiển thị 100 dòng đầu':'')+')</small></h3>'+
  '<table><thead><tr><th>Cột</th><th>Kiểu</th><th>Khóa</th><th>Ghi chú</th></tr></thead><tbody>'+
  t.cols.map(c=>'<tr><td><b>'+esc(c.name)+'</b></td><td><code>'+esc(c.type)+'</code></td><td>'+c.keys.map(k=>'<span class="pill">'+k+'</span>').join('')+'</td><td>'+esc(c.note)+'</td></tr>').join('')+'</tbody></table>'+
  (t.sample.length?'<h4 style="margin:16px 0 4px">Dữ liệu mẫu</h4><table><thead><tr><th>#</th>'+t.cols.map(c=>'<th>'+esc(c.name)+'</th>').join('')+'</tr></thead><tbody>'+
  t.sample.map((r,idx)=>'<tr><td>'+(idx+1)+'</td>'+t.cols.map((_,i)=>'<td>'+(r[i]?esc(r[i]):'<i style="opacity:.5">NULL</i>')+'</td>').join('')+'</tr>').join('')+'</tbody></table>':'');
}
renderList();if(cur)pick(cur);
<\/script></body></html>`
}

function workspacePanel(){
 const items=workspace.list()
 openPanel('Quản lý sơ đồ (Workspaces)',`
  <p>Tạo và chuyển đổi nhiều sơ đồ độc lập ngay trên trình duyệt. Dữ liệu lớn được lưu phân mảnh 10.000 dòng/khối trong IndexedDB.</p>
  <form id="wsCreateForm" class="ws-create">
   <input type="text" id="wsNewName" placeholder="Tên sơ đồ mới (VD: Hệ thống bán lẻ)..." required>
   <button class="primary">${icon('plus',16)} Tạo mới</button>
  </form>
  <div class="ws-list">${items.map(w=>`
   <div class="ws-item${w.active?' active':''}" data-ws-id="${esc(w.id)}">
    <div class="ws-info">
     <strong>${esc(w.name)}</strong>
     <small>${w.active?'Đang mở · ':''}Cập nhật ${new Date(w.updated).toLocaleString('vi-VN')}</small>
    </div>
    <div class="ws-actions">
     ${w.active?'':'<button type="button" class="outline" data-ws-open>Mở</button>'}
     <button type="button" data-ws-rename title="Đổi tên">${icon('edit',15)}</button>
     ${items.length>1?`<button type="button" class="danger" data-ws-del title="Xóa sơ đồ">${icon('trash',15)}</button>`:''}
    </div>
   </div>`).join('')}</div>`)
 $('wsCreateForm').onsubmit=async e=>{
  e.preventDefault()
  const title=$('wsNewName').value.trim()
  if(!title)return
  await workspace.create(title)
  clearHistory();records.clear();cardFilters.clear();tables=[];links=[];notes=[];seq=1
  updateWorkspaceLabel();dialog.close();render(true);home()
  toast('Đã tạo sơ đồ mới “'+title+'”.')
 }
 dialog.querySelector('.ws-list').onclick=async e=>{
  const item=e.target.closest('[data-ws-id]')
  if(!item)return
  const id=item.dataset.wsId
  if(e.target.closest('[data-ws-open]')){
   const data=await workspace.switchTo(id)
   clearHistory();records.clear();cardFilters.clear()
   tables=data?.tables||[];links=data?.links||[];seq=data?.seq||1;notes=data?.notes||[]
   upgradeSampleKeys(tables,links)
   updateWorkspaceLabel();dialog.close();render(false);home()
   toast('Đã chuyển sang “'+workspace.active().name+'”.')
  }else if(e.target.closest('[data-ws-rename]')){
   const cur=items.find(w=>w.id===id)?.name||''
   const next=prompt('Đổi tên sơ đồ:',cur)
   if(next&&next.trim()){
    await workspace.rename(id,next.trim())
    updateWorkspaceLabel()
    workspacePanel()
   }
  }else if(e.target.closest('[data-ws-del]')){
   const cur=items.find(w=>w.id===id)?.name||''
   confirmAction('Xóa sơ đồ “'+cur+'”?','Toàn bộ bảng và dữ liệu trong sơ đồ này sẽ bị xóa vĩnh viễn.',async ()=>{
    const data=await workspace.remove(id)
    clearHistory();records.clear();cardFilters.clear()
    tables=data?.tables||[];links=data?.links||[];seq=data?.seq||1;notes=data?.notes||[]
    updateWorkspaceLabel();render(false);home()
    toast('Đã xóa sơ đồ “'+cur+'”.')
   })
  }
 }
}

function projectPanel(){
 const disabled=tables.length?'':'disabled'
 const wsName=(workspace.active()?.name||'DataMap').replace(/[\\/:*?"<>|]+/g,'_')
 openPanel('Xuất sơ đồ, Báo cáo & Sao lưu',`
 <section class="export-block">
  <b>Xuất SQL DDL (từ trạng thái sơ đồ hiện tại)</b>
  <p>Sinh lệnh <code>CREATE TABLE</code>, khóa chính/ngoại, chỉ mục và chú thích cho cả bảng CSV, Excel và SQL.</p>
  <div class="export-row">
   <select id="sqlDialect" aria-label="Hệ quản trị SQL">
    <option value="postgres">PostgreSQL</option>
    <option value="mysql">MySQL / MariaDB</option>
    <option value="mssql">SQL Server</option>
   </select>
   <button id="copySQLDDL" class="outline" ${disabled}>${icon('copy',15)} Sao chép SQL</button>
   <button id="downloadSQLDDL" class="primary" ${disabled}>${icon('download',15)} Tải .sql</button>
  </div>
 </section>
 <section class="export-block">
  <b>Xuất Báo cáo tương tác, Hình ảnh & Tài liệu</b>
  <div class="export-row">
   <button id="exportHTML" class="primary" ${disabled} title="Đóng gói sơ đồ, cấu trúc và dữ liệu mẫu thành 1 tệp HTML duy nhất mở được ở mọi nơi">${icon('html',15)} Báo cáo HTML (1 tệp)</button>
   <button id="exportPNG" class="outline" ${disabled}>${icon('download',15)} Ảnh PNG (HD)</button>
   <button id="exportSVG" class="outline" ${disabled}>${icon('download',15)} Vector SVG</button>
   <button id="copyMermaid" class="outline" ${disabled}>${icon('copy',15)} Mermaid ERD</button>
  </div>
 </section>
 <section class="export-block">
  <b>Sao lưu & Mở bản sao JSON</b>
  <p>Tệp JSON lưu đầy đủ dữ liệu, màu, vị trí bảng, ghi chú, khóa và liên kết.</p>
  <div class="export-row">
   <button id="export" class="outline" ${disabled}>${icon('download',15)} Tải DataMap.json</button>
   <button id="read" class="outline">${icon('folder',15)} Mở bản sao…</button>
  </div>
  <div class="import-mode">
   <label><input type="radio" name="importMode" value="merge" checked> Gộp thêm vào sơ đồ hiện tại</label>
   <label><input type="radio" name="importMode" value="replace"> Thay thế sơ đồ hiện tại</label>
  </div>
  <input hidden type="file" accept=".json" id="projectFile"><p id="err"></p>
 </section>
 <section class="fed-demo"><b>Thử khóa liên nguồn (FED)</b>
 <p>Đối chiếu mã khách hàng giữa CRM, bán hàng và hỗ trợ với ba bảng mẫu.</p>
 <button id="fedExample" class="outline">${icon('plus',16)} Thêm mẫu FED</button></section>`)
 $('downloadSQLDDL').onclick=()=>{
  const dialect=$('sqlDialect').value
  download(wsName+'_'+dialect+'.sql',exportSQL(tables,dialect),'text/sql;charset=utf-8')
  toast('Đã tải tệp SQL DDL ('+dialect+').')
 }
 $('copySQLDDL').onclick=()=>{
  const sql=exportSQL(tables,$('sqlDialect').value)
  navigator.clipboard?.writeText(sql).then(()=>toast('Đã sao chép SQL DDL.')).catch(()=>toast('Không thể sao chép.'))
 }
 $('exportHTML').onclick=()=>{
  download(wsName+'_report.html',exportStandaloneHTML(),'text/html;charset=utf-8')
  toast('Đã tải báo cáo HTML độc lập.')
 }
 $('exportSVG').onclick=()=>{
  download(wsName+'.svg',exportDiagramSVG(),'image/svg+xml;charset=utf-8')
  toast('Đã tải ảnh vector SVG.')
 }
 $('exportPNG').onclick=()=>{exportDiagramPNG();toast('Đang tạo ảnh PNG độ nét cao…')}
 $('copyMermaid').onclick=()=>{
  const mmd=exportMermaid(tables,links)
  navigator.clipboard?.writeText(mmd).then(()=>toast('Đã sao chép mã Mermaid ERD.')).catch(()=>toast('Không thể sao chép.'))
 }
 $('fedExample').onclick=()=>{
  pushHistory()
  const existing=DataIndexes.federations(tables)
  let group='Khách hàng mẫu',n=2
  while(existing.has(group.toLowerCase()))group='Khách hàng mẫu '+n++
  const added=federatedExamples(group)
  for(const t of added)place(t)
  dialog.close();$('find').value=''
  render(true,false,true)
  if(board.clientWidth<620)focusTable(added[0])
  else focusGroup(added)
  toast('Bấm vào đường nối FED để đối chiếu cả nhóm.')
 }
 $('export').onclick=()=>{
  const payload=notes.length?{format:'DataMap/1',tables,links,notes}:{format:'DataMap/1',tables,links}
  download(wsName+'.json',JSON.stringify(payload),'application/json')
 }
 $('read').onclick=()=>$('projectFile').click()
 $('projectFile').onchange=async e=>{
  const file=e.target.files[0]
  if(!file)return
  const error=$('err')
  try{
   const data=parseProject(await file.text())
   const replace=dialog.querySelector('input[name="importMode"]:checked')?.value==='replace'
   addProject(data,replace)
   dialog.close();toast((replace?'Đã mở ':'Đã thêm ')+data.tables.length+' bảng từ bản sao.')
  }catch{error.textContent='Không thể mở bản sao. Hãy chọn tệp JSON được xuất từ DataMap.'}
 }
}

// Lightweight zero-dependency SQL syntax highlighter for the editor overlay
const SQL_KEYWORDS=new Set(['SELECT','FROM','WHERE','INSERT','INTO','VALUES','VALUE','UPDATE','SET','DELETE','CREATE','TABLE','VIEW','INDEX','UNIQUE','PRIMARY','FOREIGN','KEY','REFERENCES','CONSTRAINT','ALTER','ADD','DROP','MODIFY','RENAME','COLUMN','TO','NOT','NULL','DEFAULT','CHECK','AS','ON','JOIN','INNER','LEFT','RIGHT','FULL','OUTER','CROSS','GROUP','BY','HAVING','ORDER','ASC','DESC','LIMIT','OFFSET','DISTINCT','AND','OR','IN','LIKE','ILIKE','BETWEEN','IS','UNION','ALL','IF','EXISTS','CASCADE','RESTRICT','COMMENT','USING','INCLUDE','AUTO_INCREMENT','AUTOINCREMENT','IDENTITY','SERIAL','BIGSERIAL','SMALLSERIAL','GENERATED','ALWAYS','STORED','VIRTUAL','COALESCE','COUNT','SUM','AVG','MIN','MAX','TRUE','FALSE','GO','BEGIN','COMMIT','START','TRANSACTION','COPY','STDIN'])
function highlightSQL(raw){
 const re=/(--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|\\.|[^'\\])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b)/g
 let out='',last=0,m
 while((m=re.exec(raw))){
  if(m.index>last)out+=esc(raw.slice(last,m.index))
  const tok=m[0]
  if(tok.startsWith('--')||tok.startsWith('/*'))out+=`<span class="hl-cmt">${esc(tok)}</span>`
  else if(tok.startsWith("'"))out+=`<span class="hl-str">${esc(tok)}</span>`
  else if(tok.startsWith('"')||tok.startsWith('`'))out+=`<span class="hl-id">${esc(tok)}</span>`
  else if(/^\d/.test(tok))out+=`<span class="hl-num">${esc(tok)}</span>`
  else if(SQL_KEYWORDS.has(tok.toUpperCase()))out+=`<span class="hl-kw">${esc(tok)}</span>`
  else out+=esc(tok)
  last=re.lastIndex
 }
 if(last<raw.length)out+=esc(raw.slice(last))
 return out+'\n'
}

function loadSQLHistory(){
 try{const list=JSON.parse(localStorage.getItem(SQL_HISTORY_KEY)||'[]');return Array.isArray(list)?list:[]}
 catch{return []}
}
function saveSQLHistory(sql){
 const trimmed=sql.trim()
 if(!trimmed||trimmed.length>100000)return
 try{
  const list=loadSQLHistory().filter(s=>s!==trimmed)
  list.unshift(trimmed)
  localStorage.setItem(SQL_HISTORY_KEY,JSON.stringify(list.slice(0,12)))
 }catch{}
}

let sqlDraft='',sqlStructureOnly=false,sqlSkipUnsupported=false
function sqlExample(){
 let suffix='',n=2
 const used=name=>tables.some(t=>t.name.toLowerCase()===name+suffix)
 while(used('khach_hang')||used('don_hang'))suffix='_'+n++
 return `CREATE TABLE khach_hang${suffix} (
  id INT PRIMARY KEY,
  ho_ten VARCHAR(100) NOT NULL,
  email VARCHAR(150) UNIQUE
);

CREATE TABLE don_hang${suffix} (
  id INT PRIMARY KEY,
  khach_id INT NOT NULL REFERENCES khach_hang${suffix}(id) ON DELETE RESTRICT,
  tong_tien DECIMAL(12,2) NOT NULL DEFAULT 0
);

CREATE INDEX idx_don_khach_tien${suffix}
  ON don_hang${suffix} (khach_id, tong_tien DESC);

INSERT INTO khach_hang${suffix} VALUES
  (1, 'Minh Anh', 'anh@example.com'),
  (2, 'Hoàng Nam', 'nam@example.com');

INSERT INTO don_hang${suffix} VALUES
  (101, 1, 480000), (102, 2, 325000);`
}

function sqlAccess(accesses){
 if(!accesses.length)return ''
 const list=accesses.map((step,i)=>{
  const {table,operation,kind,name,columns,total,candidates,reused}=step
  const label=kind?(name?kind+' · '+name:kind):operation==='JOIN'?'Bảng tra tạm':'Quét bảng'
  const subject=kind||operation==='JOIN'?columns.join(', '):''
  const source=tables.find(t=>t.name===table)
  const suggest=!kind&&columns.length&&source&&columns.every(n=>source.cols.some(c=>c.name===n))
  const detail=kind?(reused?'Dùng lại chỉ mục':'Lập chỉ mục trên '+fmt(total)+' dòng'):(operation==='JOIN'?'Lập bảng tra trên '+fmt(total)+' dòng':'Kiểm tra '+fmt(total)+' dòng')
  const count=kind||operation==='JOIN'?' · '+fmt(candidates)+(operation==='JOIN'?' lượt khớp':' dòng ứng viên'):''
  return `<div class="plan-step"><div><b>${operation}</b> ${esc(table)}${subject?' ('+esc(subject)+')':''}</div>
   <span class="key-badge ${kind?kind.toLowerCase():'scan'}">${esc(label)}</span>
   <small>${detail}${count}</small>
   ${suggest?`<button type="button" data-plan-index="${i}" title="Chèn CREATE INDEX vào đầu bản nháp">${icon('plus',14)}Đề xuất IDX (${esc(columns.join(', '))})</button>`:''}</div>`
 }).join('')
 return '<details open class="sql-plan"><summary>Cách truy vấn dữ liệu</summary>'+list+'</details>'
}

function hasSQLInfo(t){
 return !!(t.sqlDDL?.length||t.sqlKeys?.length||t.sqlOptions||t.sqlComment||t.cols.some(c=>c.sqlType))
}
function propertyRow(tag,title,description='',note='',only=false){
 const css=tag.toLowerCase()
 return `<div class="property-row"><b class="key-badge ${css}${only?' sql-only':''}">${tag}</b>
 <div>${title?`<strong>${esc(title)}</strong> `:''}${description?`<span>${esc(description)}</span>`:''}${only&&tag!=='CHECK'?'<small class="read-only">Chỉ hiển thị</small>':''}${note?`<small class="prop-comment">${esc(note)}</small>`:''}</div></div>`
}
function schemaEntries(t,items){
 const rows=[]
 if(t.sqlComment)rows.push(propertyRow('NOTE','',t.sqlComment))
 for(const k of items)rows.push(propertyRow(k.isIndex?'IDX':k.kind,k.name,k.description,k.comment,k.displayOnly))
 if(t.sqlOptions)rows.push(propertyRow('SQL','',t.sqlOptions))
 return rows.join('')
}
function indexTotal(items){
 return items.filter(item=>item.isIndex).length
}
function schemaCount(items){
 const idx=indexTotal(items)
 const count=items.filter(k=>!k.isIndex).length
 return [idx?fmt(idx)+' IDX':'',count?fmt(count)+' khóa và ràng buộc':''].filter(Boolean).join(' · ')
}
function sqlSearchText(text){
 return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d')
}
function previewIndexes(output,byTable){
 output.innerHTML=`<label class="search">${icon('search',16)}<input type="search" id="sqlIndexSearch" aria-label="Tìm chỉ mục trong bản xem trước" placeholder="Tìm bảng, cột hoặc chỉ mục…"></label>
  <div class="index-summary" role="status"></div>`+byTable.map(({name,declared})=>`
   <article class="sql-table"><div class="sql-name">${icon('table',17)}<strong>${esc(name)}</strong><small></small></div>
   <div class="property-list sql-index-results">${declared.map(k=>propertyRow('IDX',k.name,k.description,k.comment,k.displayOnly)).join('')}</div></article>`).join('')
 const groups=[...output.querySelectorAll('.sql-table')].map((article,i)=>({
  article,count:article.querySelector('.sql-name small'),
  rows:[...article.querySelectorAll('.property-row')].map(row=>({row,text:sqlSearchText(byTable[i].name+' '+row.textContent)}))
 }))
 const query=$('sqlIndexSearch'),summary=output.querySelector('.index-summary')
 query.oninput=()=>{
  const terms=sqlSearchText(query.value).split(/\s+/).filter(Boolean)
  let total=0,visible=0
  for(const {article,count,rows} of groups){
   let matched=0
   for(const {row,text} of rows){
    row.hidden=!terms.every(term=>text.includes(term))
    if(!row.hidden)matched++
   }
   article.hidden=!matched
   count.textContent=fmt(matched)+' IDX'
   if(matched)visible++
   total+=matched
  }
  summary.textContent=total?'Chỉ mục · '+fmt(total)+' IDX trên '+fmt(visible)+' bảng':'Không tìm thấy chỉ mục phù hợp.'
  output.scrollTop=0
 }
 query.oninput()
}
function schemaProperties(t,items,onCanvas=false){
 const body=schemaEntries(t,items)
 const count=indexTotal(items)
 const totalKeys=items.filter(k=>!k.isIndex).length
 const tagParts=[count?fmt(count)+' IDX':'',totalKeys?fmt(totalKeys)+' khóa':''].filter(Boolean).join(' · ')
 const tag=tagParts?`<span class="idx-count">${tagParts}</span>`:''
 if(!onCanvas)return body?`<details class="sql-properties" open><summary>Thuộc tính SQL ${tag}</summary><div class="property-list">${body}</div></details>`:''
 const open=sqlFolds.get(t)??false
 return `<div class="sql-properties">
 <div class="property-bar">${body?`<button data-props-toggle aria-expanded="${open}">${icon('right',14)} Thuộc tính SQL ${tag}</button>`:`<span>${icon('sql',14)} Thuộc tính SQL</span>`}
 <button data-schema title="Xem thuộc tính và lệnh tạo bảng">Chi tiết ${icon('expand',15)}</button></div>
 ${body?`<div class="property-list" ${open?'':'hidden'}>${body}</div>`:''}</div>`
}
function sqlField(t,i,lookup){
 const c=t.cols[i],parent=c.ref&&lookup(c.ref[0])
 const target=parent?`<span class="sql-target">↳ ${esc(parent.name)}.${esc(parent.cols[c.ref[1]].name)}</span>`:''
 return `<div class="sql-field"><span><span class="sql-column-name">${esc(c.name)}</span> ${keyBadges(t,i,lookup)}${describeColumn(c)}${target}</span><code>${esc(c.sqlType||c.type)}</code></div>`
}
function showSchema(t){
 const items=DataIndexes.schema(t,get),summary=schemaCount(items)
 const ddl=(t.sqlDDL||[]).join('\n\n')
 const entries=schemaEntries(t,items)
 openPanel('Thuộc tính SQL · '+t.name,`
 <div class="inspect-summary">${t.cols.length} cột · ${fmt(t.rows.length)} dòng${summary?' · '+summary:''}</div>
 <div class="inspect-tabs"><button id="inspectFields" class="active" aria-pressed="true">${icon('table',16)} Cấu trúc</button>
 ${ddl?`<button id="inspectDDL" aria-pressed="false">${icon('sql',16)} SQL gốc</button>`:''}
 <button id="inspectIndexes">${icon('index',16)} Quản lý chỉ mục</button></div>
 <div id="structure">
 <label class="search">${icon('search',16)}<input type="search" id="inspectSearch" aria-label="Lọc thuộc tính SQL" placeholder="Tìm cột, chỉ mục, ràng buộc..."></label>
 <div class="inspect-scroll">
 ${entries?`<div class="inspect-group"><h3>Khóa, chỉ mục và thuộc tính bảng</h3><div class="property-list">${entries}</div></div>`:''}
 <div class="inspect-group"><h3>Cột và kiểu dữ liệu</h3>${t.cols.map((_,i)=>sqlField(t,i,get)).join('')}</div>
 <p id="inspectEmpty" hidden>Không tìm thấy thuộc tính phù hợp.</p></div>
 ${items.some(k=>k.displayOnly)?'<p class="inspect-note">CHECK và các chỉ mục có nhãn “Chỉ hiển thị” dùng để đối chiếu khai báo. DataMap không thực thi các điều kiện này.</p>':''}
 </div>
 ${ddl?`<div id="sourceDDL" hidden><div class="bar"><p>Đây là khai báo khi nhập. Các chỉnh sửa trên sơ đồ nằm ở tab Cấu trúc.</p><button id="copyDDL" class="outline">Sao chép SQL</button></div>
 <pre class="inspect-scroll"><code>${esc(ddl)}</code></pre></div>`:''}`,true)
 dialog.classList.add('sql-inspector')
 $('inspectIndexes').onclick=()=>tableOptions(t,true,true)
 $('inspectSearch').oninput=e=>{
  const terms=sqlSearchText(e.target.value).split(/\s+/).filter(Boolean)
  let total=0
  for(const group of dialog.querySelectorAll('.inspect-group')){
   let visible=0
   for(const line of group.querySelectorAll('.sql-field,.property-row')){
    const text=sqlSearchText(line.textContent)
    line.hidden=!terms.every(term=>text.includes(term))
    if(!line.hidden)visible++
   }
   group.hidden=!visible;total+=visible
  }
  $('inspectEmpty').hidden=total>0
  dialog.querySelector('.inspect-scroll').scrollTop=0
 }
 if(!ddl)return
 function switchView(showDDL){
  $('structure').hidden=showDDL;$('sourceDDL').hidden=!showDDL
  for(const [id,active] of [['inspectFields',!showDDL],['inspectDDL',showDDL]]){
   $(id).classList.toggle('active',active)
   $(id).setAttribute('aria-pressed',String(active))
  }
 }
 $('inspectFields').onclick=()=>switchView(false)
 $('inspectDDL').onclick=()=>switchView(true)
 $('copyDDL').onclick=async event=>{
  const button=event.currentTarget
  try{
   await navigator.clipboard.writeText(ddl)
   button.textContent='Đã sao chép'
  }catch{
   if(!button.isConnected)return
   const selection=window.getSelection()
   selection.selectAllChildren($('sourceDDL').querySelector('code'))
   button.textContent='Nhấn Ctrl + C để sao chép'
  }
 }
}

function sqlPreview(change,all,items,expanded=false){
 const {table:t,isNew,added,updated,deleted,query}=change
 const status=query?'Kết quả':isNew?'Bảng mới':'Cập nhật'
 const offset=Math.max(0,t.rows.length-added)
 const data=added?t.rows.slice(offset,offset+5):t.rows.slice(0,5)
 const labels=expanded?t.cols:t.cols.slice(0,40)
 const lookup=id=>all.get(id)
 const list=labels.map((c,i)=>sqlField(t,i,lookup)).join('')
 const more=t.cols.length-labels.length
 const deltaParts=[]
 if(!isNew&&added)deltaParts.push('+'+fmt(added)+' mới')
 if(updated)deltaParts.push(fmt(updated)+' sửa')
 if(deleted)deltaParts.push('-'+fmt(deleted)+' xóa')
 const gridHtml=data.length?`<div class="sql-rows"><table><thead><tr>${labels.map(c=>`<th><div class="column-title">${esc(c.name)}</div></th>`).join('')}</tr></thead>
 <tbody>${data.map(row=>`<tr>${labels.map((_,i)=>`<td>${row[i]?esc(row[i]):'<span class="null-pill">NULL</span>'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:''
 const sample=gridHtml?`<details class="sql-sample" ${query?'open':''}><summary>Xem ${data.length} dòng${data.length<t.rows.length?' đầu':''}</summary>${gridHtml}</details>`:''
 return `<article class="sql-table"><div class="sql-name">${icon('table',17)}<strong>${esc(t.name)}</strong><small>${status}</small></div>
 <div class="sql-count">${t.cols.length} cột · ${fmt(t.rows.length)} dòng${deltaParts.length?' ('+deltaParts.join(' · ')+')':''}</div>
 ${sample}<div class="sql-cols">${list}${more?'<button data-more-fields="'+t.id+'">Hiện thêm '+fmt(more)+' cột</button>':''}</div>${hasSQLInfo(t)?schemaProperties(t,items):''}</article>`
}

function openSQL(files=[]){
 const tableOptionsHtml=tables.map(t=>`<option value="${t.id}" ${selected===t.id?'selected':''}>${esc(t.name)}</option>`).join('')
 const historyList=loadSQLHistory()
 openPanel('Nhập SQL',`<div class="sql-layout" id="sqlLayout">
  <section class="sql-input">
   <div class="sql-toolbar">
    <label for="sqlText">Câu lệnh SQL</label>
    ${historyList.length?`<select id="sqlHistory" aria-label="Lịch sử SQL" class="sql-history-select"><option value="">Lịch sử (${historyList.length})</option>${historyList.map((s,i)=>`<option value="${i}">${esc(s.replace(/\s+/g,' ').slice(0,48))}</option>`).join('')}</select>`:''}
    <button type="button" id="sqlSample">${icon('spark',16)}Chèn mẫu</button>
    <button type="button" id="sqlOpen" class="outline">${icon('folder',16)}Mở tệp .sql</button>
    <input id="sqlFiles" type="file" multiple accept=".sql" hidden>
   </div>
   <div id="sqlLargeBanner" class="sql-large-banner" hidden></div>
   <div class="sql-editor">
    <div id="sqlGutter" aria-hidden="true"></div>
    <div class="sql-code-area">
     <pre id="sqlHighlight" aria-hidden="true"></pre>
     <textarea id="sqlText" spellcheck="false" autocorrect="off" autocomplete="off" autocapitalize="off" wrap="off" placeholder="Dán lệnh SQL vào đây…&#10;&#10;CREATE TABLE san_pham (&#10;  id INT PRIMARY KEY,&#10;  ten VARCHAR(100),&#10;  gia DECIMAL(12,2)&#10;);"></textarea>
    </div>
   </div>
   <div class="sql-editor-meta">
    <small id="sqlLength" title="Dùng dấu chấm phẩy giữa các lệnh"></small>
    <button id="sqlWrap" type="button" title="Tự ngắt dòng trong khung SQL" aria-pressed="false">Ngắt dòng</button>
    <label class="structure-only" title="Bỏ qua các lệnh SQL chưa hỗ trợ (trigger, grant, procedure...) thay vì báo lỗi dừng nhập."><input type="checkbox" id="sqlSkipUnsupported">Bỏ qua lệnh lạ</label>
    <label class="structure-only" title="Đọc khai báo bảng, cột, khóa, chỉ mục và chú thích. Bỏ qua dữ liệu INSERT, COPY và các truy vấn."><input type="checkbox" id="sqlStructure">Chỉ nhập cấu trúc</label>
   </div>
   ${tables.length?`<div class="sql-source">
    <label for="sqlSource">Bảng</label>
    <select id="sqlSource">${tableOptionsHtml}</select>
    <button type="button" id="sqlSelect" title="Chèn truy vấn mẫu cho bảng này">${icon('plus',14)} SELECT</button>
    <div id="sqlColChips" class="sql-col-chips" title="Bấm tên cột để chèn nhanh vào vị trí con trỏ"></div>
   </div>`:''}
  </section>
  <div id="sqlSplitter" class="sql-splitter" title="Kéo để thay đổi tỉ lệ khung nhập và xem trước"></div>
  <section class="sql-result" aria-label="Xem trước">
   <div class="sql-toolbar"><strong>Xem trước</strong><small id="sqlStatus" role="status"></small></div>
   <div id="sqlPreview"></div>
  </section>
 </div>
 <div class="sql-footer">
  <label class="sql-pref"><input id="sqlShow" type="checkbox">Hiện dữ liệu trên sơ đồ</label>
  <button id="sqlCancel">Hủy</button>
  <button id="sqlApply" class="primary" title="Ctrl + Enter" disabled>${icon('plus',17)}Thêm vào sơ đồ <kbd>Ctrl ↵</kbd></button>
 </div>`,true)
 dialog.classList.add('sql-dialog')
 const input=$('sqlText'),highlight=$('sqlHighlight'),output=$('sqlPreview'),submit=$('sqlApply'),show=$('sqlShow'),status=$('sqlStatus'),gutter=$('sqlGutter')
 const fileInput=$('sqlFiles'),structure=$('sqlStructure'),skipBox=$('sqlSkipUnsupported'),largeBanner=$('sqlLargeBanner')
 let result=null,sourceState=null,pendingTimer,manual=null,loading=false,planAbort=null
 let detachedSQL=null // Holds > 1.5MB SQL files outside <textarea> to prevent browser text-layout freeze
 const active=()=>dialog.open&&input.isConnected
 input.value=sqlDraft
 structure.checked=!!sqlDraft&&sqlStructureOnly
 skipBox.checked=sqlSkipUnsupported
 show.onchange=()=>{manual=show.checked}
 structure.onchange=()=>changed(true)
 skipBox.onchange=()=>{sqlSkipUnsupported=skipBox.checked;changed(true)}
 $('sqlCancel').onclick=()=>{planAbort?.abort();dialog.close()}

 function clearDetachedSQL(){
  detachedSQL=null
  input.readOnly=false
  largeBanner.hidden=true
  largeBanner.innerHTML=''
 }

 const splitter=$('sqlSplitter'),layout=$('sqlLayout')
 let splitDrag=null
 splitter.onpointerdown=e=>{
  if(window.innerWidth<=725)return
  splitDrag={x:e.clientX,rect:layout.getBoundingClientRect()}
  splitter.setPointerCapture(e.pointerId)
 }
 splitter.onpointermove=e=>{
  if(!splitDrag)return
  const pct=Math.max(28,Math.min(75,(e.clientX-splitDrag.rect.left)/splitDrag.rect.width*100))
  layout.style.gridTemplateColumns=`minmax(0,${pct}%) 8px minmax(0,${100-pct}%)`
 }
 splitter.onpointerup=splitter.onpointercancel=()=>{splitDrag=null}

 function insertAtCursor(snippet){
  if(detachedSQL)return toast('Đang ở chế độ tệp SQL lớn. Bấm “Gỡ tệp lớn” nếu muốn gõ tay.')
  const start=input.selectionStart,end=input.selectionEnd
  input.value=input.value.slice(0,start)+snippet+input.value.slice(end)
  input.focus()
  input.setSelectionRange(start+snippet.length,start+snippet.length)
  changed()
 }
 function paintColChips(){
  const wrap=$('sqlColChips')
  if(!wrap||!$('sqlSource'))return
  const t=get($('sqlSource').value)
  if(!t){wrap.innerHTML='';return}
  wrap.innerHTML=t.cols.slice(0,24).map(c=>{
   const q=/[^a-zA-Z0-9_]/.test(c.name)?'"'+c.name.replaceAll('"','""')+'"':c.name
   return `<button type="button" data-insert-col="${esc(q)}">${esc(c.name)}</button>`
  }).join('')
 }
 if($('sqlSource')){$('sqlSource').onchange=paintColChips;paintColChips()}
 if($('sqlColChips'))$('sqlColChips').onclick=e=>{
  const b=e.target.closest('[data-insert-col]')
  if(b)insertAtCursor(b.dataset.insertCol)
 }
 if($('sqlHistory'))$('sqlHistory').onchange=e=>{
  if(e.target.value==='')return
  clearDetachedSQL()
  input.value=historyList[+e.target.value]
  e.target.value=''
  changed(true)
 }

 const syncScroll=()=>{
  gutter.scrollTop=input.scrollTop
  highlight.scrollTop=input.scrollTop
  highlight.scrollLeft=input.scrollLeft
 }
 input.onscroll=syncScroll
 const wrap=$('sqlWrap')
 function wrapEditor(enable){
  wrap.setAttribute('aria-pressed',String(enable))
  input.wrap=enable?'soft':'off'
  input.closest('.sql-editor').classList.toggle('wrapped',enable)
  syncScroll()
 }
 wrapEditor(window.innerWidth<725)
 wrap.onclick=()=>{wrapEditor(input.wrap==='off');input.focus()}
 function error(message,e){
  result=null;submit.disabled=true
  status.textContent='Cần kiểm tra'
  status.className='sql-invalid'
  output.innerHTML=`<div class="sql-error"><strong>${e?.line?'Dòng '+fmt(e.line):'Chưa thể nhập SQL'}</strong><div>${esc(message)}</div>${e?.line&&!detachedSQL?'<button id="sqlGo">Tới vị trí lỗi</button>':''}</div><p>Chưa thay đổi sơ đồ.</p>`
  if(e?.line&&$('sqlGo'))$('sqlGo').onclick=()=>{
   const lineStart=input.value.lastIndexOf('\n',e.position-1)+1
   const end=input.value.indexOf('\n',e.position)
   input.focus();input.setSelectionRange(lineStart,end===-1?input.value.length:end)
   if(input.wrap==='off')input.scrollTop=Math.max(0,(e.line-3)*parseFloat(getComputedStyle(input).lineHeight))
   input.scrollLeft=0;syncScroll()
  }
 }
 async function analyze(){
  clearTimeout(pendingTimer)
  planAbort?.abort()
  if(!active()||loading)return
  submit.disabled=true;result=null
  status.className=''
  const rawSQL=detachedSQL??input.value
  if(!rawSQL.trim()){
   status.textContent=''
   output.innerHTML=`<div class="sql-empty"><span>${icon('sql',27)}</span><strong>Bảng và liên kết sẽ hiện ở đây</strong><p>Chèn mẫu để thử hoặc mở tệp SQL (hỗ trợ cả tệp dump lớn qua Web Worker).</p></div>
   <div class="sql-guide"><code>CREATE TABLE</code><span>Tạo bảng và khóa</span><code>CREATE INDEX</code><span>Lập chỉ mục đơn hoặc ghép</span><code>ALTER TABLE</code><span>Thêm, sửa, xóa, đổi tên cột</span><code>INSERT / UPDATE / DELETE</code><span>Thêm, sửa hoặc xóa dòng</span><code>SELECT</code><span>JOIN, GROUP BY, HAVING, UNION</span></div>
   <p class="sql-local">Xử lý cục bộ trên trình duyệt. Không kết nối cơ sở dữ liệu bên ngoài.</p>`
   return
  }
  const controller=new AbortController()
  planAbort=controller
  try{
   if(rawSQL.length>=120000)status.textContent='Đang phân tích trong Worker…'
   const snapTables=tables.map(t=>[t,t.cols,t.rows])
   const proposed=await DataLoader.planSQL(rawSQL,tables,seq,{structureOnly:structure.checked,skipUnsupported:skipBox.checked},controller.signal)
   if(controller.signal.aborted||!active())return
   const {changes,warnings}=proposed
   const all=new Map(tables.map(t=>[t.id,t]))
   let rows=0,linksCount=0,indexes=0,deferredLargeCheck=false
   const byTable=[],properties=new Map()
   for(const change of changes){
    all.set(change.table.id,change.table)
    rows+=change.added
    linksCount+=change.table.cols.filter(c=>c.ref).length
   }
   const full=[...all.values()]
   for(const {table} of changes){
    const items=DataIndexes.schema(table,id=>all.get(id))
    properties.set(table.id,items)
    const declared=items.filter(k=>k.isIndex)
    if(declared.length)byTable.push({name:table.name,declared})
    indexes+=declared.length
    if(table.rows.length>25000)deferredLargeCheck=true
    else for(const reason of checkKeys(table,full))warnings.push(table.name+' · '+reason)
   }
   if(deferredLargeCheck)warnings.push('Bảng lớn (> 25.000 dòng): kiểm tra trùng/lệch khóa sẽ tự động chạy nền sau khi thêm vào sơ đồ.')
   const notices=warnings.length?`<div class="sql-notes"><b>Lưu ý</b><ul>${warnings.slice(0,10).map(w=>'<li>'+esc(w)+'</li>').join('')}</ul>${warnings.length>10?'Và '+fmt(warnings.length-10)+' lưu ý khác.':''}</div>`:''
   const visible=changes.slice(0,30)
   const renderTable=change=>sqlPreview(change,all,properties.get(change.table.id))
   output.innerHTML=notices+sqlAccess(proposed.accesses)+(changes.length?visible.map(renderTable).join('')+(changes.length>30?'<button data-more-tables>Hiện thêm '+fmt(changes.length-30)+' bảng</button>':''):'<p>Chưa có thay đổi nào để thêm vào sơ đồ.</p>')
   output.onclick=e=>{
    const b=e.target.closest('[data-more-fields],[data-more-tables]')
    if(!b)return
    if(b.hasAttribute('data-more-tables')){
     b.outerHTML=changes.slice(30).map(renderTable).join('')
    }else{
     const change=changes.find(c=>c.table.id===+b.dataset.moreFields)
     b.closest('.sql-table').outerHTML=sqlPreview(change,all,properties.get(change.table.id),true)
    }
   }
   output.querySelectorAll('[data-plan-index]').forEach(button=>button.onclick=()=>{
    if(detachedSQL)return toast('Hãy thêm bảng vào sơ đồ rồi tạo chỉ mục trong phần Quản lý chỉ mục.')
    const {table,columns}=proposed.accesses[+button.dataset.planIndex]
    const quote=value=>'"'+value.replaceAll('"','""')+'"'
    const base='idx_'+[table,...columns].join('_').replace(/\s+/g,'_')
    const used=DataIndexes.schema(tables.find(t=>t.name===table),get).map(d=>d.name.toLowerCase())
    let name=base,n=1
    while(used.includes(name.toLowerCase()))name=base+'_'+(++n)
    input.value='CREATE INDEX '+quote(name)+' ON '+quote(table)+' ('+columns.map(quote).join(', ')+');\n\n'+input.value
    input.scrollTop=0
    changed(true)
   })
   status.textContent=changes.length?fmt(changes.length)+' bảng · '+fmt(rows)+' dòng mới · '+fmt(linksCount)+' FK':''
   if(indexes){
    status.insertAdjacentHTML('beforeend',` <button type="button" id="sqlOnlyIndexes" aria-pressed="false" title="Xem tất cả chỉ mục của các bảng trong lần nhập này">${icon('index',14)} ${fmt(indexes)} IDX</button>`)
    const button=$('sqlOnlyIndexes')
    let fullView,top=0
    button.onclick=()=>{
     const filter=button.getAttribute('aria-pressed')!=='true'
     button.setAttribute('aria-pressed',String(filter))
     button.innerHTML=filter?icon('left',14)+' Tất cả':icon('index',14)+' '+fmt(indexes)+' IDX'
     button.title=filter?'Xem lại tất cả thuộc tính':'Chỉ xem chỉ mục'
     if(filter){
      top=output.scrollTop
      fullView=document.createDocumentFragment()
      fullView.append(...output.childNodes)
      previewIndexes(output,byTable)
     }else{
      output.replaceChildren(fullView)
      output.scrollTop=top
     }
    }
   }
   show.checked=!structure.checked&&(manual??(preview||(rows>0&&rows<=5000)))
   if(!changes.length)return
   result=proposed
   sourceState=snapTables
   submit.disabled=false
  }catch(e){
   if(e.name==='AbortError')return
   error(e.message,e)
  }
 }
 function changed(now=false){
  clearTimeout(pendingTimer)
  planAbort?.abort()
  if(!detachedSQL)sqlDraft=input.value
  sqlStructureOnly=structure.checked;result=null;submit.disabled=true
  show.disabled=structure.checked
  show.checked=!structure.checked&&(manual??preview)
  if($('sqlSelect'))$('sqlSelect').disabled=structure.checked||!!detachedSQL
  const lines=1+(input.value.match(/\n/g)?.length||0)
  $('sqlLength').textContent=detachedSQL?('Tệp lớn ('+fmtBytes(detachedSQL.length)+')'):(fmt(lines)+' dòng')
  gutter.textContent=lines<=20000?Array.from({length:lines},(_,n)=>n+1).join('\n'):''
  gutter.hidden=lines>20000
  const useHL=input.value.length<=80000
  highlight.hidden=!useHL
  input.classList.toggle('plain-code',!useHL)
  if(useHL)highlight.innerHTML=highlightSQL(input.value)
  syncScroll()
  status.textContent='Đang đọc…'
  if(now)analyze()
  else pendingTimer=setTimeout(analyze,input.value.length>100000?450:220)
 }
 input.oninput=()=>changed()
 function append(sql){
  clearDetachedSQL()
  const before=input.value.trimEnd()
  input.value=before?before+(before.endsWith(';')?'\n\n':'\n;\n\n')+sql:sql
  input.focus()
  input.setSelectionRange(input.value.length,input.value.length)
  changed(true)
  input.scrollTop=before?input.scrollHeight:0;syncScroll()
 }
 $('sqlSample').onclick=()=>append(sqlExample())
 if($('sqlSelect'))$('sqlSelect').onclick=()=>{
  const t=get($('sqlSource').value)
  append('SELECT * FROM "'+t.name.replaceAll('"','""')+'"\nLIMIT 100;')
 }
 async function loadFiles(chosen){
  if(!chosen.length||loading)return
  clearTimeout(pendingTimer)
  planAbort?.abort()
  result=null;loading=true;submit.disabled=true
  status.textContent='Đang mở tệp…'
  try{
   if(chosen.some(file=>!file.name.toLowerCase().endsWith('.sql')))throw Error('Chọn riêng các tệp .sql. Bạn có thể thêm CSV, Excel hoặc JSON bằng nút Nhập tệp.')
   const texts=await Promise.all(chosen.map(readTextFile))
   if(!active())return
   loading=false
   const combined=texts.join('\n;\n')
   if(combined.length>=LARGE_SQL_CHARS){
    detachedSQL=combined
    sqlDraft=''
    const previewHead=combined.slice(0,24000).split('\n').slice(0,220).join('\n')+'\n\n-- ... (Đã ẩn phần còn lại của tệp lớn để tránh đơ khung soạn thảo) ...'
    input.value=previewHead
    input.readOnly=true
    largeBanner.hidden=false
    largeBanner.innerHTML=`<span><b>Chế độ tệp SQL lớn:</b> ${esc(chosen.map(f=>f.name).join(', '))} (${fmtBytes(combined.length)}) · Phân tích chạy nền trong Web Worker.</span><button type="button" id="detachLargeSQL" class="outline">Gỡ tệp lớn</button>`
    $('detachLargeSQL').onclick=()=>{clearDetachedSQL();input.value='';changed(true)}
    changed(true)
   }else{
    append(combined)
   }
  }catch(e){if(active())error(e.message,e)}
  finally{loading=false}
 }
 $('sqlOpen').onclick=()=>fileInput.click()
 fileInput.onchange=()=>{loadFiles([...fileInput.files]);fileInput.value=''}
 layout.ondragover=e=>e.preventDefault()
 layout.ondrop=e=>{
  if(e.dataTransfer.files.length){
   e.preventDefault();e.stopPropagation()
   loadFiles([...e.dataTransfer.files])
  }
 }
 function apply(){
  if(!result||submit.disabled)return
  if(sourceState.length!==tables.length||sourceState.some(([t,cols,rows],i)=>tables[i]!==t||t.cols!==cols||t.rows!==rows)){
   analyze();toast('Bảng nguồn đã thay đổi. Hãy kiểm tra lại bản xem trước.');return
  }
  pushHistory()
  if(!detachedSQL)saveSQLHistory(input.value)
  const {changes,nextId}=result
  let added=0
  for(const {table,isNew,added:count} of changes){
   if(isNew){table.color=tables.length%palette.length;tables.push(table)}
   else tables[tables.findIndex(t=>t.id===table.id)]=table
   if(count)records.set(table.id,Math.max(0,table.rows.length-count))
   added+=count
  }
  seq=nextId;sqlDraft='';sqlStructureOnly=false;detachedSQL=null
  dialog.close();aside.classList.remove('open')
  $('find').value=''
  setPreview(show.checked)
  const first=changes[0].table
  selected=first.id;selectedIds.clear();selectedIds.add(first.id)
  if(preview&&added){
   links=syncKeyLinks(tables,links)
   const withAdded=changes.find(change=>change.added)
   if(withAdded)followRecord(withAdded.table)
  }
  render(true,false,changes.filter(c=>c.isNew).length>1)
  if(changes.length===1||board.clientWidth<620)focusTable(first)
  else{focusGroup(changes.map(c=>c.table));select(first)}
  toast('Đã cập nhật '+fmt(changes.length)+' bảng'+(added?' · '+fmt(added)+' dòng mới':'')+'.')
 }
 submit.onclick=apply
 input.onkeydown=e=>{
  if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();if(!result)analyze();else apply()}
 }
 changed(true)
 input.focus()
 if(files.length)loadFiles(files)
}
