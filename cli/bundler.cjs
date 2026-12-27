'use strict'

const fs = require('node:fs')
const path = require('node:path')
const Data = require('../data.js')
const { layoutTables, renderSVG, escXML } = require('./layout.cjs')

const ROOT_DIR = path.resolve(__dirname, '..')
const DEFAULT_MAX_EMBED_ROWS = 25000

function safeJSONForScript(value) {
 return JSON.stringify(value)
  .replace(/</g, '\\u003c')
  .replace(/>/g, '\\u003e')
  .replace(/&/g, '\\u0026')
  .replace(/\u2028/g, '\\u2028')
  .replace(/\u2029/g, '\\u2029')
}

function safeInlineJS(source) {
 return String(source).replace(/<\/script/gi, '<\\/script')
}

function safeInlineCSS(source) {
 return String(source).replace(/<\/style/gi, '<\\/style')
}

function prepareTablesForEmbed(tables, opts = {}) {
 const noRows = !!opts.noRows
 const rawLimit = opts.maxEmbedRows
 const maxRows = noRows
  ? 0
  : rawLimit === 'all' || rawLimit === Infinity
   ? Infinity
   : Number.isFinite(rawLimit) && rawLimit >= 0
    ? rawLimit
    : DEFAULT_MAX_EMBED_ROWS

 const truncatedTables = []
 const cloned = tables.map(t => {
  const originalRows = t.rows.length
  const rows = maxRows === Infinity ? t.rows : t.rows.slice(0, maxRows)
  if (rows.length < originalRows) {
   truncatedTables.push({ name: t.name, originalRows, embeddedRows: rows.length })
  }
  return { ...t, rows }
 })
 return { tables: cloned, truncatedTables }
}

