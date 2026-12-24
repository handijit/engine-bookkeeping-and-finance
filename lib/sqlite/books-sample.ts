import type { SampleScript } from "@handijitcom/engine-kit/sqlite";

const ONE = 10_000;
const LIRA = 100;

type Row = { readonly id: string; readonly version: number };
/** Days before today, lira, debit or credit, what for, the days until due, why over the limit. */
type Line = readonly [
  days: number,
  lira: number,
  side: "debit" | "credit",
  text: string,
  due?: number,
  reason?: string,
];
type Sampled = {
  readonly name: string;
  readonly kind: "customer" | "supplier" | "both" | "employee";
  readonly phone?: string;
  readonly city?: string;
  readonly district?: string;
  readonly group?: string;
  readonly tax?: readonly [number: string, office: string];
  readonly currency?: "USD" | "EUR";
  readonly limit?: number;
  readonly opening?: number;
  readonly lines: readonly Line[];
};
type Spent = {
  readonly days: number;
  readonly lira: number;
  readonly name: string;
  readonly text: string;
  readonly from: string;
  readonly vat?: number;
};
/** Bills: when, whose, what, due after how many days, and what became of each. */
type Bill = {
  readonly days: number;
  readonly name: string;
  readonly type?: string;
  readonly number?: string;
  readonly due?: number;
  /** A card's name and how many; a line of its own words says its price too. */
  readonly lines: readonly (readonly [
    name: string,
    quantity: number,
    lira?: number,
  ])[];
  /** Paid so many days before today, to the till or the bank; all of it without a sum. */
  readonly paid?: {
    readonly days: number;
    readonly place: string;
    readonly lira?: number;
  };
  readonly end?: "draft" | "cancelled" | "returned";
};
/** Cheques and notes: when, whose, whose paper, due from today, and the steps it took since. */
type Paper = {
  readonly days: number;
  readonly name: string;
  readonly way: "receive" | "issue";
  readonly kind?: "promissory_note";
  readonly number: string;
  readonly lira: number;
  readonly due: number;
  readonly bank?: string;
  readonly steps?: readonly {
    readonly days: number;
    readonly to: "sent_for_collection" | "collected" | "bounced";
  }[];
};

/** A sample's rows; a day is so many days before today and a name one of the sample's own. */
type BooksSample = {
  /** How many days ago the business began to keep them; default 60, its tills 40. */
  readonly since?: number;
  readonly quickTexts?: readonly {
    readonly text: string;
    readonly shortcut: string;
    readonly side: "debit" | "credit";
  }[];
  /** The tag of the cariler that have a risk limit. */
  readonly regularTag: string;
  readonly cards: readonly Sampled[];
  readonly people?: readonly {
    readonly of: string;
    readonly name: string;
    readonly title: string;
    readonly phone: string;
  }[];
  readonly promises?: readonly {
    readonly days: number;
    readonly of: string;
    /** The day it was promised for, from today. */
    readonly on: number;
    readonly lira: number;
    readonly note: string;
  }[];
  readonly notes?: readonly {
    readonly days: number;
    readonly of: string;
    readonly text: string;
  }[];
  readonly letters?: readonly {
    readonly days: number;
    readonly of: string;
    readonly asOf: number;
  }[];
  readonly tasks?: readonly { readonly title: string; readonly due: number }[];
  /** Name, group, unit, sale and purchase price, stock, critical level and VAT rate. */
  readonly goods: readonly (readonly [
    name: string,
    group: string,
    unit: string,
    sale: number,
    cost: number,
    stock: number,
    critical: number | null,
    vat?: number,
  ])[];
  readonly services?: readonly (readonly [name: string, lira: number])[];
  readonly warehouses?: readonly {
    readonly code: string;
    readonly name: string;
  }[];
  /** The tills, banks and cards; the first bank takes what is paid to a bank. */
  readonly money: readonly {
    readonly name: string;
    readonly kind: string;
    readonly lira: number;
    readonly limit?: number;
    readonly bank?: string;
  }[];
  readonly categories: readonly {
    readonly name: string;
    readonly kind: "expense" | "income";
  }[];
  readonly spent: readonly Spent[];
  readonly bills: readonly Bill[];
  readonly papers: readonly Paper[];
  readonly transfers?: readonly {
    readonly days: number;
    readonly from: string;
    readonly to: string;
    readonly lira: number;
    readonly text: string;
  }[];
  /** The day whose till was counted, and how much was missing. */
  readonly dayEnd?: {
    readonly days: number;
    readonly missing: number;
    readonly note: string;
  };
  readonly recurring?: readonly {
    readonly name: string;
    readonly kind: "payment" | "expense" | "invoice";
    readonly start: number;
    readonly lira: number;
    readonly category?: string;
    readonly place?: string;
    readonly of?: string;
    readonly vat?: number;
  }[];
  /** A bank's statement as its file has it: days, words, amount. */
  readonly statement?: {
    readonly of: string;
    readonly fileName: string;
    readonly rows: readonly (readonly [
      days: number,
      text: string,
      amount: string,
    ])[];
  };
};

