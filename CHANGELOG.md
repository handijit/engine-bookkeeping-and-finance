# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package follows
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.4.1] - 2027-01-02

### Changed

- `domain-commercial-document` 2.32.1, `app-kit` 8.40.0 and `ui` 4.36.3 are the least it works with.

### Fixed

- A document without a line: pressing "Belgeye en az bir satır girin." did nothing. It opens "Satır ekle".
- A long name or description takes a second line in the movements of a till or a bank, and income and expenses: the
  amounts beside it no longer leave the window at 1280 pixels.

## [1.4.0] - 2026-12-31

### Added

- `closeReceiptNotice(movement)` of `/react`: a sector's own way of taking a collection back closes its notice too.

### Fixed

- "Makbuz yazdır" of the notice after a collection or a payment goes once the movement is taken back: it printed a
  receipt for money that was given back.

## [1.3.2] - 2026-12-31

### Fixed

- The "Tür" column of a statement says "Taksit" and "Borç" for what a plan and a recurring debt write; it said
  "installment" and "accrual", on the screen, on paper and in Excel (domain-party 1.28.1).
- The card like the one being written shows its phone as every list does.
- The tours name the tab their step stands on: Cariler left on "Gruplar" had no row to show.

## [1.3.1] - 2026-12-30

### Fixed

- "Geri al" of a debt written by hand is of its last change only: the notice of an earlier one closes, and one pressed
  after another change says so and writes nothing.
- "Geri al" of a deleted debt says "Geri alındı." and the statement shows the debt at once.
- A debt corrected after it was written opens from its lines in the statement again, and so does the line that lowered it.
- The tabs of Vadeler stay in their place when one is pressed after a day opened from Bugün: the line under the title is
  always there.
- "Dönem kapanışı" does not move down when its lock is read: the tour's frame stood above the tab it shows.
- "Gün sonunu geri al" stands at the right edge of its row.
- The running column of a cari's statement is "Bakiye" on screen, on paper and in Excel, as in every program; its cells
  say borçlu or alacaklı.
- "Süzgeci temizle", another filter and another tab take away what a figure of the bottom bar or a day of the calendar
  narrowed Kasa ve banka and Vadeler to: the list was drawn anew with it. A narrowed list says so (app-kit 8.36.6).
- "Risk limiti" stands beside the other sums of Cariler, where a 1280 px window shows it.
- The help says where VAT stands on a paper, where the discount is written, how a debt is written by hand and how the
  last closing of a till is taken back.

### Changed

- The size budget of `/react` is 97.63 kB, 1 % above the measured 96.66 kB.

### Removed

- The rule that let an offer leave its VAT column out: no line has VAT on it, and "Belge seçenekleri" had not shown the
  switch since 1.3.0. A file in which an older version saved it off opens as it is, and VAT is printed under the lines.

## [1.3.0] - 2026-12-29

What somebody who knows no accounting gets wrong: it is asked about, said, or put right in its place.

### Added

- Open records stand in tabs, each as it was left (its search, filter and what is typed), named by its record and its
  person; the bottom bar shows the figures of `bar` under every screen, and each opens its list as it is counted.
- `WaitingItem.amount`: what a sector's waiting row is about in money.
- `dashboard.bar` and the program's `bar`: the bottom bar's figures (owed to us, owed by us, till, bank, due today, late),
  each the total of the list it opens.
- The tab "Borçlu olduklarımız" on Cariler (`party.account.creditors`) and "Bugün" on Vadeler.
- "İptal et ve düzelt" on an issued document, and "Aynısını yeniden yaz" on a cancelled one: a new draft with the same
  lines, to be put right and issued (`billing.document.copy`).
- Cancelling a document that was paid asks what became of the money, "Geri verdim" or "Hesabında kalsın"; none is chosen
  beforehand, and given back it leaves the till it came into (`billing.document.cancel`: `money`, `place`).
- The state "İade edildi": an invoice given back is not told as paid. The tab "İptal ve iade" holds both.
- "Ödenecek KDV" at the end of the VAT summary, by its side and added up. The other columns stay as they were.
- "Tahsil et" is the main button of Vadeler; what repeats is added from its own tab or from ⋯.
- `registry.takenBack`: what a sector undoes with a collection or a payment that is taken back.
- What is unusual is a question, answered by pressing again (`details.accept`, sent back as `accept`): more collected than
  is owed, a till that would go below nothing, a count 1.000 or more off, an invoice of a day that has not come, more
  sold than the stock has (of a card whose stock is kept), a cheque whose day is behind.
