# @handijitcom/engine-bookkeeping-and-finance

The Ön muhasebe ve finans engine of Han Dijit desktop programs. A program on it is a sector file and four
one-line entries; everything a user sees and every rule of the data comes from here.

| Entry         | Where it runs    | What it has                                                        |
| ------------- | ---------------- | ------------------------------------------------------------------ |
| `.`           | everywhere       | `defineBookkeepingProgram`, records, words, channels, output names |
| `/sqlite`     | the data process | `createBookkeepingDataHost`, the migration chain                   |
| `/react`      | the page         | `BookkeepingProgram`, the whole program                            |
| `/main`       | the main process | `bookkeepingProgramOptions` for app-kit's `startProgram`           |
| `/preload`    | the preload      | `exposeBookkeepingProgramBridge`                                   |
| `/testing`    | tests            | `createTestWorld`                                                  |
| `/styles.css` | the page         | the one stylesheet a program imports                               |

`host/src` is a whole program on the engine and shows each entry's use.

## What it has

Cariler (statement, aging, promises, letters, merge), goods with a light stock and its count, till and
bank with the day end, invoices and their e-documents, dues and recurring payments, cheques and notes,
bank statements matched to the books, the month's closing with the accountant's file, tasks, files,
reports, import with take-back, the period lock, guided tours.

A sector gives `createBookkeepingDataHost` its own tables, operations (with the faces it calls in its
own transaction: `movementWithin`, `stockMoveWithin`), its sample and the lists a new file begins with
(`setup`), and gives `BookkeepingProgram` its tabs of a cari's page (`cardSections`). `booksSample`
writes a sample of cariler, goods, money and documents from the program's own names and prices.

## Commands

- `npm run dev`: the host program (every module on), its screens reloading as they change.
- `npm run verify`: lint, layers, types, tests at 100 %, build, build checks, sizes and the
  smoke test of the packed package.
- `npm run test:host`: the host built and driven in Electron: its tasks and the QA gates.
- `VOLUME=1 npx vitest run volume`: 20,000 cariler, 500,000 documents and 2 million movements
  against S16's limits.
- `npm run dist:dir`: the host as an installed program would be, in `host/dist` (not packed).

The version stays 0.x while the engine is written; a push to `master` is then verified and never
published. Version 1.0.0 is the first release.
