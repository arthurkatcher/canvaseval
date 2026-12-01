// Renders a trial's screen recording into a replay: each turn's action and a line of the agent's reasoning as captions,
// a ring where each click landed, and the grade on the last frame. Needs ffmpeg with libass.
//
//   node replay/replay.mjs <trial dir> [--grade grade.json] [--speed 2] [--out replay.mp4]
//
// The trial dir holds screen.mp4, rec-start (the recording's start, epoch seconds) and agent-transcript.jsonl, whose
// lines carry ts (epoch seconds). A click ring is placed from Holo's own point (holo_input, on the 0-1000 grid over the
// image it saw: the whole screen, or the square the init line names), else from the input's grid point.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ACT = /act$/
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '...' : s)
const firstSentences = (s, n) => clip(s.replace(/\s+/g, ' ').trim(), n)

function describe(a) {
  const mods = a.modifiers?.length ? a.modifiers.join('+') + '+' : ''
  if (a.type === 'click') return `${mods}click ${a.element ?? `${a.x},${a.y}`}${a.count > 1 ? ` x${a.count}` : ''}`
  if (a.type === 'key') return `key ${a.keys}`
  if (a.type === 'scroll') return `${mods}scroll ${(a.dy ?? 0) > 0 ? 'down' : 'up'} ${Math.abs(a.dy ?? a.amount ?? 0)}`
  if (a.type === 'type') return `type "${clip(a.text ?? '', 30)}"`
  if (a.type === 'drag') return `drag ${(a.path ?? []).map((p) => p.join(',')).join(' > ')}`
  return a.type
}

// One entry per assistant turn: when it was sent, what it did, a line of its reasoning, and its click points.
export function turns(lines, square = null) {
  const out = []
  for (const d of lines) {
    if (d.type !== 'assistant' || typeof d.ts !== 'number') continue
    const content = d.message?.content ?? []
    const think = content.find((c) => c.type === 'thinking')?.thinking ?? content.find((c) => c.type === 'text')?.text ?? ''
    const did = []
    const clicks = []
    for (const c of content.filter((c) => c.type === 'tool_use')) {
      const name = c.name.replace(/^mcp__\w+__/, '')
      const input = c.input ?? {}
      const own = c.holo_input
      if (name === 'update_plan') did.push('updates its plan')
      else if (name === 'answer') did.push(`answers "${clip(String(input.content ?? ''), 40)}"`)
      else if (ACT.test(name)) {
        // Holo's own call: a flat one (holo_tool) is one action, a batch has its actions on the grid
        const acts = c.holo_tool && own ? [{ ...own, type: c.holo_tool === 'hotkey' ? 'key' : c.holo_tool }] : (own ?? input).actions ?? []
        for (const a of acts) {
          did.push(describe(a))
          if (a.type === 'click' && Number.isFinite(a.x) && Number.isFinite(a.y)) clicks.push([a.x, a.y])
        }
      } else did.push(name)
    }
    out.push({ ts: d.ts, did: did.join(', ') || 'thinks', think: firstSentences(think, 170), clicks })
  }
  return out.map((t, i) => ({ ...t, n: i + 1 }))
}

