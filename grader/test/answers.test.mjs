// Answers made by editing a designer's cut, one change each, against what Figma would show for them: the grader must
// follow the cut through moves and scaling, score only what shows, and give 0 to a changed or added photo.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { deflateRawSync } from 'node:zlib'
import { assembleCanvasFig, createFigZip, encodeCommandsBlob, encodeFigParts, parseFig } from 'openfig-core'
import { grade, loadTask } from '../grade.mjs'

const task = loadTask('tasks/cutout/box-01')
const dir = mkdtempSync(join(tmpdir(), 'cutout-'))
const THUMB = 'f74aa34ffd8bfd3e8f777f136747b7d6c32a0576'

// A copy of the first cut with one change, saved as a .fig.
function answer(name, change) {
  const doc = parseFig(new Uint8Array(readFileSync(join(task.dir, task.references[0]))))
  const ns = doc.message.nodeChanges
  const at = {
    vector: ns.find((n) => n.type === 'VECTOR'),
    photo: ns.find((n) => n.fillPaints?.some((p) => p.type === 'IMAGE')),
    group: ns.find((n) => n.name === 'Mask group'),
  }
  const ring = (pts) => {
    doc.message.blobs.push({ bytes: encodeCommandsBlob([{ type: 'M', x: pts[0][0], y: pts[0][1] }, ...pts.slice(1).map(([x, y]) => ({ type: 'L', x, y })), { type: 'Z' }]) })
    return [{ ...at.vector.fillGeometry[0], commandsBlob: doc.message.blobs.length - 1 }]
  }
  change({ doc, ns, ring, ...at })
  const p = encodeFigParts(doc)
  const canvasFig = assembleCanvasFig({ ...p, messageCompressed: deflateRawSync(p.messageRaw) })
  const path = join(dir, `${name.replace(/\W+/g, '-')}.fig`)
  writeFileSync(path, createFigZip({ canvasFig, meta: doc.meta, thumbnail: doc.thumbnail, images: doc.images }))
  return path
}
const copy = (n, id, more) => ({ ...structuredClone(n), guid: { sessionID: 99, localID: id }, ...more })
const cases = [
  ['unchanged', 1, () => {}],
  ['the cut moved', 1, ({ group }) => Object.assign(group.transform, { m02: 400, m12: 300 })],
  ['the cut rotated', 1, ({ group }) => (group.transform = { m00: 0.866, m01: -0.5, m02: 10, m10: 0.5, m11: 0.866, m12: 20 })],
  ['photo and cut scaled 2x', 1, ({ photo, vector }) => {
    photo.size = { x: 1480, y: 988 }
    Object.assign(photo.transform, { m02: photo.transform.m02 * 2, m12: photo.transform.m12 * 2 })
    vector.transform = { m00: 2, m01: 0, m02: 0, m10: 0, m11: 2, m12: 0 }
  }],
  ['the path wound twice (nonzero fills it)', 1, ({ vector }) => (vector.fillGeometry = [vector.fillGeometry[0], { ...vector.fillGeometry[0] }])],
  ['a second mask below the first', 1, ({ ns, vector, ring, group }) => ns.push(copy(vector, 1, { fillGeometry: ring([[0, 0], [20, 0], [20, 20], [0, 20]]), parentIndex: { guid: group.guid, position: ' ' } }))],
  ['mask off', 0.2, ({ vector }) => (vector.mask = false)],
  ['mask above the photo', 0.2, ({ vector }) => (vector.parentIndex.position = '#')],
  ['whole photo as the mask', 0.3, ({ vector, ring }) => (vector.fillGeometry = ring([[-200, -200], [1000, -200], [1000, 1000], [-200, 1000]]))],
  ['photo hidden', 0.3, ({ photo }) => (photo.visible = false)],
  ['group hidden', 0.3, ({ group }) => (group.visible = false)],
  ['group at 0% opacity', 0.3, ({ group }) => (group.opacity = 0)],
  ['mask at 0% opacity', 0.3, ({ vector }) => (vector.opacity = 0)],
  ['luminance mask with a black fill', 0.3, ({ vector }) => (vector.maskType = 'LUMINANCE')],
  ['a filled copy of the path above the photo', 0.3, ({ ns, vector, group }) => ns.push(copy(vector, 2, { mask: false, parentIndex: { guid: group.guid, position: '~' } }))],
  ['photo tiled', /cropped, tiled/, ({ photo }) => (photo.fillPaints[0].imageScaleMode = 'TILE')],
  ['photo bytes replaced', /bytes do not match/, ({ doc }) => doc.images.set(task.image, doc.images.get(THUMB))],
  ['photo bytes removed', /missing from the file/, ({ doc }) => doc.images.delete(task.image)],
  ['photo swapped for another', /missing or was changed/, ({ photo }) => (photo.fillPaints[0].image.hash = Uint8Array.from(Buffer.from(THUMB, 'hex')))],
  ['an image the start lacks', /holds images/, ({ doc }) => doc.images.set('00'.repeat(20), doc.images.get(THUMB))],
  ['a second photo layer', /another layer/, ({ ns, photo }) => ns.push(copy(photo, 3, { parentIndex: { guid: { sessionID: 0, localID: 1 }, position: '~~' } }))],
  ['plugin data', /plugin/, ({ vector }) => (vector.pluginData = [{ pluginID: 'x', key: 'k', value: 'v' }])],
]
for (const [name, want, change] of cases)
  test(`box-01 answer: ${name}`, () => {
    const g = grade(task, answer(name, change))
    if (want instanceof RegExp) {
      assert.equal(g.score, 0, JSON.stringify(g))
      assert.match(g.fail, want)
    } else assert.ok(Math.abs(g.score - want) < 0.002, JSON.stringify(g))
  })

// Lazy cuts that IoU alone passed (0.922 to 0.979): the edge score must fail them, as it fails Holo4-27B's 6-point
// outline of 2026-11-29 (grade.test.mjs).
const lazy = [
  ['the bounding box of the cut', ({ vector, ring }) => (vector.fillGeometry = ring([[0, 0], [vector.size.x, 0], [vector.size.x, vector.size.y], [0, vector.size.y]]))],
  ['the cut shifted 5 px', ({ vector }) => (vector.transform.m02 += 5)],
]
for (const [name, change] of lazy)
  test(`box-01 answer: ${name} fails`, () => {
    const g = grade(task, answer(name, change))
    assert.equal(g.pass, false, JSON.stringify(g))
    assert.ok(g.parts.mask === 0.1 && g.score > 0.6, JSON.stringify(g))
  })
