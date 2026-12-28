import { readCompany } from "@handijitcom/data/sqlite";
import type { TemplateDefinition } from "@handijitcom/doc-template";
import type { AccountId } from "@handijitcom/domain-party";
import type { BatchKind, Cheque, ChequeId } from "@handijitcom/domain-treasury";
import type { ChequeForm } from "@handijitcom/engine-bookkeeping-and-finance";
import {
  drawerSql,
  FORM_TRIAL,
  MONEY_TEXTS,
  OUTPUT,
  OUTPUT_NAMES,
  SETTING,
} from "@handijitcom/engine-bookkeeping-and-finance";
import { liraInWords } from "@handijitcom/tr";

import { drawLeaf, drawLeafTrial } from "./cheque-leaf";
import { refuse } from "./kit";
import type { BookkeepingWorld } from "./world";

const field = (label: string, value: string, look = ""): string =>
  `<div class="hd-field${look}"><div class="hd-field__label">${label}</div><div class="hd-field__value">${value}</div></div>`;

/** Bordro: the cheques and notes one step moved together, with their total and average due day. */
const BORDRO_TEMPLATE: TemplateDefinition = {
  key: "bookkeeping.cheque-bordro",
  name: "Çek ve senet bordrosu",
  kind: "report",
  paper: "A4",
  source: `{{> letterhead}}
<div class="hd-boxes">
${field("Kime ya da nereye", '{{to | default:"–"}}', " hd-field--2")}
${field("Tarih", "{{date | day}}")}
</div>
<table class="hd-table">
<thead><tr><th>Tür</th><th>Evrak no</th><th>Keşideci ya da borçlu</th><th>Banka</th><th>Vade</th><th class="num">Tutar</th></tr></thead>
<tbody>
{{#each cheques as cheque}}
<tr><td>{{cheque.kind}}</td><td>{{cheque.number}}</td><td>{{cheque.drawer | default:"–"}}</td><td>{{cheque.bank | default:"–"}}</td><td>{{cheque.due | day}}</td><td class="num">{{cheque.amount | money:cheque.currency}}</td></tr>
{{/each}}
</tbody>
</table>
<div class="hd-boxes">
${field("Evrak sayısı", "{{count}}")}
${field("Ortalama vade", "{{average | day}}")}
${field("Toplam", '{{total | money:"TRY"}}', " hd-field--key")}
</div>
{{#if note}}<p>{{note}}</p>{{/if}}
<div class="hd-boxes">
${field("Teslim eden", "&nbsp;", " hd-field--2")}
${field("Teslim alan", "&nbsp;", " hd-field--2")}
</div>
{{> footer}}`,
};

/**
 * Senet (bono) with every element Law 6102 article 776 asks for. It always names whom it is paid
 * to; a consumer's says that it is not to order (Law 6502 article 4/5, Law 6102 article 681/2).
 */
const NOTE_TEMPLATE: TemplateDefinition = {
  key: "bookkeeping.promissory-note",
  name: "Senet",
  kind: "letter",
  paper: "A5-landscape",
  source: `<div class="hd-boxes">
${field("Evrak no", "{{number}}")}
${field("Vade", "{{due | day}}")}
${field("Tutar", '{{amount | money:"TRY"}}', " hd-field--key")}
</div>
<h1>BONO</h1>
{{#if consumer}}
<p>İşbu bono karşılığında {{due | day}} tarihinde yalnız {{payee}} adına {{words}} kayıtsız ve şartsız ödeyeceğim. Emre yazılı değildir.</p>
{{else}}
<p>İşbu bono karşılığında {{due | day}} tarihinde {{payee}} veya emrine {{words}} kayıtsız ve şartsız ödeyeceğim.</p>
{{/if}}
<div class="hd-boxes">
${field("Düzenlenme yeri ve tarihi", "{{place}}, {{issued | day}}", " hd-field--2")}
${field("Ödeme yeri", "{{place}}")}
</div>
<div class="hd-boxes">
${field("Düzenleyen (borçlu)", "{{debtor.name}}<br>{{#if debtor.address}}{{debtor.address}}<br>{{/if}}VKN / TCKN: {{debtor.taxNumber}}", " hd-field--2")}
${field("İmza", "&nbsp;<br>&nbsp;<br>&nbsp;")}
</div>`,
};

/** Every output names a layout; the leaf is always drawn whole (`registry.drawings`), never by it. */
const LEAF_TEMPLATE: TemplateDefinition = {
  key: "bookkeeping.cheque-leaf",
  name: "Çek yaprağı",
  kind: "letter",
  paper: "A4",
  source: "<p></p>",
};

