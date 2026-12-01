// Makes a task's start.fig from a designer's reference cut: node tools/make-start.mjs <cut.fig> <start.fig>. The mask
// group and its mask go; the photo moves up to the group's parent at the group's place in the layer order, with the
// group's transform folded into its own, so it sits on the canvas exactly where it was. The photo's bytes, hash and
// layer are untouched, and the thumbnail becomes the photo, so the file shows no cut.
import { readFileSync, writeFileSync } from 'node:fs'
import zlib from 'node:zlib'
import { assembleCanvasFig, encodeFigParts, nodeId, parseFig } from 'openfig-core'
import { readZip, writeZip } from './zip.mjs'

const [src, dst] = process.argv.slice(2)
const buf = readFileSync(src), doc = parseFig(new Uint8Array(buf)), nc = doc.message.nodeChanges
const by = new Map(nc.map((n) => [nodeId(n), n])), pid = (n) => n.parentIndex && nodeId({ guid: n.parentIndex.guid })
const hex = (b) => Buffer.from(b).toString('hex')
const image = nc.find((n) => (n.fillPaints ?? []).some((p) => p.type === 'IMAGE' && p.image?.hash))
const group = by.get(pid(image))
if (!group || group.type !== 'FRAME' || !nc.some((n) => pid(n) === nodeId(group) && n.mask)) throw new Error(`${src}: the photo is not in a mask group`)
const g = group.transform, m = image.transform
image.transform = { m00: g.m00 * m.m00 + g.m01 * m.m10, m01: g.m00 * m.m01 + g.m01 * m.m11, m02: g.m00 * m.m02 + g.m01 * m.m12 + g.m02,
  m10: g.m10 * m.m00 + g.m11 * m.m10, m11: g.m10 * m.m01 + g.m11 * m.m11, m12: g.m10 * m.m02 + g.m11 * m.m12 + g.m12 }
image.parentIndex = { ...group.parentIndex }
const gone = new Set([nodeId(group), ...nc.filter((n) => pid(n) === nodeId(group) && n !== image).map(nodeId)])
doc.message.nodeChanges = nc.filter((n) => !gone.has(nodeId(n)))
const parts = encodeFigParts(doc)
const canvas = assembleCanvasFig({ prelude: parts.prelude, version: parts.version, schemaCompressed: parts.schemaCompressed,
  messageCompressed: zlib.zstdCompressSync(parts.messageRaw), passThrough: parts.passThrough })
const hash = hex(image.fillPaints.find((p) => p.type === 'IMAGE').image.hash)
const entries = readZip(buf).map((e) => e.name === 'canvas.fig' ? { ...e, data: Buffer.from(canvas) }
  : e.name === 'thumbnail.png' ? { ...e, data: readZip(buf).find((x) => x.name === `images/${hash}`).data } : e)
writeFileSync(dst, writeZip(entries))
console.log(`${dst}: removed ${gone.size} layers (${[...gone].map((id) => by.get(id).name).join(', ')}); photo ${hash} kept`)