- "Gün sonunu geri al" beside the last closing of each till (`treasury.session.reopen`); closed again, it has a paper of
  its own.
- The company's bank accounts (Ayarlar › Firma, engine-kit 2.30) are printed on what asks for money, as the lateness letter does; the IBAN of a bank account is offered there.
- A new card with the name and number of one already there is a question (`same_person`), not a second card.
- Every output names its file: whose it is, what it is, and which one or which days (doc-template 1.9).
- A debt is written on somebody by hand ("Borç yaz"), with a day and a due day if there is one; it is corrected and taken
  back from the statement, and what was paid of it stays theirs.
- One discount for the whole of a document, an amount or a percent ("İskonto" under "Diğer bilgiler"), told apart on the paper. A draft's is
  written in the list too.

### Changed

- A statement shows the newest movement first on the screen; the paper and the Excel file go on from the oldest.
- Bugün says a late debt at the end of its row.
- Account statements open with every movement, the newest state at the end; a period is chosen by whoever wants one.
- A depot no longer asks for a code; an unwritten one is numbered.
- An invoice tells its own total, what was paid for it and what is left on the day it is printed; the cari's older debts
  are on the statement only. A paper given before prints again as it was. `accountLineOf` is no longer handed to a sector.
- A reason is asked for a cancellation, never demanded.
- "Hızlı hareket" with "Alacak" says that no money goes into the till, and leads to "Tahsil et".
- "Gider yaz" opens on the till and offers no card machine; "Gelir yaz" offers no credit card or loan.
- A cari with a history is made passive from its menu, "Pasif yap"; "Sil" is there while it has none.
- "Alış faturası gir" stands beside "Fatura kes".
- The name looked for is written in the new cari's card.
- The accounting codes of a month are in a closed part, filled from the uniform chart; it opens when one is to be asked.
- "Kilidi aç" asks first.
- "Birim fiyat" of an issued document says whether VAT is in it.
- Money is not written for a day that has not come; an older entry of one can be taken back.
- An invoice has no VAT column: VAT is in the totals only.
- The question window is app-kit 8.31's: "Düzelt" is the main button and goes back to the field, "Evet, yine de" writes.
- app-kit 8.35 (react 19.2), report 1.9, ui 4.32, engine-kit 2.33, electron 2.9, doc-template 1.9, domain-party 1.28,
  domain-treasury 3.21, domain-commercial-document 2.32.
- Lists tell the job, the money and the phone without opening the record; a long note wraps in its cell.
- Every page opens on the first of its tabs. Faturalar begins with "Ödenmemiş".
- What is handed back in cash and the till does not hold is asked about on every path; a record written by mistake is taken
  back without a question, for no money changed hands.
- A statement has a row for each thing sold, paid and given back, in the words of what it was.
- An invoice whose plan was paid says so before it asks about the money.

### Fixed

- A letter and the card of a cari leave out what is not known (tax number and office, phone, e-mail, address, limit); a
  promissory note leaves the line of the number to be written by hand.
- A line taken back reads so on the paper and in the Excel file, as on the screen.
- The lateness letter left the day of a debt empty.
- A till's closing paper is named after the day it closes.

## [1.2.7] - 2026-12-28

### Added

- The fourth migration step: the drafts, the drawers of living cheques and the open "Ödeme sözü" tasks that say what
  their cari's card said before, as the journal proves, or what a card made one with it said, say what the card says
  now. Nothing else in the file changes.
- "KDV istisna kodu" on the card of a product or a service sold without VAT: its lines take it, and the invoice is
  issued without asking for it. The field is there only while the rate is 0; the card's Özet says the code beside the
  rate.

### Fixed

- A renamed cari is known by its new name wherever its record lives: the cheques and notes not yet over with where they
  are, their dues and reports, the draft documents and the "Ödeme sözü" tasks went on saying the old one. The new name
  finds them too. What is issued, paid or over keeps the name of its day, and a buyer or a drawer written otherwise than
  the card stays as it was written. A draft in a closed period follows the card too; its day, its amounts and all that is
  issued stay closed.