const assTime = (s) => {
  const cs = Math.max(0, Math.round(s * 100))
  const h = Math.floor(cs / 360000)
  const m = Math.floor((cs % 360000) / 6000)
  const sec = Math.floor((cs % 6000) / 100)
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`
}
const esc = (s) => s.replace(/\\/g, '/').replace(/[{}]/g, (c) => (c === '{' ? '(' : ')')).replace(/\n/g, ' ')
// A circle of radius r in ASS drawing commands, drawn as a ring by the Ring style's border.
const circle = (r) => {
  const k = 0.5523 * r
  return `m ${r} 0 b ${r} ${k} ${k} ${r} 0 ${r} b ${-k} ${r} ${-r} ${k} ${-r} 0 b ${-r} ${-k} ${-k} ${-r} 0 ${-r} b ${k} ${-r} ${r} ${-k} ${r} 0`
}

// The captions as an ASS file, in the recording's own time (seconds from its start).
export function ass({ list, start, end, size: [w, h], title, grade, speed = 1, square = null }) {
  const f = Math.round(h / 36)
  const lines = [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${w}`, `PlayResY: ${h}`, 'WrapStyle: 0', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, Alignment, MarginL, MarginR, MarginV, BorderStyle, Outline, Shadow',
    `Style: Top,DejaVu Sans,${f},&H00FFFFFF,&H00000000,&HA0000000,1,7,${f},${f},${Math.round(f / 2)},3,${Math.round(f / 4)},0`,
    `Style: Think,DejaVu Sans,${Math.round(f * 0.75)},&H00E0E0E0,&H00000000,&HA0000000,0,1,${f},${f},${Math.round(f / 2)},3,${Math.round(f / 4)},0`,
    `Style: Card,DejaVu Sans,${f * 2},&H00FFFFFF,&H00000000,&HC0000000,1,5,${f},${f},0,3,${f},0`,
    `Style: Ring,DejaVu Sans,10,&HFF000000,&H003030FF,&H00000000,0,5,0,0,0,1,${Math.max(3, Math.round(h / 270))},0`, '',
    '[Events]', 'Format: Layer, Start, End, Style, Text',
  ]
  const ev = (a, b, style, text, layer = 0) => lines.push(`Dialogue: ${layer},${assTime(a)},${assTime(b)},${style},${text}`)
  list.forEach((t, i) => {
    const a = t.ts - start
    const b = (list[i + 1]?.ts ?? end) - start
    if (b <= 0) return
    const clock = `${Math.floor(a / 60)}:${String(Math.floor(a % 60)).padStart(2, '0')}`
    ev(a, b, 'Top', `${esc(`${title}   turn ${t.n}/${list.length}   ${clock}`)}\\N${esc(clip(t.did, 110))}`)
    if (t.think) ev(a, b, 'Think', esc(t.think))
    for (const [x, y] of t.clicks) {
      const [px, py] = square ? [square[0] + Math.round((x / 1000) * square[2]), square[1] + Math.round((y / 1000) * square[2])]
        : [Math.round((x / 1000) * w), Math.round((y / 1000) * h)]
      ev(a + 0.3, a + 1.8, 'Ring', `{\\an5\\pos(${px},${py})\\p1}${circle(Math.round(h / 40))}{\\p0}`, 1)
    }
  })
  if (grade) {
    const verdict = grade.pass ? 'PASS' : 'FAIL'
    const text = `${grade.task}: ${grade.score.toFixed(3)} ${verdict}\\N{\\fs${f}}IoU ${grade.iou}   edge ${grade.edge_f}   ${grade.points} points   pass at 0.9`
    ev(end - start, end - start + 5 * speed, 'Card', text, 2)
  }
  return lines.join('\n') + '\n'
}

function main() {
  const args = process.argv.slice(2)
  const dir = args[0]?.startsWith('--') ? null : args[0]
  const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d)
  if (!dir) throw new Error('usage: node replay/replay.mjs <trial dir> [--grade grade.json] [--speed 2] [--out replay.mp4]')
  const video = join(dir, 'screen.mp4')
  const tr = ['agent-transcript.jsonl', 'transcript.jsonl'].map((f) => join(dir, f)).find(existsSync)
  if (!existsSync(video) || !tr) throw new Error(`${dir} needs screen.mp4 and agent-transcript.jsonl`)
  const start = Number(readFileSync(join(dir, 'rec-start'), 'utf8'))
  const lines = readFileSync(tr, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  const init = lines.find((d) => d.type === 'system')
  const square = init?.square ?? null
  const list = turns(lines, square)
  const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', video])
  const info = JSON.parse(probe)
  const size = [info.streams[0].width, info.streams[0].height]
  const end = start + Number(info.format.duration)
  const grade = opt('--grade') ? JSON.parse(readFileSync(opt('--grade'), 'utf8')) : null
  const title = `${dir.replace(/\/$/, '').split('/').pop()}   ${init?.model ?? ''} ${init?.effort ?? ''}`.trim()
  const subs = join(dir, 'replay.ass')
  const speed = Number(opt('--speed', '2'))
  writeFileSync(subs, ass({ list, start, end, size, title, grade, speed, square }))
  const out = opt('--out', join(dir, 'replay.mp4'))
  const vf = [`tpad=stop_mode=clone:stop_duration=${(grade ? 5 : 1) * speed}`, `ass=${subs}`, `setpts=PTS/${speed}`, 'scale=1280:-2'].join(',')
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-vf', vf, '-r', String(Math.round(10 * speed)), '-c:v', 'libx264', '-preset', 'medium', '-crf', '26', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', out], { stdio: 'inherit' })
  console.log(out)
}

if (import.meta.url === `file://${process.argv[1]}`) main()
