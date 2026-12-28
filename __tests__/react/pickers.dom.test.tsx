// Fast typing and Enter (a barcode reader is the same) must take the record that was typed,
// never one of the list before it, whatever order the answers come in.
import { UiProvider } from "@handijitcom/ui";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import type { ReactElement } from "react";
import { beforeEach, expect, test, vi } from "vitest";

import { AccountField } from "../../lib/react/parts/AccountField";
import type { AccountRow } from "../../lib/react/parts/AccountField";
import { GoodsPicker } from "../../lib/react/parts/GoodsPicker";

type Asked = {
  readonly search: string;
  readonly answer: (value: unknown) => Promise<void>;
};
const asked: Asked[] = [];

vi.mock("../../lib/react/kit", async (original) => ({
  ...(await original<object>()),
  useBooks: () => ({
    lower: () => "cari",
    call: (_channel: string, { search = "" }: { search?: string }) =>
      new Promise((resolve) => {
        asked.push({
          search,
          answer: (value) =>
            act(async () => {
              resolve(value);
              await Promise.resolve();
            }),
        });
      }),
  }),
}));

const account = (name: string): AccountRow =>
  ({ id: name, name, phone: null, balance: 0, currency: "TRY" }) as AccountRow;
const accounts = (...names: string[]) => ({
  rows: names.map(account),
  total: names.length,
});
const goods = (...names: string[]) =>
  names.map((name) => ({
    variant: name,
    name,
    code: name,
    unit: "Adet",
    salePrice: null,
    purchasePrice: null,
    onHand: null,
  }));

/** The request made for a text; the test fails when none was. */
const requestFor = (text: string): Asked => {
  const found = asked.findLast(({ search }) => search === text);
  if (found === undefined) throw new Error(`Nothing was asked for "${text}".`);
  return found;
};
/** Opens the box, which is typed in itself. */
const open = (): HTMLElement => {
  const box = screen.getByRole("combobox");
  fireEvent.click(box);
  return box;
};
const type = (box: HTMLElement, value: string): void => {
  fireEvent.change(box, { target: { value } });
};
const enter = (box: HTMLElement): void => {
  fireEvent.keyDown(box, { key: "Enter" });
};
/** Long enough for the box to ask by itself. */
const pause = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 400);
    });
  });

const picked = vi.fn<(name: string | null) => void>();
const typed = vi.fn<(text: string) => void>();
const Account = (): ReactElement => {
  const [value, setValue] = useState<AccountRow | null>(null);
  return (
    <UiProvider>
      <AccountField
        label="Cari"
        value={value}
        onChange={(next) => {
          picked(next?.name ?? null);
          setValue(next);
        }}
      />
    </UiProvider>
  );
};
const Goods = (): ReactElement => (
  <UiProvider>
    <GoodsPicker
      isPurchase={false}
      onPick={({ name }) => picked(name)}
      onType={typed}
    />
  </UiProvider>
);

beforeEach(() => {
  asked.length = 0;
  picked.mockClear();
  typed.mockClear();
});

test("typing a cari and pressing Enter at once waits for its own answer", async () => {
  render(<Account />);
  await requestFor("").answer(accounts("Ada", "Bora"));
  const box = open();
  type(box, "Can");
  enter(box);
  expect(picked).not.toHaveBeenCalled();
  await requestFor("Can").answer(accounts("Can"));
  expect(picked.mock.calls).toEqual([["Can"]]);
});

test("a late answer to an older text neither picks nor replaces the list", async () => {
  render(<Account />);
  await requestFor("").answer(accounts("Ada"));
  const box = open();
  type(box, "Ca");
  await pause();
  const older = requestFor("Ca");
  type(box, "Can");
  enter(box);
  const newer = requestFor("Can");
  await older.answer(accounts("Cahit"));
  expect(picked).not.toHaveBeenCalled();
  await newer.answer(accounts("Can"));
  expect(picked.mock.calls).toEqual([["Can"]]);

  // The other way round: the newer answer is on screen when the older one arrives.
  picked.mockClear();
  const again = open();
  type(again, "De");
  await pause();
  const late = requestFor("De");
  type(again, "Der");
  await pause();
  await requestFor("Der").answer(accounts("Derya"));
  await late.answer(accounts("Demir"));
  enter(again);
  expect(picked.mock.calls).toEqual([["Derya"]]);
});

test("a barcode read into the document's line adds its own product", async () => {
  render(<Goods />);
  await requestFor("").answer(goods("Kablo", "Priz"));
  const box = open();
  type(box, "8690001");
  enter(box);
  expect(picked).not.toHaveBeenCalled();
  expect(typed).not.toHaveBeenCalled();
  await requestFor("8690001").answer(goods("Sigorta"));
  expect(picked.mock.calls).toEqual([["Sigorta"]]);
  expect(typed).not.toHaveBeenCalled();
});