- A draft's tax number, tax office, address, e-mail and phone follow the card as its name does.
- Two caris made one: the unissued drafts, the drawers of living cheques and the promises of the one that goes are called
  as the one that stays, and get their own back when the merge is undone, also when the card was changed since.
- Ctrl+K and the cheques' search read the cards once instead of once for each cheque: with 20,000 caris and 20,000 cheques
  a phone is found in two thirds of the time.
- Taking a merge back looks at the promises of the two caris alone, not of the whole file, and the scans of promises and
  of dispatches without an invoice find a task by its index. With domain-party 1.25.4 a merge and its taking back take a
  fraction of a second among 2,000,000 movements; they took seconds and minutes.

## [1.2.6] - 2026-12-27

### Fixed

- "Geri al" of an import says why a record stays in the program's own word: a program with "Müşteri" said "Cari
  silinemez: …", though "Sil" said "Müşteri silinemez: …" of the same card.

## [1.2.5] - 2026-12-27

### Added

- The third migration step: Belgeler is read in the order of the amount and of the number from two indexes of its own.
  With 500,000 documents the step takes a few seconds and the file grows by 150 MB (3 %); nothing else in it changes.
- `registry.contactUses`: where a sector's own records name a person's card, which then is not removed.

### Fixed

- Belgeler answers through every filter and in every order without reading the whole history: with 500,000 documents
  "Kesildi" took 9 s, "Ödenmedi" and "Kısmen ödendi" 5.5 s, and take under 0.3 s. "Cari" puts the documents in the
  order of their caris' names; it put them in the order of the day.
- A button that writes, prints or exports by the press alone says it is at work until the answer and takes no second
  press: "Şimdi yaz", "Onayla", "Kesin önerileri onayla", "Seçilenleri faturala", the row buttons that remove, every
  "… yazdır" and "Excel'i kaydet", the ⋯ actions and the statement's two buttons (`@handijitcom/app-kit` 8.25).
- "Taslağı kaydet" and the button that issues a document say they are at work too, and one waits for the other
  (`@handijitcom/domain-commercial-document` 2.26.1). A row that prints when it is pressed (the closed days, the
  reconciliation letters) is busy until its paper is there (`@handijitcom/ui` 4.26.1).
- "Günlük özet" adds up the period's days alone, not the whole history, and a long period by reading the documents once
  through: a year of 500,000 documents takes 1.1 s. "Ödeme sözleri" finds a cari's payments by the
  index, not through every account of the notebook. "Satış ve alış" and "KDV özeti" as a plain list read the rows of
  the page alone, not every row of the period to put it in order. Their rows are the same.
- A form writes nothing before what it shows is read, and nothing of the one chosen before: while it reads it says so
  and its button and Enter are closed; a read that fails is said with "Yeniden dene" (`reads` of
  `@handijitcom/app-kit` 8.27). It is so on the document page, in every dialog that reads and in "Dönemi kapat".
- What belongs to a choice goes with it: a rate typed for one currency is cleared when the currency changes, the
  reason for passing a risk limit when the cari does, and the due day, the payment's amount and a cheque's bank come
  from the last choice. "Hesaplanıyor." stands where the invoices a payment closes are still worked out.
- A stock count of one product group keeps what was typed of another and not yet written.
- A dialog whose lists cannot be read opens and says why; it did not open at all.
- "Geri al" of a file asks of each record what "Sil" asks: a cari named in a document, a recurring record or a
  reconciliation letter and a product named in a document stay, with the reason. A cari that came with "Önceki borcu"
  and was named only in a draft was removed with it. "Sil" refuses the same.

## [1.2.4] - 2026-12-26

### Added

- `pastReports(world, day)` of `/testing`: every report of a period as it says the days gone by. A program's test reads
  them before and after what is taken back later.

### Changed

- Dönemi kapat ve aktar is one screen: the month (the last one that is over), its voucher count and total, its drafts,
  the missing account codes and what will be locked. Another month is worked out as it is chosen; the file is still
  written before the lock.
- Gün sonu is one screen: each till's count, its difference and its reason together (`@handijitcom/domain-treasury` 3.18;
  its schema step 5 adds an index to an older file).
- Needs `@handijitcom/app-kit` 8.25: a cari's statement on the screen gives its carried balance as `opening`.

### Fixed

