# Working on this repository

Rules for everyone who works on this repository: people, Claude and Codex.

**History Charts Card** is one dashboard card for Home Assistant: `history-charts-card.js`, without a build step or dependencies. The owner (Peter) is not a developer: explain changes in plain words, step by step, with commands he can copy and paste.

## Hard rules

- **Push only when the owner says so** ("push", "push dev", "push main", "uitbrengen").
- **GitHub is the source of truth.** Check `main` and `dev` for changes by others before you start, and again before a push.
- **Do not change the owner's live Home Assistant without his clear yes.** Reading is fine.
- **No private data**: no real entity ids, names, addresses, tokens or logs. Use made-up data in tests, pictures and issues.
- **Never copy code of Domoticz (GPL) or Highcharts (paid licence).** Only the types of charts are the example.
- The card only reads. It never calls an action.

## How it works

- Numbers come from the statistics of the recorder (5 minutes, hour, day, week, month). Only switches, and sensors without statistics, use the history.
- The hour that is not finished yet is added to a meter from the 5-minute statistics.
- Days, weeks and months follow the time zone of the house, not of the browser.
- The layout follows the log page of Domoticz (owner's choice): two units share a chart with an axis on both sides; more units get a chart each.
- `HistoryChartsCard` loads and shows the card; `Section` is one chart with its own zoom and legend.
- Names and states are put on the screen as text, never as HTML.

## Branches, versions and tests

- New work goes on `dev`; `main` is what people install. A bug or wish is a GitHub issue, with a test that would have caught it.
- The version is in `package.json`, in the card (twice) and as a heading in `CHANGELOG.md`. A test checks this. The Release workflow makes the release from `release-notes/vX.Y.Z.md` after green tests on `main`.
- `npm test` checks the calculations. `python -m pytest tests` starts a real Home Assistant with made-up data and a browser (Python 3.14, `requirements-test.txt`). With `SHOTS=1` it also makes the pictures in `docs`.
- Every text on the screen also gets a Dutch translation in `NL`.