/** The printed outputs of `cheques`: the leaf, the note and the bordro. */
const registerChequeOutputs = ({
  clock,
  data,
  outputs,
  party,
  read,
  registry,
  settings,
  stylesheet,
  treasury,
}: BookkeepingWorld): void => {
  const chequeOf = (id: string): Cheque =>
    treasury.getCheque(id as ChequeId).cheque;
  const cityOf = (): string => readCompany(data)?.city ?? "";

  registry.drawings.set(OUTPUT.cheque, ({ record }) => {
    const form = settings.read(SETTING.chequeForm) as unknown as ChequeForm;
    return record === FORM_TRIAL
      ? drawLeafTrial(form, stylesheet)
      : drawLeaf(form, chequeOf(record), { css: stylesheet, place: cityOf() });
  });
  outputs.register({
    code: OUTPUT.cheque,
    layouts: { leaf: LEAF_TEMPLATE },
    data: chequeOf,
  });

  outputs.register({
    code: OUTPUT.note,
    fileName: (record) => {
      const { partyName, serialNo } = chequeOf(record);
      return {
        of: partyName,
        document: OUTPUT_NAMES[OUTPUT.note] as string,
        detail: serialNo,
      };
    },
    layouts: { "A5-landscape": NOTE_TEMPLATE },
    title: (record) =>
      `${OUTPUT_NAMES[OUTPUT.note] as string} · ${chequeOf(record).serialNo}`,
    data: (record, company) => {
      const note = chequeOf(record);
      const { amount, currency, direction, dueDate, issueDate, kind } = note;
      if (kind !== "promissory_note")
        refuse(
          "BLOCKED",
          "Çek bankanın yaprağına yazılır; senet olarak basılmaz."
        );
      if (currency !== "TRY")
        refuse(
          "BLOCKED",
          "Yalnız lira senet basılır; tutar yazıyla da yazılır."
        );
      const place = cityOf();
      if (place === "")
        refuse(
          "BLOCKED",
          "Senette düzenlenme yeri zorunludur; Ayarlar › Firma'da ili yazın."
        );
      const account = party.accounts.get(note.partyAccountId as AccountId);
      const card = account && party.contacts.get(account.contactId);
      const other = {
        name: note.partyName,
        address: [card?.address, card?.district, card?.city]
          .filter(Boolean)
          .join(", "),
        taxNumber: card?.taxNumber,
      };
      const isOurs = direction === "issued";
      return {
        company,
        number: note.serialNo,
        due: dueDate,
        amount,
        words: liraInWords(amount),
        place,
        issued: issueDate ?? clock.today(),
        payee: isOurs ? other.name : company.name,
        debtor: isOurs ? company : other,
        consumer: !isOurs && card?.taxProfile === "consumer",
      };
    },
  });

  type Bordro = {
    readonly number: string;
    readonly kind: BatchKind;
    readonly date: string;
    readonly party_name: string | null;
    readonly bank: string | null;
    readonly count: number;
    readonly total_base: number;
    readonly average_due_date: string | null;
    readonly note: string | null;
  };
  const bordroOf = (id: string): Bordro =>
    read.one<Bordro>(
      `SELECT b.number, b.kind, b.date, b.party_name, a.name AS bank, b.count, b.total_base,
          b.average_due_date, b.note
        FROM treasury_batch b LEFT JOIN treasury_account a ON a.id = b.account_id
        WHERE b.id = ? AND b.deleted_at IS NULL`,
      id
    ) ?? refuse("NOT_FOUND", "Bordro bulunamadı.");
  outputs.register({
    code: OUTPUT.bordro,
    fileName: (record) => {
      const { bank, kind, number, party_name: party } = bordroOf(record);
      return {
        of: party ?? bank,
        document: MONEY_TEXTS.batchKinds[kind],
        detail: number,
      };
    },
    layouts: { A4: BORDRO_TEMPLATE },
    title: (record) => {
      const { kind, number } = bordroOf(record);
      return `${MONEY_TEXTS.batchKinds[kind]} ${number}`;
    },
    // It says what was handed over that day, whatever became of the cheques since.
    frozen: () => true,
    data: (record, company) => {
      const bordro = bordroOf(record);
      return {
        company,
        document: {
          title: MONEY_TEXTS.batchKinds[bordro.kind].toLocaleUpperCase("tr-TR"),
          subtitle: bordro.number,
        },
        to: bordro.party_name ?? bordro.bank,
        date: bordro.date,
        count: bordro.count,
        total: bordro.total_base,
        average: bordro.average_due_date,
        note: bordro.note,
        cheques: read
          .all<{
            kind: Cheque["kind"];
            number: string;
            drawer: string | null;
            bank: string | null;
            due: string;
            amount: number;
            currency: string;
          }>(
            `SELECT q.kind, q.serial_no AS number, ${drawerSql("q")} AS drawer, q.bank_name AS bank,
                q.due_date AS due, q.amount, q.currency
              FROM treasury_cheque_event e JOIN treasury_cheque q ON q.id = e.cheque_id
              WHERE e.batch_id = ? ORDER BY q.due_date, q.id`,
            record
          )
          .map(({ kind, ...cheque }) => ({
            ...cheque,
            kind: MONEY_TEXTS.chequeKinds[kind],
          })),
      };
    },
  });
};

export { registerChequeOutputs };
