// A long name or description leaves the amounts of a till's row in sight.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { defineBookkeepingProgram } from "@handijitcom/engine-bookkeeping-and-finance";
import { screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { openProgram, settle } from "../support/program";

vi.mock("../../lib/react/pages/TodayPage", () => ({ TodayPage: () => null }));

const NAME = "Küçükosmanoğulları Yedek Parça Sanayi ve Ticaret Limited Şirketi";
const WORDS = "Dükkânın ocak ayı kirası ile geçen yıldan kalan elektrik borcu";
/** Seven digits before the comma. */
const AMOUNT = 123_456_789;

/** The long words of a row give way to its amounts: they take a second line, in this many columns. */
const givesWay = async (words: string, columns: number): Promise<void> => {
  const [found] = await screen.findAllByText((_, element) =>
    element?.tagName === "TR" ? element.textContent.includes(words) : false
  );
  const cells = [...(found as HTMLTableRowElement).cells];
  const last = cells.findLastIndex(({ className }) =>
    className.includes("cell--money")
  );
  const long = cells
    .slice(0, last)
    .filter(({ textContent }) => textContent.length > 40);
  expect(long).toHaveLength(columns);
  for (const { className } of long) {
    expect(className).toContain("cell--wrapped");
    expect(className).toContain("hd-bookkeeping-narrow");
  }
  expect(found?.textContent).toContain("1.234.567,89");
};

test("the movements of a till, and its income and expenses", async () => {
  const { books, go } = await openProgram(
    defineBookkeepingProgram({
      id: "money-columns",
      name: "Ön Muhasebe",
      glyph: "program-frame",
    })
  );
  const account = books.account(NAME);
  books.call("party.charge", { account: account.id, amount: AMOUNT });
  books.call("billing.collect", {
    account: account.id,
    amount: AMOUNT,
    description: WORDS,
  });
  const till = books
    .call<{ rows: { id: string; kind: string }[] }>("treasury.account:list", {})
    .rows.find(({ kind }) => kind === "cash") as { id: string };
  await go({ view: "money-account", id: till.id });
  await settle(300);
  await givesWay(NAME, 2);
  await go({ view: "treasury", tab: "movements" });
  await settle(300);
  await givesWay(NAME, 2);
});

test("the words of those rows are narrower than ui lets them be", () => {
  // Four of them beside three amounts are wider than the page at ui's own 12rem.
  expect(
    readFileSync(
      join(import.meta.dirname, "..", "..", "lib", "styles.css"),
      "utf8"
    )
  ).toMatch(/\.hd-bookkeeping-narrow \{\s*min-width: 6rem;/u);
});
