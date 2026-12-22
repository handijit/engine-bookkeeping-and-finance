# Progress of engine-bookkeeping-and-finance

Deleted when the engine is ready for its first release. The contract is program-docs
`engines/engine-bookkeeping-and-finance-doc.md`, the screens `ux/bookkeeping-and-finance.md`.

## Done

`core`, `settings`, `reminders`, `attachments`, `party`, `catalog`, and the share of `shell`,
`sample`, `transfer` and `dashboard` these need: records, invariants, operations, outputs, reports,
screens. Every table of section 3.1 and the domain packages' chain are in the first migration.

## Hooks the next modules plug into

- `registry` of `lib/sqlite/world.ts`: `statementSources` (how a movement's source is named),
  `dueListeners` (told of an account whose open debts changed), `sources` (Ctrl+K), `services`.
- `party.movementWithin`: writes a line of a cari inside the caller's transaction.
- The world already opens `documents`, `treasury`, `matching` and `billingSchedule`; no operation or
  screen reaches them yet.
- Screens: `cardSections` of `BookkeepingProgram`, for what a sector adds to a cari's page.

## Next, in this order

1. `treasury`, with the till's faces as engine-salon has them; then `billing`, `schedules`,
   `cheques`, `reconciliation`, `accounting-export`, the closing of the day, the menu.
2. With `billing`: due rules in the settings, the BA/BS letters, `MESSAGE_TEXTS`.
3. Contract scenarios S01, S02, S04–S15, S18–S20, and S16 with documents.

## Volume

`VOLUME=1 npx vitest run volume`: 20,000 cari and 300,000 movements. The limits are in the
test, held by the middle of three reads. All hold; middle values on a computer under heavy load:
general search 51-72 ms, list 43-50, overdue list 411-502, a cari's page 2-3, a year's statement
28-32, debtors 265-390, Bugün 498-565, aging report 791-873. The first overdue list after the
notebook was written took 0.8-2.6 s (its limit is 1 s): the cold read is open, in domain-party's
`overdue` filter.

## Pitfalls

- A write's button is `WriteButton` or carries `isWrite`; `host/tests/shell.e2e.ts` lists them all in
  a program without a valid license: add the new ones there.
- `ledger.aging({ accountIds })` and `ledger.balance(id)` of domain-party walk every open item
  (0.5 s each at this volume): a cari's page reads its own items.
- A record's `:list` pages by `cursor`; the engine's own list operations page by `offset`.
- The SQL of the first migration may change until 1.0.0; a data file of an older build is then
  thrown away.