function buildAppHTML(state, opts = {}) {
 const tables = state.tables || []
 const links = state.links || []
 const notes = state.notes || []

 layoutTables(tables, links, {
  compact: !!opts.compact,
  repack: !!opts.repack,
  layout: opts.layout || 'layered',
  spacing: opts.spacing || 'normal',
  notes
 })

 const { tables: embeddedTables, truncatedTables } = prepareTablesForEmbed(tables, opts)
 const title = opts.title || 'DataMap'
 const preload = {
  title,
  theme: opts.theme === 'dark' ? 'dark' : opts.theme === 'light' ? 'light' : null,
  preview: !!opts.preview,
  compact: !!opts.compact,
  layout: opts.layout || 'layered',
  spacing: opts.spacing || 'normal',
  autoLayout: (opts.layout || 'layered') !== 'grid',
  readonlyStorage: true,
  truncatedTables,
  generatedAt: new Date().toISOString(),
  data: {
   format: 'DataMap/1',
   tables: embeddedTables,
   links,
   notes,
   seq: state.seq || (Math.max(0, ...tables.map(t => t.id), ...notes.map(n => n.id)) + 1)
  }
 }

 let html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8')
 const css = fs.readFileSync(path.join(ROOT_DIR, 'style.css'), 'utf8')
 const scripts = ['indexes.js', 'data.js', 'sql.js', 'storage.js', 'panels.js', 'app.js']

 if (opts.title) {
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escXML(title)} • DataMap</title>`)
 }

 html = html.replace(
  /<link\s+rel="stylesheet"\s+href="style\.css"\s*\/?>/i,
  () => `<style>\n${safeInlineCSS(css)}\n</style>`
 )

 const preloadBlock = `<script>window.__DATAMAP_PRELOAD__=${safeJSONForScript(preload)};</script>`
 const inlineScripts = scripts
  .map(name => {
   const code = fs.readFileSync(path.join(ROOT_DIR, name), 'utf8')
   return `<script data-bundle="${name}">\n${safeInlineJS(code)}\n</script>`
  })
  .join('\n')

 const scriptTagsRe = /<script\s+src="indexes\.js"><\/script>\s*<script\s+src="data\.js"><\/script>\s*<script\s+src="sql\.js"><\/script>\s*<script\s+src="storage\.js"><\/script>\s*<script\s+src="panels\.js"><\/script>\s*<script\s+src="app\.js"><\/script>/i
 if (!scriptTagsRe.test(html)) {
  throw new Error('Không tìm thấy khối <script> chuẩn trong index.html để đóng gói.')
 }
 html = html.replace(scriptTagsRe, () => `${preloadBlock}\n${inlineScripts}`)

 return {
  html,
  meta: {
   mode: 'app',
   title,
   tables: tables.length,
   links: links.length,
   notes: notes.length,
   truncatedTables,
   bytes: Buffer.byteLength(html, 'utf8')
  }
 }
}

function buildReportHTML(state, opts = {}) {
 const tables = state.tables || []
 const links = state.links || []
 const notes = state.notes || []
 const dark = opts.theme === 'dark'
 const title = opts.title || 'Báo cáo DataMap'
 const sampleLimit = opts.noRows ? 0 : (Number.isFinite(opts.sampleRows) ? opts.sampleRows : 100)

 const svg = renderSVG(tables, links, notes, {
  dark,
  compact: !!opts.compact,
  repack: !!opts.repack,
  layout: opts.layout || 'layered',
  spacing: opts.spacing || 'normal'
 })
 const byId = new Map(tables.map(t => [t.id, t]))

 let issuesTotal = 0
 const snapshotTables = tables.filter(t => !t.hidden).map(t => {
  const issues = Data.checkKeys(t, tables)
  issuesTotal += issues.length
  const profile = Data.profileTable(t)
  return {
   id: t.id,
   name: t.name,
   rowCount: t.rows.length,
   comment: t.sqlComment || '',
   issues,
   cols: t.cols.map((c, i) => {
    const refTable = c.ref ? byId.get(c.ref[0]) : null
    const refCol = refTable?.cols[c.ref[1]]
    const p = profile[i] || {}
    return {
     name: c.name,
     type: c.sqlType || c.type,
     notNull: !!c.notNull,
     keys: [
      c.pk ? 'PK' : '',
      c.fk ? 'FK' : '',
      c.unique ? 'UQ' : '',
      c.idx ? 'IDX' : '',
      c.ak ? 'AK' : '',
      c.fed ? 'FED' : ''
     ].filter(Boolean),
     ref: refTable && refCol ? `${refTable.name}.${refCol.name}` : '',
     note: [c.defaultValue != null ? `DEFAULT ${c.defaultValue}` : '', c.sqlComment || ''].filter(Boolean).join(' · '),
     profile: {
      nonEmpty: p.nonEmpty ?? 0,
      empty: p.empty ?? 0,
      emptyPct: p.emptyPct ?? 0,
      distinct: p.distinct ?? 0,
      min: p.min ?? null,
      max: p.max ?? null,
      top: (p.top || []).slice(0, 3)
     }
    }
   }),
   sample: sampleLimit > 0 ? t.rows.slice(0, sampleLimit) : []
  }
 })

 const reportPayload = {
  title,
  dark,
  generatedAt: new Date().toISOString(),
  totalRows: tables.reduce((s, t) => s + t.rows.length, 0),
  linkCount: links.length,
  issuesTotal,
  notes: notes.map(n => n.text),
  tables: snapshotTables
 }

 const html = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escXML(title)} • Báo cáo DataMap</title>
<style>
*{box-sizing:border-box}
body{margin:0;font:14px/1.45 "Segoe UI",system-ui,-apple-system,sans-serif;background:#f5f7fc;color:#1c2136;display:flex;flex-direction:column;height:100dvh;overflow:hidden}
body.dark{background:#0e111c;color:#e8edf9}
header{min-height:54px;padding:8px 18px;display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:#fff;border-bottom:1px solid #d9dde9}
body.dark header{background:#171b2b;border-color:#303854}
.badge{padding:3px 9px;border-radius:999px;font:600 12px inherit;background:#eeebff;color:#583fd6}
body.dark .badge{background:#29234f;color:#cec3ff}
.badge.warn{background:#fee2e2;color:#b91c1c}
body.dark .badge.warn{background:#451a1a;color:#fca5a5}
main{flex:1;display:grid;grid-template-columns:280px 1fr;min-height:0}
@media (max-width:820px){main{grid-template-columns:1fr}}
aside{background:#fff;border-right:1px solid #d9dde9;display:flex;flex-direction:column;overflow:auto;padding:12px;gap:6px}
body.dark aside{background:#171b2b;border-color:#303854}
input.q{width:100%;padding:8px 10px;border:1px solid #d9dde9;border-radius:8px;background:inherit;color:inherit;margin-bottom:4px}
body.dark input.q{border-color:#303854}
.tbtn{display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%;padding:8px 10px;border:0;border-radius:8px;background:transparent;color:inherit;cursor:pointer;text-align:left;font:600 13.5px inherit}
.tbtn:hover,.tbtn.active{background:#eeebff;color:#583fd6}
body.dark .tbtn:hover,body.dark .tbtn.active{background:#29234f;color:#cec3ff}
.tbtn small{opacity:.72;font-weight:500}
.tbtn .err-dot{color:#dc2626;font-weight:700;margin-left:4px}
#stage{display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden}
#svgBar{display:flex;align-items:center;gap:8px;padding:6px 14px;border-bottom:1px solid #e2e5f0;background:#fafbfe}
body.dark #svgBar{background:#131726;border-color:#262d47}
#canvasWrap{flex:1;overflow:hidden;position:relative;cursor:grab;user-select:none}
#canvasWrap.grab{cursor:grabbing}
#svgInner{transform-origin:0 0;display:inline-block}
#detail{height:44%;border-top:1px solid #d9dde9;background:#fff;overflow:auto;padding:14px 18px}
body.dark #detail{background:#171b2b;border-color:#303854}
.tabs{display:flex;gap:6px;margin:10px 0}
.tab{padding:6px 12px;border-radius:8px;border:1px solid #d9dde9;background:transparent;color:inherit;cursor:pointer;font-weight:600;font-size:13px}
body.dark .tab{border-color:#303854}
.tab.active{background:#583fd6;border-color:#583fd6;color:#fff}
.issues{margin:8px 0 12px;padding:10px 12px;border-radius:8px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;font-size:13px}
body.dark .issues{background:#3b161b;border-color:#7f1d1d;color:#fecaca}
.issues ul{margin:6px 0 0;padding-left:18px}
table{border-collapse:collapse;width:100%;font-size:13px;margin-top:6px}
th,td{border:1px solid #e2e5f0;padding:7px 10px;text-align:left;vertical-align:top;max-width:340px;overflow-wrap:anywhere}
body.dark th,body.dark td{border-color:#2d3450}
th{background:#f0f2f9;position:sticky;top:0}
body.dark th{background:#222840}
.pill{display:inline-block;padding:1px 6px;border-radius:4px;font:700 10.5px sans-serif;background:#eeebff;color:#583fd6;margin-right:4px}
body.dark .pill{background:#2d265a;color:#cec3ff}
.btn{padding:6px 11px;border-radius:7px;border:1px solid #d9dde9;background:transparent;color:inherit;cursor:pointer;font-weight:600;font-size:12.5px}
body.dark .btn{border-color:#303854}
.null{opacity:.5;font-style:italic}
.notes-bar{display:flex;gap:8px;flex-wrap:wrap;padding:6px 14px;background:#fffbe6;border-bottom:1px solid #f0e3a0;font-size:12.5px}
body.dark .notes-bar{background:#2e2812;border-color:#52461d}
#svgInner svg .card,#svgInner svg .wire{cursor:pointer;transition:opacity .16s}
#svgInner svg.focus-mode .card:not(.lit),#svgInner svg.focus-mode .wire:not(.lit){opacity:.14}
#svgInner svg .wire.lit .wire-stroke{stroke-width:3.2;opacity:1}
</style>
</head>
<body class="${dark ? 'dark' : ''}">
<header>
 <strong>${escXML(title)}</strong>
 <span class="badge">${snapshotTables.length} bảng</span>
 <span class="badge">${reportPayload.totalRows.toLocaleString('vi-VN')} dòng</span>
 <span class="badge">${links.length} liên kết</span>
 ${issuesTotal ? `<span class="badge warn">⚠ ${issuesTotal} cảnh báo khóa</span>` : ''}
 <div style="flex:1"></div>
 <button class="btn" id="toggleDetail">Ẩn/Hiện chi tiết</button>
 <button class="btn" id="toggleTheme">Sáng / Tối</button>
</header>
${notes.length ? `<div class="notes-bar">${notes.map(n => `<span>📝 ${escXML(n.text)}</span>`).join('')}</div>` : ''}
<main>
 <aside>
  <input class="q" id="q" placeholder="Tìm bảng hoặc cột…">
  <div id="list"></div>
 </aside>
 <div id="stage">
  <div id="svgBar">
   <button class="btn" id="zoomOut">−</button>
   <button class="btn" id="zoomFit">Vừa khung</button>
   <button class="btn" id="zoomIn">+</button>
   <small id="zoomPct" style="opacity:.7">100%</small>
  </div>
  <div id="canvasWrap"><div id="svgInner">${svg}</div></div>
  <div id="detail"></div>
 </div>
</main>
<script>
const REPORT=${safeJSONForScript(reportPayload)};
let cur=REPORT.tables[0]?.id??null;
let activeTab='schema';
const esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const listEl=document.getElementById('list');
const detailEl=document.getElementById('detail');
const qEl=document.getElementById('q');

function renderList(){
 const q=qEl.value.trim().toLowerCase();
 listEl.innerHTML=REPORT.tables.filter(t=>!q||t.name.toLowerCase().includes(q)||t.cols.some(c=>c.name.toLowerCase().includes(q))).map(t=>
  '<button class="tbtn'+(t.id===cur?' active':'')+'" data-tid="'+t.id+'"><span>'+esc(t.name)+(t.issues.length?'<span class="err-dot">⚠</span>':'')+'</span><small>'+t.rowCount.toLocaleString('vi-VN')+'</small></button>'
 ).join('');
}

function renderDetail(){
 const t=REPORT.tables.find(x=>x.id===cur);
 if(!t){detailEl.innerHTML='<p>Không có bảng dữ liệu.</p>';return;}
 const issuesHtml=t.issues.length?'<div class="issues"><b>Phát hiện '+t.issues.length+' cảnh báo khóa:</b><ul>'+t.issues.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></div>':'';
 let body='';
 if(activeTab==='schema'){
  body='<table><thead><tr><th>Cột</th><th>Kiểu</th><th>Khóa</th><th>Tham chiếu</th><th>Ghi chú</th></tr></thead><tbody>'+
   t.cols.map(c=>'<tr><td><b>'+esc(c.name)+'</b>'+(c.notNull?' <span style="color:#dc2626">*</span>':'')+'</td><td><code>'+esc(c.type)+'</code></td><td>'+c.keys.map(k=>'<span class="pill">'+k+'</span>').join('')+'</td><td>'+esc(c.ref)+'</td><td>'+esc(c.note)+'</td></tr>').join('')+
   '</tbody></table>';
 }else if(activeTab==='profile'){
  body='<table><thead><tr><th>Cột</th><th>Hợp lệ</th><th>Trống (%)</th><th>Duy nhất</th><th>Min / Max</th><th>Phổ biến nhất</th></tr></thead><tbody>'+
   t.cols.map(c=>'<tr><td><b>'+esc(c.name)+'</b></td><td>'+c.profile.nonEmpty.toLocaleString('vi-VN')+'</td><td>'+c.profile.empty.toLocaleString('vi-VN')+' ('+c.profile.emptyPct+'%)</td><td>'+c.profile.distinct.toLocaleString('vi-VN')+'</td><td>'+esc([c.profile.min,c.profile.max].filter(v=>v!=null).join(' → '))+'</td><td>'+esc(c.profile.top.map(x=>x[0]+' ('+x[1]+')').join(', '))+'</td></tr>').join('')+
   '</tbody></table>';
 }else{
  body=t.sample.length
   ?'<table><thead><tr><th>#</th>'+t.cols.map(c=>'<th>'+esc(c.name)+'</th>').join('')+'</tr></thead><tbody>'+
    t.sample.map((r,idx)=>'<tr><td>'+(idx+1)+'</td>'+t.cols.map((_,i)=>'<td>'+(r[i]?esc(r[i]):'<span class="null">NULL</span>')+'</td>').join('')+'</tr>').join('')+
    '</tbody></table>'
   :'<p style="opacity:.7">Không có dòng dữ liệu mẫu được nhúng.</p>';
 }
 detailEl.innerHTML='<div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap"><h3 style="margin:0">'+esc(t.name)+'</h3><small style="opacity:.72">'+t.cols.length+' cột · '+t.rowCount.toLocaleString('vi-VN')+' dòng'+(t.rowCount>t.sample.length&&t.sample.length?' (nhúng '+t.sample.length+' dòng mẫu)':'')+'</small></div>'+
  (t.comment?'<p style="margin:4px 0 8px;opacity:.8">'+esc(t.comment)+'</p>':'')+
  issuesHtml+
  '<div class="tabs"><button class="tab'+(activeTab==='schema'?' active':'')+'" data-tab="schema">Cấu trúc &amp; Khóa</button><button class="tab'+(activeTab==='profile'?' active':'')+'" data-tab="profile">Thống kê cột</button><button class="tab'+(activeTab==='sample'?' active':'')+'" data-tab="sample">Dữ liệu mẫu ('+t.sample.length+')</button></div>'+
  body;
}

listEl.onclick=e=>{
 const btn=e.target.closest('[data-tid]');if(!btn)return;
 cur=+btn.dataset.tid;renderList();renderDetail();
};
detailEl.onclick=e=>{
 const tab=e.target.closest('[data-tab]');if(!tab)return;
 activeTab=tab.dataset.tab;renderDetail();
};
qEl.oninput=renderList;
document.getElementById('toggleDetail').onclick=()=>{detailEl.hidden=!detailEl.hidden;};
document.getElementById('toggleTheme').onclick=()=>{document.body.classList.toggle('dark');};

// Simple Pan & Zoom for SVG stage
const wrap=document.getElementById('canvasWrap');
const inner=document.getElementById('svgInner');
const svgEl=inner.querySelector('svg');
let sc=1,tx=16,ty=16,drag=null;
function applyTx(){
 inner.style.transform='translate('+tx+'px,'+ty+'px) scale('+sc+')';
 document.getElementById('zoomPct').textContent=Math.round(sc*100)+'%';
}
function fitSVG(){
 const w=svgEl.viewBox.baseVal.width||svgEl.clientWidth||800;
 const h=svgEl.viewBox.baseVal.height||svgEl.clientHeight||500;
 const bw=Math.max(200,wrap.clientWidth-32),bh=Math.max(140,wrap.clientHeight-32);
 sc=Math.max(0.15,Math.min(1.1,bw/w,bh/h));
 tx=Math.round((wrap.clientWidth-w*sc)/2);
 ty=Math.round((wrap.clientHeight-h*sc)/2);
 applyTx();
}
wrap.onwheel=e=>{
 e.preventDefault();
 const rect=wrap.getBoundingClientRect();
 const mx=e.clientX-rect.left,my=e.clientY-rect.top;
 const next=Math.max(0.1,Math.min(3,sc*Math.exp(-Math.sign(e.deltaY)*0.12)));
 tx=mx-(mx-tx)*(next/sc);ty=my-(my-ty)*(next/sc);sc=next;applyTx();
};
wrap.onpointerdown=e=>{
 const cardEl=e.target.closest('[data-table-id]');
 if(cardEl){cur=+cardEl.dataset.tableId;renderList();renderDetail();highlightTable(cur);}
 drag={x:e.clientX,y:e.clientY,tx,ty,id:e.pointerId};
 wrap.setPointerCapture(e.pointerId);wrap.classList.add('grab');
};
function clearHighlight(){
 svgEl.classList.remove('focus-mode');
 svgEl.querySelectorAll('.lit').forEach(el=>el.classList.remove('lit'));
}
function highlightTable(tid){
 clearHighlight();
 if(tid==null)return;
 const related=new Set([String(tid)]);
 svgEl.querySelectorAll('.wire').forEach(w=>{
  const a=w.dataset.fromId,b=w.dataset.toId;
  if(a===String(tid)||b===String(tid)){w.classList.add('lit');related.add(a);related.add(b);}
 });
 svgEl.querySelectorAll('.card').forEach(c=>{
  if(related.has(c.dataset.tableId))c.classList.add('lit');
 });
 svgEl.classList.add('focus-mode');
}
svgEl.addEventListener('pointerover',e=>{
 const c=e.target.closest('.card');
 if(c){highlightTable(c.dataset.tableId);return;}
 const w=e.target.closest('.wire');
 if(w){
  clearHighlight();
  w.classList.add('lit');
  svgEl.querySelectorAll('.card').forEach(card=>{
   if(card.dataset.tableId===w.dataset.fromId||card.dataset.tableId===w.dataset.toId)card.classList.add('lit');
  });
  svgEl.classList.add('focus-mode');
 }
});
svgEl.addEventListener('pointerleave',clearHighlight);
wrap.onpointermove=e=>{
 if(!drag||drag.id!==e.pointerId)return;
 tx=drag.tx+(e.clientX-drag.x);ty=drag.ty+(e.clientY-drag.y);applyTx();
};
wrap.onpointerup=wrap.onpointercancel=()=>{drag=null;wrap.classList.remove('grab');};
document.getElementById('zoomIn').onclick=()=>{sc=Math.min(3,sc*1.2);applyTx();};
document.getElementById('zoomOut').onclick=()=>{sc=Math.max(0.1,sc/1.2);applyTx();};
document.getElementById('zoomFit').onclick=fitSVG;
window.addEventListener('resize',fitSVG);
renderList();renderDetail();fitSVG();
<\/script>
</body>
</html>`

 return {
  html,
  meta: {
   mode: 'report',
   title,
   tables: snapshotTables.length,
   links: links.length,
   notes: notes.length,
   issuesTotal,
   bytes: Buffer.byteLength(html, 'utf8')
  }
 }
}

module.exports = {
 DEFAULT_MAX_EMBED_ROWS,
 safeJSONForScript,
 safeInlineJS,
 buildAppHTML,
 buildReportHTML
}
