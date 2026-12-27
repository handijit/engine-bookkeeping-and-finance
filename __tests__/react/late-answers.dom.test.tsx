// A choice changes and its answer comes late, out of order or not at all: nothing of the choice
// before it is written, and what could not be read is said.
import { todayIso } from "@handijitcom/app-kit";
import { useNavigation } from "@handijitcom/app-kit/react";
import { addDays } from "@handijitcom/date";
import { defineBookkeepingProgram } from "@handijitcom/engine-bookkeeping-and-finance";
import type { Route } from "@handijitcom/engine-bookkeeping-and-finance/react";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { openProgram as openWindow, settle } from "../support/program";

const door = vi.hoisted(() => ({
  open: (() => undefined) as (route: unknown) => void,
}));
vi.mock("../../lib/react/pages/TodayPage", () => ({
  TodayPage: () => {
    door.open = useNavigation<Route>().navigate as typeof door.open;
    return null;
  },
}));

const PROGRAM = defineBookkeepingProgram({
  id: "late",
  name: "Ön Muhasebe",
  glyph: "program-frame",
});
const today = todayIso();

type Held = { readonly input: never; readonly answer: () => Promise<void> };
/** The program with its data process answering `slow` channels only when the test lets it. */
const open = async () => {
  const program = await openWindow(PROGRAM, door);
  const { books } = program;
  const own = books.answer.bind(books);
  let slow: readonly string[] = [];
  let broken: readonly string[] = [];
  const held: Held[] = [];
  vi.spyOn(books, "answer").mockImplementation(((
    channel: string,
    input: unknown
  ) => {
    if (broken.includes(channel)) throw new Error("no answer");
    const given = own(channel, input);
    return slow.includes(channel)
      ? new Promise((resolve) => {
          held.push({
            input: input as never,
            answer: () =>
              act(async () => {
                resolve(given);
                await Promise.resolve();
              }),
          });
        })
      : given;
  }) as never);
  return {
    ...program,
    held,
    /** From now on these answer when the test says so; none: every one at once again. */
    slow: (...channels: string[]) => (slow = channels),
    broken: (...channels: string[]) => (broken = channels),
  };
};
const fieldOf = (name: RegExp | string): HTMLInputElement =>
  screen.getByLabelText(name);
const valueOf = (name: RegExp | string): string => fieldOf(name).value;
const write = (name: RegExp | string, value: string): void => {
  fireEvent.change(fieldOf(name), { target: { value } });
};
const press = async (name: RegExp | string): Promise<void> => {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle(300);
};
/** Picks a cari in the box that has this label. */
const pick = async (label: string, name: string): Promise<void> => {
  fireEvent.click(screen.getByRole("combobox", { name: new RegExp(label) }));
  // The box's own field is drawn last, over a page that may have one of the same words.
  const boxes = await screen.findAllByPlaceholderText(/^Ad, telefon/);
  fireEvent.change(boxes.at(-1) as HTMLElement, { target: { value: name } });
  await settle(500);
  fireEvent.click(screen.getByRole("option", { name: new RegExp(name) }));
  await settle();
};
/** Chooses a deed of the page: its own button, or one in the menu beside it. */
const choose = async (name: string): Promise<void> => {
  if (screen.queryByRole("button", { name }) !== null) return press(name);
  fireEvent.click(
    screen.getByRole("button", { name: /(Diğer|Liste) işlemler|^Diğer/ })
  );
  await settle();
  fireEvent.click(screen.getByRole("menuitem", { name }));
  await settle(300);
};
const enter = async (): Promise<void> => {
  const form = screen.getByRole("dialog").querySelector("form");
  fireEvent.submit(form as HTMLFormElement);
  await settle(300);
};

