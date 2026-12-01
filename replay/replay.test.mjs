import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ass, turns } from './replay.mjs'

const lines = [
  { type: 'system', subtype: 'init', model: 'holo4-27b', ts: 100 },
  { type: 'assistant', ts: 101, message: { content: [{ type: 'thinking', thinking: 'Zoom in first.' }, { type: 'tool_use', name: 'mcp__kubi__act', input: { actions: [{ type: 'scroll', dy: -5, modifiers: ['ctrl'] }] } }] } },
  { type: 'user', ts: 102, message: { content: [] } },
  { type: 'assistant', ts: 104, message: { content: [{ type: 'tool_use', name: 'mcp__kubi__act', input: { actions: [{ type: 'click', x: 500, y: 250 }, { type: 'click', x: 600, y: 250, modifiers: ['shift'] }] } }] } },
  { type: 'assistant', ts: 106, message: { content: [{ type: 'tool_use', name: 'mcp__kubi__act', holo_tool: 'click', holo_input: { x: 250, y: 500 }, input: { actions: [{ type: 'click', x: 320, y: 360 }] } }] } },
  { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'answer', input: { content: 'DONE' } }] } },
]

test('turns: one per assistant line with a ts, actions described, click points kept on the grid', () => {
  const t = turns(lines)
  assert.equal(t.length, 3)
  assert.deepEqual(t.map((x) => x.did), ['ctrl+scroll up 5', 'click 500,250, shift+click 600,250', 'click 250,500'])
  assert.deepEqual(t[2].clicks, [[250, 500]], 'a flat call is placed from Holo\'s grid point, not the pixels the arm sent')
  assert.equal(t[0].think, 'Zoom in first.')
  assert.deepEqual(t[1].clicks, [[500, 250], [600, 250]])
})

test('ass: captions in the recording time, rings at the clicks in video pixels, the grade at the end', () => {
  const s = ass({ list: turns(lines), start: 100, end: 110, size: [1920, 1080], title: 'trial-x', grade: { task: 'box-01', score: 0.961, pass: true, iou: 0.99, edge_f: 0.9, points: 8 } })
  assert.match(s, /Dialogue: 0,0:00:01\.00,0:00:04\.00,Top,trial-x {3}turn 1\/3 {3}0:01\\Nctrl\+scroll up 5/)
  assert.match(s, /Ring,\{\\an5\\pos\(960,270\)\\p1\}m 27 0/)
  assert.match(s, /Ring,\{\\an5\\pos\(1152,270\)/)
  assert.match(s, /Dialogue: 2,0:00:10\.00,0:00:15\.00,Card,box-01: 0\.961 PASS/)
  assert.doesNotMatch(s, /\{[^\\}]*\{/)
})

test('ass: with a square, rings land in it', () => {
  const s = ass({ list: [{ ts: 101, n: 1, did: 'click', think: '', clicks: [[500, 500]] }], start: 100, end: 110, size: [1920, 1080], title: 't', square: [460, 40, 1000] })
  assert.match(s, /\\pos\(960,540\)/)
})
