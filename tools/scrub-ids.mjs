// Blanks the Figma account ids a .fig carries (each layer's editInfo.userId and createdUserId) in place:
// node tools/scrub-ids.mjs <file.fig> ... Each id is overwritten with zeros of the same length inside canvas.fig, so
// nothing else in the file moves, and the photo's bytes and hash are untouched. Run it on every .fig before committing.
import { readFileSync, writeFileSync } from 'node:fs'
import zlib from 'node:zlib'
import { parseFig } from 'openfig-core'

const ZSTD = Buffer.from('28b52ffd', 'hex')
function readZip(b) {
  let e = b.length - 22
  while (b.readUInt32LE(e) !== 0x06054b50) e--
  const n = b.readUInt16LE(e + 10), out = []
  for (let i = 0, p = b.readUInt32LE(e + 16); i < n; i++) {
    const method = b.readUInt16LE(p + 10), size = b.readUInt32LE(p + 20), nl = b.readUInt16LE(p + 28)
    const xl = b.readUInt16LE(p + 30), cl = b.readUInt16LE(p + 32), at = b.readUInt32LE(p + 42), name = b.toString('utf8', p + 46, p + 46 + nl)
    const start = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28), raw = b.subarray(start, start + size)
    out.push({ name, method, data: method === 8 ? zlib.inflateRawSync(raw) : Buffer.from(raw) })
    p += 46 + nl + xl + cl
  }
  return out
}
function writeZip(entries) {
  const locals = [], centrals = []
  let off = 0
  for (const { name, method, data } of entries) {
    const body = method === 8 ? zlib.deflateRawSync(data) : data, nb = Buffer.from(name), crc = zlib.crc32(data)
    const h = Buffer.alloc(30)
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(method, 8); h.writeUInt32LE(0x21, 10)
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(nb.length, 26)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(method, 10); c.writeUInt32LE(0x21, 12)
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(nb.length, 28); c.writeUInt32LE(off, 42)
    locals.push(h, nb, body); centrals.push(c, nb); off += 30 + nb.length + body.length
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16)
  return Buffer.concat([...locals, cd, end])
}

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
