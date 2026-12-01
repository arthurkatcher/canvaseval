// Reads a .fig and finds the cut: the target image, the masks on it, and what of it shows on the canvas, as a map of
// 0 to 1 per pixel in the image's own pixels. Coordinates go through each node's full transform, so moving, scaling or
// rotating the cut as a whole changes nothing. What shows follows Figma's rules: a mask applies to the siblings above
// it until the next mask or mask group, masks on parents apply too, frames with clip content on clip, hidden or
// faded layers and parents fade the image, and layers painted above it cover it.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { nodeId, parseFig } from 'openfig-core'

const hex = (b) => Buffer.from(b).toString('hex')
const mul = (a, b) => ({
  m00: a.m00 * b.m00 + a.m01 * b.m10,
  m01: a.m00 * b.m01 + a.m01 * b.m11,
  m02: a.m00 * b.m02 + a.m01 * b.m12 + a.m02,
  m10: a.m10 * b.m00 + a.m11 * b.m10,
  m11: a.m10 * b.m01 + a.m11 * b.m11,
  m12: a.m10 * b.m02 + a.m11 * b.m12 + a.m12,
})
const inv = (m) => {
  const d = m.m00 * m.m11 - m.m01 * m.m10
  return {
    m00: m.m11 / d,
    m01: -m.m01 / d,
    m02: (m.m01 * m.m12 - m.m11 * m.m02) / d,
    m10: -m.m10 / d,
    m11: m.m00 / d,
    m12: (m.m10 * m.m02 - m.m00 * m.m12) / d,
  }
}
const apply = (m, [x, y]) => [m.m00 * x + m.m01 * y + m.m02, m.m10 * x + m.m11 * y + m.m12]
const ID = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
const isId = (m) => !m || Object.entries(ID).every(([k, v]) => Math.abs((m[k] ?? v) - v) < 1e-9)

// A PNG's or JPEG's size in pixels, from its header.
function pixels(bytes) {
  const b = Buffer.from(bytes)
  if (b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)]
  for (let i = 2; i < b.length; ) {
    const marker = b.readUInt16BE(i)
    if (marker >= 0xffc0 && marker <= 0xffc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]
    i += 2 + b.readUInt16BE(i + 2)
  }
  throw new Error('image: not a PNG or JPEG')
}

export function readFig(path) {
  const doc = parseFig(new Uint8Array(readFileSync(path)))
  const nodes = doc.message.nodeChanges.filter((n) => n.phase !== 'REMOVED')
  const by = new Map(nodes.map((n) => [nodeId(n), n]))
  const parent = (n) => n.parentIndex && by.get(nodeId({ guid: n.parentIndex.guid }))
  const kids = new Map()
  for (const n of nodes) {
    const p = parent(n)
    if (p) kids.set(p, [...(kids.get(p) ?? []), n])
  }
  // Children bottom to top: Figma orders siblings by their position string.
  for (const k of kids.values()) k.sort((a, b) => (a.parentIndex.position < b.parentIndex.position ? -1 : 1))
  const world = (n) => {
    let m = ID
    for (let c = n; c; c = parent(c)) if (c.transform) m = mul(c.transform, m)
    return m
  }
  const imageFill = (n) => (n.fillPaints ?? []).find((p) => p.type === 'IMAGE' && p.visible !== false && p.image?.hash)
  return { doc, nodes, by, parent, kids: (n) => kids.get(n) ?? [], world, imageFill, blobs: doc.message.blobs, files: doc.images ?? new Map() }
}

// A node's fill or stroke geometry as shapes of rings (curves flattened) and a winding rule, in its own coordinates.
function shapes(f, n, key) {
  const out = []
  for (const g of n[key] ?? []) {
    const b = f.blobs[g.commandsBlob]?.bytes
    if (!b) continue
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
    const rings = []
    let i = 0
    let ring = []
    let cur = [0, 0]
    const num = () => {
      const v = dv.getFloat32(i, true)
      i += 4
      return v
    }
    const curve = (pt) => {
      for (let t = 1; t <= 16; t++) ring.push(pt(t / 16))
    }
    while (i < b.length) {
      const c = b[i++]
      if (c === 1) {
        if (ring.length) rings.push(ring)
        cur = [num(), num()]
        ring = [cur]
      } else if (c === 2) {
        cur = [num(), num()]
        ring.push(cur)
      } else if (c === 3) {
        const q = [num(), num()]
        const e = [num(), num()]
        const s0 = cur
        curve((s) => [0, 1].map((k) => (1 - s) ** 2 * s0[k] + 2 * (1 - s) * s * q[k] + s * s * e[k]))
        cur = e
      } else if (c === 4) {
        const c1 = [num(), num()]
        const c2 = [num(), num()]
        const e = [num(), num()]
        const s0 = cur
        curve((s) => [0, 1].map((k) => (1 - s) ** 3 * s0[k] + 3 * (1 - s) ** 2 * s * c1[k] + 3 * (1 - s) * s * s * c2[k] + s ** 3 * e[k]))
        cur = e
      } else if (c !== 0) throw new Error(`vector: unknown path command ${c}`)
    }
    if (ring.length) rings.push(ring)
    if (rings.length) out.push({ rings, rule: g.windingRule === 'ODD' ? 'ODD' : 'NONZERO' })
  }
  return out
}
const rect = (s) => [{ rings: [[[0, 0], [s.x, 0], [s.x, s.y], [0, s.y]]], rule: 'NONZERO' }]

