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
| `/testing`    | tests            | `createTestWorld`, `pastReports`                                   |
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

A program with work of its own registers it with `defineSector` (`BookkeepingPoints`: menu items,
channels, records, reports and their groups, printouts, settings) and gives the page its screens,
help and tours (`SectorScreens`). Its operations may run the engine's own inside their transaction
(`call`) and issue an invoice whose debt is written as a payment plan's lines (`issueWithin` with a
`plan`): Vadeler, the aging reports and the letters then go by each line's own day, and the
accountant's voucher still sees the invoice whole. `sampleParts` names the sector's rows a sample record
is whole with, so what the company used of the sample stays with them. `host/tests` stays the engine
without a sector.

## Commands

- `npm run dev`: the host program (every module on), its screens reloading as they change.
- `npm run verify`: lint, layers, types, tests at 100 %, build, build checks, sizes and the
  smoke test of the packed package.
- `npm run test:host`: the host built and driven in Electron: its tasks and the QA gates.
- `VOLUME=1 npx vitest run volume`: 20,000 cariler, 500,000 documents and 2 million movements
  against S16's limits.
- `npm run dist:dir`: the host as an installed program would be, in `host/dist` (not packed).

A push to `master` that carries a version not yet on npm verifies, publishes, tags and releases it.

## Hooks a sector plugs into

- `registry` of `lib/sqlite/world.ts`: `statementSources` (how a movement's source is named),
  `sources` (Ctrl+K), `services`, `contactMoves` and `contactUses` (a sector's records that name a person's card: moved
  by a merge, and what keeps the card from being removed).
- The faces given to `sector.operations`: `party.movementWithin`, `catalog.stockMoveWithin`,
  `moneyWithin`, `entryWithin`, `openAccount`; each writes inside the caller's transaction.
- `cardSections` of `BookkeepingProgram`: what a sector adds to a cari's page.
- A due list has no table: a sector's own dues join `DUE_SQL` (`lib/shared/due-sql.ts`).

## Good to know

- A write's button is `WriteButton` or carries `isWrite`; `host/tests/shell.e2e.ts` lists them all in
  a program without a valid license: add the new ones there.
- A record's `:list` pages by `cursor`; the engine's own list operations page by `offset`.
- After an awaited write a page is opened only with app-kit's `useLanding()`.
- With 500,000 documents and 2 million movements the lists, the search and a card take under 0.25 s of work, a year's sales 2.8 s, a year day by day 1.1 s and a month handed to the accountant 3.5 s (`VOLUME=1 npx vitest run volume`); the first read after the program opens also waits for the disk.
