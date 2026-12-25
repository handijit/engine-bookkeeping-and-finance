// The program's tables over a real company: every column a person fills by hand is edited in its
// cell or says why not, and a cell writes what was typed.
import type { ProgramBridge } from "@handijitcom/app-kit";
import { useNavigation } from "@handijitcom/app-kit/react";
import { defineBookkeepingProgram } from "@handijitcom/engine-bookkeeping-and-finance";
import { BookkeepingProgram } from "@handijitcom/engine-bookkeeping-and-finance/react";
import type { Route } from "@handijitcom/engine-bookkeeping-and-finance/react";
import { undeclaredCells } from "@handijitcom/qa";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { SAMPLE } from "../../host/sample";
import { openBooks } from "../support/books";

const door = vi.hoisted(() => ({
  open: (() => undefined) as (route: unknown) => void,
}));
// Bugün only hands the test its navigation.
vi.mock("../../lib/react/pages/TodayPage", () => ({
  TodayPage: () => {
    door.open = useNavigation<Route>().navigate as typeof door.open;
    return null;
  },
}));

const PROGRAM = defineBookkeepingProgram({
  id: "cells",
  name: "Ön Muhasebe",
  glyph: "program-frame",
});
const ANSWERS: Readonly<Record<string, unknown>> = {
  "program:seen": ["first-run", "tour-offer", "whats-new.1.0.0"],
  "program:info": { name: "Ön Muhasebe", product: "cells", version: "1.0.0" },
  "encryption:state": { status: "off" },
  "backup:list": [],
  "transfer:read-sheet": {
    fileName: "stok.xlsx",
    sheets: [
      {
        name: "Sayfa1",
        rows: [
          ["Ad", "Stok takibi", "Kritik seviye"],
          ["Poşet", "Hayır", 5],
          ["Çay", "Evet", 5],
        ],
      },
    ],
    error: null,
  },
};

const LICENSE = {
  status: "active",
  holder: null,
  keyLast4: null,
  expiresAt: null,
  daysLeft: null,
  lastCheckedAt: null,
  isLocal: true,
  activation: { pending: false, error: null },
};
/** The window's own channels: the license is active, the others (theme, updates) stay silent. */
const everyChannel = (answerOf: (channel: string) => unknown): object =>
  new Proxy(
    {},
    {
      get: (_target, channel: string) => answerOf(channel),
      getOwnPropertyDescriptor: (_target, channel: string) => ({
        configurable: true,
        enumerable: true,
        value: answerOf(channel),
      }),
    }
  );
Object.assign(window, {
  desktop: {
    invoke: everyChannel(
      (channel) => () =>
        channel === "license:get-state"
          ? Promise.resolve(LICENSE)
          : new Promise(() => undefined)
    ),
    on: everyChannel(() => () => () => undefined),
  },
});

const settle = (ms = 60): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  });
const openProgram = async () => {
  const books = openBooks({ sector: { sample: SAMPLE } });
  books.call("sample.load");
  const bridge: ProgramBridge = {
    invoke: async (channel, input) => {
      if (channel !== "program:invoke") return ANSWERS[channel] ?? null;
      const asked = input as { channel: string; input?: unknown };
      return books.answer(asked.channel, asked.input);
    },
  };
  render(<BookkeepingProgram program={PROGRAM} bridge={bridge} />);
  await settle();
  const go = async (route: Route): Promise<void> => {
    act(() => door.open(route));
    await settle(300);
  };
  return { books, go };
};
const cellOf = (row: string, column: string): HTMLElement => {
  const table = screen.getAllByRole("table")[0] as HTMLTableElement;
  const index = within(table)
    .getAllByRole("columnheader")
    .findIndex((heading) => heading.textContent?.includes(column));
  const line = [...(table.tBodies[0]?.rows ?? [])].find(({ textContent }) =>
    textContent?.includes(row)
  );
  return line?.cells[index] as HTMLElement;
};
/** Presses the cell, writes in it and presses Enter. */
const write = async (cell: HTMLElement, text: string): Promise<void> => {
  fireEvent.click(cell.querySelector("[data-ui-cell-stop]") as HTMLElement);
  const field = cell.querySelector("input") as HTMLInputElement;
  fireEvent.change(field, { target: { value: text } });
  fireEvent.keyDown(field, { key: "Enter" });
  await settle(150);
};

