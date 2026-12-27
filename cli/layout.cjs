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
 const headerH = 50
 const rowH = 32
 const moreRowH = table.cols.length > maxVisibleCols ? 26 : 0
 const footerH = 34

 let maxRowChars = (table.name || '').length + 14
 for (let i = 0; i < visibleCols; i++) {
  const c = table.cols[i]
  const tagsLen = columnKeyTags(table, i).join(' ').length
  const typeLen = (c.sqlType || c.type || '').length
  const total = (c.name || '').length + typeLen + tagsLen + 10
  if (total > maxRowChars) maxRowChars = total
 }

 const w = Math.max(296, Math.min(430, Math.round(maxRowChars * 7.6 + 52)))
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

// Sugiyama-style layered directed layout (Parent -> Child) with Barycenter crossing minimization
// and dynamic wire corridor expansion. Pure zero-dependency implementation.
function computeLayeredPositions(list, links, sizes, opts = {}) {
 const byId = new Map(list.map(t => [t.id, t]))
 const wide = opts.spacing === 'wide'
 const baseGapX = wide ? 196 : opts.compact ? 120 : 154
 const baseGapY = wide ? 114 : opts.compact ? 68 : 88

 // 1. Build undirected adjacency to split connected components vs isolated tables
 const undir = new Map(list.map(t => [t.id, new Set()]))
 const validLinks = []
 for (const edge of links) {
  const [a, , b] = edge
  if (a === b || !byId.has(a) || !byId.has(b)) continue
  undir.get(a).add(b)
  undir.get(b).add(a)
  validLinks.push(edge)
 }

 const visited = new Set()
 const clusters = []
 const isolated = []
 for (const t of list) {
  if (visited.has(t.id)) continue
  const comp = []
  const q = [t]
  visited.add(t.id)
  while (q.length) {
   const cur = q.shift()
   comp.push(cur)
   for (const nbId of undir.get(cur.id)) {
    if (!visited.has(nbId)) {
     visited.add(nbId)
     q.push(byId.get(nbId))
    }
   }
  }
  if (comp.length === 1) isolated.push(comp[0])
  else clusters.push(comp)
 }
 // Place largest connected clusters first
 clusters.sort((a, b) => b.length - a.length || a[0].id - b[0].id)

 const placed = new Map()
 let cursorY = 0

 for (const comp of clusters) {
  const compIds = new Set(comp.map(t => t.id))
  const compEdges = validLinks.filter(([a, , b]) => compIds.has(a) && compIds.has(b))

  // 2. Orient edges Parent -> Child (deduped pair-wise for layering)
  const outAdj = new Map(comp.map(t => [t.id, new Set()]))
  const inAdj = new Map(comp.map(t => [t.id, new Set()]))
  const rawPairs = new Map()
  for (const [a, i, b, j] of compEdges) {
   const ta = byId.get(a), tb = byId.get(b)
   let from = a, to = b
   if (tb.cols[j]?.ref?.[0] === a) { from = a; to = b }
   else if (ta.cols[i]?.ref?.[0] === b) { from = b; to = a }
   else if (undir.get(b).size > undir.get(a).size) { from = b; to = a }
   const key = `${from}->${to}`
   rawPairs.set(key, (rawPairs.get(key) || 0) + 1)
  }

  // Break directed cycles cleanly via DFS recursion stack
  const tempOut = new Map(comp.map(t => [t.id, []]))
  for (const key of rawPairs.keys()) {
   const [from, to] = key.split('->').map(Number)
   tempOut.get(from).push(to)
  }
  const color = new Map() // 0=unvisited, 1=visiting, 2=done
  const cyclicBackEdges = new Set()
  function dfsCycle(u) {
   color.set(u, 1)
   for (const v of tempOut.get(u)) {
    const st = color.get(v) || 0
    if (st === 1) cyclicBackEdges.add(`${u}->${v}`)
    else if (st === 0) dfsCycle(v)
   }
   color.set(u, 2)
  }
  // Start DFS from highest out-degree / lowest in-degree roots
  const rootOrder = [...comp].sort((a, b) => tempOut.get(b.id).length - tempOut.get(a.id).length || a.id - b.id)
  for (const t of rootOrder) if (!color.get(t.id)) dfsCycle(t.id)

  for (const key of rawPairs.keys()) {
   if (cyclicBackEdges.has(key)) continue
   const [from, to] = key.split('->').map(Number)
   if (from === to) continue
   outAdj.get(from).add(to)
   inAdj.get(to).add(from)
  }

  // 3. Topological longest-path layer assignment
  const indeg = new Map(comp.map(t => [t.id, inAdj.get(t.id).size]))
  const topo = []
  const queue = comp.filter(t => indeg.get(t.id) === 0).map(t => t.id)
  while (queue.length) {
   const u = queue.shift()
   topo.push(u)
   for (const v of outAdj.get(u)) {
    const d = indeg.get(v) - 1
    indeg.set(v, d)
    if (d === 0) queue.push(v)
   }
  }
  for (const t of comp) if (!topo.includes(t.id)) topo.push(t.id)

  const layerOf = new Map()
  for (const u of topo) {
   let lv = 0
   for (const p of inAdj.get(u)) {
    lv = Math.max(lv, (layerOf.get(p) ?? 0) + 1)
   }
   layerOf.set(u, lv)
  }

  // Pull pure root nodes rightwards close to their earliest child layer so spans stay short
  for (const u of topo) {
   if (inAdj.get(u).size === 0 && outAdj.get(u).size > 0) {
    let minChild = Infinity
    for (const c of outAdj.get(u)) minChild = Math.min(minChild, layerOf.get(c))
    if (Number.isFinite(minChild) && minChild > 1) {
     layerOf.set(u, minChild - 1)
    }
   }
  }

  // Normalize layers to start at 0
  const minLayer = Math.min(...layerOf.values())
  const maxLayer = Math.max(...layerOf.values()) - minLayer
  const layers = Array.from({ length: maxLayer + 1 }, () => [])
  for (const t of comp) {
   const lv = layerOf.get(t.id) - minLayer
   layerOf.set(t.id, lv)
   layers[lv].push(t)
  }

  // Initial vertical ordering inside each layer: highest degree near center
  for (const row of layers) {
   row.sort((a, b) => undir.get(b.id).size - undir.get(a.id).size || a.id - b.id)
  }

  // 4. Barycenter crossing minimization (6 alternating forward/backward sweeps)
  const indexInLayer = () => {
   const idx = new Map()
   for (const row of layers) row.forEach((t, i) => idx.set(t.id, i))
   return idx
  }
  for (let sweep = 0; sweep < 6; sweep++) {
   // Forward sweep
   for (let l = 1; l < layers.length; l++) {
    const idx = indexInLayer()
    const weights = new Map()
    for (let pos = 0; pos < layers[l].length; pos++) {
     const t = layers[l][pos]
     const nbs = [...undir.get(t.id)].filter(id => layerOf.get(id) === l - 1)
     weights.set(t.id, nbs.length ? nbs.reduce((s, id) => s + idx.get(id), 0) / nbs.length : pos)
    }
    layers[l].sort((a, b) => weights.get(a.id) - weights.get(b.id) || idx.get(a.id) - idx.get(b.id))
   }
   // Backward sweep
   for (let l = layers.length - 2; l >= 0; l--) {
    const idx = indexInLayer()
    const weights = new Map()
    for (let pos = 0; pos < layers[l].length; pos++) {
     const t = layers[l][pos]
     const nbs = [...undir.get(t.id)].filter(id => layerOf.get(id) === l + 1)
     weights.set(t.id, nbs.length ? nbs.reduce((s, id) => s + idx.get(id), 0) / nbs.length : pos)
    }
    layers[l].sort((a, b) => weights.get(a.id) - weights.get(b.id) || idx.get(a.id) - idx.get(b.id))
   }
  }

  // 5. Dynamic horizontal corridor widths based on how many wires cross each layer boundary
  const boundaryDensity = Array(Math.max(0, layers.length - 1)).fill(0)
  for (const [a, , b] of compEdges) {
   const la = layerOf.get(a), lb = layerOf.get(b)
   const lo = Math.min(la, lb), hi = Math.max(la, lb)
   for (let bIdx = lo; bIdx < hi; bIdx++) boundaryDensity[bIdx]++
  }

  const layerWidths = layers.map(row => Math.max(260, ...row.map(t => sizes.get(t.id).w)))
  const layerHeights = layers.map(row =>
   row.reduce((sum, t, idx) => sum + sizes.get(t.id).h + (idx > 0 ? baseGapY : 0), 0)
  )
  const clusterMaxH = Math.max(200, ...layerHeights)

  let layerX = 0
  for (let l = 0; l < layers.length; l++) {
   const row = layers[l]
   let y = cursorY + Math.round((clusterMaxH - layerHeights[l]) / 2)
   for (const t of row) {
    const sz = sizes.get(t.id)
    const cx = Math.round(layerX + (layerWidths[l] - sz.w) / 2)
    placed.set(t.id, { x: cx, y: Math.round(y), ...sz, layer: l })
    y += sz.h + baseGapY
   }
   const extraGap = l < boundaryDensity.length ? Math.min(180, Math.max(0, boundaryDensity[l] - 2) * 18) : 0
   layerX += layerWidths[l] + baseGapX + extraGap
  }

  cursorY += clusterMaxH + baseGapY + 56
 }

 // 6. Place isolated tables cleanly in a compact bottom grid so they never obstruct any wire
 if (isolated.length) {
  const colsPerRow = Math.max(2, Math.min(4, Math.ceil(Math.sqrt(isolated.length * 1.5))))
  let ix = 0
  let iy = cursorY
  let col = 0
  let rowMaxH = 0
  for (const t of isolated) {
   const sz = sizes.get(t.id)
   if (col >= colsPerRow) {
    ix = 0
    iy += rowMaxH + baseGapY
    col = 0
    rowMaxH = 0
   }
   placed.set(t.id, { x: Math.round(ix), y: Math.round(iy), ...sz, layer: -1 })
   ix += sz.w + baseGapX * 0.72
   rowMaxH = Math.max(rowMaxH, sz.h)
   col++
  }
 }

 return placed
}

