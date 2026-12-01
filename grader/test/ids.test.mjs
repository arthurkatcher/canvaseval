// No .fig in the repository may carry a Figma account id (each layer's editInfo): run `npm run scrub -- <file.fig>`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseFig } from 'openfig-core'

const figs = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? figs(join(d, e.name)) : e.name.endsWith('.fig') ? [join(d, e.name)] : []))
for (const f of [...figs('tasks'), ...figs('grader/test/answers')]) {
  test(`${f} carries no Figma account id`, async () => {
    const doc = await parseFig(readFileSync(f))
    const ids = doc.message.nodeChanges.flatMap((n) => [n.editInfo?.userId, n.editInfo?.createdUserId]).filter((v) => /[1-9]/.test(v ?? ''))
    assert.deepEqual(ids, [])
  })
}
