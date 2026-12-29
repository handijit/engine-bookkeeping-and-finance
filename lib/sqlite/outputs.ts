import { workText } from "@handijitcom/engine-kit/sqlite";
import { daysBetween } from "@handijitcom/date";
import {
  accountStatementData,
  accountStatementFile,
  accountStatementTemplate,
  balanceInWords,
  PARTY_TEXTS,
} from "@handijitcom/domain-party";
import type {
  AccountId,
  ContactId,
  PartyTexts,
} from "@handijitcom/domain-party";
import {
  COMMERCIAL_DOCUMENT_TEXTS,
  commercialDocumentLiveData,
  commercialDocumentPaper,
  commercialDocumentPrintData,
  commercialDocumentTemplates,
} from "@handijitcom/domain-commercial-document";
import type { CommercialDocument } from "@handijitcom/domain-commercial-document";
import type {
  DocumentChoiceRules,
  TemplateDefinition,
} from "@handijitcom/doc-template";
import type { MovementId, SessionId } from "@handijitcom/domain-treasury";
import {
  receiptLiveData,
  receiptPrintData,
  sessionPrintData,
  treasuryTemplates,
} from "@handijitcom/domain-treasury";
import {
  ACCOUNT_KINDS,
  COLLECTED_TYPES,
  DUE_KINDS,
  FORM_LAYOUT,
  FORM_TRIAL,
  MONEY_TEXTS,
  OUTPUT,
  OUTPUT_NAMES,
  RUNNING_LABEL,
  SETTING,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type { InvoiceForm } from "@handijitcom/engine-bookkeeping-and-finance";

import { drawCalibration, drawForm } from "./form";
import { refuse } from "./kit";
import { numberOf, TYPE_LABELS } from "./modules/billing";
import type { BillingFaces } from "./modules/billing";
import { lateDuesOf } from "./modules/schedules";
import type { StatementReader } from "./modules/party";
import { registerChequeOutputs } from "./outputs-cheques";
import { daysOf } from "./file-names";
import type { BookkeepingWorld } from "./world";

/** What a paper is called where the record's own name would mislead: a dispatch prints no irsaliye. */
const PRINTED_NAMES: Readonly<Record<string, string | undefined>> =
  COMMERCIAL_DOCUMENT_TEXTS.print.titles;

/**
 * What the company may leave out of a document. An invoice's VAT and a receipt's signature are what the
 * law asks for: they are always printed, as is everything a document does not name here.
 */
const DOCUMENT_RULES: Readonly<Record<string, DocumentChoiceRules>> = {
  [OUTPUT.despatch]: { signs: "on" },
  [OUTPUT.offer]: { signs: "on", vat: "on" },
};

type Params = Readonly<Record<string, unknown>>;

const titled = (output: string, name: string): string =>
  `${OUTPUT_NAMES[output] as string} · ${name}`;

const field = (label: string, value: string, look = ""): string =>
  `<div class="hd-field${look}"><div class="hd-field__label">${label}</div><div class="hd-field__value">${value}</div></div>`;

const PARTY_BOXES = `<div class="hd-boxes">
${field("Cari", "{{party.name}}", " hd-field--2")}
{{#if party.taxNumber}}${field("VKN / TCKN", "{{party.taxNumber}}")}{{/if}}
{{#if party.taxOffice}}${field("Vergi dairesi", "{{party.taxOffice}}")}{{/if}}
</div>`;

/** Mutabakat mektubu: the balance asked about, and the place the other side answers in. */
const LETTER_TEMPLATE: TemplateDefinition = {
  key: "bookkeeping.reconciliation-letter",
  name: "Mutabakat mektubu",
  kind: "letter",
  paper: "A4",
  source: `{{> letterhead}}
<div class="hd-section">01 · SAYIN</div>
${PARTY_BOXES}
<div class="hd-section">02 · BAKİYE</div>
<p>Kayıtlarımıza göre {{asOf | day}} tarihi sonunda {{side}}. Bu bakiyede mutabık olup olmadığınızı aşağıdaki bölümü doldurup imzalayarak bildirmenizi rica ederiz.</p>
<div class="hd-boxes">
${field("Mutabakat tarihi", "{{asOf | day}}")}
${field("Bakiye", "{{amount}}", " hd-field--key hd-field--2")}
</div>
<div class="hd-section">03 · YANITINIZ</div>
<p>☐ Mutabıkız.</p>
<p>☐ Mutabık değiliz. Kayıtlarımızdaki bakiye: ______________________</p>
<p>Açıklama: ____________________________________________________________</p>
<div class="hd-boxes">
${field("Tarih", "&nbsp;")}
${field("Ad soyad, kaşe ve imza", "&nbsp;", " hd-field--2")}
</div>
{{> footer}}`,
};

const CARD_TEMPLATE: TemplateDefinition = {
  key: "bookkeeping.account-card",
  name: "Cari bilgileri",
  kind: "report",
  paper: "A4",
  source: `{{> letterhead}}
<div class="hd-section">01 · KİMLİK</div>
${PARTY_BOXES}
<div class="hd-section">02 · İLETİŞİM</div>
<div class="hd-boxes">
{{#if party.phone}}${field("Telefon", "{{party.phone | phone}}")}{{/if}}
{{#if party.email}}${field("E-posta", "{{party.email}}", " hd-field--2")}{{/if}}
{{#if party.address}}${field("Adres", "{{party.address}}", " hd-field--2")}{{/if}}
</div>
<div class="hd-section">03 · BAKİYE VE LİMİT</div>
<div class="hd-boxes">
${field("Tür", "{{kind}}")}
${field("Güncel bakiye", "{{balance}}", " hd-field--key")}
{{#if limit}}${field("Risk limiti", "{{limit}}")}{{/if}}
</div>
{{#if persons}}
<div class="hd-section">04 · YETKİLİLER</div>
<table class="hd-table">
<thead><tr><th>Ad soyad</th><th>Görevi</th><th>Telefon</th><th>E-posta</th></tr></thead>
<tbody>
{{#each persons as person}}
<tr><td>{{person.name}}</td><td>{{person.title}}</td><td>{{person.phone | phone}}</td><td>{{person.email}}</td></tr>
{{/each}}
</tbody>
</table>
{{/if}}
{{> footer}}`,
};

/** Gecikme mektubu: the debts whose day has passed, and the request to pay them. */
const LATENESS_TEMPLATE: TemplateDefinition = {
  key: "bookkeeping.lateness-letter",
  name: "Gecikme mektubu",
  kind: "letter",
  paper: "A4",
  source: `{{> letterhead}}
<div class="hd-section">01 · SAYIN</div>
${PARTY_BOXES}
<div class="hd-section">02 · GECİKEN BORÇLARINIZ</div>
<p>Kayıtlarımıza göre ödeme günü geçen borçlarınız aşağıdadır.</p>
<table class="hd-table">
<thead><tr><th>Tarih</th><th>Belge no</th><th>Açıklama</th><th>Ödeme günü</th><th>Geciken gün</th><th class="num">Kalan</th></tr></thead>
<tbody>
{{#each debts as debt}}
<tr><td>{{debt.date | day}}</td><td>{{debt.reference}}</td><td>{{debt.description}}</td><td>{{debt.dueDate | day}}</td><td>{{debt.daysLate}}</td><td class="num">{{debt.open | money:currency}}</td></tr>
{{/each}}
</tbody>
</table>
<div class="hd-boxes">
${field("Mektup tarihi", "{{today | day}}")}
${field("Geciken toplam", "{{total | money:currency}}", " hd-field--key hd-field--2")}
</div>
<p>Bu tutarı en kısa sürede ödemenizi rica ederiz. Ödemenizi yaptıysanız bu mektubu dikkate almayınız.</p>
{{> payment}}
<div class="hd-boxes">
${field("Kaşe ve imza", "&nbsp;", " hd-field--2")}
</div>
{{> footer}}`,
};

/**
 * What was paid for the paper's own work and what is left of it, as it stands when it is printed.
 * The cari's other debts are on the account statement only.
 */
const OWN_MONEY = `{{#if money}}
<table class="hd-totals">
{{#if money.paid}}<tr><td>Ödenen</td><td class="num">{{money.paid | money:money.currency}}</td></tr>{{/if}}
{{#if money.left}}<tr><td>Kalan</td><td class="num">{{money.left | money:money.currency}}</td></tr>{{/if}}
</table>
{{/if}}`;

/** The printed outputs of the modules: the statement, the letter and the cari's card. */
const registerOutputs = (
  world: BookkeepingWorld,
  statementOf: StatementReader,
  { openDebtsOf, returnedOf }: Pick<BillingFaces, "openDebtsOf" | "returnedOf">
): void => {
  const {
    clock,
    documents,
    outputs,
    party,
    program,
    read,
    registry,
    settings,
    stylesheet,
    treasury,
  } = world;
  registerChequeOutputs(world);
  /** The statement's words: an account that goes both ways is not read as a customer's. */
  const statementTexts: PartyTexts =
    program.accounts === "customers"
      ? PARTY_TEXTS
      : {
          ...PARTY_TEXTS,
          accountStatement: {
            ...PARTY_TEXTS.accountStatement,
            amount: PARTY_TEXTS.columns.debit,
            paid: PARTY_TEXTS.columns.credit,
            left: RUNNING_LABEL,
            paidTotal: `${PARTY_TEXTS.columns.credit} toplamı`,
          },
        };
  const dueNames: ReadonlyMap<string, string> = new Map(
    DUE_KINDS.map(({ label, value }) => [value, program.say(label)])
  );
  /** A template with the program's words in its headings. */
  const said = ({
    name,
    source,
    ...template
  }: TemplateDefinition): TemplateDefinition => ({
    ...template,
    name: program.say(name),
    source: program.say(source),
  });
  const accountOf = (id: string) => {
    const account =
      party.accounts.get(id as AccountId) ??
      refuse("NOT_FOUND", "Cari bulunamadı.");
    const card = party.contacts.get(account.contactId as ContactId);
    return { account, card: card as NonNullable<typeof card> };
  };
  const partyOf = (id: string) => {
    const { card } = accountOf(id);
    return {
      name: card.name,
      taxNumber: card.taxNumber,
      taxOffice: card.taxOffice,
      phone: card.phone,
      email: card.email,
      address: [card.address, card.district, card.city]
        .filter((part) => part !== "")
        .join(", "),
    };
  };
  const heading = (output: string, subtitle: string) => ({
    title: (program.outputNames[output] as string).toLocaleUpperCase("tr-TR"),
    subtitle,
  });
  const rangeOf = ({ from, to }: Params) => ({
    ...(typeof from === "string" ? { from } : {}),
    ...(typeof to === "string" ? { to } : {}),
  });

  outputs.register({
    code: OUTPUT.statement,
    fileName: (record, params) => ({
      of: accountOf(record).card.name,
      document: program.outputNames[OUTPUT.statement] as string,
      detail: daysOf(params, clock.today()),
    }),
    layouts: {
      A4: accountStatementTemplate({
        key: "bookkeeping.account-statement",
        partyLabel: program.say("Cari"),
        texts: statementTexts,
      }),
    },
    title: (record) => titled(OUTPUT.statement, accountOf(record).card.name),
    data: (record, company, params) => {
      const { name, phone } = accountOf(record).card;
      return {
        company,
        document: heading(OUTPUT.statement, ""),
        ...accountStatementData({
          statement: statementOf(record, rangeOf(params)),
          customer: { name, phone },
          today: clock.today(),
          texts: statementTexts,
        }),
      };
    },
    excel: (record, params) => {
      const { tables } = accountStatementFile({
        statement: statementOf(record, rangeOf(params)),
        today: clock.today(),
        texts: statementTexts,
      });
      return { tables };
    },
  });

  type Letter = {
    readonly account_id: string;
    readonly as_of: string;
    readonly balance: number;
    readonly currency: string;
  };
  const letterOf = (id: string): Letter =>
    read.one<Letter>(
      `SELECT account_id, as_of, balance, currency FROM bookkeeping_reconciliation_letter
        WHERE id = ? AND deleted_at IS NULL`,
      id
    ) ?? refuse("NOT_FOUND", "Mektup bulunamadı.");
  outputs.register({
    code: OUTPUT.letter,
    fileName: (record, _params, printed) => ({
      of: (printed["party"] as { name: string }).name,
      document: program.outputNames[OUTPUT.letter] as string,
      detail: letterOf(record).as_of,
    }),
    layouts: { A4: said(LETTER_TEMPLATE) },
    title: (_record, _params, printed) =>
      titled(OUTPUT.letter, (printed["party"] as { name: string }).name),
    // The letter given is the letter kept: written once, in the operation that makes it.
    frozen: () => true,
    data: (record, company) => {
      const letter = letterOf(record);
      const amount = balanceInWords(
        Math.abs(letter.balance) as never,
        letter.currency
      ).replace(/ borçlu$/u, "");
      return {
        company,
        document: heading(OUTPUT.letter, ""),
        party: partyOf(letter.account_id),
        asOf: letter.as_of,
        amount: letter.balance === 0 ? "0,00" : amount,
        side:
          letter.balance === 0
            ? "hesabınızda borç ya da alacak bakiyesi yoktur"
            : letter.balance > 0
              ? `bize ${amount} borcunuz vardır`
              : `bizden ${amount} alacağınız vardır`,
      };
    },
  });

  outputs.register({
    code: OUTPUT.lateness,
    fileName: (record) => ({
      of: accountOf(record).card.name,
      document: program.outputNames[OUTPUT.lateness] as string,
      detail: clock.today(),
    }),
    layouts: { A4: said(LATENESS_TEMPLATE) },
    title: (record) => titled(OUTPUT.lateness, accountOf(record).card.name),
    data: (record, company) => {
      const { account } = accountOf(record);
      const today = clock.today();
      const debts = lateDuesOf(read, record, today);
      if (debts.length === 0)
        refuse("WRONG_STATUS", "Bu carinin geciken borcu yok.");
      return {
        company,
        document: heading(OUTPUT.lateness, ""),
        party: partyOf(record),
        today,
        currency: account.currency,
        debts: debts.map((debt) => ({
          date: debt.date,
          reference: debt.reference || "–",
          description: debt.description || dueNames.get(debt.kind),
          dueDate: debt.due_date,
          daysLate: daysBetween(debt.due_date, today),
          open: debt.open_amount,
        })),
        total: debts.reduce((sum, { open_amount: open }) => sum + open, 0),
      };
    },
  });

  outputs.register({
    code: OUTPUT.accountCard,
    fileName: (record) => ({
      of: accountOf(record).card.name,
      document: program.outputNames[OUTPUT.accountCard] as string,
    }),
    layouts: { A4: said(CARD_TEMPLATE) },
    title: (record) =>
      program.say(titled(OUTPUT.accountCard, "")) + accountOf(record).card.name,
    data: (record, company) => {
      const { account, card } = accountOf(record);
      return {
        company,
        document: heading(OUTPUT.accountCard, card.code),
        party: partyOf(record),
        kind: ACCOUNT_KINDS.find(({ value }) => value === card.kind)?.label,
        balance: balanceInWords(
          party.ledger.balance(account.id).balance,
          account.currency
        ),
        limit:
          account.creditLimit === null
            ? null
            : balanceInWords(account.creditLimit, account.currency).replace(
                / borçlu$/u,
                ""
              ),
        persons: party.persons.list(card.id).map((person) => ({
          name: person.name,
          title: person.title,
          phone: person.phone,
          email: person.email,
        })),
      };
    },
  });

  const documentOf = (id: string): CommercialDocument =>
    documents.get(id) ?? refuse("NOT_FOUND", "Belge bulunamadı.");
  /** What was paid of a document the customer owes for, and what is left of it. */
  const moneyOfDocument = (document: CommercialDocument) => {
    const { currency, id, status, storedStatus, totals, type } = document;
    if (
      storedStatus !== "final" ||
      status === "cancelled" ||
      !COLLECTED_TYPES.includes(type)
    )
      return null;
    const left = openDebtsOf(id).reduce((sum, { open }) => sum + open, 0);
    return { currency, left, paid: totals.payable - left - returnedOf(id) };
  };
  const templates = commercialDocumentTemplates(undefined, {
    beforeFooter: OWN_MONEY,
  });
  const onSmallPaper = (template: TemplateDefinition): TemplateDefinition => ({
    ...template,
    key: `${template.key}-a5`,
    paper: "A5",
  });
  const documentOutput = (
    code: string,
    layouts: Readonly<Record<string, TemplateDefinition>>
  ): void => {
    outputs.register({
      code,
      layouts,
      choices: DOCUMENT_RULES[code] ?? {},
      fileName: (record) => {
        const document = documentOf(record);
        return {
          of: document.party?.name ?? null,
          document:
            PRINTED_NAMES[document.type] ??
            (TYPE_LABELS.get(document.type) as string),
          detail: numberOf(document),
        };
      },
      title: (record) => {
        const document = documentOf(record);
        return [
          `${PRINTED_NAMES[document.type] ?? (TYPE_LABELS.get(document.type) as string)} ${numberOf(document)}`,
          document.party?.name,
        ]
          .filter(Boolean)
          .join(" · ");
      },
      data: (record, company) => {
        const document = documentOf(record);
        // A document the other side numbered is printed by that number.
        return commercialDocumentPrintData(
          { ...document, number: document.number && numberOf(document) },
          { company }
        );
      },
      frozen: (record) => commercialDocumentPaper(documentOf(record)),
      live: (record) => {
        const document = documentOf(record);
        return {
          ...commercialDocumentLiveData({
            ...document,
            number: document.number && numberOf(document),
          }),
          money: moneyOfDocument(document),
        };
      },
    });
  };
  // The invoice on the company's own pre-printed form: only its values are printed.
  registry.drawings.set(OUTPUT.invoice, ({ layout, record }) => {
    if (layout !== FORM_LAYOUT) return null;
    const form = settings.read(SETTING.invoiceForm) as unknown as InvoiceForm;
    return record === FORM_TRIAL
      ? drawCalibration(form, stylesheet, program.say)
      : drawForm(form, documentOf(record), stylesheet);
  });
  documentOutput(OUTPUT.invoice, {
    A4: templates.invoice,
    A5: onSmallPaper(templates.invoice),
  });
  documentOutput(OUTPUT.despatch, {
    A4: templates.dispatch,
    A5: onSmallPaper(templates.dispatch),
  });
  documentOutput(OUTPUT.offer, { A4: templates.offer });

  const { closing, closingRoll, receipt, receiptRoll } =
    treasuryTemplates(MONEY_TEXTS);
  const receiptOf = (id: string) => treasury.receiptData(id as MovementId);
  /** How who paid is reached, and the documents and debts the money closed. */
  const paidFor = (
    movement: string
  ): { partyPhone: string | null; purpose: string } => {
    const { names, phone } = read.one<{ names: string; phone: string | null }>(
      `SELECT c.phone_e164 AS phone, (SELECT json_group_array(w.name) FROM (
            SELECT COALESCE(doc.external_ref, doc.number, d.description) AS name FROM party_allocation l
              JOIN party_movement d ON d.id = CASE l.credit_id WHEN m.party_movement_id THEN l.debit_id ELSE l.credit_id END
              LEFT JOIN commercialdocument_document doc ON doc.movement_id = d.id
              WHERE m.party_movement_id IN (l.credit_id, l.debit_id) AND l.reversed_by IS NULL AND l.reversal_of IS NULL
              ORDER BY d.date, d.id) w) AS names
        FROM treasury_movement m LEFT JOIN party_account a ON a.id = m.party_account_id
        LEFT JOIN party_contact c ON c.id = a.contact_id WHERE m.id = ?`,
      movement
    ) as { names: string; phone: string | null };
    return { partyPhone: phone, purpose: workText(names) };
  };
  outputs.register({
    code: OUTPUT.receipt,
    fileName: (record) => {
      const { number, partyName } = receiptOf(record);
      return { of: partyName, document: "Makbuz", detail: number };
    },
    layouts: { A5: receipt, "receipt-80": receiptRoll },
    title: (record) => {
      const { number, partyName } = receiptOf(record);
      return [`Makbuz ${number}`, partyName].filter(Boolean).join(" · ");
    },
    data: (record, company) =>
      receiptPrintData(receiptOf(record), {
        company,
        texts: MONEY_TEXTS,
        ...paidFor(record),
      }),
    frozen: () => true,
    live: (record) =>
      receiptLiveData(receiptOf(record), { texts: MONEY_TEXTS }),
  });

  const sessionOf = (id: string) => treasury.sessionSummary(id as SessionId);
  outputs.register({
    code: OUTPUT.cashClose,
    fileName: (record) => {
      const { account, session } = sessionOf(record);
      return {
        of: account.name,
        document: program.outputNames[OUTPUT.cashClose] as string,
        // The day the paper says: the one it was counted on.
        detail: session.closingDate ?? session.openingDate,
      };
    },
    layouts: { A4: closing, "receipt-80": closingRoll },
    title: (record) => titled(OUTPUT.cashClose, sessionOf(record).account.name),
    data: (record, company) =>
      sessionPrintData(sessionOf(record), { company, texts: MONEY_TEXTS }),
    frozen: (record) => {
      const { closedAt } = sessionOf(record).session;
      if (closedAt === null) return false;
      // Closed again after it was opened again: the count of then has a paper of its own.
      const isLater =
        read.one(
          `SELECT 1 AS found FROM doctemplate_print
             WHERE output = ? AND record_id = ? AND document = '' AND created_at < ?`,
          OUTPUT.cashClose,
          record,
          closedAt
        ) !== undefined;
      return isLater ? closedAt : true;
    },
  });
};

export { registerOutputs };
