// The host's sample: a small wholesaler's notebook, written through the engine's operations as a
// user would: who owes since when, what was promised, what is on the shelf.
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

const CARDS: readonly Sampled[] = [
  {
    name: "Aydın Market",
    kind: "customer",
    phone: "05325550101",
    city: "Kocaeli",
    district: "İzmit",
    group: "Perakende",
    tax: ["1234567890", "Tepecik"],
    limit: 60_000,
    opening: 8_400,
    lines: [
      [96, 18_250, "debit", "Toptan gıda", 30],
      [61, 15_000, "credit", "Banka havalesi"],
      [44, 22_900, "debit", "Toptan gıda", 30],
      [9, 12_640, "debit", "Toptan gıda", 30],
    ],
  },
  {
    name: "Bereket Lokantası",
    kind: "customer",
    phone: "05325550102",
    city: "Kocaeli",
    district: "Gebze",
    group: "Lokanta",
    limit: 25_000,
    lines: [
      [72, 9_800, "debit", "Haftalık sipariş", 15],
      [50, 11_350, "debit", "Haftalık sipariş", 15],
      [45, 6_000, "credit", "Nakit ödeme"],
      [21, 8_600, "debit", "Haftalık sipariş", 15],
      [3, 3_400, "debit", "Haftalık sipariş", 15, "Söz verdiği için yazıldı"],
    ],
  },
  {
    name: "Çınar Kafe",
    kind: "customer",
    phone: "05325550103",
    city: "İstanbul",
    district: "Kadıköy",
    group: "Lokanta",
    lines: [
      [33, 7_420, "debit", "Kahve ve çay", 30],
      [4, 5_180, "debit", "Kahve ve çay", 30],
    ],
  },
  {
    name: "Güneş Büfe",
    kind: "customer",
    phone: "05325550104",
    city: "Sakarya",
    group: "Perakende",
    lines: [
      [120, 4_300, "debit", "Veresiye", 10],
      [80, 1_500, "credit", "Nakit ödeme"],
    ],
  },
  {
    name: "Marmara Otel",
    kind: "customer",
    phone: "02625550105",
    city: "Kocaeli",
    district: "Kartepe",
    group: "Otel",
    tax: ["9876543217", "Alemdar"],
    limit: 150_000,
    lines: [
      [38, 64_300, "debit", "Aylık mutfak alışverişi", 45],
      [8, 58_750, "debit", "Aylık mutfak alışverişi", 45],
    ],
  },
  {
    name: "Nil Pastanesi",
    kind: "customer",
    phone: "05325550106",
    city: "Bursa",
    group: "Lokanta",
    lines: [
      [40, 13_700, "debit", "Un ve şeker", 30],
      [6, 13_700, "credit", "Banka havalesi"],
    ],
  },
  {
    name: "Baltic Foods Ltd.",
    kind: "customer",
    currency: "USD",
    group: "İhracat",
    lines: [[25, 4_850, "debit", "Bakliyat ihracatı", 60]],
  },
  {
    name: "Ova Un Sanayi",
    kind: "supplier",
    phone: "02665550107",
    city: "Balıkesir",
    group: "Toptancı",
    lines: [
      [58, 48_000, "credit", "Un alımı", 30],
      [30, 30_000, "debit", "Banka havalesi"],
      [12, 27_500, "credit", "Un alımı", 30],
    ],
  },
  {
    name: "Yıldız Ambalaj",
    kind: "supplier",
    phone: "02165550108",
    city: "İstanbul",
    group: "Toptancı",
    lines: [[15, 9_240, "credit", "Koli ve poşet", 30]],
  },
  {
    name: "Deniz Nakliyat",
    kind: "both",
    phone: "05325550109",
    city: "Kocaeli",
    lines: [
      [28, 6_500, "credit", "Taşıma ücreti", 15],
      [13, 2_150, "debit", "Depo kirası payı", 15],
    ],
  },
  {
    name: "Elif Kaya",
    kind: "employee",
    phone: "05325550110",
    lines: [[7, 3_000, "debit", "Avans"]],
  },
];

/** Name, group, unit, sale and purchase price, stock and critical level. */
const GOODS = [
  ["Bulgur 5 kg", "Bakliyat", "adet", 214.5, 168, 42, 20],
  ["Kırmızı mercimek 5 kg", "Bakliyat", "adet", 289, 231, 9, 15],
  ["Pirinç 5 kg", "Bakliyat", "adet", 396, 318, 64, 25],
  ["Toz şeker 50 kg", "Temel gıda", "adet", 1_985, 1_710, 12, 10],
  ["Un 25 kg", "Temel gıda", "adet", 562, 455, 38, 20],
  ["Ayçiçek yağı 18 L", "Temel gıda", "adet", 1_480, 1_262, 4, 8],
  ["Demlik çay 1 kg", "İçecek", "adet", 268, 205, 55, null],
  ["Filtre kahve", "İçecek", "kg", 645, 480, 18.5, 5],
] as const;

