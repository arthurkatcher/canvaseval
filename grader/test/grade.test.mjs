// The grader against task box-01's own files: each reference scored against the other must reach 1.0 (a broken task,
// not a weak agent, fails this), the untouched start file gets only the 0.1 for opening, and a file that is not a .fig
// scores 0. Edited answers and cheats: answers.test.mjs.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { grade, loadTask } from '../grade.mjs'

for (const [group, ids] of Object.entries(JSON.parse(readFileSync('tasks.json', 'utf8')).groups)) for (const id of ids) {
  const task = loadTask(join('tasks', group, id))
  test(`${id}: each reference passes when graded against the others`, () => {
    if (task.references.length < 2) return
    for (const r of task.references) {
      const g = grade(task, join(task.dir, r), { references: task.references.filter((x) => x !== r) })
      assert.equal(g.pass, true, JSON.stringify(g))
      assert.ok(g.score >= 0.99, JSON.stringify(g))
    }
  })
  test(`${id}: the start file scores only for opening`, () => {
    const g = grade(task, join(task.dir, task.start))
    assert.deepEqual(g.parts, { opens: 0.1, closed_path: 0, mask: 0, match: 0, edge: 0 })
    assert.equal(g.pass, false)
  })
  test(`${id}: a file that is not a .fig scores 0`, () => {
    const g = grade(task, join(task.dir, 'task.json'))
    assert.equal(g.score, 0)
    assert.match(g.fail, /does not open/)
  })
}

// A real answer saved by Figma: the dry run of 2026-11-29, cut on a Kubi screen through MCP (10 Pen points, a 1 px
// stroke left on). It must keep passing, so a change to the grader or a Figma update shows up here.
test('box-01: the dry run, saved by Figma, passes', () => {
  const g = grade(loadTask('tasks/cutout/box-01'), 'grader/test/answers/box-01-dry-run.fig')
  assert.equal(g.pass, true, JSON.stringify(g))
  assert.ok(g.score >= 0.98, JSON.stringify(g))
})

// A real agent's answer saved by Figma: Claude Opus 5.5 in Devin CLI on 2026-11-29, offered only screenshot, zoom, act
// and wait, zoomed the canvas to 218% and drew 10 points (IoU 0.993, edge 0.987).
test('box-01: Claude Opus 5.5, saved by Figma, passes', () => {
  const g = grade(loadTask('tasks/cutout/box-01'), 'grader/test/answers/box-01-claude-opus.fig')
  assert.equal(g.pass, true, JSON.stringify(g))
  assert.ok(g.score >= 0.98 && g.points === 10, JSON.stringify(g))
})

// A real wrong answer saved by Figma: Holo4-27B on 2026-11-29 drew a closed, filled 6-point path, grouped it with the
// photo and set it as the mask while it was still above the photo, so it masks nothing and the whole photo shows.
test('box-01: a mask above the photo, saved by Figma, scores only the path', () => {
  const g = grade(loadTask('tasks/cutout/box-01'), 'grader/test/answers/box-01-holo-mask-above.fig')
  assert.equal(g.pass, false, JSON.stringify(g))
  assert.deepEqual(g.parts, { opens: 0.1, closed_path: 0.1, mask: 0, match: 0, edge: 0 }, JSON.stringify(g))
})

// The same answer with only its path moved below the photo (an edit of Figma's file): the mask now works and IoU is
// 0.928, but 6 points miss the lid step and only 23% of the edge lies within 2 px of the designer's, so it fails.
test('box-01: a rough 6-point outline as the mask fails on the edge', () => {
  const g = grade(loadTask('tasks/cutout/box-01'), 'grader/test/answers/box-01-holo-outline-below.fig')
  assert.equal(g.pass, false, JSON.stringify(g))
  assert.equal(g.parts.mask, 0.1, JSON.stringify(g))
  assert.ok(g.edge_f < 0.3 && g.iou > 0.9, JSON.stringify(g))
})

// Real answers saved by Figma on the 6-point tasks: Claude Sonnet 5.5 in Devin CLI on 2026-11-30, offered only
// screenshot, zoom, act and wait. On box-02 its top corner sits 7 px off the designer's (edge 0.80, still a pass); on
// box-03 every edge pixel lies within 2 px of hers.
test('box-02: Claude Sonnet 5.5, saved by Figma, passes', () => {
  const g = grade(loadTask('tasks/cutout/box-02'), 'grader/test/answers/box-02-claude-sonnet.fig')
  assert.equal(g.pass, true, JSON.stringify(g))
  assert.ok(g.score >= 0.92 && g.points === 6, JSON.stringify(g))
})

test('box-03: Claude Sonnet 5.5, saved by Figma, passes', () => {
  const g = grade(loadTask('tasks/cutout/box-03'), 'grader/test/answers/box-03-claude-sonnet.fig')
  assert.equal(g.pass, true, JSON.stringify(g))
  assert.ok(g.score >= 0.99 && g.points === 6, JSON.stringify(g))
})

// Real answers saved by Figma from Holo4-27B (H Company) on 2026-11-30, through Kubi's Holo arm with only screenshot,
// zoom, act and wait: the best kept trial on each task, all close and all short of a pass. Holo4 placed every corner
// on box-04 but about 3 px off where a pass needs about 2; on box-01 it skipped the lid's steps; on box-03 it missed
// the pale top-left corner. box-02's file was saved by hand after Figma's CAPTCHA; the drawing is Holo4's.
for (const [id, score, points] of [['box-01', 0.868, 8], ['box-02', 0.801, 6], ['box-03', 0.812, 6], ['box-04', 0.867, 6]]) {
  test(`${id}: Holo4-27B, saved by Figma, scores ${score} and fails`, () => {
    const g = grade(loadTask(`tasks/cutout/${id}`), `grader/test/answers/${id}-holo4.fig`)
    assert.equal(g.pass, false, JSON.stringify(g))
    assert.ok(Math.abs(g.score - score) < 0.002 && g.points === points, JSON.stringify(g))
  })
}

// Holo4-27B's pass on box-05 (red cube) on 2026-12-01, same arm, temperature 0.3: six points, IoU 0.981, edge 0.941.
// Figma asked for a CAPTCHA at Save local copy; Holo4 solved it and saved the file itself.
test('box-05: Holo4-27B, saved by Figma, passes', () => {
  const g = grade(loadTask('tasks/cutout/box-05'), 'grader/test/answers/box-05-holo4.fig')
  assert.equal(g.pass, true, JSON.stringify(g))
  assert.ok(Math.abs(g.score - 0.972) < 0.002 && g.points === 6, JSON.stringify(g))
})
