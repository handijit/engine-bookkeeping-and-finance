import {
  ENGINE_KIT_INTERNAL_CHANNELS,
  ENGINE_KIT_OPERATIONS,
  engineChannels,
} from "@handijitcom/engine-kit";
import type { ChannelAccess, RecordDefinition } from "@handijitcom/engine-kit";

import { RECORDS, SERVICE_RECORDS } from "./records";

/** The outputs main asks the data process for, never a page. */
const BOOKKEEPING_OUTPUT_CHANNELS = Object.freeze([
  "outputs.render",
  "outputs.merge",
  "outputs.excel",
] as const);

/** The hand-written operations (engine document section 5.2), each with its access. */
const BOOKKEEPING_OPERATIONS: Readonly<Record<string, ChannelAccess>> =
  Object.freeze({
    "core.document.choices": "read",
    "core.document.choices.save": "write",
    "core.undo": "write",
    "outputs.keep": "write",
    "core.undo.peek": "read",
    "settings.period.list": "read",
    "settings.period.lock": "write",
    "settings.period.unlock": "write",
    "reminders.task.list": "read",
    "reminders.task.add": "write",
    "reminders.task.complete": "write",
    "reminders.task.cancel": "write",
    "reminders.task.reopen": "write",
    "dashboard.bar": "read",
    "party.quickMovement": "write",
    "party.charge": "write",
    "party.charge.change": "write",
    "party.charge.reverse": "write",
    "party.charge.get": "read",
    "party.account.state": "read",
    "party.account.statement": "read",
    "party.account.debtors": "read",
    "party.account.creditors": "read",
    "party.account.notes": "read",
    "party.note.add": "write",
    "party.note.remove": "write",
    "party.aging": "read",
    "party.risk.check": "read",
    "party.letter.respond": "write",
    "party.promise.scan": "write",
    "party.duplicates.find": "read",
    "party.duplicates.merge": "write",
    "party.duplicates.merged": "read",
    "party.duplicates.unmerge": "write",
    "catalog.stock.view": "read",
    "catalog.stock.movements": "read",
    "catalog.stock.enter": "write",
    "catalog.stock.out": "write",
    "catalog.stock.transfer": "write",
    "catalog.stock.settings": "write",
    "catalog.stock.reverse": "write",
    "catalog.stock.label": "read",
    "catalog.count.sheet": "read",
    "catalog.count.apply": "write",
    "treasury.overview": "read",
    "treasury.quickExpense": "write",
    "treasury.transfer": "write",
    "treasury.account.statement": "read",
    "treasury.movement.view": "read",
    "treasury.movement.takeBack": "write",
    "treasury.session.read": "read",
    "treasury.session.open": "write",
    "treasury.session.close": "write",
    "treasury.session.reopen": "write",
    "treasury.session.list": "read",
    "billing.document.start": "read",
    "billing.document.write": "write",
    "billing.document.discount": "write",
    "billing.document.view": "read",
    "billing.document.convert": "write",
    "billing.document.cancel": "write",
    "billing.document.copy": "write",
    "billing.goods.find": "read",
    "billing.invoice.issue": "write",
    "billing.invoice.return": "write",
    "billing.invoice.eInvoice.check": "read",
    "billing.invoice.eInvoice": "read",
    "billing.invoice.eArchive.portal": "read",
    "billing.invoice.eDocument": "write",
    "billing.invoice.formNo": "write",
    "billing.dispatch.number": "write",
    "billing.collect": "write",
    "billing.pay": "write",
    "billing.allocate.preview": "read",
    "billing.places": "read",
    "billing.unbilled.scan": "write",
    "schedules.due.days": "read",
    "schedules.postpone": "write",
    "schedules.planned.pay": "write",
    "schedules.planned.skip": "write",
    "schedules.recurring.run": "write",
    "schedules.rule.get": "read",
    "schedules.rule.save": "write",
    "schedules.lateCharge.suggest": "read",
    "schedules.lateCharge.draft": "write",
    "schedules.discount.preview": "read",
    "cheques.receive": "write",
    "cheques.issue": "write",
    "cheques.move": "write",
    "cheques.takeBack": "write",
    "cheques.view": "read",
    "reconciliation.file.preview": "read",
    "reconciliation.file.import": "write",
    "reconciliation.file.undo": "write",
    "reconciliation.state": "read",
    "reconciliation.suggest": "read",
    "reconciliation.candidates": "read",
    "reconciliation.match": "write",
    "reconciliation.unmatch": "write",
    "reconciliation.ignore": "write",
    "reconciliation.restore": "write",
    "accountingExport.check": "read",
    "accountingExport.build": "write",
    "accountingExport.runs": "read",
    "accountingExport.codes": "read",
    "accountingExport.codes.save": "write",
    "dashboard.today": "read",
    "dashboard.report.list": "read",
    "dashboard.report.get": "read",
    "dashboard.report.page": "read",
  });

/** The data channel main's attachment service keeps its records over, never a page. */
const ATTACHMENT_RECORDS_CHANNEL = "attachment-records";

/** Main's one channel for the files kept beside a cari: a method's name and its arguments. */
const ATTACHMENTS_CHANNEL = "attachments:call";

/** A program's channels: the records', the shared operations, the engine's and the sector's. */
const channelsOf = ({
  operations,
  records,
}: {
  readonly records: readonly RecordDefinition[];
  readonly operations: readonly {
    readonly id: string;
    readonly access: ChannelAccess;
  }[];
}): ReturnType<typeof engineChannels> =>
  engineChannels({
    records: [...RECORDS, ...SERVICE_RECORDS, ...records],
    operations: {
      ...ENGINE_KIT_OPERATIONS,
      ...BOOKKEEPING_OPERATIONS,
      ...Object.fromEntries(operations.map(({ access, id }) => [id, access])),
    },
    internal: [
      ...ENGINE_KIT_INTERNAL_CHANNELS,
      ...BOOKKEEPING_OUTPUT_CHANNELS,
      ATTACHMENT_RECORDS_CHANNEL,
    ],
  });

/** The engine's channels, as a program without a sector has them. */
const BOOKKEEPING_CHANNELS = channelsOf({ records: [], operations: [] });

export {
  ATTACHMENT_RECORDS_CHANNEL,
  ATTACHMENTS_CHANNEL,
  BOOKKEEPING_CHANNELS,
  BOOKKEEPING_OPERATIONS,
  BOOKKEEPING_OUTPUT_CHANNELS,
  channelsOf,
};