/** The tills, the bank and the card, with what each held when the notebook was opened. */
const MONEY = [
  { name: "Merkez kasa", kind: "cash", opening_balance: 18_500 * LIRA },
  {
    name: "Ziraat Bankası",
    kind: "bank",
    bank_name: "Ziraat Bankası",
    opening_balance: 142_300 * LIRA,
    credit_limit: 50_000 * LIRA,
  },
  {
    name: "Şirket kartı",
    kind: "credit_card",
    opening_balance: 6_200 * LIRA,
    credit_limit: 80_000 * LIRA,
  },
];
const SPENDING = [
  { name: "Dükkân kirası", kind: "expense" },
  { name: "Elektrik ve su", kind: "expense" },
  { name: "Yakıt", kind: "expense" },
  { name: "Mutfak ve temizlik", kind: "expense" },
  { name: "Hurda karton satışı", kind: "income" },
];
type Spent = {
  readonly days: number;
  readonly lira: number;
  readonly name: string;
  readonly text: string;
  readonly from: string;
  readonly vat?: number;
};
const SPENT: readonly Spent[] = [
  {
    days: 21,
    lira: 24_000,
    name: "Dükkân kirası",
    text: "Aylık kira",
    from: "Ziraat Bankası",
  },
  {
    days: 16,
    lira: 3_180,
    name: "Elektrik ve su",
    text: "Elektrik faturası",
    from: "Ziraat Bankası",
    vat: 2_000,
  },
  {
    days: 11,
    lira: 2_450,
    name: "Yakıt",
    text: "Dağıtım aracı",
    from: "Şirket kartı",
    vat: 2_000,
  },
  {
    days: 5,
    lira: 640,
    name: "Mutfak ve temizlik",
    text: "Çay, şeker, deterjan",
    from: "Merkez kasa",
    vat: 1_000,
  },
  {
    days: 3,
    lira: 900,
    name: "Hurda karton satışı",
    text: "Boş koliler",
    from: "Merkez kasa",
  },
  {
    days: 0,
    lira: 1_850,
    name: "Yakıt",
    text: "Dağıtım aracı",
    from: "Şirket kartı",
    vat: 2_000,
  },
];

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
const BILLS: readonly Bill[] = [
  {
    days: 36,
    name: "Ova Un Sanayi",
    type: "purchase_invoice",
    number: "OVA2026000000412",
    due: 30,
    lines: [
      ["Un 25 kg", 60],
      ["Toz şeker 50 kg", 20],
    ],
    paid: { days: 14, place: "Ziraat Bankası", lira: 30_000 },
  },
  {
    days: 30,
    name: "Çınar Kafe",
    due: 15,
    lines: [
      ["Filtre kahve", 3],
      ["Demlik çay 1 kg", 10],
    ],
    paid: { days: 12, place: "Ziraat Bankası" },
  },
  {
    days: 27,
    name: "Nil Pastanesi",
    due: 15,
    lines: [
      ["Un 25 kg", 10],
      ["Toz şeker 50 kg", 2],
    ],
    paid: { days: 20, place: "Merkez kasa", lira: 4_000 },
  },
  {
    days: 20,
    name: "Marmara Otel",
    due: 45,
    lines: [
      ["Pirinç 5 kg", 20],
      ["Bulgur 5 kg", 20],
    ],
  },
  {
    days: 18,
    name: "Güneş Büfe",
    lines: [
      ["Demlik çay 1 kg", 6],
      ["Toz şeker 50 kg", 1],
    ],
    paid: { days: 18, place: "Merkez kasa" },
  },
  {
    days: 14,
    name: "Yıldız Ambalaj",
    type: "purchase_invoice",
    number: "YLD2026000000087",
    due: 30,
    lines: [["Koli 40 × 40 cm", 200, 18]],
  },
  {
    days: 12,
    name: "Deniz Nakliyat",
    due: 15,
    lines: [["Raf düzenleme", 1]],
    end: "returned",
  },
  {
    days: 9,
    name: "Çınar Kafe",
    due: 15,
    lines: [
      ["Filtre kahve", 2],
      ["Nakliye", 1],
    ],
    paid: { days: 4, place: "Ziraat Bankası", lira: 1_500 },
  },
  {
    days: 7,
    name: "Marmara Otel",
    type: "sales_dispatch",
    lines: [
      ["Pirinç 5 kg", 10],
      ["Un 25 kg", 5],
    ],
  },
  {
    days: 5,
    name: "Nil Pastanesi",
    due: 30,
    lines: [["Un 25 kg", 8]],
  },
  {
    days: 2,
    name: "Güneş Büfe",
    lines: [["Pirinç 5 kg", 2]],
    end: "cancelled",
  },
  {
    days: 0,
    name: "Aydın Market",
    due: 30,
    lines: [
      ["Bulgur 5 kg", 10],
      ["Demlik çay 1 kg", 4],
    ],
    end: "draft",
  },
];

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
const PAPERS: readonly Paper[] = [
  {
    days: 34,
    name: "Marmara Otel",
    way: "receive",
    number: "4471820",
    lira: 28_000,
    due: -10,
    bank: "Garanti BBVA",
    steps: [
      { days: 12, to: "sent_for_collection" },
      { days: 9, to: "collected" },
    ],
  },
  {
    days: 31,
    name: "Güneş Büfe",
    way: "receive",
    number: "0093114",
    lira: 2_800,
    due: -6,
    bank: "Halkbank",
    steps: [
      { days: 8, to: "sent_for_collection" },
      { days: 5, to: "bounced" },
    ],
  },
  {
    days: 19,
    name: "Aydın Market",
    way: "receive",
    number: "7720145",
    lira: 9_800,
    due: 3,
    bank: "Akbank",
    steps: [{ days: 2, to: "sent_for_collection" }],
  },
  {
    days: 17,
    name: "Aydın Market",
    way: "receive",
    number: "7720146",
    lira: 12_000,
    due: 33,
    bank: "Akbank",
  },
  {
    days: 13,
    name: "Marmara Otel",
    way: "receive",
    number: "4471833",
    lira: 45_000,
    due: 20,
    bank: "Garanti BBVA",
  },
  {
    days: 10,
    name: "Bereket Lokantası",
    way: "receive",
    kind: "promissory_note",
    number: "S-12",
    lira: 6_000,
    due: 40,
  },
  {
    days: 11,
    name: "Ova Un Sanayi",
    way: "issue",
    number: "1180021",
    lira: 22_000,
    due: 18,
    bank: "Ziraat Bankası",
  },
  {
    days: 6,
    name: "Yıldız Ambalaj",
    way: "issue",
    kind: "promissory_note",
    number: "V-03",
    lira: 4_000,
    due: 45,
  },
];