// Shapes through transform m to a w x h bitmap, sampled at pixel centres, each shape by its own winding rule.
function raster(list, m, w, h) {
  const out = new Float32Array(w * h)
  for (const { rings, rule } of list) {
    const rs = rings.map((r) => r.map((p) => apply(m, p)))
    for (let y = 0; y < h; y++) {
      const yy = y + 0.5
      const xs = []
      for (const r of rs)
        for (let k = 0; k < r.length; k++) {
          const [x1, y1] = r[k]
          const [x2, y2] = r[(k + 1) % r.length]
          if (y1 <= yy !== y2 <= yy) xs.push([x1 + ((yy - y1) * (x2 - x1)) / (y2 - y1), y2 > y1 ? 1 : -1])
        }
      xs.sort((a, b) => a[0] - b[0])
      let wn = 0
      for (let k = 0; k + 1 < xs.length; k++) {
        wn += xs[k][1]
        if (rule === 'ODD' ? wn & 1 : wn !== 0)
          for (let x = Math.max(0, Math.ceil(xs[k][0] - 0.5)); x < Math.min(w, Math.ceil(xs[k + 1][0] - 0.5)); x++) out[y * w + x] = 1
      }
    }
  }
  return out
}
const times = (a, b) => a.forEach((v, k) => (a[k] = v * b[k]))
const scaled = (a, s) => a.map((v) => v * s)
const max = (a, b) => a.map((v, k) => Math.max(v, b[k]))

const paintAlpha = (p) => (p.visible === false ? 0 : (p.opacity ?? 1) * (p.type === 'SOLID' ? (p.color?.a ?? 1) : 1))
const alphaOf = (paints = []) => 1 - paints.reduce((s, p) => s * (1 - paintAlpha(p)), 1)
// The fills' luminance over black, for a luminance mask; non-solid paints count as white.
const lumaOf = (paints = []) =>
  paints.reduce((l, p) => {
    const a = paintAlpha(p)
    const c = p.type === 'SOLID' ? p.color : { r: 1, g: 1, b: 1 }
    return l * (1 - a) + a * (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b)
  }, 0)
// How much of a node its own and its parents' visibility and opacity let through.
const chain = (f, n) => {
  let a = 1
  for (let c = n; c; c = f.parent(c)) a *= c.visible === false ? 0 : (c.opacity ?? 1)
  return a
}
const clips = (n) => ['FRAME', 'SYMBOL', 'INSTANCE'].includes(n.type) && n.resizeToFit !== true && n.frameMaskDisabled !== true

// The masks that apply to a node, nearest first, and the frames that clip it.
function masksOn(f, n) {
  const masks = []
  const frames = []
  for (let x = n, p = f.parent(n); p; x = p, p = f.parent(p)) {
    const sib = f.kids(p)
    for (let i = sib.indexOf(x) - 1; i >= 0; i--) {
      const s = sib[i]
      if (s.mask === true && s.visible !== false) {
        masks.push(s)
        break
      }
      if (s.mask !== true && f.kids(s).some((c) => c.mask === true)) break
    }
    if (clips(p)) frames.push(p)
  }
  return { masks, frames }
}

// What a node paints, 0 to 1 per pixel: fill and stroke at their paints' opacity, for a mask by its mask type.
function paints(f, n, m, w, h, kind = 'alpha') {
  const fill = raster(shapes(f, n, 'fillGeometry'), m, w, h)
  const stroke = raster(shapes(f, n, 'strokeGeometry'), m, w, h)
  if (kind === 'outline') return max(fill, stroke)
  const of = kind === 'luma' ? lumaOf : alphaOf
  return scaled(max(scaled(fill, of(n.fillPaints)), scaled(stroke, of(n.strokePaints))), n.opacity ?? 1)
}
const maskKind = (n) => (n.maskType === 'OUTLINE' || n.maskIsOutline ? 'outline' : n.maskType === 'LUMINANCE' ? 'luma' : 'alpha')

// How much of each pixel the node's parents, masks and clipping frames let through (the node's own opacity aside).
function scope(f, n, T, w, h) {
  const { masks, frames } = masksOn(f, n)
  const a = new Float32Array(w * h).fill(chain(f, f.parent(n)))
  for (const k of masks) times(a, paints(f, k, mul(T, f.world(k)), w, h, maskKind(k)))
  for (const k of frames) times(a, raster(rect(k.size), mul(T, f.world(k)), w, h))
  return { a, masks }
}

