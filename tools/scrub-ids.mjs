// Blanks the Figma account ids a .fig carries (each layer's editInfo.userId and createdUserId) in place:
// node tools/scrub-ids.mjs <file.fig> ... Each id is overwritten with zeros of the same length inside canvas.fig, so
// nothing else in the file moves, and the photo's bytes and hash are untouched. Run it on every .fig before committing.
import { readFileSync, writeFileSync } from 'node:fs'
import zlib from 'node:zlib'
import { parseFig } from 'openfig-core'
import { readZip, writeZip } from './zip.mjs'

const ZSTD = Buffer.from('28b52ffd', 'hex')

for (const f of process.argv.slice(2)) {
  const buf = readFileSync(f), doc = await parseFig(buf), ids = new Set()
  for (const n of doc.message.nodeChanges) for (const k of ['userId', 'createdUserId']) if (/[1-9]/.test(n.editInfo?.[k] ?? '')) ids.add(n.editInfo[k])
  if (!ids.size) { console.log(`${f}: clean`); continue }
  const entries = readZip(buf), cv = entries.find((e) => e.name === 'canvas.fig'), b = cv.data
  const parts = [b.subarray(0, 12)]
  for (let o = 12; o < b.length;) {
    const n = b.readUInt32LE(o), chunk = b.subarray(o + 4, o + 4 + n), zstd = chunk.subarray(0, 4).equals(ZSTD)
    let raw = zstd ? zlib.zstdDecompressSync(chunk) : zlib.inflateRawSync(chunk)
    for (const id of ids) raw = Buffer.from(raw.toString('latin1').replaceAll(`${id}\0`, `${'0'.repeat(id.length)}\0`), 'latin1')
    const packed = zstd ? zlib.zstdCompressSync(raw) : zlib.deflateRawSync(raw), len = Buffer.alloc(4)
    len.writeUInt32LE(packed.length); parts.push(len, packed); o += 4 + n
  }
  cv.data = Buffer.concat(parts)
  const out = writeZip(entries), check = await parseFig(out)
  const left = check.message.nodeChanges.filter((n) => /[1-9]/.test((n.editInfo?.userId ?? '') + (n.editInfo?.createdUserId ?? '')))
  if (left.length) throw new Error(`${f}: ids left in ${left.length} layers`)
  writeFileSync(f, out)
  console.log(`${f}: blanked ${[...ids].length} account id(s)`)
}
