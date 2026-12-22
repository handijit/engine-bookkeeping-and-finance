# Progress of engine-bookkeeping-and-finance

Deleted when the engine is ready for its first release. The contract is program-docs
`engines/engine-bookkeeping-and-finance-doc.md`, the screens `ux/bookkeeping-and-finance.md`.

## Done

Every module of section 2: records, invariants, operations, outputs, reports, screens. Every table of
section 3.1 and the domain packages' chain are in the first migration. Contract scenarios S01–S07,
S12–S15 and S17–S20 are tests; S08–S11 belong to the instalment program.

## Hooks a sector plugs into

- `registry` of `lib/sqlite/world.ts`: `statementSources` (how a movement's source is named),
  `dueListeners` (told of an account whose open debts changed), `sources` (Ctrl+K), `services`.
- The faces given to `sector.operations`: `party.movementWithin`, `catalog.stockMoveWithin`,
  `moneyWithin`, `entryWithin`, `openAccount`; each writes inside the caller's transaction.
- `cardSections` of `BookkeepingProgram`: what a sector adds to a cari's page.
- A due list has no table: a sector's own dues join `DUE_SQL` (`lib/shared/due-sql.ts`).

## Next

1. `CalendarEvent.isAllDay` of ui, once released: the due calendar shows "00:00" until then.
2. The cheque leaf's default size (170 x 80 mm) is not checked against a bank's leaf.

## Volume

`VOLUME=1 npx vitest run volume`: 20,000 cari and 300,000 movements, read by a data process just
opened. The limits are in the test and hold the first read too. All hold; first reads: general
search 46 ms, list 35, overdue list 215, a cari's page 7, a year's statement 21, debtors 68, Bugün
222, aging report 805. On a computer under heavy load the overdue list first took 709 ms.

## Pitfalls

- A write's button is `WriteButton` or carries `isWrite`; `host/tests/shell.e2e.ts` lists them all in
  a program without a valid license: add the new ones there.
- A record's `:list` pages by `cursor`; the engine's own list operations page by `offset`.
- The SQL of the first migration may change until 1.0.0; a data file of an older build is then
  thrown away.
