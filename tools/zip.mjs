// Reads and writes the zip a .fig is, keeping each entry's compression.
import zlib from 'node:zlib'

export function readZip(b) {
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
export function writeZip(entries) {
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

