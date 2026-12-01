# CanvasEval: notes for coding agents

CanvasEval is a computer-use benchmark: tasks on canvas apps, graded from the file the app saves. The README says what it measures and how a run works; this file says how to change the repository without breaking it.

## Layout

- `tasks.json`: the manifest, each group's task ids.
- `tasks/<group>/<id>/`: `task.json`, `start.fig`, `reference/cut-N.fig`. The references are the answer key.
- `apps/<app>.md`: how the app behaves, sent to the agent with every task in it.
- `grader/`: `grade.mjs` (the command), `lib/cut.mjs` (reads a `.fig` and works out what shows), `test/` (its tests and real answers saved by Figma).
- `replay/`: renders a trial as a video.
- `tools/scrub-ids.mjs`: blanks the Figma account ids in a `.fig`.
- `tools/make-start.mjs`: makes a start file from a designer's cut (drops the mask group, keeps the photo where it sat).

## Commands

```bash
npm ci
npm test                                                   # all tests; CI runs the same
node grader/grade.mjs tasks/cutout/box-01 <answer.fig>     # grade one answer
npm run scrub -- <file.fig> ...                            # before committing any .fig
```

Node 22 or later. `openfig-core` stays pinned at 0.4.1: a newer version can read Figma's private format differently, so bump it only with every test passing.

## Rules

- **Scores must not move by accident.** The tests hold every reference and every real answer to its score. A change that moves one is a grader change: say so in the commit, and update the README's Scoring section in the same commit.
- **A task's files are frozen once published.** Changing a task's instruction, files, limits or scoring raises its `version` in `task.json`, so past results stay comparable.
- **References come from a person.** Never make a reference by script or by an agent's run: it is the answer key. Each task has two cuts made apart, and each must pass against the other.
- **No account data in files.** Every `.fig` goes through `npm run scrub` before it is committed; `grader/test/ids.test.mjs` fails otherwise. No keys, tokens, emails or account names anywhere.
- **The photo is never changed.** The grader checks its hash; a start file must hold the photo exactly as the references do.
- **Answers that count are saved by the app.** Tests built from edited files are fine for edge cases, but a real agent's answer is the file the app saved, kept as it was.
- **Keep the README true.** The task table, results and scoring parts in the README follow the code and the task files; change them together.