test("every table says of each value whether it is edited in place", async () => {
  const { books, go } = await openProgram();
  const first = (record: string, query: object = {}): string =>
    books.list(record, query)[0]?.id as string;
  const account = first("party.account");
  const invoice = books
    .list("billing.document", { limit: 100 })
    .find(({ state }) => String(state) !== "draft")?.id as string;
  books.save("party.letter", { account, as_of: "2026-12-20" });
  const routes: readonly Route[] = [
    ...(["customers", "suppliers", "groups", "tags"] as const).map(
      (tab) => ({ view: "accounts", tab }) as const
    ),
    ...["card", "statement", "documents", "cheques", "notes", "letters"].map(
      (tab) => ({ view: "account", id: account, tab }) as const
    ),
    ...(["goods", "services", "critical", "groups", "warehouses"] as const).map(
      (tab) => ({ view: "products", tab }) as const
    ),
    ...(
      [
        "accounts",
        "movements",
        "categories",
        "quick-texts",
        "match-rules",
      ] as const
    ).map((tab) => ({ view: "treasury", tab }) as const),
    { view: "money-account", id: first("treasury.account") },
    ...(["recurring", "all"] as const).map(
      (tab) => ({ view: "dues", tab }) as const
    ),
    { view: "documents", tab: "all" },
    { view: "document", id: invoice },
    { view: "cheques", tab: "all" },
    { view: "cheque", id: first("cheques.cheque"), tab: "steps" },
    { view: "day-ends" },
    { view: "settings", section: "series" as never },
  ];
  const missing: string[] = [];
  let tables = 0;
  for (const route of routes) {
    await go(route);
    const drawn = document.querySelectorAll("th[data-ui-edit]").length;
    if (drawn === 0) missing.push(`${JSON.stringify(route)} no table`);
    tables += drawn;
    missing.push(
      ...undeclaredCells().map((name) => `${JSON.stringify(route)} ${name}`)
    );
  }
  expect(missing).toEqual([]);
  expect(tables).toBeGreaterThan(0);
});

test("a price, a phone and a critical level are written in their cells", async () => {
  const { books, go } = await openProgram();
  const product = books.product("Hücre ürünü", { sale_price: 1_000_000 });
  await go({ view: "products" });
  await write(cellOf("Hücre ürünü", "Satış fiyatı"), "125,50");
  await write(cellOf("Hücre ürünü", "Kritik seviye"), "4");
  expect(books.get("catalog.product", product.id)).toMatchObject({
    sale_price: 1_255_000,
    critical: 40_000,
  });

  const account = books.account("Hücre carisi");
  await go({ view: "accounts" });
  await write(cellOf("Hücre carisi", "Telefon"), "0532 111 22 33");
  expect(books.get("party.account", account.id)).toMatchObject({
    phone: "+905321112233",
  });
});

test("a row stays in its place when its cell takes it out of the tab, until the tab is left", async () => {
  const { books, go } = await openProgram();
  const product = books.product("Hücre ürünü", { critical: 40_000 });
  const total = books.call<{ total: number }>("catalog.product:list", {
    filters: { critical: true },
  }).total;
  await go({ view: "products", tab: "critical" });
  await write(cellOf("Hücre ürünü", "Kritik seviye"), "0");
  expect(books.get("catalog.product", product.id)).toMatchObject({
    is_critical: false,
  });
  expect(cellOf("Hücre ürünü", "Kritik seviye").textContent).toMatch(/^0/);
  // The footer counts what the tab has, not the row that only stays.
  expect(document.body.textContent).toContain(`${String(total - 1)} ürün`);
  expect(document.body.textContent).not.toContain("içinden ilk");

  await go({ view: "products" });
  await go({ view: "products", tab: "critical" });
  expect(cellOf("Hücre ürünü", "Kritik seviye")).toBeUndefined();
});

test("a row found by its phone stays when the phone is corrected", async () => {
  const { books, go } = await openProgram();
  books.account("Hücre carisi", { phone: "+905321112233" });
  await go({ view: "accounts" });
  fireEvent.change(screen.getAllByRole("searchbox")[0] as HTMLElement, {
    target: { value: "5321112233" },
  });
  await settle(400);
  await write(cellOf("Hücre carisi", "Telefon"), "0533 444 55 66");
  expect(cellOf("Hücre carisi", "Telefon").textContent).toContain("444 55 66");
});

test("a promise is corrected in its cells", async () => {
  const { books, go } = await openProgram();
  const { id } = books.account("Hücre carisi");
  const promise = books.save("party.promise", {
    account: id,
    promised_on: "2099-12-24",
    note: "Maaşını alınca",
  });
  await go({ view: "account", id, tab: "notes" });
  await write(cellOf("Maaşını alınca", "Tutar"), "1.250,00");
  await write(cellOf("Maaşını alınca", "Not"), "Ay başında");
  expect(books.get("party.promise", promise.id)).toMatchObject({
    promised_on: "2099-12-24",
    amount: 125_000,
    note: "Ay başında",
  });
});

test("a person of a cari is typed in the table and kept when the row is left", async () => {
  const { books, go } = await openProgram();
  const { id } = books.account("Hücre carisi");
  await go({ view: "account", id });
  fireEvent.click(screen.getByRole("button", { name: "Yetkili ekle" }));
  await settle();
  const field = document.activeElement as HTMLInputElement;
  fireEvent.change(field, { target: { value: "Ayşe Kaya" } });
  fireEvent.keyDown(field, { key: "Enter" });
  await settle(150);
  act(() => (document.activeElement as HTMLElement | null)?.blur());
  await settle(300);
  expect(
    books.list("party.person", { filters: { account: [id] } })
  ).toMatchObject([{ name: "Ayşe Kaya" }]);
});