function layoutTables(tables, links = [], opts = {}) {
 const visible = tables.filter(t => !t.hidden)
 const boxes = new Map()
 const wide = opts.spacing === 'wide'
 const gapX = wide ? 176 : opts.compact ? 88 : 124
 const gapY = wide ? 112 : opts.compact ? 68 : 88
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
 const mode = (opts.layout || 'layered').toLowerCase()
 const useLayered = mode !== 'grid' && incoming.length >= 2 && links.some(([a, , b]) => a !== b)

 if (incoming.length && useLayered) {
  const layered = computeLayeredPositions(incoming, links, sizes, opts)
  const baseY = occupied.length ? Math.max(...occupied.map(b => b.y + b.h)) + gapY + 36 : 0
  for (const t of incoming) {
   const pos = layered.get(t.id)
   const rect = { ...pos, y: pos.y + baseY }
   t.x = rect.x
   t.y = rect.y
   occupied.push(rect)
   boxes.set(t.id, rect)
  }
 } else if (incoming.length) {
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

// --- Obstacle-Avoiding Channel Router & Track Allocator ---

function roundedOrthPath(points, radiusMax = 14) {
 const clean = [points[0]]
 for (let i = 1; i < points.length; i++) {
  const prev = clean[clean.length - 1]
  if (Math.hypot(points[i][0] - prev[0], points[i][1] - prev[1]) > 0.5) {
   clean.push(points[i])
  }
 }
 if (clean.length < 2) return `M ${points[0][0]} ${points[0][1]}`
 let d = `M ${clean[0][0].toFixed(1)} ${clean[0][1].toFixed(1)}`
 for (let i = 1; i < clean.length - 1; i++) {
  const [px, py] = clean[i - 1]
  const [ax, ay] = clean[i]
  const [nx, ny] = clean[i + 1]
  const d1 = Math.hypot(ax - px, ay - py)
  const d2 = Math.hypot(nx - ax, ny - ay)
  const r = Math.min(radiusMax, d1 / 2, d2 / 2)
  const sx = ax + ((px - ax) / (d1 || 1)) * r
  const sy = ay + ((py - ay) / (d1 || 1)) * r
  const ex = ax + ((nx - ax) / (d2 || 1)) * r
  const ey = ay + ((ny - ay) / (d2 || 1)) * r
  d += ` L ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${ax.toFixed(1)} ${ay.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`
 }
 const last = clean[clean.length - 1]
 return d + ` L ${last[0].toFixed(1)} ${last[1].toFixed(1)}`
}

function makePolylineSampler(points) {
 const segs = []
 let total = 0
 for (let i = 1; i < points.length; i++) {
  const len = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])
  if (len > 0.1) {
   segs.push({ a: points[i - 1], b: points[i], start: total, len })
   total += len
  }
 }
 return t => {
  if (!segs.length) return points[0]
  const target = Math.max(0, Math.min(1, t)) * total
  const seg = segs.find(s => target <= s.start + s.len) || segs[segs.length - 1]
  const frac = seg.len ? (target - seg.start) / seg.len : 0
  return [
   seg.a[0] + (seg.b[0] - seg.a[0]) * frac,
   seg.a[1] + (seg.b[1] - seg.a[1]) * frac
  ]
 }
}