test("a document takes the due day and the currency of its own cari, however late", async () => {
  const { books, go, held, slow } = await open();
  books.account("Vadeli Ada", { due_rule: "days", due_value: 30 });
  const near = books.account("Yakın Bora", { due_rule: "days", due_value: 5 });
  await go({ view: "document-edit", type: "sales_invoice" });
  slow("billing.document.start");
  await pick("Cari", "Vadeli Ada");
  await pick("Cari", "Yakın Bora");
  expect(held).toHaveLength(2);
  await held[1]?.answer();
  await held[0]?.answer();
  await settle();
  expect(valueOf("Vade")).toBe(addDays(today, 5));

  // Kept before the answer: the due day is asked again, not taken from the cari before.
  await pick("Cari", "Vadeli Ada");
  slow();
  await press(/^Taslağı kaydet/);
  const kept = books
    .list("billing.document", { filters: { state: ["draft"] }, limit: 100 })
    .find(({ due_date }) => due_date === addDays(today, 30));
  expect(kept).toBeDefined();

  // Opened again, its due day still follows the cari; one typed by hand stays.
  await go({ view: "documents" });
  await go({ view: "document-edit", id: kept?.id as string });
  await pick("Cari", "Yakın Bora");
  expect(valueOf("Vade")).toBe(addDays(today, 5));
  slow("billing.document.start");
  await pick("Cari", "Vadeli Ada");
  write("Vade", addDays(today, 12));
  await held.at(-1)?.answer();
  await settle();
  expect(valueOf("Vade")).toBe(addDays(today, 12));
  expect(near.id).toBeTruthy();
});

