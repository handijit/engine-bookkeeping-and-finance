# Progress of engine-bookkeeping-and-finance

Deleted when the engine is ready for its first release. The contract is program-docs
`engines/engine-bookkeeping-and-finance-doc.md`, the screens `ux/bookkeeping-and-finance.md`.

## Done

`core`, `settings`, `reminders`, `attachments`, `party`, `catalog`, `treasury`, and the share of `shell`,
`sample`, `transfer` and `dashboard` these need: records, invariants, operations, outputs, reports,
screens. Every table of section 3.1 and the domain packages' chain are in the first migration.

## Hooks the next modules plug into

- `registry` of `lib/sqlite/world.ts`: `statementSources` (how a movement's source is named),
  `dueListeners` (told of an account whose open debts changed), `sources` (Ctrl+K), `services`.
- `party.movementWithin`: writes a line of a cari inside the caller's transaction.
- `TreasuryFaces.openAccount` (`modules/treasury.ts`): every write into a till, a bank or a card asks it
  for the account; it refuses one out of use and opens the till's day.
- The world already opens `documents`, `matching` and `billingSchedule`; no operation or
  screen reaches them yet.
- Screens: `cardSections` of `BookkeepingProgram`, for what a sector adds to a cari's page.

## Next, in this order

1. `billing`, `schedules`, `cheques`, `reconciliation`, `accounting-export`, the closing of the day, the menu.
2. With `billing`: due rules in the settings, the BA/BS letters, `MESSAGE_TEXTS`.
3. Contract scenarios S01, S02, S04–S15, S18–S20, and S16 with documents.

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
