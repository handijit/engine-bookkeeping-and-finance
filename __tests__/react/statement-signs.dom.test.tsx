// The statement of a cari that goes both ways: the screen, the paper and the Excel sheet write the
// same amounts under the same signs, and their rows add up to the running balance.
import { useNavigation } from "@handijitcom/app-kit/react";
import { defineBookkeepingProgram } from "@handijitcom/engine-bookkeeping-and-finance";
import type { Route } from "@handijitcom/engine-bookkeeping-and-finance/react";
import { screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { openProgram, settle } from "../support/program";

const door = vi.hoisted(() => ({
  open: (() => undefined) as (route: unknown) => void,
}));
vi.mock("../../lib/react/pages/TodayPage", () => ({
  TodayPage: () => {
    door.open = useNavigation<Route>().navigate as typeof door.open;
    return null;
  },
}));

/** "-1.234,50 TL" as kuruş; an empty cell is nothing. */
const kurus = (text: string): number =>
  Math.round(
    Number(text.replace(/[^\d,-]/gu, "").replace(",", ".") || "0") * 100
  );
/** "250,00 TL borçlu": below zero for who is owed. */
const owed = (text: string): number =>
  kurus(text) * (text.includes("alacaklı") ? -1 : 1);

test("the screen, the paper and the sheet tell one account", async () => {
  const { books, go } = await openProgram(
    defineBookkeepingProgram({
      id: "signs",
      name: "Ön Muhasebe",
      glyph: "program-frame",
    }),
    door
  );
  const ada = books.account("Ada Yapı");
  const bill = (type: string, unitPrice: number): void => {
    const draft = books.call<{ id: string }>("billing.document.write", {
      type,
      date: "2026-12-22",
      accountId: ada.id,
      pricesIncludeVat: true,
      ...(type === "purchase_invoice" ? { externalRef: "ALS-7" } : {}),
      lines: [
        {
          description: type === "purchase_invoice" ? "Çimento" : "Nakliye",
          quantity: 10_000,
          unitCode: "C62",
          unitPrice,
          vatRate: 2_000,
        },
      ],
    });
    books.call("billing.invoice.issue", draft);
  };
  bill("sales_invoice", 10_000_000);
  books.call("billing.collect", { account: ada.id, amount: 30_000 });
  bill("purchase_invoice", 25_000_000);
  books.entry(ada, 5_000, { description: "Eski defterden" });
  const amounts = [100_000, -30_000, -250_000, 5_000];
  const running = [100_000, 70_000, -180_000, -175_000];

  await go({ view: "account", id: ada.id, tab: "statement" });
  await settle(300);
  const table = within(screen.getByTestId("account-statement")).getByRole(
    "table"
  ) as HTMLTableElement;
  const drawn = [...(table.tBodies[0]?.rows ?? [])].map((row) =>
    [...row.cells].map(({ textContent }) => textContent)
  );
  const headings = within(table)
    .getAllByRole("columnheader")
    .map(({ textContent }) => textContent);
  const at = (name: string): number => headings.indexOf(name);
  expect(headings).toEqual(
    expect.arrayContaining(["Tür", "No", "Açıklama", "Borç", "Alacak", "Kalan"])
  );
  expect(
    drawn.map(
      (row) => kurus(row[at("Borç")] ?? "") + kurus(row[at("Alacak")] ?? "")
    )
  ).toEqual(amounts);
  expect(drawn.map((row) => owed(row[at("Kalan")] ?? ""))).toEqual(running);
  // What they billed us is an invoice, never money paid.
  expect(drawn[2]?.join(" ")).toMatch(/Alış faturası.*ALS-7.*Çimento/u);
  expect(table.textContent).not.toContain("Ödenen");

  const output = { output: "account-statement", record: ada.id };
  const { html } = books.call<{ html: string }>("outputs.render", output);
  const page = new DOMParser().parseFromString(html, "text/html");
  const paper = [...page.querySelectorAll("table")].find((each) =>
    each.textContent.includes("ALS-7")
  ) as HTMLTableElement;
  const heads = [...paper.querySelectorAll("th")].map(({ textContent }) =>
    textContent.trim()
  );
  const printed = [...paper.tBodies[0]!.rows].map((row) =>
    [...row.cells].map(({ textContent }) => textContent.trim())
  );
  expect(heads).toEqual(expect.arrayContaining(["Borç", "Alacak", "Kalan"]));
  expect(
    printed.map(
      (row) =>
        kurus(row[heads.indexOf("Borç")] ?? "") +
        kurus(row[heads.indexOf("Alacak")] ?? "")
    )
  ).toEqual(amounts);
  expect(printed.map((row) => owed(row[heads.indexOf("Kalan")] ?? ""))).toEqual(
    running
  );

  const { tables } = books.call<{
    tables: {
      columns: { header: string }[];
      rows: (string | number | null)[][];
    }[];
  }>("outputs.excel", output);
  const [sheet] = tables;
  const column = (name: string): number[] => {
    const index = sheet!.columns.findIndex(({ header }) => header === name);
    expect(index).toBeGreaterThan(-1);
    return sheet!.rows
      .slice(0, amounts.length)
      .map((row) => Math.round(Number(row[index] ?? 0) * 100));
  };
  const debits = column("Borç");
  const credits = column("Alacak");
  expect(debits.map((debit, row) => debit + credits[row]!)).toEqual(amounts);
  expect(column("Kalan")).toEqual(running);
}, 60_000);
