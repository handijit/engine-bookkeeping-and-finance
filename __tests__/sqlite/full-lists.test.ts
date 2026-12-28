// A list tells its job without opening it: what for, how much, what was paid and what is left.
import { expect, it } from "vitest";

import { openBooks } from "../support/books";

const TODAY = "2026-12-22";

const open = () => {
  const books = openBooks();
  const ada = books.account("Ada Yapı", {
    phone: "0532 111 22 33",
    contact_group: books.save("party.group", { name: "Toptan" }).id,
  });
  const draft = (input: object = {}) =>
    books.call<{ id: string; version: number }>("billing.document.write", {
      type: "sales_invoice",
      date: TODAY,
      dueDate: "2027-01-21",
      accountId: ada.id,
      lines: ["Nakliye", "Montaj"].map((description) => ({
        description,
        quantity: 10_000,
        unitCode: "C62",
        unitPrice: 5_000_000,
        vatRate: 2_000,
      })),
      ...input,
    });
  const document = () => books.list("billing.document")[0];
  return { ada, books, document, draft };
};

it("of documents, dues, cheques and caris says the job, the money and the phone", () => {
  const { ada, books, document, draft } = open();
  const written = draft();
  expect(document()).toMatchObject({ contents: "Nakliye, Montaj", paid: null });
  books.call("billing.invoice.issue", written);
  books.call("billing.collect", {
    account: ada.id,
    amount: 20_000,
    document: written.id,
  });
  expect(document()).toMatchObject({
    phone: "+905321112233",
    payable: 120_000,
    paid: 20_000,
    open_amount: 100_000,
    discount: null,
  });
  expect(books.list("schedules.due")).toMatchObject([
    {
      contents: "Nakliye, Montaj",
      phone: "+905321112233",
      amount: 120_000,
      open_amount: 100_000,
    },
  ]);
  expect(books.list("party.account")).toMatchObject([
    { last_work: "Nakliye, Montaj", group_name: "Toptan" },
  ]);
  books.call("cheques.receive", {
    account: ada.id,
    date: TODAY,
    items: [
      {
        kind: "cheque",
        number: "1",
        bank: "Ziraat",
        due_date: "2027-02-01",
        amount: 30_000,
      },
    ],
  });
  expect(books.list("cheques.cheque")).toMatchObject([
    { phone: "+905321112233" },
  ]);
});

it("does not call what a return took off a payment", () => {
  const { books, document, draft } = open();
  const written = draft();
  books.call("billing.invoice.issue", written);
  const { id } = books.call<{ id: string }>("billing.invoice.return", {
    id: written.id,
  });
  const { document: back } = books.call<{ document: { version: number } }>(
    "billing.document.view",
    { id }
  );
  books.call("billing.invoice.issue", { id, version: back.version });
  const sold = books
    .list("billing.document")
    .find(({ id }) => id === written.id);
  expect(sold).toMatchObject({ state: "returned", paid: 0, open_amount: 0 });
  expect(document()).toBeDefined();
});

it("takes a discount off a draft from the list: an amount stays, a share follows the lines", () => {
  const { books, document, draft } = open();
  const { id } = draft();
  const give = (discount: object | null) =>
    books.call("billing.document.discount", { id, discount });
  give({ rate: 1_000 });
  expect(document()).toMatchObject({
    discount: 10_000,
    discount_rate: 1_000,
    payable: 108_000,
  });
  give({ amount: 25_000 });
  expect(document()).toMatchObject({
    discount: 25_000,
    discount_rate: null,
    payable: 90_000,
  });
  expect(
    books.refused("billing.document.discount", {
      id,
      discount: { amount: 100_001 },
    })
  ).toMatchObject({ message: "İskonto belgenin tutarını aşamaz." });
  give(null);
  expect(document()).toMatchObject({ discount: null, payable: 120_000 });
  books.call("billing.invoice.issue", {
    id,
    version: document()!.version,
  });
  expect(
    books.refused("billing.document.discount", { id, discount: null })
  ).toMatchObject({ code: "WRONG_STATUS" });
});