- A document cancelled on a later day stays in the reports of its own day and comes off on the day it was cancelled,
  on a row that says so ("Satış faturası iptali"): Satış ve alış, KDV özeti and Günlük özet. They took it out of the
  day it was issued on. One cancelled on its own day is in none of them.

## [1.2.3] - 2026-12-26

### Fixed

- A program with its own word for a cari ("Müşteri") reads it everywhere: in the kinds of Vadeler, of its report and
  of the lateness letter, in where a Hazır açıklama is used, in the accountant's codes and in what an import says of a
  file's row.

## [1.2.2] - 2026-12-26

### Fixed

- Bugün said how late a wholly late debt is twice, beside the debt and on its mark. The mark alone says it now:
  "2.800,00 TL borçlu", "110 gün gecikti".

## [1.2.1] - 2026-12-26

### Added

- Ctrl+N presses the open screen's own button for a new record whatever its name: Fatura kes, Çek ya da senet al or
  ver, Gider yaz, Hızlı hareket. A sector's `primary` says it with `isNew`.
- Bugün, Cariler and a cari's page say how much of a debt is late, and only that part is red: "8.625,00 TL borç",
  "gecikmiş 2.875,00 TL (2 gün)". `party.account.state` gives it as `overdueAmount`.
- `qa-screens.json`: the screens the engine's own window tested in full, for its programs' `qaScopes`.

### Changed

- Requires @handijitcom/app-kit ^8.23.1, @handijitcom/domain-party ^1.24.0, @handijitcom/domain-treasury ^3.16.1,
  @handijitcom/domain-stock ^2.8.1, @handijitcom/domain-product ^4.0.1 and @handijitcom/domain-billing-schedule ^1.6.0.
- The reports of how things stand ask for no day and are always of today: Borçlular, Alacaklılar, Vadesi gelen ve
  geçenler, Ödeme sözleri, Faturalanmamış irsaliyeler. `program.reportsOf(limits, today)` takes the company's day,
  and a sector registers such a report of its own as `{ id, ofToday: (today) => definition }`.
- Money taken back on a later day stands on its own day and comes off on the day it was taken back, in Gelir ve
  gider, Kasa ve banka hareketleri, KDV özeti and Günlük özet. Taken back on its own day, neither line is shown.
- A cari line deleted later stays on its own day and is taken off on the day it was deleted; an "Önceki borç"
  corrected later shows the difference on the day of the correction. The statement shows both on
  their days, and the later line says that it cancels: "Tahsilat iptali TH-…", "Satış faturası iptali SFT-…",
  "Çek iptali …", "Tüp (iptal)". A line whose record was taken back whole opens nothing.
- A row stays in its place when what was written in its cell takes it out of the tab or the search (a critical
  level in Kritik stok, a phone or a code that was searched for), until another tab, filter or search is asked for.

### Fixed

- Borçlular and Alacaklılar read the open debts as they are kept, not the whole history: they open faster in a large book.
- The unpaid and the overdue documents are counted from the debts in the order of their days: twice as fast.
- Vadeler reads the first page alone from the debts in the order of their days, and a month's books are read by the
  day, in the order they lie on the disk: both open faster in a large book.
- Vadesi gelen ve geçenler, Ödeme sözleri and Faturalanmamış irsaliyeler counted today's debts and papers by a past day.
- Günlük özet: a collection or an expense of a closed day taken back later comes off the collections and expenses.
- The day a debt began (Vadeler) stays when its amount is changed later.

## [1.2.0] - 2026-12-25

### Added

- Values entered by hand are edited in their own cell: prices, codes and critical levels of goods, phones,
  limits, recurring amounts, contact people, and every small list. The name opens the record, and a column that is not edited in place says why.
- A contact person is typed in a new row of the table; there is no window for it.
- Etiketler lists each tag's colour; Belge serileri has "Kendiliğinden seçilir" and "Kullanımda" apart.
- Ayarlar › Firma › "KDV oranı": the rate of every line whose card has none. `vatRate` of a program's
  definition is what it starts with (%20). A repeating invoice without a rate takes the one of its day.
- The supplier's own VAT is kept on a purchase where it is not the one worked out; the debt follows it.
- A payment promise is corrected in its place: its day, its amount and its note.
- An imported critical level of goods whose stock is not followed is told on its row of the preview; the goods
  still come in.
