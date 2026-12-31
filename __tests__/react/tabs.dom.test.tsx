// A screen stays as it was behind the others: what was saved, asked for or deleted there is not
// met again.
import { defineBookkeepingProgram } from "@handijitcom/engine-bookkeeping-and-finance";
import { fireEvent, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { openProgram, settle } from "../support/program";

vi.mock("../../lib/react/pages/TodayPage", () => ({ TodayPage: () => null }));

const open = () =>
  openProgram(
    defineBookkeepingProgram({
      id: "tabs",
      name: "Ön Muhasebe",
      glyph: "program-frame",
    })
  );
const press = async (name: RegExp | string): Promise<void> => {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle(300);
};
const choose = async (name: string): Promise<void> => {
  fireEvent.click(
    screen.getByRole("button", { name: /(Diğer|Liste) işlemler|^Diğer/u })
  );
  await settle();
  fireEvent.click(screen.getByRole("menuitem", { name }));
  await settle(300);
};

test("a document put right leaves no window over the cancelled one", async () => {
  const { books, go } = await open();
  const { id: accountId } = books.account("Sekme carisi");
  const draft = books.call<{ id: string }>("billing.document.write", {
    type: "sales_invoice",
    date: "2026-12-22",
    accountId,
    lines: [
      {
        description: "Keşif",
        quantity: 10_000,
        unitCode: "C62",
        unitPrice: 10_000_000,
        vatRate: 2_000,
      },
    ],
  });
  const { version } = books.get("billing.document", draft.id);
  books.call("billing.invoice.issue", { id: draft.id, version });
  await go({ view: "document", id: draft.id });
  await choose("İptal et ve düzelt");
  fireEvent.submit(
    screen.getByRole("dialog").querySelector("form") as HTMLFormElement
  );
  await settle(400);
  // The draft is on view; the cancelled one stays behind it.
  expect(
    screen.getByTestId("document").closest('[style*="none"]')
  ).not.toBeNull();
  await go({ view: "document", id: draft.id });
  expect(screen.queryByRole("dialog")).toBeNull();
}, 60_000);

test("a key opens its window as often as it is pressed", async () => {
  const { go } = await open();
  await go({ view: "accounts" });
  for (const time of ["first", "second"]) {
    fireEvent.keyDown(document.body, { key: "n", ctrlKey: true });
    await settle(300);
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Vazgeç" }));
    await settle(300);
    expect(screen.queryByRole("dialog"), time).toBeNull();
  }
}, 60_000);

test("a deleted record leaves its list in its place", async () => {
  const { books, go } = await open();
  const { id } = books.account("Silinen cari");
  await go({ view: "account", id });
  await choose("Sil");
  await press("Cariyi sil");
  expect(screen.getByTestId("accounts")).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Silinen cari" })).toBeNull();
}, 60_000);

test("what a message offers opens its record, whichever tab is on view", async () => {
  const { books, go } = await open();
  books.save("treasury.category", { name: "Deneme gideri" });
  await go({ view: "treasury" });
  await press("Gider yaz");
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByLabelText(/^Tutar/u), {
    target: { value: "50" },
  });
  // The computer's day is later than the file's.
  fireEvent.change(dialog.getByLabelText(/^Tarih/u), {
    target: { value: "2026-12-22" },
  });
  fireEvent.click(dialog.getByRole("combobox", { name: /türü/u }));
  await settle();
  fireEvent.click(screen.getByRole("option", { name: /Deneme gideri/u }));
  await settle();
  fireEvent.submit(
    screen.getByRole("dialog").querySelector("form") as HTMLFormElement
  );
  await settle(400);
  expect(screen.queryByRole("dialog")).toBeNull();
  await go({ view: "accounts" });
  await press("Fişini ekle");
  expect(screen.getByTestId("cash-movement")).toBeTruthy();
}, 60_000);

/** Presses a card that looks like the one being written, in its window. */
const openTheLike = async (name: string): Promise<void> => {
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.input(dialog.getByRole("textbox", { name: /^Ad/u }), {
    target: { value: name },
  });
  await settle(700);
  // Its phone as everywhere, not as it is stored.
  expect(dialog.getByText(/0532 610 44 18/u)).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: new RegExp(name, "u") }));
  await settle(400);
};

test("a way out of a window closes it: the card like the one being written", async () => {
  const { books, go } = await open();
  books.account("Benzeyen Ticaret", { phone: "0532 610 44 18" });
  await go({ view: "accounts" });
  await press("Yeni cari");
  await openTheLike("Benzeyen Ticaret");
  expect(
    screen.getByRole("heading", { name: "Benzeyen Ticaret" })
  ).toBeTruthy();
  await go({ view: "accounts" });
  expect(screen.getByRole("heading", { name: "Cariler" })).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
}, 60_000);

test("a way out of a window closes it: the draft that asks for the lateness", async () => {
  const { books, go } = await open();
  const { id } = books.account("Geciken cari");
  const { version } = books.call<{ version: number }>("schedules.rule.get", {});
  books.call("schedules.rule.save", {
    version,
    earlyPct: 0,
    earlyMinDays: 0,
    latePct: 300,
    graceDays: 0,
  });
  books.entry(id, 60_000, { due_date: "2026-12-22" });
  books.later(30);
  await go({ view: "account", id });
  await choose("Vade farkı faturası");
  fireEvent.submit(
    screen.getByRole("dialog").querySelector("form") as HTMLFormElement
  );
  await settle(400);
  expect(
    screen.getByTestId("account").closest('[style*="none"]')
  ).not.toBeNull();
  await go({ view: "account", id });
  expect(screen.getByRole("heading", { name: "Geciken cari" })).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
}, 60_000);

test("what a figure of the bar narrowed a list to goes when it is cleared", async () => {
  const { go } = await open();
  const rows = (): number =>
    within(screen.getByRole("table")).getAllByRole("row").length - 1;
  for (const [route, whole] of [
    [
      { view: "treasury", tab: "accounts", kind: "bank" },
      { view: "treasury", tab: "accounts" },
    ],
    [
      { view: "dues", tab: "overdue", side: "receivable" },
      { view: "dues", tab: "overdue" },
    ],
  ] as const) {
    await go(route);
    await settle(700);
    const narrowed = rows();
    await press("Süzgeci temizle");
    await settle(700);
    const all = rows();
    expect(all).toBeGreaterThan(narrowed);
    expect(
      screen.queryByRole("button", { name: "Süzgeci temizle" })
    ).toBeNull();
    // Asked for again, it is narrowed again; the page itself comes back as it was left.
    await go(route);
    expect(rows()).toBe(narrowed);
    await press("Süzgeci temizle");
    await go({ view: "count" });
    await go(whole);
    expect(rows()).toBe(all);
  }
}, 90_000);
