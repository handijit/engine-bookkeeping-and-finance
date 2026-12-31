// "Makbuz yazdır" of a collection is offered while the collection stands, and no longer.
import { defineBookkeepingProgram } from "@handijitcom/engine-bookkeeping-and-finance";
import { fireEvent, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { openProgram, settle } from "../support/program";

vi.mock("../../lib/react/pages/TodayPage", () => ({ TodayPage: () => null }));

const PROGRAM = defineBookkeepingProgram({
  id: "receipt-notice",
  name: "Ön Muhasebe",
  glyph: "program-frame",
});
const press = async (button: HTMLElement): Promise<void> => {
  fireEvent.click(button);
  await settle(500);
};
const notices = (): readonly HTMLElement[] =>
  within(screen.getByRole("region", { name: "Bildirimler" })).queryAllByRole(
    "button",
    { name: "Makbuz yazdır" }
  );

test("the notice that prints a receipt closes when its movement is taken back, and only that one", async () => {
  const { books, go } = await openProgram(PROGRAM);
  const ali = books.account("Ali Demir");
  // Owes more than is collected: nothing is asked.
  books.call("party.charge", { account: ali.id, amount: 100_000 });
  const answers = vi.spyOn(books, "answer");
  const collect = async (amount: string): Promise<string> => {
    await go({ view: "account", id: ali.id });
    await press(await screen.findByRole("button", { name: "Tahsil et" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/^Tutar/), {
      target: { value: amount },
    });
    // The company's day in these tests.
    fireEvent.change(within(dialog).getByLabelText(/^Tarih/), {
      target: { value: "2026-12-22" },
    });
    await settle(300);
    fireEvent.submit(dialog.querySelector("form") as HTMLFormElement);
    await settle(500);
    const at = answers.mock.calls.findLastIndex(
      ([channel]) => channel === "billing.collect"
    );
    const answer = answers.mock.results[at]?.value as { value: { id: string } };
    return answer.value.id;
  };
  const first = await collect("111");
  const second = await collect("222");
  expect(notices()).toHaveLength(2);

  await go({ view: "cash-movement", id: first });
  await press(await screen.findByRole("button", { name: "Geri al" }));
  const buttons = within(screen.getByRole("dialog")).getAllByRole("button", {
    name: /Geri al/,
  });
  await press(buttons.at(-1) as HTMLElement);
  expect(notices()).toHaveLength(1);

  // A sector's own taking back says it by the movement; one without a notice changes nothing.
  const { closeReceiptNotice } =
    await import("@handijitcom/engine-bookkeeping-and-finance/react");
  closeReceiptNotice(first);
  expect(notices()).toHaveLength(1);
  closeReceiptNotice(second);
  await settle();
  expect(notices()).toHaveLength(0);
});
