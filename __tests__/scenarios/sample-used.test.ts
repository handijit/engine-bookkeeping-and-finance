// A company that worked on the sample before it took it away: what it did stays, whole.
import { moduleTables } from "@handijitcom/engine-kit/sqlite";
import { auditSampleRemoval } from "@handijitcom/engine-kit/testing";
import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { BOOKKEEPING_MIGRATION_CHAIN } from "../../lib/sqlite/chain";
import { openBooks } from "../support/books";

const openSample = () => {
  const worlds: BookkeepingWorld[] = [];
  const books = openBooks({
    sector: {
      sample: SAMPLE,
      operations: (world) => {
        worlds.push(world);
        return {};
      },
    },
  });
  books.call("sample.load");
  const [world] = worlds;
  if (world === undefined) throw new Error("the books did not open");
  const till = String(
    books.list("treasury.account").find(({ kind }) => kind === "cash")?.id
  );
  const invoice = () => {
    const [found] = books.list("billing.document", {
      filters: { state: ["open"], type: ["sales_invoice"] },
    });
    if (found === undefined) throw new Error("the sample has no open invoice");
    return found;
  };
  const sell = (account: string): string => {
    const [goods] = books.call<{ itemType: string; variant: string }[]>(
      "billing.goods.find",
      { search: "bulgur" }
    );
    const draft = books.call<{ id: string; version: number }>(
      "billing.document.write",
      {
        type: "sales_invoice",
        date: "2026-12-22",
        accountId: account,
        lines: [
          {
            item: { type: goods?.itemType, id: goods?.variant },
            quantity: 10_000,
          },
        ],
      }
    );
    books.call("billing.invoice.issue", draft);
    return draft.id;
  };
  return { ...books, data: world.data, till, invoice, sell };
};
type Sample = ReturnType<typeof openSample>;

const collect = (
  { call, till }: Sample,
  account: unknown,
  document?: string
): void =>
  void call("billing.collect", {
    account,
    amount: 5_000,
    method: "cash",
    place: till,
    ...(document === undefined ? {} : { document }),
  });

const WORK: Readonly<Record<string, (books: Sample) => void>> = {
  "nothing at all": () => undefined,
  "a sample invoice paid in part": (books) => {
    const { account, id } = books.invoice();
    collect(books, account, id);
  },
  "a sample invoice taken back": (books) => {
    const back = books.call<{ id: string }>("billing.invoice.return", {
      id: books.invoice().id,
    });
    books.call("billing.invoice.issue", { id: back.id, version: 1 });
  },
  "a sample's goods sold to the company's own cari": (books) => {
    const { id } = books.account("Kendi Müşterim");
    collect(books, id, books.sell(id));
  },
  "an invoice of its own to a sample cari": (books) => {
    books.sell(String(books.invoice()["account"]));
  },
  "money between the sample's till and its bank": (books) => {
    const bank = books
      .list("treasury.account")
      .find(({ kind }) => kind === "bank");
    books.call("treasury.transfer", {
      from: books.till,
      to: bank?.id,
      amount: 1_000,
    });
  },
};

it.each(Object.entries(WORK))("the sample goes whole after: %s", (_, work) => {
  const books = openSample();
  work(books);
  expect(
    auditSampleRemoval({
      data: books.data,
      registry: moduleTables(BOOKKEEPING_MIGRATION_CHAIN),
      clear: () => books.call("sample.clear"),
    })
  ).toEqual([]);
  // What is left is still read and written.
  books.call("dashboard.today");
  for (const { id } of books.list("billing.document"))
    books.call("billing.document.view", { id });
});