test("an issued invoice tells its VAT once, at the end by its rates", async () => {
  const { books, go } = await openProgram();
  const account = books.account("Hücre carisi");
  const line = {
    description: "Keşif",
    quantity: 30_000,
    unitCode: "C62",
    unitPrice: 1_000_000,
    vatRate: 2_000,
    discountRates: [1_000],
  };
  for (const [pricesIncludeVat, heading, amount] of [
    [false, "Tutar", "270,00"],
    [true, "Tutar (KDV dahil)", "270,00"],
  ] as const) {
    const { id, version } = books.call<{
      id: string;
      version: number;
    }>("billing.document.write", {
      type: "sales_invoice",
      date: "2026-12-22",
      accountId: account.id,
      pricesIncludeVat,
      lines: [line],
    });
    books.call("billing.invoice.issue", { id, version });
    await go({ view: "document", id });
    expect(cellOf("Keşif", heading).textContent).toContain(amount);
    const [table] = screen.getAllByRole("table");
    expect(table?.textContent).not.toMatch(/%\s?20/u);
    expect(document.body.textContent).toMatch(/KDV[^0-9]*%?\s?20/u);
  }
});

test("the VAT of a document is under its lines, and a card says whose rate it takes", async () => {
  const { books, go } = await openProgram();
  const account = books.account("Hücre carisi", { kind: "supplier" });
  const { id } = books.call<{ id: string }>("billing.document.write", {
    type: "purchase_invoice",
    date: "2026-12-22",
    accountId: account.id,
    externalRef: "V-1",
    lines: [
      {
        description: "Nakliye",
        quantity: 10_000,
        unitCode: "C62",
        unitPrice: 1_000_000,
        vatRate: 2_000,
      },
    ],
  });
  await go({ view: "document-edit", id });
  const headings = screen
    .getAllByRole("columnheader")
    .map(({ textContent }) => textContent);
  // The lines' own table, then the supplier's VAT at the end.
  expect(headings).toEqual([
    "Açıklama",
    "Miktar",
    "Birim",
    "Birim fiyat",
    "İskonto %",
    "Tutar",
    "Oran",
    "KDV tutarı",
  ]);
  const vat = document.querySelector(".hd-commercialdocument-vat");
  expect(vat?.textContent).toContain("KDV");
  expect(document.body.textContent).toContain("120,00");

  await go({ view: "products" });
  expect(
    screen
      .getAllByRole("columnheader")
      .some(({ textContent }) => textContent === "KDV")
  ).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Yeni ürün" }));
  await settle(300);
  expect(screen.getByRole("dialog").textContent).toContain(
    "Boş bırakılırsa %20, Firma ayarından."
  );
});

test("ticked cheques go to the bank together, in one window and on one bordro", async () => {
  const { books, go } = await openProgram();
  const account = books.account("Hücre carisi");
  const take = (serialNo: string): string =>
    books.call<{ ids: string[] }>("cheques.receive", {
      account: account.id,
      items: [
        {
          kind: "cheque",
          number: serialNo,
          bank: "Ziraat Bankası",
          drawer: "Ali Demir",
          due_date: "2027-01-15",
          amount: 100_000,
        },
      ],
    }).ids[0] as string;
  const ids = [take("HC-1"), take("HC-2")];
  await go({ view: "cheques" });
  for (const number of ["HC-1", "HC-2"])
    fireEvent.click(screen.getByRole("checkbox", { name: `${number} seç` }));
  await settle();
  expect(document.body.textContent).toContain("2 evrak seçildi");
  fireEvent.click(screen.getByRole("button", { name: "Bankaya tahsile ver" }));
  await settle(300);
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByRole("button", { name: "Tahsile ver" }));
  await settle(300);
  expect(ids.map((id) => books.get("cheques.cheque", id).status)).toEqual([
    "sent_for_collection",
    "sent_for_collection",
  ]);
  // One bordro holds both, and the ticks are gone.
  expect(screen.getByRole("button", { name: "Bordro yazdır" })).toBeTruthy();
  expect(document.body.textContent).not.toContain("evrak seçildi");
});

test("the import tells of a critical level it leaves out before anything is written", async () => {
  const { books, go } = await openProgram();
  await go({ view: "import" });
  const main = within(screen.getByRole("main"));
  fireEvent.click(main.getByText("Ürünler"));
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Dosya seç" }));
  await settle(300);
  for (let step = 0; step < 2; step += 1) {
    if (document.body.textContent?.includes("kritik seviye alınmadı")) break;
    fireEvent.click(screen.getByRole("button", { name: "İleri" }));
    await settle(300);
  }
  expect(document.body.textContent).toContain(
    "Satır 2, Kritik seviye: Stok takibi kapalı, kritik seviye alınmadı."
  );
  expect(document.body.textContent).not.toContain("Satır 3");
  expect(books.list("catalog.product", { search: "Poşet" })).toEqual([]);
});
