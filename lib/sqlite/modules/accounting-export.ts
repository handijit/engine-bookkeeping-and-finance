import { ALL_DOMAINS } from "@handijitcom/access";
import { sha256Hex } from "@handijitcom/data/sqlite";
import { endOfMonth } from "@handijitcom/date";
import type { TemplateDefinition } from "@handijitcom/doc-template";
import { VAT_TIERS, vatRateOn } from "@handijitcom/domain-tax";
import type { CategoryId } from "@handijitcom/domain-treasury";
import {
  CODE_GROUPS,
  CODED_KINDS,
  CODED_TYPES,
  OTHER_SOURCES,
  OUTPUT,
  OUTPUT_NAMES,
  SUGGESTED_CODES,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type {
  CodeSource,
  CodeSourceType,
} from "@handijitcom/engine-bookkeeping-and-finance";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { readJournal } from "../journal";
import type { Leg, Voucher } from "../journal";
import { IN, refuse } from "../kit";
import type { BookkeepingWorld, StoredRow } from "../world";

type CodeRow = StoredRow & {
  readonly source_type: Exclude<CodeSourceType, "category">;
  readonly source_code: string;
  readonly side: CodeSource["side"];
  readonly accounting_code: string;
};
type RunRow = StoredRow & {
  readonly period: string;
  readonly file_name: string;
  readonly file_hash: string;
  readonly row_count: number;
  readonly total_debit: number;
};

/** A source with the code it has, as the accountant's page lists it. */
type CodeLine = CodeSource & {
  readonly group: string;
  readonly label: string;
  /** Null while it has none. */
  readonly value: string | null;
  readonly suggestion: string | null;
  /** Nothing waits for it: without one, the wider code is written. */
  readonly isOptional: boolean;
};

type BookLine = {
  readonly voucher: string;
  readonly date: string;
  readonly reference: string;
  readonly text: string;
  /** Empty while nobody gave it one: the accountant writes it in the file. */
  readonly code: string;
  readonly leg: Leg;
};

const SUMMARY_TEMPLATE: TemplateDefinition = {
  key: "bookkeeping.accounting-export",
  name: "Muhasebe aktarımı özeti",
  kind: "report",
  paper: "A4",
  source: `{{> letterhead}}
<table class="hd-table">
<thead><tr><th>Hesap kodu</th><th>Ne için</th><th class="num">Borç</th><th class="num">Alacak</th></tr></thead>
<tbody>
{{#each codes as line}}
<tr><td>{{line.code}}</td><td>{{line.label}}</td><td class="num">{{line.debit | money:"TRY"}}</td><td class="num">{{line.credit | money:"TRY"}}</td></tr>
{{/each}}
</tbody>
</table>
<div class="hd-boxes">
<div class="hd-field"><div class="hd-field__label">Dönem</div><div class="hd-field__value">{{from | day}} – {{to | day}}</div></div>
<div class="hd-field"><div class="hd-field__label">Fiş satırı</div><div class="hd-field__value">{{count}}</div></div>
<div class="hd-field hd-field--key"><div class="hd-field__label">Borç toplamı</div><div class="hd-field__value">{{total | money:"TRY"}}</div></div>
<div class="hd-field hd-field--key"><div class="hd-field__label">Alacak toplamı</div><div class="hd-field__value">{{total | money:"TRY"}}</div></div>
</div>
{{> footer}}`,
};

const keyOf = ({ code, side, type }: CodeSource): string =>
  `${type}|${code}|${side}`;
const codeText = z
  .string()
  .trim()
  .max(40, "Hesap kodu en çok 40 karakter olur.");
const PERIOD_KEY = /^\d{4}-(0[1-9]|1[0-2])$/u;
const periodInput = z.object({
  period: z.string().regex(PERIOD_KEY, "Bir ay seçin."),
});
const monthText = (period: string): string =>
  new Date(`${period}-01T00:00:00Z`).toLocaleDateString("tr-TR", {
    month: "long",
    timeZone: "UTC",
    year: "numeric",
  });
const lira = (amount: number): number => amount / 100;

/**
 * `accounting-export`: a month's books as an Excel file for the accountant's own program, every
 * line under its accounting code, and the month locked behind it.
 */
const accountingExportModule = (world: BookkeepingWorld): OperationTable => {
  const {
    clock,
    operations,
    outputs,
    periods,
    product,
    program,
    read,
    treasury,
  } = world;
  const codes = world.store<CodeRow>("account_map");
  const runs = world.store<RunRow>("export_run");

  // --- Hesap kodları ----------------------------------------------------------------------
  /** Everything that may have a code, with it; `asked` adds what a period needs beside them. */
  const linesOf = (asked: readonly CodeSource[] = []): readonly CodeLine[] => {
    const kept = new Map(
      codes
        .list()
        .map((row) => [
          `${row.source_type}|${row.source_code}|${row.side}`,
          row.accounting_code,
        ])
    );
    const today = clock.today();
    const accounts = treasury.listAccounts({ includeInactive: true });
    const categories = treasury.listCategories({ includeInactive: true });
    const wanted = new Set(asked.map(keyOf));
    const line = (
      source: CodeSource,
      label: string,
      {
        isOptional = false,
        suggested = `${source.type}|${source.code}`,
        value = kept.get(keyOf(source)) ?? null,
      }: {
        readonly isOptional?: boolean;
        readonly suggested?: string;
        readonly value?: string | null;
      } = {}
    ): CodeLine => ({
      ...source,
      group: program.say(CODE_GROUPS[source.type]),
      label,
      value,
      suggestion: SUGGESTED_CODES[suggested] ?? null,
      isOptional,
    });
    const rates = new Set([
      ...VAT_TIERS.map((tier) => String(vatRateOn(tier, today))),
      ...asked
        .filter(({ type }) => type === "vat_rate")
        .map(({ code }) => code),
    ]);
    const listed = [
      ...CODED_KINDS.map(({ label, value }) =>
        line({ type: "party_kind", code: value, side: "both" }, label)
      ),
      ...accounts
        .map((account) => ({
          account,
          source: {
            type: "treasury_account",
            code: account.id,
            side: "both",
          } as const,
        }))
        .filter(
          ({ account, source }) => account.isActive || wanted.has(keyOf(source))
        )
        .map(({ account, source }) =>
          line(source, account.name, {
            suggested: `treasury_account|${account.kind}`,
          })
        ),
      ...categories
        .map((category) => ({
          category,
          source: {
            type: "category",
            code: category.id,
            side: "both",
          } as const,
        }))
        .filter(
          ({ category, source }) =>
            category.isActive || wanted.has(keyOf(source))
        )
        .map(({ category, source }) =>
          line(source, category.path, { value: category.accountingCode })
        ),
      ...CODED_TYPES.map(({ label, value }) =>
        line({ type: "document_type", code: value, side: "both" }, label)
      ),
      ...product.groups.list().flatMap(({ id, name }) =>
        (
          [
            ["credit", "satış"],
            ["debit", "alış"],
          ] as const
        ).map(([side, word]) =>
          line({ type: "product_group", code: id, side }, `${name} (${word})`, {
            isOptional: true,
          })
        )
      ),
      ...[...rates]
        .sort((one, two) => Number(two) - Number(one))
        .flatMap((rate) =>
          (
            [
              ["credit", "hesaplanan"],
              ["debit", "indirilecek"],
            ] as const
          ).map(([side, word]) =>
            line(
              { type: "vat_rate", code: rate, side },
              `%${(Number(rate) / 100).toLocaleString("tr-TR")} KDV (${word})`,
              { suggested: `vat_rate|${side}` }
            )
          )
        ),
      line(
        { type: "withholding", code: "vat", side: "both" },
        "KDV tevkifatı (alışta kesilen)"
      ),
      line(
        { type: "withholding", code: "stopaj", side: "credit" },
        "Stopaj (alışta kesilen)",
        { suggested: "withholding|stopaj|credit" }
      ),
      line(
        { type: "withholding", code: "stopaj", side: "debit" },
        "Stopaj (sizden kesilen)",
        { suggested: "withholding|stopaj|debit" }
      ),
      ...OTHER_SOURCES.map(({ label, value }) =>
        line({ type: "other", code: value, side: "both" }, program.say(label))
      ),
    ];
    // Whatever a line was written for is asked about, a source of a later version too.
    const known = new Set(listed.map(keyOf));
    return [
      ...listed,
      ...asked
        .filter((source) => !known.has(keyOf(source)))
        .map((source) => line(source, source.code)),
    ];
  };

  // --- Dönem ------------------------------------------------------------------------------
  const rangeOf = (period: string) => ({
    from: `${period}-01`,
    to: endOfMonth(`${period}-01`),
  });
  /** The month's lines under their codes, and the sources that have none yet. */
  const booksOf = (period: string) => {
    const vouchers = readJournal(read, rangeOf(period));
    const needed = new Map<string, CodeSource>();
    for (const { legs } of vouchers)
      for (const { source } of legs) needed.set(keyOf(source), source);
    const all = linesOf([...needed.values()]);
    const valueOf = new Map(all.map((line) => [keyOf(line), line.value]));
    // A leg's finer source (a product group) counts when it has a code of its own.
    const codeOf = ({ finer, source }: Leg): string | null =>
      [finer, source]
        .map((each) =>
          each === undefined ? null : (valueOf.get(keyOf(each)) ?? null)
        )
        .find((value) => value !== null) ?? null;
    const lines: BookLine[] = [];
    const missing = new Set<string>();
    vouchers.forEach(({ date, legs, reference, text }: Voucher, index) => {
      const voucher = `${period}-${String(index + 1).padStart(5, "0")}`;
      for (const leg of legs) {
        const code = codeOf(leg);
        if (code === null) missing.add(keyOf(leg.source));
        lines.push({ voucher, date, reference, text, code: code ?? "", leg });
      }
    });
    return {
      lines,
      labels: new Map(all.map((line) => [keyOf(line), line.label])),
      missing: all.filter((line) => missing.has(keyOf(line))),
      vouchers: vouchers.length,
      total: vouchers.reduce(
        (sum, { legs }) =>
          sum + legs.reduce((own, { amount }) => own + Math.max(amount, 0), 0),
        0
      ),
    };
  };
  /** What says that a month's lines are still those given; a card's new name changes none. */
  const hashOf = (lines: readonly BookLine[]): string =>
    sha256Hex(
      JSON.stringify(
        lines.map(({ code, date, leg, voucher }) => [
          voucher,
          date,
          code,
          leg.amount,
          leg.party?.code ?? "",
        ])
      )
    );
  /** A month's books ready to be given: it is over, and there are lines. */
  const readyBooks = (period: string) => {
    if (rangeOf(period).to > clock.today())
      refuse("INVALID", "Ay bitmeden dönem kapatılmaz.", { field: "period" });
    const books = booksOf(period);
    if (books.lines.length === 0)
      refuse("INVALID", "Bu ayda aktarılacak kayıt yok.", { field: "period" });
    return books;
  };
  /** What a run keeps of a month's books. */
  const runOf = (
    period: string,
    { lines, total }: ReturnType<typeof booksOf>
  ) => ({
    period,
    file_name: `muhasebe-aktarimi-${period}.xlsx`,
    file_hash: hashOf(lines),
    row_count: lines.length,
    total_debit: total,
    total_credit: total,
  });
  /**
   * The books of a kept export, as they were given; or of a month ("2026-11") that is about to be:
   * its file is written before the month is locked behind it.
   */
  const givenBooks = (id: string) => {
    if (PERIOD_KEY.test(id)) {
      const books = readyBooks(id);
      return { run: runOf(id, books), books };
    }
    const run = runs.get(id) ?? refuse("NOT_FOUND", "Aktarım bulunamadı.");
    const books = booksOf(run.period);
    if (hashOf(books.lines) !== run.file_hash)
      refuse(
        "WRONG_STATUS",
        `${monthText(run.period)} bu aktarımdan sonra değişti. Dönemi yeniden aktarın.`
      );
    return { run, books };
  };
  /** Each code's sums, by what it stands for. */
  const sumsOf = ({ labels, lines }: ReturnType<typeof booksOf>) => {
    const sums = new Map<
      string,
      { code: string; labels: Set<string>; debit: number; credit: number }
    >();
    for (const { code, leg } of lines) {
      const label = labels.get(keyOf(leg.source)) as string;
      // Those without a code stay apart, each under what it is for.
      const key = code === "" ? `~${label}` : code;
      const sum = sums.get(key) ?? {
        code,
        labels: new Set(),
        debit: 0,
        credit: 0,
      };
      sum.labels.add(label);
      if (leg.amount > 0) sum.debit += leg.amount;
      else sum.credit -= leg.amount;
      sums.set(key, sum);
    }
    return [...sums]
      .sort(([one], [two]) => one.localeCompare(two, "tr"))
      .map(([, { code, credit, debit, labels: of }]) => ({
        code,
        label: [...of].join(", "),
        debit,
        credit,
      }));
  };

  outputs.register({
    code: OUTPUT.accounting,
    fileName: (record) => ({
      document: OUTPUT_NAMES[OUTPUT.accounting] as string,
      detail: givenBooks(record).run.period,
    }),
    layouts: { A4: SUMMARY_TEMPLATE },
    title: (record) =>
      `${OUTPUT_NAMES[OUTPUT.accounting] as string} ${monthText(givenBooks(record).run.period)}`,
    data: (record, company) => {
      const { books, run } = givenBooks(record);
      return {
        company,
        document: {
          title: "MUHASEBE AKTARIMI",
          subtitle: monthText(run.period),
        },
        ...rangeOf(run.period),
        codes: sumsOf(books),
        count: run.row_count,
        total: run.total_debit,
      };
    },
    excel: (record) => {
      const { books, run } = givenBooks(record);
      return {
        fileName: run.file_name,
        tables: [
          {
            name: "Fiş satırları",
            columns: [
              { header: "Fiş no", width: 16 },
              { header: "Tarih", kind: "date" },
              { header: "Belge no", width: 20 },
              { header: "Hesap kodu", width: 14 },
              { header: "Ne için", width: 28 },
              { header: program.say("Cari kodu"), width: 12 },
              { header: program.say("Cari"), width: 30 },
              { header: "Vergi no", width: 14 },
              { header: "Açıklama", width: 36 },
              { header: "Borç", kind: "money" },
              { header: "Alacak", kind: "money" },
              { header: "Döviz tutarı", kind: "money" },
              { header: "Döviz", width: 8 },
            ],
            rows: books.lines.map(
              ({ code, date, leg, reference, text, voucher }) => [
                voucher,
                date,
                reference,
                code,
                books.labels.get(keyOf(leg.source)) as string,
                leg.party?.code ?? null,
                leg.party?.name ?? null,
                leg.party?.taxNumber ?? null,
                text,
                leg.amount > 0 ? lira(leg.amount) : null,
                leg.amount < 0 ? lira(-leg.amount) : null,
                leg.foreign === undefined
                  ? null
                  : lira(Math.abs(leg.foreign.amount)),
                leg.foreign?.currency ?? null,
              ]
            ),
          },
          {
            name: "Hesap özeti",
            columns: [
              { header: "Hesap kodu", width: 14 },
              { header: "Ne için", width: 44 },
              { header: "Borç", kind: "money" },
              { header: "Alacak", kind: "money" },
            ],
            rows: sumsOf(books).map(({ code, credit, debit, label }) => [
              code,
              label,
              lira(debit),
              lira(credit),
            ]),
          },
        ],
      };
    },
  });

  return operationTable(operations, "accounting-export", {
    // What stands in the month's way, before anything is written.
    "accountingExport.check": operation({
      input: periodInput,
      run: ({ period }) => {
        const { from, to } = rangeOf(period);
        const { lines, missing, total, vouchers } = booksOf(period);
        return {
          // The month as it is now: `build` locks it only if its file was written of the same.
          hash: hashOf(lines),
          from,
          to,
          isOver: to <= clock.today(),
          isLocked: (periods.lockedThrough(ALL_DOMAINS) ?? "") >= to,
          vouchers,
          total,
          missing,
          // Not issued, so in no ledger: once the month is locked they cannot be dated in it.
          drafts: read.all<{
            id: string;
            type: string;
            date: string;
            name: string | null;
          }>(
            // The list's index holds what tells a draft: the month's other papers are not read.
            `SELECT id, type, date, party_name AS name
              FROM commercialdocument_document INDEXED BY bookkeeping_document_list_idx
              WHERE deleted_at IS NULL AND finalized_at IS NULL AND date BETWEEN ? AND ?
              ORDER BY date, id`,
            from,
            to
          ),
        };
      },
    }),
    "accountingExport.build": operation({
      input: periodInput.extend({ hash: z.string() }),
      write: true,
      run: ({ hash, period }) => {
        const { to } = rangeOf(period);
        const run = runOf(period, readyBooks(period));
        if (run.file_hash !== hash)
          refuse(
            "CONFLICT",
            `${monthText(period)} kayıtları bu sırada değişti.`
          );
        const [now] = periods.list();
        // Closed already, with the same lines: a second try leaves no second run.
        const [kept] = runs.list({
          where: "period = ? AND file_hash = ?",
          params: [period, hash],
          limit: 1,
        });
        if (kept !== undefined && now !== undefined && now.lockedThrough >= to)
          return { id: kept.id };
        const lock =
          now !== undefined && now.lockedThrough >= to
            ? now
            : periods.lock({
                domain: ALL_DOMAINS,
                through: to,
                reason: `${monthText(period)} muhasebeye aktarıldı`,
                ...(now === undefined ? {} : { version: now.version }),
              });
        const { id } = runs.insert({ ...run, period_lock_id: lock.id });
        return { id };
      },
    }),
    "accountingExport.runs": operation({
      input: IN.noInput,
      run: () =>
        runs.list({ orderBy: "created_at DESC, id DESC" }).map((run) => ({
          id: run.id,
          period: run.period,
          createdAt: run.created_at,
          rowCount: run.row_count,
          total: run.total_debit,
        })),
    }),
    "accountingExport.codes": operation({
      input: IN.noInput,
      run: () => linesOf(),
    }),
    // One save of the whole page: an empty code takes the source's code away.
    "accountingExport.codes.save": operation({
      input: z.object({
        items: z
          .array(
            z.object({
              type: z.enum(
                Object.keys(CODE_GROUPS) as [
                  CodeSourceType,
                  ...CodeSourceType[],
                ]
              ),
              code: IN.id,
              side: z.enum(["debit", "credit", "both"]),
              value: codeText,
            })
          )
          .max(1000),
      }),
      undo: "Hesap kodları",
      run: ({ items }) => {
        const kept = new Map(
          codes
            .list()
            .map((row) => [
              `${row.source_type}|${row.source_code}|${row.side}`,
              row,
            ])
        );
        const categories = new Map(
          treasury
            .listCategories({ includeInactive: true })
            .map((category) => [category.id as string, category])
        );
        for (const { value, ...source } of items) {
          if (source.type === "category") {
            const category =
              categories.get(source.code) ??
              refuse("NOT_FOUND", "Gelir gider türü bulunamadı.");
            if ((category.accountingCode ?? "") !== value)
              treasury.updateCategory(
                category.id as CategoryId,
                category.version,
                { accountingCode: value === "" ? null : value }
              );
            continue;
          }
          const row = kept.get(keyOf(source));
          if (row === undefined) {
            if (value !== "")
              codes.insert({
                source_type: source.type,
                source_code: source.code,
                side: source.side,
                accounting_code: value,
              });
          } else if (value === "") codes.remove(row.id, row.version);
          else if (row.accounting_code !== value)
            codes.update(row.id, row.version, { accounting_code: value });
        }
        return {};
      },
    }),
  });
};

export type { CodeLine };
export { accountingExportModule };