test("a rate is of one currency: another cari's or another choice's document asks it again", async () => {
  const { books, go } = await open();
  books.account("Dolar Ada", { currency: "USD" });
  books.account("Avro Bora", { currency: "EUR" });
  await go({ view: "document-edit", type: "sales_invoice" });
  await pick("Cari", "Dolar Ada");
  write(/^Kur \(1 USD/, "40");
  await pick("Cari", "Avro Bora");
  expect(valueOf(/^Kur \(1 EUR/)).toBe("");

  await go({ view: "accounts" });
  await press("Kaydetmeden çık");
  await choose("Hızlı hareket");
  await pick("Cari", "Dolar Ada");
  write(/^Kur \(1 USD/, "40");
  await pick("Cari", "Avro Bora");
  expect(valueOf(/^Kur \(1 EUR/)).toBe("");
});

test("an amount less an early payment's discount goes back when the day earns none", async () => {
  const { books, go } = await open();
  books.call("schedules.rule.save", {
    version: books.call<{ version: number | null }>("schedules.rule.get")
      .version,
    earlyPct: 1_000,
    earlyMinDays: 5,
    latePct: 0,
    graceDays: 0,
  });
  const ada = books.account("Vadeli Ada");
  const { id, version } = books.call<{ id: string; version: number }>(
    "billing.document.write",
    {
      type: "sales_invoice",
      date: "2026-12-22",
      dueDate: addDays(today, 60),
      accountId: ada.id,
      lines: [
        {
          description: "Keşif",
          quantity: 10_000,
          unitCode: "C62",
          unitPrice: 10_000_000,
          vatRate: 0,
          exemptionCode: "350",
        },
      ],
    }
  );
  books.call("billing.invoice.issue", { id, version });
  await go({ view: "document", id });
  await press("Tahsil et");
  const dialog = within(screen.getByRole("dialog"));
  const amount = (): string =>
    dialog.getByLabelText<HTMLInputElement>(/^Tutar/).value;
  const whole = amount();
  fireEvent.click(dialog.getByRole("checkbox", { name: /Erken ödeme/ }));
  expect(amount()).not.toBe(whole);
  write(/^Tarih/, addDays(today, 59));
  await settle(300);
  expect(dialog.queryByRole("checkbox")).toBeNull();
  expect(amount()).toBe(whole);
});

test("a shortcut typed last is written out before Enter saves", async () => {
  const { books, go } = await open();
  const ada = books.account("Vadeli Ada");
  books.save("party.quick-text", {
    text: "Ekmek parası",
    shortcut: "EK",
    scope: "party_movement",
    side: "credit",
    default_amount: null,
  });
  await go({ view: "account", id: ada.id });
  await choose("Hızlı hareket");
  write(/^Tutar/, "50");
  write(/^Açıklama/, "ek");
  await enter();
  // The sentence turns the line to the other side: it is on the screen before it is written.
  expect(valueOf(/^Açıklama/)).toBe("Ekmek parası");
  expect(books.state(ada)).toMatchObject({ balance: 0 });
  await enter();
  expect(books.state(ada)).toMatchObject({ balance: -5_000 });
});

test("another warehouse is counted on its own sheet; another group's count waits", async () => {
  const { books, go, held, slow } = await open();
  const [group, other] = ["Çay grubu", "Kahve grubu"].map((name) =>
    books.save("catalog.group", { name })
  );
  books.product("Sayım çayı", { group: group?.id });
  books.product("Sayım kahvesi", { group: other?.id });
  books.save("catalog.warehouse", { code: "S", name: "Şube", kind: "store" });
  await go({ view: "count" } as never);
  expect(document.body.textContent).toContain("Sayım çayı");
  slow("catalog.count.sheet");
  await press(/^Süz/);
  fireEvent.click(screen.getByRole("combobox", { name: "Depo" }));
  await settle();
  fireEvent.click(screen.getByRole("option", { name: "Şube" }));
  await press("Uygula");
  expect(document.body.textContent).not.toContain("Sayım çayı");
  await held.at(-1)?.answer();
  await settle();
  expect(document.body.textContent).toContain("Sayım çayı");
});

test("a dialog whose lists cannot be read says so and tries again", async () => {
  const { broken, go } = await open();
  await go({ view: "treasury" });
  broken("treasury.category:list");
  await press("Gider yaz");
  expect(document.body.textContent).toContain("Bilgiler okunamadı.");
  broken();
  await press("Yeniden dene");
  expect(screen.getByRole("dialog").textContent).toContain("Gider");
});

test("a cheque goes to the bank it was left at, and to none before that is read", async () => {
  const { books, broken, go, held, slow } = await open();
  const ada = books.account("Vadeli Ada");
  const [, second] = ["Ada Bank", "Zeytin Bank"].map((name) =>
    books.save("treasury.account", { name, kind: "bank", currency: "TRY" })
  );
  const [id] = books.call<{ ids: string[] }>("cheques.receive", {
    account: ada.id,
    items: [
      {
        kind: "cheque",
        number: "GC-1",
        bank: "Ziraat Bankası",
        drawer: "Ali Demir",
        due_date: "2027-01-15",
        amount: 100_000,
      },
    ],
  }).ids as [string];
  books.call("cheques.move", {
    ids: [id],
    to: "sent_for_collection",
    place: second?.id,
  });
  await go({ view: "cheques", tab: "all" } as never);
  slow("cheques.view");
  const row = screen
    .getByRole("checkbox", { name: "GC-1 seç" })
    .closest("tr") as HTMLElement;
  fireEvent.click(within(row).getByRole("button", { name: "Tahsil et" }));
  await settle(300);
  await enter();
  expect(books.get("cheques.cheque", id).status).toBe("sent_for_collection");
  expect(screen.getByRole("dialog").textContent).toContain(
    "Bilgiler okunuyor."
  );
  await held.at(-1)?.answer();
  await settle();
  await enter();
  expect(books.get("cheques.cheque", id).status).toBe("collected");
  expect(books.get("treasury.account", second?.id as string).balance).toBe(
    100_000
  );

  slow();
  broken("billing.places");
  await go({ view: "account", id: ada.id });
  await choose("Ödeme yap");
  expect(screen.getByRole("dialog").textContent).toContain(
    "Bilgiler okunamadı."
  );
});