- `registry.standingSales`: a sector whose sale is a record of its own says that it stands without its invoice.
  Cancelling that invoice then takes back the invoice alone; the plan, the payments and the goods stay.
  `reissueWithin` issues it again with the same lines, writing neither the debt nor the goods twice, and
  `cancelSaleWithin` takes back a sale that has no invoice at the moment. The accountant's export moves the
  sale and its VAT by the days of the invoices.
- "Birleştirmeyi geri al" on the page of the cari that stayed, while the last one merged into it can still come back:
  it opens again with all that was its own, until something new is written for the one that stayed
  (`party.duplicates.merged` / `.unmerge`). A sector's own rows go back too when it moves them with its record
  store (`registry.contactMoves`). The tasks the day's scans open do not stop it, and are found again for both
  (`registry.scans`); one the user answered does. A closed month stops neither, and its
  figures stay as they were.
- What is out of use (a closed till, goods no longer sold) is offered in no form and no cell.

### Changed

- The running column of a cari's statement is "Kalan", never a bare "Bakiye"; its cells say borçlu or alacaklı.
- VAT is asked of no line and shown in no list: it stands once under the lines of a document, by its rates,
  with the exemption and the withholding for those who need them. A card's rate may be empty; cards that said
  what the company says are emptied once, and those with another rate keep it.
- Cheques go to the bank from their list: tick them, press "Bankaya tahsile ver", and one window with the bank
  and the day filled in writes them on one bordro. Endorsing, pledging, collecting and paying several go the same
  way; the "Bordro hazırla" steps are gone.
- Why a due date is postponed is written by who wants to; it is no longer required. `IN.optionalReason` is the
  input a program's own postponement takes.
- A critical level is asked only of goods whose stock is followed; it goes when the following is turned off.
- The files of a cari, a cash movement and a cheque are added as files: these screens watch no paper's days, so a
  paper without its file is not offered (domain-attachment 2).
- Requires (`@handijitcom/`): access ^1.3.7, api-client ^1.2.0, app-kit ^8.21.0, barcode ^2.4.0, data ^2.19.0, date ^1.3.0, decimal ^1.1.0, doc-template ^1.8.0, document-theme ^1.9.0, domain-attachment ^2.0.0, domain-billing-schedule ^1.4.0, domain-commercial-document ^2.26.0, domain-custom-field ^1.4.0, domain-party ^1.20.0, domain-product ^4.0.0, domain-reminder ^2.2.5, domain-stock ^2.8.0, domain-tax ^1.2.0, domain-treasury ^3.15.0, electron ^2.8.0, engine-kit ^2.28.0, license ^1.0.1, matching ^1.1.0, print ^1.6.0, program-identity ^2.0.3, report ^1.8.0, tr ^1.3.0, tr-codes ^1.5.0, ui ^4.25.0

### Fixed

- The preview of an import no longer says that goods whose "Stok takibi" cell is empty lose their critical level: an
  empty cell leaves the stock followed, and the level comes in.
- Two caris made one keep their opening balances apart in Vadeler too: a day postponed moves the debt it was given for
  alone, late interest runs on each, and one collection earns the early discount of both.
- A payment that earned a discount is taken back, and an invoice with one cancelled, though the month of the
  discount is closed: the discount is reversed on the day it is taken back.
- Goods returned after an early payment discount take their share of the discount with them: the customer is
  owed what was paid for them, not their full price. Returns one after another take it all, to the kuruş; a
  cancelled return gives its share again, and a payment taken back leaves none behind, on its own day: the month
  of the return may be closed.
- Two help topics had one id, so one of them could be shown in place of the other.

## [1.1.0] - 2026-12-24

### Added

- `defineSector` and `SectorScreens`: a program registers its own menu items, channels, records,
  reports and their groups, printouts, settings, screens, help and tours. A program that registers
  none keeps its menu and screens.
- A sector's operations run the engine's own inside their transaction (`call`) and issue an invoice
  whose debt is written as a payment plan's lines (`issueWithin` with a `plan`).
- `sampleParts`: the sector's rows a sample record is whole with; what the company used of the
  sample stays with them.
- Ayarlar › Belge seçenekleri: what each printed document shows (the logo, the phone, the signature boxes,
  the VAT column, a note), with its help topic. What the law asks of a document is always printed.
- Ayarlar › Cihazlar: receipts and the day end's report print on A5 and A4, or on an 80 mm roll.
- `outputs.keep`: keeps the documents just printed or saved as a PDF, where the operation that issued them
  did not already.
