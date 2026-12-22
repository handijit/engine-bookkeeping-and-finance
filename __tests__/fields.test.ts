/// <reference types="vite/client" />
// What a record keeps, a screen asks for: a field no dialog names could only be written by an import.
import { ALL_RECORDS } from "@handijitcom/engine-bookkeeping-and-finance";
import { auditRecordFields } from "@handijitcom/engine-kit/testing";
import { expect, it } from "vitest";

const PAGES = import.meta.glob<string>("../lib/react/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

const ELSEWHERE = [
  // The columns of a bank's own file: a statement is only ever imported.
  "statement_file.value_date",
  "statement_file.counterparty_name",
  "statement_file.counterparty_iban",
  "statement_file.bank_ref",
  // Written by a collection or a payment from the cari it is of, and shown on the movement.
  "cash_movement.party_name",
];

it("asks for every field a record keeps", () => {
  expect(Object.keys(PAGES).length).toBeGreaterThan(0);
  expect(
    auditRecordFields({
      records: ALL_RECORDS,
      pages: PAGES,
      elsewhere: ELSEWHERE,
    })
  ).toEqual([]);
});