function makeCubicSampler(x0, y0, c1x, c1y, c2x, c2y, x1, y1) {
 return t => {
  const u = 1 - t
  const x = u * u * u * x0 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x1
  const y = u * u * u * y0 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y1
  return [x, y]
 }
}

function pointHitsBox(x, y, b, pad = 10) {
 return x > b.x - pad && x < b.x + b.w + pad && y > b.y - pad && y < b.y + b.h + pad
}

function hSegHitsBox(x1, x2, y, b, pad = 10) {
 const lo = Math.min(x1, x2), hi = Math.max(x1, x2)
 return hi > b.x - pad && lo < b.x + b.w + pad && y > b.y - pad && y < b.y + b.h + pad
}

function vSegHitsBox(x, y1, y2, b, pad = 10) {
 const lo = Math.min(y1, y2), hi = Math.max(y1, y2)
 return x > b.x - pad && x < b.x + b.w + pad && hi > b.y - pad && lo < b.y + b.h + pad
}

function allocSignedTrack(map, bucket, step = 16) {
 const count = map.get(bucket) || 0
 map.set(bucket, count + 1)
 if (count === 0) return 0
 const rank = Math.ceil(count / 2)
 return (count % 2 === 1 ? 1 : -1) * rank * step
}

function allocOutwardTrack(map, bucket, step = 16) {
 const count = map.get(bucket) || 0
 map.set(bucket, count + 1)
 return count * step
}