- The general tour stops at every item of the menu, Ayarlar and Yardım included.

### Changed

- A document is kept as it is issued: an invoice, a dispatch, a proforma, a receipt and a bordro no longer
  wait for their first printout, so a choice or a logo changed since leaves them as they were.
- A preview keeps nothing (`outputs.render`, `outputs.merge`).
- Requires (`@handijitcom/`): access ^1.3.7, api-client ^1.2.0, app-kit ^8.18.1, barcode ^2.4.0, data ^2.18.0, date ^1.3.0, decimal ^1.1.0, doc-template ^1.7.0, document-theme ^1.8.1, domain-attachment ^1.12.0, domain-billing-schedule ^1.2.0, domain-commercial-document ^2.24.0, domain-custom-field ^1.4.0, domain-party ^1.16.0, domain-product ^3.6.0, domain-reminder ^2.2.5, domain-stock ^2.7.0, domain-tax ^1.2.0, domain-treasury ^3.14.1, electron ^2.7.0, engine-kit ^2.25.0, license ^1.0.1, matching ^1.1.0, print ^1.6.0, program-identity ^2.0.3, report ^1.8.0, tr ^1.3.0, tr-codes ^1.5.0, ui ^4.23.1

### Fixed

- A cari's statement heads its columns "Borç", "Alacak" and "Bakiye" on screen, on paper and in Excel: what
  a supplier billed stood under "Ödenen". A program of customers alone keeps "Ödenen" and "Kalan borç".
- Bugün's tiles of what is collected and paid today say which list they open.
- Ayarlar › Cihazlar and the pre-printed form's trial sheet name the form's parts in the program's own words
  ("Müşteri adı ve adresi"), and the fields of Cihazlar stand in the section's margin.

## [1.0.0] - 2026-12-24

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
- `billing`: invoices, dispatches, returns, freelance receipts, expense vouchers and proformas from a
  draft to their payment; a dispatch's invoice within seven days, collections and payments that close
  the chosen debt first, e-Fatura and e-Arşiv files, the company's own printed form and its number,
  number series, and the reports of sales, VAT and uninvoiced dispatches.
- `reminders`, `attachments` (main keeps the files, a backup packs them) and the period lock.
- Fifteen reports with a daily summary; the statement, the letter, the card and every document as
  printouts.
- What a message's "Geri al" takes back is gone from the screen that is open by then.
- Lists find a phone however it is typed, by its last seven or four digits too; Vadeler as well.
- Whoever opens another page while a write is under way stays there: what it leads to does not open over
  it.
- A record with a currency of its own says all its money in it, in lists, dialogs and files.
- Guided tours: the general one, offered once at the first start, and one for each main task.
- A printed line adds up: its unit price is without VAT, as its amount is, also on the company's own form,
  where the price has the discounts off.
- A dispatch is printed as "Sevk fişi" and keeps the number of the irsaliye its goods left with.
- A sector's `setup`: the lists a new file begins with, written once; what the user changes or
  deletes in them stays so.
- `BookkeepingProgram` takes `cardSections`: the tabs a program adds to a cari's page.
- A till that came out short or over is said so ("Eksik 1,00 TL", its own column in "Gün sonları"), never as
  negative money.
- A month is closed whole or not at all: its Excel file is written first, then the month is locked with its
  record, and only if nothing in it changed meanwhile. Trying again leaves no second record.
- Requires (`@handijitcom/`): access ^1.3.7, api-client ^1.2.0, app-kit ^8.15.2, barcode ^2.4.0, data ^2.18.0, date ^1.3.0, decimal ^1.1.0, doc-template ^1.6.2, document-theme ^1.6.2, domain-attachment ^1.12.0, domain-billing-schedule ^1.2.0, domain-commercial-document ^2.22.0, domain-custom-field ^1.4.0, domain-party ^1.14.3, domain-product ^3.6.0, domain-reminder ^2.2.5, domain-stock ^2.7.0, domain-tax ^1.2.0, domain-treasury ^3.13.0, electron ^2.6.1, engine-kit ^2.23.0, license ^1.0.1, matching ^1.1.0, print ^1.4.0, program-identity ^2.0.3, report ^1.8.0, tr ^1.3.0, tr-codes ^1.5.0, ui ^4.22.7