const shift = (day: string, days: number): string =>
  new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);

export const SAMPLE: SampleScript = (call, { has, on, today }) => {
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
    for (const [text, shortcut, side] of [
      ["Toptan gıda", "tg", "debit"],
      ["Nakit ödeme", "no", "credit"],
      ["Banka havalesi", "bh", "credit"],
      ["Avans", "av", "debit"],
    ])
      save("party.quick-text", { text, shortcut, side });
    const groupOf = once("party.group");
    const { id: regular } = save("party.tag", { name: "Düzenli müşteri" });
    for (const card of CARDS) {
      const oldest = Math.max(...card.lines.map(([days]) => days));
      on(shift(today, -oldest - 5), () => {
        const { id } = save("party.account", {
          name: card.name,
          kind: card.kind,
          phone: card.phone ?? null,
          city: card.city ?? null,
          district: card.district ?? null,
          currency: card.currency ?? "TRY",
          contact_group: card.group === undefined ? null : groupOf(card.group),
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
            rate: card.currency === undefined ? null : 41_250_000,
          })
        );
    }
    save("party.person", {
      account: idOf("Marmara Otel"),
      name: "Selin Aksoy",
      title: "Satın alma",
      phone: "05325550120",
    });
    on(shift(today, -6), () => {
      save("party.promise", {
        account: idOf("Bereket Lokantası"),
        promised_on: today,
        amount: 10_000 * LIRA,
        note: "Ay sonunu beklemeden ödeyecek",
      });
      call("party.note.add", {
        account: idOf("Aydın Market"),
        text: "Teslimatı sabah 9'dan önce istiyor.",
      });
      save("party.letter", {
        account: idOf("Marmara Otel"),
        as_of: shift(today, -7),
      });
    });
    call("party.promise.scan", {});
  }
  if (has("reminders"))
    call("reminders.task.add", {
      title: "Yeni fiyat listesini müşterilere gönder",
      dueDate: today,
    });
  if (has("catalog")) {
    const groupOf = once("catalog.group");
    on(shift(today, -60), () => {
      for (const [name, group, unit, sale, cost, stock, critical] of GOODS)
        save("catalog.product", {
          name,
          group: groupOf(group),
          unit,
          sale_price: Math.round(sale * ONE),
          purchase_price: Math.round(cost * ONE),
          vat_rate: 100,
          opening_stock: stock * ONE,
          critical: critical === null ? null : critical * ONE,
        });
      for (const [name, price] of [
        ["Nakliye", 1_250],
        ["Raf düzenleme", 900],
      ] as const)
        save("catalog.product", {
          name,
          kind: "service",
          unit: "adet",
          sale_price: price * ONE,
          vat_rate: 2_000,
        });
    });
    save("catalog.warehouse", {
      code: "SOGUK",
      name: "Soğuk oda",
      kind: "warehouse",
    });
  }
  if (has("treasury")) {
    const accounts = new Map<string, string>();
    const accountOf = (name: string): string => accounts.get(name) as string;
    const categoryOf = new Map(
      SPENDING.map(({ kind, name }) => [
        name,
        save("treasury.category", { name, kind }).id,
      ])
    );
    on(shift(today, -40), () => {
      for (const { name, ...account } of MONEY)
        accounts.set(name, save("treasury.account", { name, ...account }).id);
    });
    // In the order they happened: a till's days follow one another.
    const events: { readonly days: number; readonly run: () => void }[] =
      SPENT.map(({ days, from, lira, name, text, vat }) => ({
        days,
        run: () =>
          call("treasury.quickExpense", {
            account: accountOf(from),
            category: categoryOf.get(name),
            kind: SPENDING.find((each) => each.name === name)?.kind,
            amount: lira * LIRA,
            description: text,
            vat_rate: vat ?? null,
          }),
      }));
    if (has("billing"))
      for (const bill of BILLS) {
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
              const isBank = paid.place !== "Merkez kasa";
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
      } of PAPERS) {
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
                  : { place: accountOf("Ziraat Bankası") }),
              }),
          });
      }
    for (const { days, run } of events.sort((a, b) => b.days - a.days))
      on(shift(today, -days), run);
    if (has("billing")) call("billing.unbilled.scan", {});
    on(shift(today, -2), () =>
      call("treasury.transfer", {
        from: accountOf("Merkez kasa"),
        to: accountOf("Ziraat Bankası"),
        amount: 5_000 * LIRA,
        description: "Bankaya yatırılan nakit",
      })
    );
    on(shift(today, -1), () => {
      const { tills } = call<{
        tills: { summary: { session: Row; expected: number } | null }[];
      }>("treasury.session.read", {});
      call("treasury.session.close", {
        counts: tills.flatMap(({ summary }) =>
          summary === null
            ? []
            : [
                {
                  session: summary.session.id,
                  counted: summary.expected - 20 * LIRA,
                  note: "Bozuk para eksik verilmiş",
                },
              ]
        ),
      });
    });
    if (has("schedules")) {
      const start = shift(today, 5);
      for (const repeated of [
        {
          name: "Dükkân kirası",
          kind: "payment",
          category: categoryOf.get("Dükkân kirası"),
          amount: 24_000 * LIRA,
          start,
        },
        {
          name: "Telefon ve internet",
          kind: "expense",
          category: categoryOf.get("Elektrik ve su"),
          place: accountOf("Ziraat Bankası"),
          amount: 1_150 * LIRA,
          vat_rate: 2_000,
          start: shift(today, 12),
        },
        ...(has("billing")
          ? [
              {
                name: "Raf bakımı",
                kind: "invoice",
                account: idOf("Marmara Otel"),
                amount: 2_500 * LIRA,
                start: shift(today, 9),
              },
            ]
          : []),
      ])
        save("schedules.recurring", { frequency: "monthly", ...repeated });
    }
    if (has("reconciliation")) {
      const day = (back: number): string =>
        shift(today, -back).split("-").reverse().join(".");
      call("reconciliation.file.import", {
        account: accountOf("Ziraat Bankası"),
        fileName: "ziraat-ekstre.xlsx",
        firstRow: 2,
        mapping: { date: 0, description: 1, amount: 2 },
        rows: [
          [day(21), "KIRA ODEMESI", "-24.000,00"],
          [day(16), "ELEKTRIK FATURASI OTOMATIK ODEME", "-3.180,00"],
          [day(4), "EFT CINAR KAFE", "1.500,00"],
          [day(3), "HESAP ISLETIM UCRETI", "-45,00"],
          [day(1), "HAVALE BEREKET LOKANTASI", "2.000,00"],
        ],
      });
    }
  }
};
