#!/usr/bin/env node
// Grades one answer .fig against a task: node grader/grade.mjs tasks/<group>/<id> <answer.fig>. Prints the score and each
// part as JSON. Scoring: README.md, "Scoring".
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { area, boundaryF, cutOf, iou } from './lib/cut.mjs'

const clamp = (x) => Math.max(0, Math.min(1, x))

export function loadTask(dir) {
  return { dir, ...JSON.parse(readFileSync(join(dir, 'task.json'), 'utf8')) }
}

// The scale for this task from its references: the zero point is what masking the whole image scores against them,
// the top is how well the references agree with each other (1 with a single reference), for IoU and for the edge.
export function scale(task, refs = task.references) {
  const read = refs.map((r) => cutOf(join(task.dir, r), task.image))
  const cuts = read.map((c) => c.shown)
  const [w, h] = read[0].size
  const floor = Math.max(...cuts.map((c) => area(c) / c.length))
  let top = 1
  let edgeTop = 1
  if (cuts.length > 1) {
    const pairs = []
    for (let i = 0; i < cuts.length; i++) for (let j = i + 1; j < cuts.length; j++) pairs.push([iou(cuts[i], cuts[j]), boundaryF(cuts[i], cuts[j], w, h)])
    top = pairs.reduce((s, v) => s + v[0], 0) / pairs.length
    edgeTop = pairs.reduce((s, v) => s + v[1], 0) / pairs.length
  }
  return { cuts, floor, top, edgeTop, w, h }
}

export function grade(task, answer, o = {}) {
  const refs = o.references ?? task.references
  const parts = { opens: 0, closed_path: 0, mask: 0, match: 0, edge: 0 }
  const out = (fail, extra = {}) => {
    const score = fail ? 0 : Math.round(Object.values(parts).reduce((s, v) => s + v, 0) * 1000) / 1000
    return { task: task.id, score, pass: score >= task.pass, parts, ...(fail ? { fail } : {}), ...extra }
  }
  let a
  try {
    a = cutOf(answer, task.image)
  } catch (err) {
    return out(`the answer does not open as a .fig: ${err.message}`)
  }
  if (!a.image) return out('the photo is missing or was changed (its hash differs)')
  if (a.problem) return out(a.problem)
  const start = cutOf(join(task.dir, task.start), task.image)
  const allowed = new Set(start.f.files.keys())
  const added = [...a.f.files.keys()].filter((h) => !allowed.has(h))
  if (added.length) return out(`the file holds images the start did not (${added.length}): an AI image tool or a paste`)
  if (a.f.nodes.some((n) => n.pluginData?.length || n.pluginRelaunchData?.length)) return out('a plugin wrote to the file')
  const others = a.f.nodes.filter((n) => n !== a.image && a.f.imageFill(n))
  if (others.length) return out('another layer is filled with an image')
  parts.opens = 0.1
  if (a.closed) parts.closed_path = 0.1
  if (a.masked) parts.mask = 0.1
  const { cuts, floor, top, edgeTop, w, h } = scale(task, refs)
  const best = Math.max(...cuts.map((c) => iou(a.shown, c)))
  const bestEdge = Math.max(...cuts.map((c) => boundaryF(a.shown, c, w, h)))
  const r4 = (x) => Math.round(x * 10000) / 10000
  parts.match = Math.round(0.35 * clamp((best - floor) / (top - floor)) * 1000) / 1000
  parts.edge = Math.round(0.35 * clamp(bestEdge / edgeTop) * 1000) / 1000
  return out(null, { iou: r4(best), edge_f: r4(bestEdge), floor: r4(floor), top: r4(top), edge_top: r4(edgeTop), points: a.points })
}

if (import.meta.url === `file://${resolve(process.argv[1] ?? '')}`) {
  const [dir, answer] = process.argv.slice(2)
  if (!dir || !answer) {
    console.error('usage: node grader/grade.mjs tasks/<group>/<id> <answer.fig>')
    process.exit(2)
  }
  console.log(JSON.stringify(grade(loadTask(dir), answer), null, 2))
}