// Where the image's pixels land in its layer: node coordinates to image pixels, or null for a crop, tile or rotation.
function placement(n, paint, w, h) {
  const mode = paint.imageScaleMode ?? 'STRETCH'
  if (mode === 'TILE' || !isId(paint.transform) || (paint.rotation ?? 0) !== 0) return null
  let sx = n.size.x / w
  let sy = n.size.y / h
  if (mode === 'FILL') sx = sy = Math.max(sx, sy)
  if (mode === 'FIT') sx = sy = Math.min(sx, sy)
  const ox = (n.size.x - w * sx) / 2
  const oy = (n.size.y - h * sy) / 2
  return { m00: 1 / sx, m01: 0, m02: -ox / sx, m10: 0, m11: 1 / sy, m12: -oy / sy }
}

// The cut in a file, against the image with the given hash: what the file holds and what shows of the image.
export function cutOf(path, imageHash) {
  const f = readFig(path)
  const image = f.nodes.find((n) => hex(f.imageFill(n)?.image.hash ?? []) === imageHash)
  if (!image) return { f, image: null }
  const bytes = f.files.get(imageHash)
  if (!bytes) return { f, image, problem: 'the photo is missing from the file' }
  if (createHash('sha1').update(bytes).digest('hex') !== imageHash) return { f, image, problem: 'the photo was changed (its bytes do not match its hash)' }
  const [w, h] = pixels(bytes)
  const paint = f.imageFill(image)
  const place = placement(image, paint, w, h)
  if (!place) return { f, image, problem: 'the photo was cropped, tiled or rotated inside its layer' }
  const T = mul(place, inv(f.world(image)))
  const { a: shown, masks } = scope(f, image, T, w, h)
  // The photo's layer, its own opacity, and any fill of that layer painted above the image.
  const fills = image.fillPaints
  times(shown, scaled(raster(rect(image.size), place, w, h), (image.visible === false ? 0 : (image.opacity ?? 1)) * paintAlpha(paint) * (1 - alphaOf(fills.slice(fills.indexOf(paint) + 1)))))
  // Layers painted above the photo on its page cover it.
  let page = image
  while (f.parent(page) && page.type !== 'CANVAS') page = f.parent(page)
  const order = []
  const walk = (n) => {
    order.push(n)
    for (const c of f.kids(n)) walk(c)
  }
  walk(page)
  for (const o of order.slice(order.indexOf(image) + 1)) {
    if (o.mask === true || !chain(f, o)) continue
    const m = mul(T, f.world(o))
    const own = clips(o) && !o.fillGeometry?.length ? scaled(raster(rect(o.size), m, w, h), alphaOf(o.fillPaints) * (o.opacity ?? 1)) : paints(f, o, m, w, h)
    if (!own.some((v) => v > 0)) continue
    times(own, scope(f, o, T, w, h).a)
    times(shown, own.map((v) => 1 - v))
  }
  const vectors = f.nodes.filter((n) => n.type === 'VECTOR' && n.visible !== false)
  const network = masks[0] && f.blobs[masks[0].vectorData?.vectorNetworkBlob]?.bytes
  return {
    f,
    image,
    size: [w, h],
    closed: vectors.some((n) => alphaOf(n.fillPaints) > 0 && shapes(f, n, 'fillGeometry').length),
    masked: masks.length > 0,
    points: network ? Buffer.from(network).readUInt32LE(0) : null,
    shown,
  }
}

// Area and IoU of maps of 0 to 1 (fuzzy: the sum of the smaller over the sum of the larger), equal to the usual ones
// on plain masks.
export const area = (m) => m.reduce((s, v) => s + v, 0)
export function iou(a, b) {
  let i = 0
  let u = 0
  for (let k = 0; k < a.length; k++) {
    i += Math.min(a[k], b[k])
    u += Math.max(a[k], b[k])
  }
  return u ? i / u : 0
}
// The edge of a map: the pixels more than half shown with a 4-neighbour that is not (outside the image counts as not).
export function edge(m, w, h) {
  const on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x] > 0.5
  const e = []
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on(x, y) && !(on(x - 1, y) && on(x + 1, y) && on(x, y - 1) && on(x, y + 1))) e.push(y * w + x)
  return e
}
// The boundary F-measure (as in the DAVIS segmentation benchmark): the share of each edge within tol pixels of the
// other's, precision and recall, joined by their harmonic mean. 1 for the same outline, 0 when no edge is near.
export function boundaryF(a, b, w, h, tol = 2) {
  const ea = edge(a, w, h)
  const eb = edge(b, w, h)
  if (!ea.length || !eb.length) return 0
  const near = (from, to) => {
    const hit = new Uint8Array(w * h)
    for (const i of to) {
      const x = i % w
      const y = (i - x) / w
      for (let dy = -tol; dy <= tol; dy++)
        for (let dx = -tol; dx <= tol; dx++)
          if (dx * dx + dy * dy <= tol * tol && x + dx >= 0 && y + dy >= 0 && x + dx < w && y + dy < h) hit[(y + dy) * w + x + dx] = 1
    }
    return from.filter((i) => hit[i]).length / from.length
  }
  const p = near(ea, eb)
  const r = near(eb, ea)
  return p + r ? (2 * p * r) / (p + r) : 0
}
export { hex }