function routeHeadlessWire(a, b, ba, bb, ya, yb, allBoxes, trackers, laneOffset, diagramBounds) {
 const obstacles = allBoxes.filter(box => box !== ba && box !== bb)

 // Case 1: Self-reference loop on right side with outward track allocation
 if (a === b) {
  const xEdge = ba.x + ba.w
  const track = allocOutwardTrack(trackers.vTracks, `self:${a}`, 18)
  const rx = xEdge + 38 + track
  const pts = [[xEdge, ya], [rx, ya], [rx, yb], [xEdge, yb]]
  return {
   d: roundedOrthPath(pts, 14),
   xa: xEdge,
   xb: xEdge,
   samplePoint: makePolylineSampler(pts),
   extraBounds: [rx + 18, Math.min(ya, yb), Math.max(ya, yb)]
  }
 }

 const leftToRight = ba.x + ba.w + 20 <= bb.x
 const rightToLeft = bb.x + bb.w + 20 <= ba.x

 // Case 2: Same vertical column (stacked tables) -> route cleanly down right/left exterior corridor
 if (!leftToRight && !rightToLeft) {
  const rightEdge = Math.max(ba.x + ba.w, bb.x + bb.w)
  const leftEdge = Math.min(ba.x, bb.x)
  const minY = Math.min(ya, yb), maxY = Math.max(ya, yb)
  const rightBlocked = obstacles.filter(o => o.y < maxY && o.y + o.h > minY && o.x >= rightEdge - 10)
  const leftBlocked = obstacles.filter(o => o.y < maxY && o.y + o.h > minY && o.x + o.w <= leftEdge + 10)
  const useRight = rightBlocked.length <= leftBlocked.length
  const sideKey = `${useRight ? 'R' : 'L'}:${Math.round((useRight ? rightEdge : leftEdge) / 60)}`
  const track = allocOutwardTrack(trackers.vTracks, sideKey, 16)
  let corridorX = useRight ? rightEdge + 34 + track : leftEdge - 34 - track
  for (const o of allBoxes) {
   if (o.y >= maxY + 8 || o.y + o.h <= minY - 8) continue
   if (useRight && corridorX > o.x - 10 && corridorX < o.x + o.w + 18) corridorX = o.x + o.w + 26 + track
   if (!useRight && corridorX < o.x + o.w + 10 && corridorX > o.x - 18) corridorX = o.x - 26 - track
  }
  const xa = useRight ? ba.x + ba.w : ba.x
  const xb = useRight ? bb.x + bb.w : bb.x
  const pts = [[xa, ya], [corridorX, ya], [corridorX, yb], [xb, yb]]
  return {
   d: roundedOrthPath(pts, 14),
   xa,
   xb,
   samplePoint: makePolylineSampler(pts),
   extraBounds: [corridorX, minY, maxY]
  }
 }

 // Case 3: Horizontal connection (left-to-right or right-to-left)
 const xa = leftToRight ? ba.x + ba.w : ba.x
 const xb = leftToRight ? bb.x : bb.x + bb.w
 const dir = leftToRight ? 1 : -1
 const spanX = Math.abs(xb - xa)

 // Try direct smooth S-curve first if no obstacle lies along it
 const midBucket = `mid:${Math.round(((xa + xb) / 2) / 52)}`
 const vShift = allocSignedTrack(trackers.midTracks, midBucket, 14)
 const bend = Math.max(46, spanX * 0.44)
 const c1x = xa + dir * bend + laneOffset * 0.6 + vShift * 0.45
 const c2x = xb - dir * bend + laneOffset * 0.6 + vShift * 0.45
 const sampleCubic = makeCubicSampler(xa, ya, c1x, ya, c2x, yb, xb, yb)

 let blocked = false
 for (let s = 1; s < 28 && !blocked; s++) {
  const [px, py] = sampleCubic(s / 28)
  for (const o of obstacles) {
   if (pointHitsBox(px, py, o, 12)) {
    blocked = true
    break
   }
  }
 }

 if (!blocked) {
  return {
   d: `M ${xa.toFixed(1)} ${ya.toFixed(1)} C ${c1x.toFixed(1)} ${ya.toFixed(1)} ${c2x.toFixed(1)} ${yb.toFixed(1)} ${xb.toFixed(1)} ${yb.toFixed(1)}`,
   xa,
   xb,
   samplePoint: sampleCubic
  }
 }

 // Obstacle detected -> orthogonal corridor routing with dedicated track allocation
 const stubOffA = 26 + allocOutwardTrack(trackers.portTracks, `out:${a}:${dir}`, 12)
 const stubOffB = 26 + allocOutwardTrack(trackers.portTracks, `in:${b}:${-dir}`, 12)
 const sx = xa + dir * Math.min(stubOffA, Math.max(24, spanX * 0.25))
 const ex = xb - dir * Math.min(stubOffB, Math.max(24, spanX * 0.25))

 const relevantObs = obstacles.filter(o => Math.max(sx, ex) > o.x - 14 && Math.min(sx, ex) < o.x + o.w + 14)
 const candYs = new Set([
  diagramBounds.y - 34,
  diagramBounds.y + diagramBounds.h + 34
 ])
 for (const o of relevantObs) {
  candYs.add(o.y - 28)
  candYs.add(o.y + o.h + 28)
 }
 // Also add midpoints between vertically adjacent obstacles
 const sortedObs = [...relevantObs].sort((p, q) => p.y - q.y)
 for (let k = 0; k < sortedObs.length - 1; k++) {
  const gapTop = sortedObs[k].y + sortedObs[k].h
  const gapBot = sortedObs[k + 1].y
  if (gapBot - gapTop >= 36) candYs.add(Math.round((gapTop + gapBot) / 2))
 }

 const sortedCands = [...candYs].sort((h1, h2) =>
  (Math.abs(h1 - ya) + Math.abs(h1 - yb)) - (Math.abs(h2 - ya) + Math.abs(h2 - yb))
 )

 let chosenY = sortedCands[0]
 for (const cand of sortedCands) {
  const hitsH = allBoxes.some(o => o !== ba && o !== bb && hSegHitsBox(sx, ex, cand, o, 11))
  const hitsV1 = obstacles.some(o => vSegHitsBox(sx, ya, cand, o, 8))
  const hitsV2 = obstacles.some(o => vSegHitsBox(ex, yb, cand, o, 8))
  if (!hitsH && !hitsV1 && !hitsV2) {
   chosenY = cand
   break
  }
 }

 const hBucket = `h:${Math.round(chosenY / 40)}`
 const hOffset = allocSignedTrack(trackers.hTracks, hBucket, 14)
 const candidateWithTrack = chosenY + hOffset
 const trackSafe = !allBoxes.some(o => o !== ba && o !== bb && hSegHitsBox(sx, ex, candidateWithTrack, o, 9))
 const finalY = trackSafe ? candidateWithTrack : chosenY

 const pts = [[xa, ya], [sx, ya], [sx, finalY], [ex, finalY], [ex, yb], [xb, yb]]
 return {
  d: roundedOrthPath(pts, 14),
  xa,
  xb,
  samplePoint: makePolylineSampler(pts),
  extraBounds: [sx, finalY - 16, finalY + 16]
 }
}

