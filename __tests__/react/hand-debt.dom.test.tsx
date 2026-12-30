// "Geri al" of a debt written by hand is of its last change only.
import { defineBookkeepingProgram } from "@handijitcom/engine-bookkeeping-and-finance";
import { fireEvent, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { openProgram, settle } from "../support/program";

vi.mock("../../lib/react/pages/TodayPage", () => ({ TodayPage: () => null }));

const PROGRAM = defineBookkeepingProgram({
  id: "hand-debt",
  name: "Ön Muhasebe",
  glyph: "program-frame",
});
const press = async (button: HTMLElement): Promise<void> => {
  fireEvent.click(button);
  await settle(300);
};
const inDialog = (name: string): HTMLElement =>
  within(screen.getByRole("dialog")).getByRole("button", { name });
const undo = (): HTMLElement => screen.getByRole("button", { name: "Geri al" });
const type = (name: string, value: string): void => {
  fireEvent.change(
    within(screen.getByRole("dialog")).getByLabelText(new RegExp(`^${name}`)),
    { target: { value } }
  );
};

const save = async (): Promise<void> => {
  const form = screen.getByRole("dialog").querySelector("form");
  fireEvent.submit(form as HTMLFormElement);
  await settle(500);
};

test("a debt corrected or deleted closes the notice before, and a late press writes nothing", async () => {
  const { books, go } = await openProgram(PROGRAM);
  const ali = books.account("Ali Demir");
  const balance = (): unknown => books.state(ali).balance;
  const openDebt = async (): Promise<void> => {
    await press(screen.getByText("Eski defterden"));
  };
  await go({ view: "account", id: ali.id, tab: "statement" });
  await press(screen.getByRole("button", { name: "Diğer işlemler" }));
  await press(screen.getByRole("menuitem", { name: "Borç yaz" }));
  type("Tutar", "250");
  type("Tarih", "2026-12-20");
  type("Açıklama", "Eski defterden");
  await save();
  expect(balance()).toBe(25_000);

  await openDebt();
  await press(inDialog("Düzelt"));
  type("Tutar", "200");
  await save();
  expect(balance()).toBe(20_000);
  // One notice: the first one's "Geri al" would have deleted what was corrected since.
  await press(undo());
  expect(balance()).toBe(25_000);

  await openDebt();
  await press(inDialog("Sil"));
  expect(balance()).toBe(0);
  // Written back: said, and on the screen at once.
  await press(undo());
  expect(balance()).toBe(25_000);
  screen.getByText("Geri alındı.");
  expect(screen.queryAllByText("Eski defterden")).not.toHaveLength(0);

  await openDebt();
  await press(inDialog("Sil"));
  expect(balance()).toBe(0);
  const { rows } = books.call<{ rows: { documentId: string }[] }>(
    "party.account.statement",
    { account: ali.id }
  );
  // Written again on another computer before "Geri al" is pressed here.
  books.call("party.charge.change", {
    debt: rows[0]?.documentId,
    amount: 30_000,
  });
  await press(undo());
  expect(balance()).toBe(30_000);
  screen.getByText("Bu borç sonradan değişti; geri alınmadı.");
});
