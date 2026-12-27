// A program with its own word for a cari never shows the engine's: every screen, the help and the
// tours, everything the data process answers, prints or writes to a file.
import { useNavigation } from "@handijitcom/app-kit/react";
import * as engine from "@handijitcom/engine-bookkeeping-and-finance";
import type { Route } from "@handijitcom/engine-bookkeeping-and-finance/react";
import { isValidElement } from "react";
import { expect, test, vi } from "vitest";

import type * as Today from "../../lib/react/pages/TodayPage";
import { HELP } from "../../lib/react/help";
import { articleOf, bridgeOf, tourOf } from "../../lib/react/said";
import { toursOf } from "../../lib/react/tours";
import { SAMPLE } from "../../host/sample";
import { openBooks } from "../support/books";
import { openProgram } from "../support/program";

const door = vi.hoisted(() => ({
  open: (() => undefined) as (route: unknown) => void,
}));
// Bugün is drawn as it is, and hands the test its navigation.
vi.mock("../../lib/react/pages/TodayPage", async (original) => {
  const { TodayPage } = await original<typeof Today>();
  return {
    TodayPage: (props: Parameters<typeof TodayPage>[0]) => {
      door.open = useNavigation<Route>().navigate as typeof door.open;
      return <TodayPage {...props} />;
    },
  };
});

const { BOOKKEEPING_OPERATIONS, defineBookkeepingProgram, OUTPUT } = engine;
const PROGRAM = defineBookkeepingProgram({
  id: "deneme",
  name: "Deneme",
  glyph: "program-frame",
  terms: { account: "Müşteri", "due.plural": "Tahsilat" },
});
const CARI = /(?<!\p{L})cari(?!yer|oğlu)/iu;

/** Every text in a value that has the engine's own word, with where it stands. */
const leftIn = (value: unknown, at: string): string[] => {
  if (typeof value === "string") {
    const [found] =
      new RegExp(`.{0,40}${CARI.source}.{0,40}`, "iu").exec(value) ?? [];
    return found === undefined ? [] : [`${at}: ${found}`];
  }
  if (typeof value !== "object" || value === null) return [];
  if (isValidElement<object>(value)) return leftIn(value.props, at);
  return Object.entries(value).flatMap(([key, part]) =>
    // The headings a file may have and what a report is searched by: matched, never shown.
    ["aliases", "keywords"].includes(key) ? [] : leftIn(part, `${at}.${key}`)
  );
};

/** What is on the screen, piece by piece: its texts, and what is said of a control. */
const drawn = (): string[] => {
  const texts: string[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode() !== null)
    texts.push(walker.currentNode.textContent ?? "");
  for (const element of document.querySelectorAll("*"))
    for (const name of [
      "aria-label",
      "aria-description",
      "placeholder",
      "title",
    ])
      texts.push(element.getAttribute(name) ?? "");
  return texts;
};

// Some eighty screens, each given its time to load.
test("no screen shows it", async () => {
  const { books, go } = await openProgram(PROGRAM, door);
  const first = (record: string): string =>
    books.list(record, {})[0]?.id as string;
  const account = first("party.account");
  books.save("party.letter", { account, as_of: "2026-12-20" });
  // A movement without a document's number is named by its kind.
  books.entry(account, 10_000, { due_date: "2026-12-22" });
  const tabs = <V extends string>(
    view: V,
    names: readonly string[],
    more = {}
  ) => names.map((tab) => ({ view, tab, ...more }));
  const reports = books
    .call<{ reports: { id: string }[] }[]>("dashboard.report.list")
    .flatMap((group) => group.reports);
  const routes = [
    { view: "today" },
    { view: "tasks" },
    { view: "tasks", only: "promises" },
    ...tabs("accounts", [
      "customers",
      "suppliers",
      "employees",
      "debtors",
      "all",
      "groups",
      "tags",
      "rules",
    ]),
    ...tabs(
      "account",
      [
        "card",
        "statement",
        "documents",
        "cheques",
        "notes",
        "letters",
        "files",
      ],
      { id: account }
    ),
    ...tabs("documents", [
      "draft",
      "unpaid",
      "paid",
      "dispatches",
      "cancelled",
      "all",
    ]),
    { view: "document", id: first("billing.document") },
    { view: "document-edit", type: "sales_invoice" },
    { view: "document-edit", type: "purchase_invoice" },
    ...tabs("dues", ["week", "overdue", "upcoming", "recurring", "all"]),
    { view: "due-calendar" },
    ...tabs("cheques", [
      "portfolio",
      "collection",
      "issued",
      "dishonoured",
      "all",
    ]),
    ...tabs("cheque", ["steps"], { id: first("cheques.cheque") }),
    ...tabs("products", [
      "goods",
      "services",
      "critical",
      "all",
      "groups",
      "warehouses",
    ]),
    { view: "product", id: first("catalog.product") },
    { view: "count" },
    ...tabs("treasury", [
      "accounts",
      "movements",
      "categories",
      "quick-texts",
      "match-rules",
    ]),
    { view: "money-account", id: first("treasury.account") },
    { view: "statement-import", account: first("treasury.account") },
    { view: "day-end" },
    { view: "day-ends" },
    { view: "reports" },
    ...reports.map(({ id }) => ({ view: "report", id })),
    ...tabs("period", ["runs", "codes"]),
    { view: "period-close" },
    { view: "import" },
    ...[
      "company",
      "documents",
      "series",
      "devices",
      "transfer",
      "sample",
      "backup",
      "license",
    ].map((section) => ({ view: "settings", section })),
  ] as readonly Route[];
  const found: string[] = [];
  for (const route of routes) {
    await go(route);
    found.push(...leftIn(drawn(), JSON.stringify(route)));
  }
  expect(found).toEqual([]);
}, 180_000);

