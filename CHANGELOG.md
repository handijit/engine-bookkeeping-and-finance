# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package follows
[Semantic Versioning](https://semver.org/). Nothing is published before 1.0.0.

## [Unreleased]

### Added

- The engine's frame: its entries, the settings table, the shared operations (settings, first
  start, search, transfer, sample, reports, outputs), the program shell and the host.
- The engine's six tables and the migration chain of the domain packages, in one step.
- `party`: cariler in four currencies with their previous debt, the quick movement and its ready
  sentences, the statement, debtors, aging, risk limits, payment promises, notes, people,
  reconciliation letters, look-alikes and the merge.
- `catalog`: goods and services, groups, warehouses, stock in, out, between warehouses, the count,
  critical levels and barcode labels.
- `treasury`: tills, banks, cards and loans in four currencies, income and expense by category with
  their receipts, transfers, the day end with its count and report, and the money reports.
- `reminders`, `attachments` (main keeps the files, a backup packs them) and the period lock.
- Eleven reports, the statement, the letter and the card as printouts.
- `BookkeepingProgram` takes `cardSections`: the tabs a program adds to a cari's page.
- Requires (`@handijitcom/`): access ^1.3.5, api-client ^1.2.0, app-kit ^7.11.0, barcode ^2.4.0, data ^2.12.0, date ^1.3.0, decimal ^1.0.0, doc-template ^1.6.0, document-theme ^1.6.1, domain-attachment ^1.8.0, domain-billing-schedule ^1.1.0, domain-commercial-document ^2.8.0, domain-custom-field ^1.3.4, domain-party ^1.8.1, domain-product ^3.3.0, domain-reminder ^2.2.3, domain-stock ^2.5.0, domain-tax ^1.2.0, domain-treasury ^3.6.0, electron ^2.2.0, engine-kit ^2.7.0, license ^1.0.0, matching ^1.1.0, print ^1.4.0, program-identity ^2.0.3, report ^1.6.0, tr ^1.3.0, tr-codes ^1.3.0, ui ^4.18.2.
