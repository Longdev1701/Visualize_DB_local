'use strict'

const Data = require('../data.js')
const DataIndexes = require('../indexes.js')

const LIGHT_PALETTE = [
 ['#eeebff', '#583fd6', '#7d65ef'],
 ['#def6f1', '#08776e', '#1da899'],
 ['#ffeedf', '#b45914', '#eb9144'],
 ['#e2efff', '#285ec2', '#5891ef'],
 ['#fce7f1', '#b33a75', '#e66c9f']
]

const DARK_PALETTE = [
 ['#29234f', '#cec3ff', '#9e8aff'],
 ['#143736', '#7eeadd', '#38ccb8'],
 ['#3d2817', '#ffc692', '#f29e50'],
 ['#182f52', '#9dc5ff', '#6ea6ff'],
 ['#401f33', '#ffb3d7', '#f07ab2']
]

const NOTE_LIGHT = ['#fff8cc', '#e8f8f3', '#eef0ff', '#ffeede', '#fde8f2']
const NOTE_DARK = ['#3a3314', '#14362f', '#24234a', '#3c2717', '#3d1e30']

function escXML(s) {
 return String(s ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&apos;')
}

function columnKeyTags(table, i) {
 const c = table.cols[i]
 const tags = []
 if (c.pk) tags.push('PK')
 if (c.fk) tags.push('FK')
 if (c.unique) tags.push('UQ')
 if (c.ak) tags.push('AK')
 if (c.fed) tags.push('FED')
 if (c.ck) tags.push('CK')
 if (c.nk) tags.push('NK')
 if (c.sk) tags.push('SK')
 if (c.idx) tags.push('IDX')
 return tags
}

function connectedOrder(list, links) {
 if (list.length <= 2) return list.slice()
 const adj = new Map(list.map(t => [t.id, new Set()]))
 for (const [a, , b] of links) {
  if (a === b || !adj.has(a) || !adj.has(b)) continue
  adj.get(a).add(b)
  adj.get(b).add(a)
 }
 const byDegree = (a, b) => adj.get(b.id).size - adj.get(a.id).size || a.id - b.id
 const pool = new Map([...list].sort(byDegree).map(t => [t.id, t]))
 const order = []
 while (pool.size) {
  const hub = pool.values().next().value
  const cluster = [hub]
  const queue = [hub]
  pool.delete(hub.id)
  for (const t of queue) {
   const adjacent = [...adj.get(t.id)]
    .map(id => pool.get(id))
    .filter(Boolean)
    .sort(byDegree)
   for (const next of adjacent) {
    const idx = cluster.indexOf(t)
    cluster.splice(idx + (idx < cluster.length / 2 ? 0 : 1), 0, next)
    pool.delete(next.id)
    queue.push(next)
   }
  }
  order.push(...cluster)
 }
 return order
}

function estimateCardSize(table, opts = {}) {
 const maxVisibleCols = opts.compact ? 12 : 40
 const visibleCols = Math.min(table.cols.length, maxVisibleCols)
 const headerH = 44
 const rowH = 30
 const moreRowH = table.cols.length > maxVisibleCols ? 26 : 0
 const footerH = 30

 let maxRowChars = (table.name || '').length + 10
 for (let i = 0; i < visibleCols; i++) {
  const c = table.cols[i]
  const tagsLen = columnKeyTags(table, i).join(' ').length
  const typeLen = (c.sqlType || c.type || '').length
  const total = (c.name || '').length + typeLen + tagsLen + 8
  if (total > maxRowChars) maxRowChars = total
 }

 const w = Math.max(256, Math.min(410, Math.round(maxRowChars * 7.4 + 44)))
 const h = headerH + visibleCols * rowH + moreRowH + footerH
 const rowYs = []
 for (let i = 0; i < table.cols.length; i++) {
  const clampedIdx = Math.min(i, Math.max(0, visibleCols - 1))
  rowYs.push(headerH + clampedIdx * rowH + rowH / 2)
 }
 return { w, h, headerH, rowH, footerH, visibleCols, rowYs }
}

function intersects(a, b, gap = 0) {
 return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap
}

function layoutTables(tables, links = [], opts = {}) {
 const visible = tables.filter(t => !t.hidden)
 const boxes = new Map()
 const gapX = opts.compact ? 84 : 116
 const gapY = opts.compact ? 64 : 88
 const colsPerRow = Math.max(2, Math.min(4, Math.ceil(Math.sqrt(Math.max(1, visible.length) * 1.45))))

 const sizes = new Map()
 for (const t of visible) sizes.set(t.id, estimateCardSize(t, opts))

 const repack = !!opts.repack
 const occupied = []
 const existing = repack ? [] : visible.filter(t => Number.isFinite(t.x) && Number.isFinite(t.y))
 for (const t of existing.sort((a, b) => a.x - b.x || a.y - b.y)) {
  const sz = sizes.get(t.id)
  const rect = { x: Math.round(t.x), y: Math.round(t.y), ...sz }
  let hit
  while ((hit = occupied.find(o => intersects(rect, o, 48)))) {
   if (Math.abs(rect.x - hit.x) < Math.min(rect.w, hit.w) * 0.5 && rect.y > hit.y) {
    rect.y = hit.y + hit.h + gapY
   } else {
    rect.x = hit.x + hit.w + gapX
   }
  }
  t.x = rect.x
  t.y = rect.y
  occupied.push(rect)
  boxes.set(t.id, rect)
 }

 const incoming = existing.length ? visible.filter(t => !boxes.has(t.id)) : visible
 const ordered = connectedOrder(incoming, links)
 let x = 0
 let y = occupied.length ? Math.max(...occupied.map(b => b.y + b.h)) + gapY : 0
 let col = 0
 let rowMaxH = 0

 for (const t of ordered) {
  const sz = sizes.get(t.id)
  if (col >= colsPerRow) {
   x = 0
   y += rowMaxH + gapY
   col = 0
   rowMaxH = 0
  }
  const rect = { x, y: y + (col % 2 && ordered.length > 2 ? 26 : 0), ...sz }
  while (occupied.some(o => intersects(rect, o, 48))) {
   rect.x += sz.w + gapX
  }
  t.x = rect.x
  t.y = rect.y
  occupied.push(rect)
  boxes.set(t.id, rect)
  x = rect.x + sz.w + gapX
  rowMaxH = Math.max(rowMaxH, sz.h + (col % 2 && ordered.length > 2 ? 26 : 0))
  col++
 }

 const notes = opts.notes || []
 let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
 for (const b of boxes.values()) {
  if (b.x < minX) minX = b.x
  if (b.y < minY) minY = b.y
  if (b.x + b.w > maxX) maxX = b.x + b.w
  if (b.y + b.h > maxY) maxY = b.y + b.h
 }
 for (const n of notes) {
  const nx = Number.isFinite(n.x) ? n.x : 0
  const ny = Number.isFinite(n.y) ? n.y : -120
  if (nx < minX) minX = nx
  if (ny < minY) minY = ny
  if (nx + 230 > maxX) maxX = nx + 230
  if (ny + 110 > maxY) maxY = ny + 110
 }
 if (!Number.isFinite(minX)) {
  minX = 0; minY = 0; maxX = 480; maxY = 260
 }

 return {
  boxes,
  bounds: { x: minX, y: minY, w: Math.max(320, maxX - minX), h: Math.max(200, maxY - minY) }
 }
}

function truncateText(str, maxChars) {
 const s = String(str ?? '')
 return s.length > maxChars ? s.slice(0, Math.max(1, maxChars - 1)) + '…' : s
}

function renderSVG(tables, links = [], notes = [], opts = {}) {
 const dark = opts.theme === 'dark' || !!opts.dark
 const pal = dark ? DARK_PALETTE : LIGHT_PALETTE
 const notePal = dark ? NOTE_DARK : NOTE_LIGHT
 const pad = 44
 const { boxes, bounds } = layoutTables(tables, links, {
  compact: !!opts.compact,
  repack: !!opts.repack,
  notes
 })

 const byId = new Map(tables.map(t => [t.id, t]))
 const vx = Math.floor(bounds.x - pad)
 const vy = Math.floor(bounds.y - pad)
 const vw = Math.ceil(bounds.w + pad * 2)
 const vh = Math.ceil(bounds.h + pad * 2)

 const bg = dark ? '#0e111c' : '#f5f7fc'
 const gridDot = dark ? '#242b42' : '#d5dae8'
 const cardBg = dark ? '#171b2b' : '#ffffff'
 const cardBorder = dark ? '#303854' : '#d9dde9'
 const rowDivider = dark ? '#232940' : '#eef1f8'
 const textMain = dark ? '#edf1fb' : '#1c2136'
 const textMuted = dark ? '#98a3c2' : '#65708f'
 const footBg = dark ? '#131726' : '#f8f9fd'
 const badgeBg = dark ? '#1d2236' : '#ffffff'

 // Group parallel wires between same table pair for clean lane offsets
 const pairCounts = new Map()
 const pairIndex = new Map()
 for (const [a, , b] of links) {
  const k = a < b ? `${a}:${b}` : `${b}:${a}`
  pairCounts.set(k, (pairCounts.get(k) || 0) + 1)
 }

 const wireChunks = []
 for (let idx = 0; idx < links.length; idx++) {
  const [a, i, b, j, kind] = links[idx]
  const ta = byId.get(a), tb = byId.get(b)
  const ba = boxes.get(a), bb = boxes.get(b)
  if (!ta || !tb || !ba || !bb) continue

  const k = a < b ? `${a}:${b}` : `${b}:${a}`
  const totalSame = pairCounts.get(k) || 1
  const posIdx = pairIndex.get(k) || 0
  pairIndex.set(k, posIdx + 1)
  const laneOffset = (posIdx - (totalSame - 1) / 2) * 18

  const color = pal[(ta.color || 0) % pal.length][2]
  const ya = ba.y + (ba.rowYs[i] ?? ba.headerH + 15)
  const yb = bb.y + (bb.rowYs[j] ?? bb.headerH + 15)

  let pathD, mx, my
  if (a === b) {
   const xRight = ba.x + ba.w
   const bulge = 46 + posIdx * 16
   pathD = `M ${xRight} ${ya} C ${xRight + bulge} ${ya} ${xRight + bulge} ${yb} ${xRight} ${yb}`
   mx = xRight + bulge * 0.78
   my = (ya + yb) / 2
  } else {
   const leftFirst = ba.x + ba.w <= bb.x + 12
   const rightFirst = bb.x + bb.w <= ba.x + 12
   let xa, xb, c1x, c2x
   if (leftFirst) {
    xa = ba.x + ba.w; xb = bb.x
    const bend = Math.max(44, Math.abs(xb - xa) * 0.45) + laneOffset
    c1x = xa + bend; c2x = xb - bend
   } else if (rightFirst) {
    xa = ba.x; xb = bb.x + bb.w
    const bend = Math.max(44, Math.abs(xa - xb) * 0.45) + laneOffset
    c1x = xa - bend; c2x = xb + bend
   } else {
    xa = ba.x + ba.w; xb = bb.x + bb.w
    const bulge = Math.max(54, Math.abs(ya - yb) * 0.22) + Math.abs(laneOffset)
    c1x = Math.max(xa, xb) + bulge; c2x = c1x
   }
   pathD = `M ${xa} ${ya} C ${c1x} ${ya} ${c2x} ${yb} ${xb} ${yb}`
   mx = 0.125 * xa + 0.375 * c1x + 0.375 * c2x + 0.125 * xb
   my = 0.125 * ya + 0.375 * ya + 0.375 * yb + 0.125 * yb
  }

  let label = kind === 'FED' ? 'FED' : ''
  if (!label) {
   try {
    const fast = ta.rows.length > 50000 || tb.rows.length > 50000
    const card = Data.linkCardinality(ta, [i], tb, [j], fast)
    label = card?.label || (kind || 'LINK')
   } catch {
    label = kind || 'LINK'
   }
  }
  const dash = kind === 'FED' ? ' stroke-dasharray="6 4"' : ''
  const pillW = Math.max(30, label.length * 7.5 + 14)

  wireChunks.push(
   `<g class="wire" data-rel="${idx}">` +
   `<path d="${pathD}" fill="none" stroke="${color}" stroke-width="2.2"${dash} opacity="0.9"/>` +
   `<circle cx="${a === b ? ba.x + ba.w : (ba.x + ba.w <= bb.x + 12 ? ba.x + ba.w : (bb.x + bb.w <= ba.x + 12 ? ba.x : ba.x + ba.w))}" cy="${ya}" r="3.5" fill="${color}"/>` +
   `<circle cx="${a === b ? ba.x + ba.w : (ba.x + ba.w <= bb.x + 12 ? bb.x : (bb.x + bb.w <= ba.x + 12 ? bb.x + bb.w : bb.x + bb.w))}" cy="${yb}" r="3.5" fill="${color}"/>` +
   `<rect x="${(mx - pillW / 2).toFixed(1)}" y="${(my - 10).toFixed(1)}" width="${pillW.toFixed(1)}" height="20" rx="10" fill="${badgeBg}" stroke="${color}" stroke-width="1.3"/>` +
   `<text x="${mx.toFixed(1)}" y="${(my + 3.8).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${color}">${escXML(label)}</text>` +
   `</g>`
  )
 }

 const noteChunks = []
 for (const n of notes) {
  const nx = Number.isFinite(n.x) ? n.x : 0
  const ny = Number.isFinite(n.y) ? n.y : -120
  const fill = notePal[(n.color || 0) % notePal.length]
  const lines = String(n.text || '').split(/\r?\n/).slice(0, 4)
  noteChunks.push(
   `<g transform="translate(${nx},${ny})">` +
   `<rect width="224" height="${Math.max(72, 34 + lines.length * 17)}" rx="10" fill="${fill}" stroke="${cardBorder}" stroke-width="1.2"/>` +
   `<text x="12" y="21" font-size="11" font-weight="700" fill="${textMuted}">GHI CHÚ</text>` +
   lines.map((ln, idx) => `<text x="12" y="${40 + idx * 17}" font-size="12" fill="${textMain}">${escXML(truncateText(ln, 30))}</text>`).join('') +
   `</g>`
  )
 }

 const cardChunks = []
 for (const t of tables) {
  const b = boxes.get(t.id)
  if (!b) continue
  const [headBg, headInk, tone] = pal[(t.color || 0) % pal.length]
  const issuesCount = Data.checkKeys(t, tables).length
  const schemaItems = DataIndexes.schema(t, id => byId.get(id))
  const idxCount = schemaItems.filter(it => it.isIndex).length

  let rowsSVG = ''
  for (let i = 0; i < b.visibleCols; i++) {
   const c = t.cols[i]
   const ry = b.headerH + i * b.rowH
   const tags = columnKeyTags(t, i)
   const typeStr = truncateText(c.sqlType || c.type, 16)
   const nameMax = Math.max(12, Math.floor((b.w - 115 - tags.length * 28) / 7.2))
   const colLabel = truncateText(c.name, nameMax)

   let badgeX = b.w - 14 - typeStr.length * 6.4 - 10
   let badgesSVG = ''
   for (let bi = tags.length - 1; bi >= 0; bi--) {
    const tag = tags[bi]
    const bw = tag.length * 6.5 + 10
    badgeX -= bw + 4
    const bgTag = tag === 'PK' ? '#fef3c7' : tag === 'FK' ? '#dbeafe' : tag === 'UQ' ? '#e0e7ff' : '#ede9fe'
    const fgTag = tag === 'PK' ? '#92400e' : tag === 'FK' ? '#1d4ed8' : tag === 'UQ' ? '#4338ca' : '#5b21b6'
    badgesSVG += `<rect x="${badgeX.toFixed(1)}" y="${ry + 7}" width="${bw.toFixed(1)}" height="16" rx="4" fill="${bgTag}"/>` +
     `<text x="${(badgeX + bw / 2).toFixed(1)}" y="${ry + 18.5}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${fgTag}">${tag}</text>`
   }

   rowsSVG +=
    (i > 0 ? `<line x1="1" y1="${ry}" x2="${b.w - 1}" y2="${ry}" stroke="${rowDivider}" stroke-width="1"/>` : '') +
    `<text x="14" y="${ry + 19.5}" font-size="12.5" font-weight="${tags.length ? '600' : '400'}" fill="${textMain}">${escXML(colLabel)}${c.notNull ? '<tspan fill="#dc2626">*</tspan>' : ''}</text>` +
    badgesSVG +
    `<text x="${b.w - 12}" y="${ry + 19.5}" text-anchor="end" font-size="11" font-family="ui-monospace,SFMono-Regular,Consolas,monospace" fill="${textMuted}">${escXML(typeStr)}</text>`
  }

  if (t.cols.length > b.visibleCols) {
   const moreY = b.headerH + b.visibleCols * b.rowH
   rowsSVG += `<line x1="1" y1="${moreY}" x2="${b.w - 1}" y2="${moreY}" stroke="${rowDivider}" stroke-width="1"/>` +
    `<text x="${b.w / 2}" y="${moreY + 17}" text-anchor="middle" font-size="11" fill="${textMuted}">+ ${t.cols.length - b.visibleCols} cột nữa…</text>`
  }

  const footY = b.h - b.footerH
  const metaRight = [
   idxCount ? `${idxCount} IDX` : '',
   issuesCount ? `⚠ ${issuesCount}` : ''
  ].filter(Boolean).join(' · ')

  cardChunks.push(
   `<g class="card" data-table-id="${t.id}" transform="translate(${b.x},${b.y})">` +
   `<rect width="${b.w}" height="${b.h}" rx="12" fill="${cardBg}" stroke="${cardBorder}" stroke-width="1.4"/>` +
   `<path d="M 12 0 H ${b.w - 12} Q ${b.w} 0 ${b.w} 12 V ${b.headerH} H 0 V 12 Q 0 0 12 0 Z" fill="${headBg}"/>` +
   `<line x1="0" y1="${b.headerH}" x2="${b.w}" y2="${b.headerH}" stroke="${tone}" stroke-width="1.6" opacity="0.45"/>` +
   `<text x="14" y="27" font-size="14" font-weight="700" fill="${headInk}">${escXML(truncateText(t.name, Math.floor((b.w - 28) / 8.2)))}</text>` +
   rowsSVG +
   `<path d="M 0 ${footY} H ${b.w} V ${b.h - 12} Q ${b.w} ${b.h} ${b.w - 12} ${b.h} H 12 Q 0 ${b.h} 0 ${b.h - 12} Z" fill="${footBg}"/>` +
   `<line x1="0" y1="${footY}" x2="${b.w}" y2="${footY}" stroke="${rowDivider}" stroke-width="1"/>` +
   `<text x="14" y="${footY + 19}" font-size="11" fill="${textMuted}">${t.rows.length.toLocaleString('en-US')} dòng · ${t.cols.length} cột</text>` +
   (metaRight ? `<text x="${b.w - 12}" y="${footY + 19}" text-anchor="end" font-size="11" font-weight="600" fill="${issuesCount ? '#dc2626' : headInk}">${escXML(metaRight)}</text>` : '') +
   `</g>`
  )
 }

 return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${vw}" height="${vh}" style="font-family:'Segoe UI',system-ui,-apple-system,sans-serif">
<defs>
 <pattern id="dm-grid" width="24" height="24" patternUnits="userSpaceOnUse">
  <circle cx="1.5" cy="1.5" r="1.1" fill="${gridDot}"/>
 </pattern>
</defs>
<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="${bg}"/>
<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="url(#dm-grid)"/>
<g id="wires">${wireChunks.join('')}</g>
<g id="notes">${noteChunks.join('')}</g>
<g id="cards">${cardChunks.join('')}</g>
</svg>`
}

module.exports = {
 layoutTables,
 renderSVG,
 estimateCardSize,
 connectedOrder,
 escXML
}