test("the help and the tours are told in the program's word", () => {
  const told = [
    ...HELP.map((article) => articleOf(article, PROGRAM.say)),
    ...toursOf(PROGRAM.term).map((tour) => tourOf(tour, PROGRAM.say)),
  ];
  expect(leftIn(told, "")).toEqual([]);
  expect(JSON.stringify(told)).toContain("müşteri");
});

test("nothing the data process answers, prints or writes to a file says it", async () => {
  const books = openBooks({ program: PROGRAM, sector: { sample: SAMPLE } });
  books.call("sample.load");
  // As the pages hear it.
  const { invoke } = bridgeOf(
    {
      invoke: (channel: string, input?: unknown) =>
        Promise.resolve(books.answer(channel, input)),
    },
    PROGRAM.say
  );
  const found: string[] = [];
  const hear = async (channel: string, input?: unknown): Promise<unknown> => {
    const answer = await invoke(channel, input);
    found.push(...leftIn(answer, `${channel} ${JSON.stringify(input) ?? ""}`));
    return answer;
  };
  const print = async (output: string, record: string): Promise<void> => {
    await hear("outputs.render", { output, record });
    await hear("outputs.excel", { output, record });
  };
  for (const [channel, access] of Object.entries(BOOKKEEPING_OPERATIONS))
    if (access === "read") await hear(channel);
  await hear("transfer.export.tables");
  await hear("transfer.import.kinds");
  const groups = books.call<{ reports: { id: string }[] }[]>(
    "dashboard.report.list"
  );
  for (const { id } of groups.flatMap(({ reports }) => reports)) {
    await hear("dashboard.report.get", { id });
    await hear("dashboard.report.page", { id, request: {} });
    await print("report", id);
  }
  // Late by a movement without a document: the letter names it by its kind.
  const late = books.account("Ada");
  books.entry(late, 5_000, { due_date: "2026-12-22" });
  books.later(3);
  const letter = books.save("party.letter", {
    account: late.id,
    as_of: "2026-12-22",
  });
  for (const output of [OUTPUT.statement, OUTPUT.accountCard, OUTPUT.lateness])
    await print(output, late.id);
  await print(OUTPUT.letter, letter.id);
  for (const { id, state, type } of books.list("billing.document", {
    limit: 100,
  }))
    if (String(state) !== "draft")
      await print(engine.outputOfDocument(String(type)), id);
  await print("accounting-export", "2026-11");
  // A row of a file the import refuses says why in the answer's middle.
  books.account("John", { currency: "USD" });
  const refused = await hear("party.movement:import-preview", {
    fileName: "john.xlsx",
    rows: [["John", "22.12.2026", "Borç", 100]],
    mapping: { account: 0, date: 1, side: 2, amount: 3 },
  });
  expect(JSON.stringify(refused)).toMatch(/müşteri/iu);
  expect(found).toEqual([]);
});

test("a card that stays says why in the program's word, by Sil and by Geri al", async () => {
  const books = openBooks({
    program: PROGRAM,
    sector: {
      operations: ({ registry }) => {
        registry.contactUses.push(() => "kefil olduğu TS000001 satışı");
        return {};
      },
    },
  });
  const { invoke } = bridgeOf(
    {
      invoke: (channel: string, input?: unknown) =>
        Promise.resolve(books.answer(channel, input)),
    },
    PROGRAM.say
  );
  const { batchId, report } = books.call<{
    readonly batchId: number;
    readonly report: { readonly rows: readonly { readonly id: string }[] };
  }>("party.account:import-commit", {
    fileName: "cariler.xlsx",
    mapping: { name: 0, kind: 1 },
    rows: [["Cari Mobilya", "Müşteri"]],
  });
  const id = report.rows[0]?.id as string;
  const { version } = books.call<{ version: number }>("party.account:get", id);
  const why =
    "Müşteri silinemez: kefil olduğu TS000001 satışı içinde geçiyor; pasif yapın.";
  expect(await invoke("party.account:import-undo", batchId)).toMatchObject({
    done: 0,
    skipped: [{ reason: why }],
  });
  expect(await invoke("party.account:remove", { id, version })).toMatchObject({
    message: why,
  });
  // What is not a sentence of the engine stays as it was written.
  const reason = "Yanlış cariye kesildi";
  expect(
    await bridgeOf(
      { invoke: () => Promise.resolve({ reason, details: { reason } }) },
      PROGRAM.say
    ).invoke()
  ).toEqual({ reason, details: { reason } });
});