// Slide badge along wire path until it overlaps neither any table card nor any existing badge
function placeBadgeNonOverlapping(samplePoint, pillW, pillH, placedBadges, allBoxes) {
 const tOrder = [0.5, 0.38, 0.62, 0.28, 0.72, 0.2, 0.8, 0.44, 0.56, 0.33, 0.67]
 const yNudges = [0, -18, 18, -32, 32]
 const fits = (cx, cy) => {
  const rect = { x: cx - pillW / 2, y: cy - pillH / 2, w: pillW, h: pillH }
  for (const b of allBoxes) if (intersects(rect, b, 5)) return false
  for (const p of placedBadges) if (intersects(rect, p, 4)) return false
  return true
 }
 for (const dy of yNudges) {
  for (const t of tOrder) {
   const [x, y] = samplePoint(t)
   const cy = y + dy
   if (fits(x, cy)) {
    placedBadges.push({ x: x - pillW / 2, y: cy - pillH / 2, w: pillW, h: pillH })
    return [x, cy]
   }
  }
 }
 // Fallback: still guarantee zero badge-to-badge overlap by stepping vertically
 const [fx, fy] = samplePoint(0.5)
 for (let step = 1; step <= 12; step++) {
  for (const sign of [1, -1]) {
   const cy = fy + sign * step * (pillH + 4)
   const rect = { x: fx - pillW / 2, y: cy - pillH / 2, w: pillW, h: pillH }
   if (!placedBadges.some(p => intersects(rect, p, 3))) {
    placedBadges.push(rect)
    return [fx, cy]
   }
  }
 }
 placedBadges.push({ x: fx - pillW / 2, y: fy - pillH / 2, w: pillW, h: pillH })
 return [fx, fy]
}

