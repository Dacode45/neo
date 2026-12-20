# The story bible checker

A script that runs on your PC beside NEO. When you save a chapter, it has Claude read that chapter into facts. Then it has Claude compare that chapter and its facts with the few facts of other chapters that they touch, and with up to 60 world rules. No call sees the whole book. NEO shows the results in the Notes tab, under Story Bible.

It is not part of the NEO app. NEO works without it.

## What you need

- Node.js, and this repository with `npm install` done.
- The Claude CLI, signed in. Run `claude --version` to see that it is there. Each call counts against your Claude plan.
- A book with a `bible` folder inside its book folder. The script ignores every other book. An empty folder is enough.

## Commands

Run these in the repository folder.

| Command | What it does |
|---|---|
| `npm run bible:watch -- --library "<folder>"` | Runs until you stop it. It looks for changed chapters every 30 seconds. |
| `npm run bible:once -- --library "<folder>"` | Does all the waiting work now, then ends. It does not wait for a chapter to be quiet, and it tries failed chapters again. |
| `npm run bible:audit -- --library "<folder>" --book <book folder name>` | Does the waiting work, then compares every chapter again with nothing left out. This takes many calls. If it meets the daily limit, run it again the next day and it goes on. |
| `npm run bible:status -- --library "<folder>"` | Prints what is checked, what waits and what failed. It makes no call. |
| `npm run bible:stop` | Stops the script within a few seconds. Ctrl+C in its window also works. |
| `npm run bible:eval` | Measures the checker on an invented book. See below. |

`<folder>` is your NEO library, the folder that holds the `book-…` folders.

You can stop the script at any time. It writes a file whole or not at all, and the next run does the lost work again.

## When a chapter is read

The script reads a chapter when its file did not change for five minutes. **Check Continuity** in NEO skips that wait. A chapter whose words did not change is not read again.

A call that fails is tried again after 1, 5 and 30 minutes. Then the script leaves the chapter until you change it, pick **Check Continuity**, or run `npm run bible:once`. A usage limit of your plan stops all work for an hour.

## Settings

Put them in `%LOCALAPPDATA%\neo-bible\config.json`. Each one is optional.

```json
{
  "library": "C:\\Users\\me\\Documents\\NEO Library",
  "model": "sonnet",
  "passes": 2,
  "quietMinutes": 5,
  "maxCallsPerDay": 200,
  "maxBudgetUsd": 0.5
}
```

- `library`: then you can leave `--library` out.
- `passes`: how many times Claude reads each chapter. Each read finds facts that the others miss.
- `maxCallsPerDay`: a first read of a book takes three or more calls for each chapter.
- `maxBudgetUsd`: the most that one call may cost, at list prices.

The same folder holds `log.txt`, the lock and the eval reports. The log holds file names, counts and errors, and no text of yours. To use another folder, set the environment variable `NEO_BIBLE_HOME`.

## Start it with Windows

Nothing starts by itself unless you set it up.

1. Set `library` in `config.json`.
2. Press Win+R, type `shell:startup` and press Enter. A folder opens.
3. Hold Alt and drag `scripts\bible-ai\start.cmd` into that folder. This makes a shortcut.
4. Open the shortcut's Properties and set **Run** to **Minimized**.

To undo this, delete the shortcut.

## What it can and cannot write

It writes three things, all in the book's `bible` folder:

- `bible/found/<chapter>.json`: the facts of one chapter,
- `bible/checks/<chapter>.json`: what the comparison found. `_writer` stands for your own facts and rules, and `_audit` for the audit,
- `bible/status.json`: what it is doing.

It never writes a chapter, `book.json`, or a table that you or NEO keep (`entities.csv`, `facts.csv`, `rules.csv` and the rest). One function makes every change in a library, and it refuses any other name.

Claude gets no tools in these calls, so it cannot open a file or reach the network. A quote that is not in the chapter word for word is thrown away.

## Measure it

```
npm run bible:eval -- --runs 1
npm run bible:eval -- --chapters "<folder of .txt or .md files>" --gold "<gold.json>"
```

The first reads the invented book in `scripts/fixtures/bible`. It works in a temporary copy. It prints the planted contradictions that it caught, the false alarms, the calls and the cost. Without `--runs` it reads the book three times. One read of the invented book took 69 calls and $3.10 at list prices on 2026-12-20.

Two runs of the same prompts do not catch the same contradictions: a difference of one or two says nothing. The script counts a catch only when both sides stand in the planted sentences, so also read what it lists as likely.

`gold.json` in that folder shows the format. Reports go to `%LOCALAPPDATA%\neo-bible\eval`, and they hold quotes from the book.

The first reads the invented book in `scripts/fixtures/bible`. It works in a temporary copy. It prints the planted contradictions that it caught, the false alarms, the calls and the cost. Without `--runs` it reads the book three times. `gold.json` in that folder shows the format. Reports go to `%LOCALAPPDATA%\neo-bible\eval`, and they hold quotes from the book.

## The editor's review

The same script reviews and proofreads a chapter when you ask for it in NEO. Nothing else starts a read. The review is a short letter and at most five passes, each one problem that you can fix in one trip through the chapter. The proofread is a list of spelling and punctuation fixes. NEO checks each one with fixed code, and it changes a word only when you accept.

| Command | What it does |
|---|---|
| `npm run bible:watch -- --library "<folder>"` | Also looks for your asks, every 30 seconds. |
| `npm run review -- --library "<folder>"` | Does the reviews that wait, then ends. It tries failed ones again. |
| `npm run review -- --library "<folder>" --book <book folder name> --chapter <id> --kind review` | Does one review with no ask from NEO. Use `--kind proof` for a proofread. |
| `npm run review:eval` | Measures the review on invented chapters. Add `--runs 1` for one proofread in place of three. |
| `npm run review:eval -- --chapter "<text file>" --gold "<gold.json>"` | Measures the proofread on a chapter of yours. `scripts/fixtures/review/gold.json` shows the format; it needs only `slips`. |

A review takes four calls, and a proofread takes one for each 800 words or so. They count against `maxCallsPerDay`. `npm run review` can't run while `bible:watch` runs, because the watcher does the same work.

More settings for `config.json`, each one optional:

- `reviewModel`: the model for all of these calls. `sonnet` when left out.
- `gradeRuns`: how many times each chapter is graded. 3 when left out.
- `proofChunkWords`: how many words go into one proofread call. 800 when left out.

It writes four things, all in the book's `review` folder: `read/<chapter>.json`, `proof/<chapter>.json`, `past/` (the last five reviews of each chapter that a new one replaced) and `status.json`. It never writes a chapter, your `brief.md`, `habits.csv`, or a `marks-…` or `ask-…` file. One function makes every change there, and it refuses any other name.
