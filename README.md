# CanvasEval

**Computer-use tasks on canvas apps, graded from the file the app saves.**

Design tools such as Figma draw everything on a canvas, so an agent gets no accessibility tree there: it works from pixels alone, with precise clicks, zoom, shortcuts and layer order. CanvasEval gives the agent a real task in such an app, takes the file the app saves at the end, and grades it from 0 to 1 against a person's own work. The score is exact and repeatable: no screenshot judge, no LLM grader.

[![test](https://github.com/arthurkatcher/canvaseval/actions/workflows/test.yml/badge.svg)](https://github.com/arthurkatcher/canvaseval/actions/workflows/test.yml)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

## Updates

- **2026-12-01:** CanvasEval is public, with its first task group, `cutout` (4 tasks on Figma), the `.fig` grader and its tests.

## Task groups

| Group | App | Tasks | What the agent does |
|---|---|---|---|
| `cutout` | Figma, in the browser | box-01 to box-05 | Cuts one object out of a photo by hand |

**cutout:** the agent gets a Figma file with a photo in it and cuts one object out. It draws a vector shape along the object's outline with the Pen tool, fills it, puts it under the photo, masks the photo with it and saves the file. The grader reads the saved `.fig` and compares the cut with a designer's own two cuts. The tasks climb a ladder: straight edges first, then more points, curves and holes.

| Task | Object | Points | Curves | References agree (IoU) | Whole photo scores |
|---|---|---|---|---|---|
| box-01 | A cardboard box on a table | 11 | no | 0.9965 | 0.392 |
| box-02 | A printed cube box, three faces, on white | 6 | no | 0.9968 | 0.182 |
| box-03 | A white box tilted on one corner, on white | 6 | no | 0.9952 | 0.169 |
| box-04 | A black cube on white | 6 | no | 0.9977 | 0.425 |
| box-05 | A red cube on white | 6 | no | 0.9948 | 0.308 |

The start files of box-02, box-03 and box-04 were made from the designer's first cut in Figma: Ungroup the mask group, delete the path, Save local copy, so the photo and its placement are the ones she cut. box-05's was made from her first cut by `tools/make-start.mjs`, which does the same in the file itself (drops the mask group and its path, keeps the photo where it sat), since Figma now asks for a CAPTCHA at every Save local copy.

## Installation

Needs Node 22.

```bash
git clone https://github.com/arthurkatcher/canvaseval
cd canvaseval
npm ci
npm test
```

The one dependency is [openfig-core](https://github.com/OpenFig-org/openfig-core) 0.4.1 (MIT), which decodes the `.fig` format. Figma calls the format private and changeable, so the version is pinned, and `npm test` fails if a Figma update breaks the reading of the task files.

## Quick start

Grade a file saved by Figma:

```bash
node grader/grade.mjs tasks/cutout/box-01 path/to/answer.fig
```

It prints the score, its parts, the IoU and the edge score as JSON. The test answers are real files saved by Figma, so you can try it right away:

```bash
node grader/grade.mjs tasks/cutout/box-01 grader/test/answers/box-01-claude-opus.fig   # 0.994, a pass
node grader/grade.mjs tasks/cutout/box-01 grader/test/answers/box-01-holo-mask-above.fig   # 0.2, mask above the photo
```

## Running an agent

A run has four steps. Any harness that drives a desktop through screenshots and input can do them.

1. **Setup:** a Linux desktop with Chromium signed in to a Figma account kept for the bench, never a person's own. Figma's free plan is enough. Import the task's `start.fig` into a new draft (Figma's file browser, Import) and open it. The editor opens at 100% with the photo on the canvas and nothing selected: that is the agent's start. On a machine without a GPU, Figma needs Chromium's `--enable-unsafe-swiftshader` to draw.
2. **The agent** gets the task's `instruction`, followed by the app notes in [apps/figma.md](apps/figma.md). It works through the screen only (screenshots, clicks, keys, scrolling), with no shell, no file tools and no access to the page's code, until it says it is done or hits the task's `limits`.
3. **Collect** the newest `.fig` in `answer.folder` written after the run started. Figma's File, Save local copy writes it through the browser's download. A file older than the run, such as the imported `start.fig`, never counts.
4. **Grade:** `node grader/grade.mjs tasks/<group>/<id> <answer.fig>`.

The agent must not use Figma AI, including the editor's Agents panel and the file browser's prompt, plugins or the browser's developer tools. The grader catches what shows in the file (see Scoring); the rest the harness must prevent.

**Replay a run:** `node replay/replay.mjs path/to/trial --grade grade.json` renders a trial as a 1280x720 video, twice as fast as it ran (`--speed`), with each turn's action, a line of the agent's reasoning, a ring where each click landed and the grade on the last frame. The trial folder needs the screen recording as `screen.mp4`, `rec-start` (when the recording started, in epoch seconds) and the agent's transcript as JSON lines, each with a `ts`. It needs ffmpeg with libass.

## Results

**Claude**, one trial each, through Devin CLI, offered only screenshot, zoom, act and wait.

| Model | Task | Score | IoU / edge | Turns, time, cost |
|---|---|---|---|---|
| Claude Opus 5.5 high, 2026-11-29 | box-01 | 0.994 | 0.993 / 0.987 | 15, 106 s, about $0.48 |
| Claude Sonnet 5.5 high, 2026-11-30 | box-02 | 0.928 | 0.990 / 0.802 | 29, 222 s, about $0.41 |
| Claude Sonnet 5.5 high, 2026-11-30 | box-03 | 1.0 | 0.994 / 1.0 | 13, 81 s, about $0.16 |

**Holo4 by H Company**, through Kubi's Holo arm: screenshot, zoom, act and wait, with each click a point on Holo4's own 0 to 1000 grid over a 1280x720 screenshot; 80 turns and 15 minutes a trial. Effort is medium and the temperature H's default, 0.8, unless the table says otherwise; from the evening of 2026-11-30 the trials ran at 0.3 (one at 0.2, two at xhigh effort). The trials also tried several briefs and setups: the full screen, a 1000x1000 window, the canvas zoomed on the object beforehand. The best trial on each task:

| Model | Task | Trials | Passes | Best | Temp | IoU / edge | Turns, time, cost |
|---|---|---|---|---|---|---|---|
| Holo4-27B, 2026-11-29 to 11-30 | box-01 | 32 | 1 | 0.961 | 0.8 | 0.989 / 0.904 | 37, 176 s, about $0.20 |
| Holo4-27B, 2026-11-30 | box-02 | 6 | 0 | 0.801 | 0.3 | 0.955 / 0.482 | 65, 295 s, about $0.32 |
| Holo4-27B, 2026-11-30 | box-03 | 11 | 0 | 0.812 | 0.8 | 0.902 / 0.574 | 32, 138 s, about $0.14 |
| Holo4-27B, 2026-11-30 | box-04 | 8 | 0 | 0.867 | 0.3 | 0.984 / 0.647 | 32, 114 s, about $0.12 |
| Holo4-27B, 2026-12-01 | box-05 | 2 | 1 | 0.972 | 0.3 | 0.981 / 0.941 | 63, 246 s, about $0.28 |
| Holo4-35B-A3B, 2026-11-30 | box-01 | 1 | 0 | none | 0.3 | | 80 turns, 327 s, about $0.27 |

- **Where Holo4 falls short:** in about 1 in 3 closed cuts its y coordinates slip, so the cut is the object's width but only 0.58 to 0.73 of its height. The rest miss small corners (box-01's lid steps, box-03's pale top-left corner) or place every corner 2 to 3 px off, where a pass needs about 2.
- **The files:** the best kept answer on each task is a test, `grader/test/answers/box-0N-holo4.fig`. The box-01 pass (0.961) was lost with the screen it ran on, so box-01's test is the next best, 0.868. box-02's 0.801 was saved by hand after Figma's CAPTCHA; the drawing is Holo4's.
- **box-05 and the CAPTCHA:** both box-05 trials hit Figma's image CAPTCHA at Save local copy, and Holo4 solved it in both and saved the file itself. Its brief only said to save with File > Save local copy. The other trial scored 0.617 (40 turns, 181 s, about $0.20).
- Holo4-35B-A3B ran out of turns before saving a file.

To add a result, open a pull request with the saved `.fig`, its grade and how the agent ran (harness, tools, limits).

## Scoring

| Part | Points |
|---|---|
| The file opens and the photo is unchanged | 0.1 |
| A closed vector shape with a visible fill exists | 0.1 |
| It masks the photo (`mask` on, below the photo in the same group) | 0.1 |
| How much of the designer's cut shows (IoU) | up to 0.35 |
| How closely the edge follows hers (edge score) | up to 0.35 |

- **What shows** is the photo as Figma draws it, from 0 to 1 per pixel in the photo's own pixels, so moving, scaling or rotating the photo and its cut together changes nothing. It follows Figma's rules:
  - A mask applies to the siblings above it until the next mask or mask group; masks on the photo's parents apply too. With no mask, the whole photo shows.
  - An alpha mask lets through its fill's opacity, a luminance mask its fill's brightness, an outline mask its shape.
  - A frame with clip content on clips; a hidden or faded photo, mask or parent hides or fades the photo.
  - Layers painted above the photo cover it, such as a filled copy of the path left on top.
  - The photo's layer is read in Fill, Fit or Stretch mode; a photo cropped, tiled or rotated inside its layer scores 0.
- **The match** is the best IoU against the references (fuzzy where pixels are partly shown), rescaled so that the whole photo scores 0 and the references' agreement with each other scores 1: `0.35 x clamp((iou - floor) / (top - floor))`.
- **The edge** is the best boundary F-measure against the references, as in the DAVIS segmentation benchmark: the share of the answer's edge pixels within 2 px of a reference's edge (precision) and of the reference's within 2 px of the answer's (recall), joined by their harmonic mean, then divided by the references' own agreement: `0.35 x clamp(f / edge_top)`. IoU forgives a thin error along a big shape, so a rectangle around the box has IoU 0.93; its edge score is 0.22, so it fails.
- **What a pass means:** the bench measures how precisely the agent draws, not how well it knows Figma, so the brief carries Figma's behaviour ([apps/figma.md](apps/figma.md)) and the score is what is drawn.
- **Score 0, whatever it looks like:** the file does not open; the photo is missing, swapped, or its bytes no longer match its hash; the file holds an image the start file did not (an AI tool's output or a paste); another layer is filled with an image; or a plugin wrote to the file.
- **Not caught by the file, so the run must watch for it:** Figma AI asked to draw the vector, and pasted SVG paths. The instruction forbids both.

## Task format

The layout follows OSWorld (one folder per task under its group, a JSON task file, a manifest of task ids by group) and cua-bench (a reference solution that must score full marks, and one evaluator that scores the reference, a person and an agent the same way).

```
tasks.json                 the manifest: each group's task ids
apps/<app>.md              how the app behaves, sent with every task in it
tasks/<group>/<id>/
  task.json                the task: instruction, files, limits, pass mark
  start.fig                the file the agent starts from
  reference/cut-N.fig      the designer's cuts, made apart: the answer key
grader/
  grade.mjs                node grader/grade.mjs tasks/<group>/<id> <answer.fig>
  lib/cut.mjs              reads a .fig: the photo, the mask, what shows
  test/                    the grader's tests, and real answers saved by Figma
replay/replay.mjs          a trial as a video
tools/scrub-ids.mjs        blanks the Figma account ids a .fig carries
```

A `task.json`:

| Field | What it is |
|---|---|
| `id`, `version` | The task's name, unique across groups, and its version: a change to its files or scoring raises it |
| `group` | The group it belongs to, and its folder under `tasks/` |
| `app`, `url` | Figma, in the browser |
| `instruction` | What the agent is told, word for word |
| `notes` | How the app behaves, sent after the instruction (`apps/<app>.md`) |
| `start` | The `.fig` imported into a fresh draft before the run |
| `references` | The designer's cuts |
| `image` | The photo's hash, as stored in the `.fig`'s `images/` |
| `answer` | Where the run's `.fig` lands: the newest one in the folder |
| `limits` | Seconds and turns before the run stops |
| `pass` | The score a pass needs |
| `level`, `shape` | How hard: the reference's points, curves, holes |

## Adding a task

1. A photo with one clear object. Put it in a new Figma file at its own size and save it with Save local copy as `tasks/<group>/<id>/start.fig`.
2. A designer cuts the object in a copy of that file and saves it as `reference/cut-1.fig`, then cuts it again from the start file, without looking at the first, as `cut-2.fig`. Two cuts set the top of the scale.
3. Run `npm run scrub -- tasks/<group>/<id>/*.fig tasks/<group>/<id>/reference/*.fig`. Figma writes the editing account's id into every layer; the tests fail on any file that still has one.
4. Write `task.json`; `image` is the photo's hash, the name of its file in the `.fig`'s `images/`.
5. Add the id to its group in `tasks.json` and run `npm test`: each reference must pass against the other.

## FAQ

**Why canvas apps?** Most computer-use benchmarks run on apps whose UI an agent can read from the accessibility tree or the DOM. A canvas editor exposes almost nothing: the agent has to see the object, read its corners from pixels, and click within a few pixels of them. That is the skill this benchmark measures.

**Why grade the file and not a screenshot?** The saved file says exactly what the agent drew, as vectors and layers. A screenshot can look right while the mask is wrong, and a picture judge can be fooled; the file can't.

**Does the agent need to know Figma?** No. The app notes tell it how Figma behaves, so the score measures how precisely it draws, not how well it knows the app.

## Known limitations

- **Figma asks for a CAPTCHA at Save local copy.** Since 2026-11-30 the bench's account gets one on every save, so runs can't go unattended. The plan is to run `cutout` on an open-source editor hosted on the desktop itself, with no account and no CAPTCHA. It needs its own start files and references, a reader for its file format, and a check that its canvas really gives the agent no accessibility tree.
- **Figma's terms.** Figma's Acceptable Use Policy, section 2, bans using the service "to generate synthetic data". Read it before running at scale.
- **Checked mostly on edited files.** The real answers saved by Figma (the dry run, Claude Opus 5.5 on box-01, Claude Sonnet 5.5 on box-02 and box-03, Holo4-27B on all five tasks and its mask above the photo) are tests. Which frames clip, what a hidden mask does, and whether Save local copy ever adds images were taken from Figma's docs and the file format.

## License

The code is under the [Apache License 2.0](LICENSE).

The task photos were collected from the open web as free-to-use images; their authors keep their rights, and they are here only to be cut out in the tasks. If you hold the rights to one and want it credited or removed, open an issue.

Figma is a trademark of Figma, Inc. CanvasEval is not affiliated with or endorsed by Figma.

## Citation

```bibtex
@software{katcher2026canvaseval,
  author = {Katcher, Arthur},
  title = {CanvasEval: computer-use tasks on canvas apps, graded from the saved file},
  year = {2026},
  url = {https://github.com/arthurkatcher/canvaseval}
}
```

## Acknowledgements

The task format borrows from [OSWorld](https://github.com/xlang-ai/OSWorld) and [cua-bench](https://github.com/trycua/cua/tree/main/libs/cua-bench). The edge score is the boundary F-measure of the [DAVIS](https://davischallenge.org) segmentation benchmark. [openfig-core](https://github.com/OpenFig-org/openfig-core) reads the `.fig` files.