function renderSVG(tables, links = [], notes = [], opts = {}) {
 const dark = opts.theme === 'dark' || !!opts.dark
 const pal = dark ? DARK_PALETTE : LIGHT_PALETTE
 const notePal = dark ? NOTE_DARK : NOTE_LIGHT
 const pad = 48
 const { boxes, bounds } = layoutTables(tables, links, {
  compact: !!opts.compact,
  repack: !!opts.repack,
  layout: opts.layout || 'layered',
  spacing: opts.spacing || 'normal',
  notes
 })

 const byId = new Map(tables.map(t => [t.id, t]))
 const allBoxes = [...boxes.values()]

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

 const trackers = {
  hTracks: new Map(),
  vTracks: new Map(),
  midTracks: new Map(),
  portTracks: new Map()
 }
 const placedBadges = []

 let minX = bounds.x, minY = bounds.y
 let maxX = bounds.x + bounds.w, maxY = bounds.y + bounds.h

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
  const laneOffset = (posIdx - (totalSame - 1) / 2) * 20

  const color = kind === 'FED' ? (dark ? '#38c9db' : '#1795ad') : pal[(ta.color || 0) % pal.length][2]
  const ya = ba.y + (ba.rowYs[i] ?? ba.headerH + 15)
  const yb = bb.y + (bb.rowYs[j] ?? bb.headerH + 15)

  const routed = routeHeadlessWire(a, b, ba, bb, ya, yb, allBoxes, trackers, laneOffset, bounds)
  if (routed.extraBounds) {
   const [ex, ey1, ey2] = routed.extraBounds
   if (ex < minX) minX = ex
   if (ex > maxX) maxX = ex
   if (ey1 < minY) minY = ey1
   if (ey2 > maxY) maxY = ey2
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

  const pillW = Math.max(32, label.length * 7.5 + 14)
  const pillH = 20
  const [mx, my] = placeBadgeNonOverlapping(routed.samplePoint, pillW, pillH, placedBadges, allBoxes)
  if (mx - pillW / 2 < minX) minX = mx - pillW / 2
  if (mx + pillW / 2 > maxX) maxX = mx + pillW / 2
  if (my - pillH / 2 < minY) minY = my - pillH / 2
  if (my + pillH / 2 > maxY) maxY = my + pillH / 2

  const dash = kind === 'FED' ? ' stroke-dasharray="6 4"' : ''

  wireChunks.push(
   `<g class="wire" data-rel="${idx}" data-from-id="${a}" data-to-id="${b}">` +
   `<path class="wire-halo" d="${routed.d}" fill="none" stroke="${bg}" stroke-width="6" stroke-linecap="round" opacity="0.92"/>` +
   `<path class="wire-stroke" d="${routed.d}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round"${dash} opacity="0.92"/>` +
   `<circle cx="${routed.xa.toFixed(1)}" cy="${ya.toFixed(1)}" r="3.5" fill="${color}"/>` +
   `<circle cx="${routed.xb.toFixed(1)}" cy="${yb.toFixed(1)}" r="3.5" fill="${color}"/>` +
   `<g class="wire-badge" data-bx="${(mx - pillW / 2).toFixed(1)}" data-by="${(my - pillH / 2).toFixed(1)}" data-bw="${pillW.toFixed(1)}" data-bh="${pillH}">` +
   `<rect x="${(mx - pillW / 2).toFixed(1)}" y="${(my - pillH / 2).toFixed(1)}" width="${pillW.toFixed(1)}" height="${pillH}" rx="10" fill="${badgeBg}" stroke="${color}" stroke-width="1.3"/>` +
   `<text x="${mx.toFixed(1)}" y="${(my + 3.8).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${color}">${escXML(label)}</text>` +
   `</g>` +
   `</g>`
  )
 }

 const vx = Math.floor(minX - pad)
 const vy = Math.floor(minY - pad)
 const vw = Math.ceil(maxX - minX + pad * 2)
 const vh = Math.ceil(maxY - minY + pad * 2)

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
 computeLayeredPositions,
 placeBadgeNonOverlapping,
 escXML
}