const shift = (day: string, days: number): string =>
  new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);

/** What a dollar or a euro is valued at in a sample. */
const SAMPLE_RATE = 41_250_000;

/**
 * A program's sample books, written through the engine's own operations in the order a user would:
 * the cariler and their lines, the goods, then the money, the bills and the papers day by day.
 */
const booksSample =
  (sample: BooksSample): SampleScript =>
  (call, { has, on, today }) => {
    /** A record's channels answer `{ row }`, an operation its value. */
    const save = (channel: string, values: object): Row =>
      call<{ readonly row: Row }>(`${channel}:save`, values).row;
    const once = (channel: string): ((name: string) => string) => {
      const known = new Map<string, string>();
      return (name) => {
        const id = known.get(name) ?? save(channel, { name }).id;
        known.set(name, id);
        return id;
      };
    };
    const cards = new Map<string, string>();
    const idOf = (name: string): string => cards.get(name) as string;

    /** Writes a bill as its page does: the draft first, then issued. */
    const write = ({
      days,
      due,
      end,
      lines,
      name,
      number = undefined,
      type = "sales_invoice",
    }: Bill): string => {
      const date = shift(today, -days);
      const draft = call<Row>("billing.document.write", {
        type,
        date,
        dueDate: due === undefined ? date : shift(today, due - days),
        accountId: idOf(name),
        externalRef: number ?? null,
        // A shop whose prices have VAT in them writes its bills so too.
        pricesIncludeVat: call<{ readonly pricesIncludeVat: boolean }>(
          "billing.document.start",
          { type }
        ).pricesIncludeVat,
        lines: lines.map(([text, quantity, lira]) => {
          if (lira !== undefined)
            return {
              description: text,
              quantity: quantity * ONE,
              unitCode: "C62",
              unitPrice: lira * ONE,
              vatRate: 2_000,
            };
          const [goods] = call<
            {
              readonly itemType: string;
              readonly variant: string;
              readonly salePrice: number;
              readonly purchasePrice: number;
            }[]
          >("billing.goods.find", { search: text });
          return {
            item: { type: goods?.itemType, id: goods?.variant },
            quantity: quantity * ONE,
            unitPrice:
              type === "purchase_invoice"
                ? goods?.purchasePrice
                : goods?.salePrice,
          };
        }),
      });
      if (end === "draft") return draft.id;
      call("billing.invoice.issue", { id: draft.id, version: draft.version });
      if (end === "cancelled")
        call("billing.document.cancel", {
          id: draft.id,
          reason: "Yanlış cariye kesildi",
        });
      if (end === "returned") {
        const back = call<Row>("billing.invoice.return", { id: draft.id });
        const { document } = call<{ document: Row }>("billing.document.view", {
          id: back.id,
        });
        call("billing.invoice.issue", {
          id: back.id,
          version: document.version,
        });
      }
      return draft.id;
    };

    if (has("party")) {
      for (const text of sample.quickTexts ?? [])
        save("party.quick-text", text);
      const groupOf = once("party.group");
      const { id: regular } = save("party.tag", {
        name: sample.regularTag,
      });
      for (const card of sample.cards) {
        const oldest = Math.max(
          sample.since ?? 60,
          ...card.lines.map(([days]) => days)
        );
        on(shift(today, -oldest - 5), () => {
          const { id } = save("party.account", {
            name: card.name,
            kind: card.kind,
            phone: card.phone ?? null,
            city: card.city ?? null,
            district: card.district ?? null,
            currency: card.currency ?? "TRY",
            contact_group:
              card.group === undefined ? null : groupOf(card.group),
            tags: card.limit === undefined ? [] : [regular],
            credit_limit: card.limit === undefined ? null : card.limit * LIRA,
            ...(card.tax === undefined
              ? {}
              : {
                  tax_profile: "company",
                  tax_number: card.tax[0],
                  tax_office: card.tax[1],
                }),
            ...(card.opening === undefined
              ? {}
              : { opening_balance: card.opening * LIRA }),
          });
          cards.set(card.name, id);
        });
        for (const [days, lira, side, description, due, reason] of card.lines)
          on(shift(today, -days), () =>
            call("party.quickMovement", {
              account: idOf(card.name),
              amount: lira * LIRA,
              side,
              description,
              date: shift(today, -days),
              due_date: due === undefined ? null : shift(today, due - days),
              reason: reason ?? "",
              rate: card.currency === undefined ? null : SAMPLE_RATE,
            })
          );
      }
      for (const { of, ...person } of sample.people ?? [])
        save("party.person", { account: idOf(of), ...person });
      for (const { days, lira, note, of, on: promised } of sample.promises ??
        [])
        on(shift(today, -days), () =>
          save("party.promise", {
            account: idOf(of),
            promised_on: shift(today, promised),
            amount: lira * LIRA,
            note,
          })
        );
      for (const { days, of, text } of sample.notes ?? [])
        on(shift(today, -days), () =>
          call("party.note.add", { account: idOf(of), text })
        );
      call("party.promise.scan", {});
    }
    if (has("reminders"))
      for (const { due, title } of sample.tasks ?? [])
        call("reminders.task.add", { title, dueDate: shift(today, due) });
    if (has("catalog")) {
      const groupOf = once("catalog.group");
      on(shift(today, -(sample.since ?? 60)), () => {
        for (const [
          name,
          group,
          unit,
          sale,
          cost,
          stock,
          critical,
          vat = 100,
        ] of sample.goods)
          save("catalog.product", {
            name,
            group: groupOf(group),
            unit,
            sale_price: Math.round(sale * ONE),
            purchase_price: Math.round(cost * ONE),
            vat_rate: vat,
            opening_stock: stock * ONE,
            critical: critical === null ? null : critical * ONE,
          });
        for (const [name, price] of sample.services ?? [])
          save("catalog.product", {
            name,
            kind: "service",
            unit: "adet",
            sale_price: price * ONE,
            vat_rate: 2_000,
          });
      });
      for (const warehouse of sample.warehouses ?? [])
        save("catalog.warehouse", { ...warehouse, kind: "warehouse" });
    }
    if (has("treasury")) {
      const accounts = new Map<string, string>();
      const accountOf = (name: string): string => accounts.get(name) as string;
      const mainBank =
        sample.money.find(({ kind }) => kind === "bank")?.name ?? "";
      const tills = sample.money
        .filter(({ kind }) => kind === "cash")
        .map(({ name }) => name);
      // A program's first lists are in the file already; only what is missing is added.
      const categoryOf = new Map(
        call<{ rows: readonly (Row & { readonly name: string })[] }>(
          "treasury.category:list",
          { limit: 500 }
        ).rows.map(({ id, name }) => [name, id])
      );
      for (const category of sample.categories)
        if (!categoryOf.has(category.name))
          categoryOf.set(category.name, save("treasury.category", category).id);
      const kindOf = new Map(
        sample.categories.map(({ kind, name }) => [name, kind])
      );
      on(shift(today, -(sample.since ?? 40)), () => {
        for (const { bank: bankName, kind, limit, lira, name } of sample.money)
          accounts.set(
            name,
            save("treasury.account", {
              name,
              kind,
              opening_balance: lira * LIRA,
              ...(bankName === undefined ? {} : { bank_name: bankName }),
              ...(limit === undefined ? {} : { credit_limit: limit * LIRA }),
            }).id
          );
      });
      // In the order they happened: a till's days follow one another.
      const events: { readonly days: number; readonly run: () => void }[] =
        sample.spent.map(({ days, from, lira, name, text, vat }) => ({
          days,
          run: () =>
            call("treasury.quickExpense", {
              account: accountOf(from),
              category: categoryOf.get(name),
              kind: kindOf.get(name),
              amount: lira * LIRA,
              description: text,
              vat_rate: vat ?? null,
            }),
        }));
      if (has("billing"))
        for (const bill of sample.bills) {
          let id = "";
          events.push({
            days: bill.days,
            run: () => {
              id = write(bill);
            },
          });
          const { paid } = bill;
          if (paid !== undefined)
            events.push({
              days: paid.days,
              run: () => {
                const { openAmount } = call<{ openAmount: number }>(
                  "billing.document.view",
                  { id }
                );
                const isBank = !tills.includes(paid.place);
                call(
                  bill.type === "purchase_invoice"
                    ? "billing.pay"
                    : "billing.collect",
                  {
                    account: idOf(bill.name),
                    amount:
                      paid.lira === undefined ? openAmount : paid.lira * LIRA,
                    method: isBank ? "wire_transfer" : "cash",
                    place: accountOf(paid.place),
                    document: id,
                  }
                );
              },
            });
        }
      if (has("cheques"))
        for (const {
          bank,
          kind,
          lira,
          name,
          number,
          steps,
          ...paper
        } of sample.papers) {
          let ids: readonly string[] = [];
          events.push({
            days: paper.days,
            run: () => {
              ({ ids } = call<{ ids: string[] }>(`cheques.${paper.way}`, {
                account: idOf(name),
                items: [
                  {
                    kind: kind ?? "cheque",
                    number,
                    bank: bank ?? null,
                    due_date: shift(today, paper.due),
                    issue_date: shift(today, -paper.days),
                    amount: lira * LIRA,
                  },
                ],
              }));
            },
          });
          for (const { days, to } of steps ?? [])
            events.push({
              days,
              run: () =>
                call("cheques.move", {
                  ids,
                  to,
                  ...(to === "bounced"
                    ? {
                        bank_note: "Karşılığı yoktur",
                        bank_liability: lira * LIRA,
                      }
                    : { place: accountOf(mainBank) }),
                }),
            });
        }
      for (const { days, run } of events.sort((a, b) => b.days - a.days))
        on(shift(today, -days), run);
      if (has("billing")) call("billing.unbilled.scan", {});
      for (const { days, from, lira, text, to } of sample.transfers ?? [])
        on(shift(today, -days), () =>
          call("treasury.transfer", {
            from: accountOf(from),
            to: accountOf(to),
            amount: lira * LIRA,
            description: text,
          })
        );
      const { dayEnd } = sample;
      const ours = new Set(accounts.values());
      if (dayEnd !== undefined)
        on(shift(today, -dayEnd.days), () => {
          const open = call<{
            tills: {
              accountId: string;
              summary: { session: Row; expected: number } | null;
            }[];
          }>("treasury.session.read", {});
          call("treasury.session.close", {
            // A till of the company's own is not the sample's to count.
            counts: open.tills.flatMap(({ accountId, summary }) =>
              summary === null || !ours.has(accountId)
                ? []
                : [
                    {
                      session: summary.session.id,
                      counted: summary.expected - dayEnd.missing * LIRA,
                      note: dayEnd.note,
                    },
                  ]
            ),
          });
        });
      if (has("schedules"))
        for (const {
          category,
          lira,
          of,
          place,
          start,
          vat,
          ...repeated
        } of sample.recurring ?? [])
          save("schedules.recurring", {
            frequency: "monthly",
            ...repeated,
            amount: lira * LIRA,
            start: shift(today, start),
            ...(category === undefined
              ? {}
              : { category: categoryOf.get(category) }),
            ...(place === undefined ? {} : { place: accountOf(place) }),
            ...(of === undefined ? {} : { account: idOf(of) }),
            ...(vat === undefined ? {} : { vat_rate: vat }),
          });
      const { statement } = sample;
      if (has("reconciliation") && statement !== undefined)
        call("reconciliation.file.import", {
          account: accountOf(statement.of),
          fileName: statement.fileName,
          firstRow: 2,
          mapping: { date: 0, description: 1, amount: 2 },
          rows: statement.rows.map(([days, text, amount]) => [
            shift(today, -days).split("-").reverse().join("."),
            text,
            amount,
          ]),
        });
    }
    // A letter says the balance as the books stand: it is written once they do.
    if (has("party"))
      for (const { asOf, days, of } of sample.letters ?? [])
        on(shift(today, -days), () =>
          save("party.letter", {
            account: idOf(of),
            as_of: shift(today, -asOf),
          })
        );
  };

export type { BooksSample };
export { booksSample };
