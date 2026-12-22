// S16: a notebook of 20,000 cariler and 300,000 movements, written through the engine. Run by
// hand (`VOLUME=1 npx vitest run volume`), its figures are kept in docs/PROGRESS.md.
import { performance } from "node:perf_hooks";

import { expect, it } from "vitest";

import { openBooks } from "../support/books";

const ACCOUNTS = Number(process.env["VOLUME_ACCOUNTS"] ?? 20_000);
const PER_ACCOUNT = 15;
const NAMES = ["Aydın", "Bereket", "Çınar", "Demir", "Güneş", "İpek", "Şahin"];
const TRADES = ["Market", "Lokanta", "Kafe", "Otel", "Gıda", "Ticaret"];

it.runIf(process.env["VOLUME"] === "1")(
  "answers the lists, the search, a card and the aging of a large notebook in time",
  () => {
    const dayOf = (index: number): string =>
      new Date(Date.UTC(2026, 11, 20 - (index % 360)))
        .toISOString()
        .slice(0, 10);
    let busiest = "";
    const started = performance.now();
    const books = openBooks({
      sector: {
        sample: (call) => {
          for (let index = 0; index < ACCOUNTS; index += 1) {
            const { row } = call<{ row: { id: string } }>(
              "party.account:save",
              {
                name: `${NAMES[index % 7] ?? ""} ${TRADES[index % 6] ?? ""} ${String(index)}`,
                kind: index % 5 === 0 ? "supplier" : "customer",
                phone: `0533${String(index).padStart(7, "0")}`,
              }
            );
            if (index === 0) busiest = row.id;
            // The first is the busy one: a statement of a thousand lines.
            const lines = index === 0 ? 1_000 : PER_ACCOUNT;
            for (let line = 0; line < lines; line += 1)
              call("party.quickMovement", {
                account: row.id,
                amount: 1_000 + ((index + line) % 900) * 100,
                side: line % 3 === 2 ? "credit" : "debit",
                date: dayOf(index + line * 24),
                description: "Toptan gıda",
              });
          }
        },
      },
    });
    books.call("sample.load");
    process.stdout.write(
      `written in ${String(Math.round((performance.now() - started) / 1_000))} s\n`
    );
    const limits: readonly [string, number, string, object][] = [
      ["general search", 150, "shell.search", { text: "çınar kafe" }],
      ["search by phone", 150, "shell.search", { text: "05330012345" }],
      ["list", 300, "party.account:list", { limit: 100 }],
      [
        "list, searched",
        300,
        "party.account:list",
        { search: "bereket", limit: 100 },
      ],
      [
        "list by balance",
        300,
        "party.account:list",
        { sort: { field: "balance", direction: "desc" }, limit: 100 },
      ],
      [
        "overdue list",
        1_000,
        "party.account:list",
        { filters: { overdue: true }, limit: 100 },
      ],
      ["card", 300, "party.account.state", { account: busiest }],
      [
        "statement of a year",
        1_000,
        "party.account.statement",
        { account: busiest, from: "2026-01-01", to: "2026-12-31" },
      ],
      ["debtors", 1_000, "party.account.debtors", { limit: 100 }],
      ["today", 1_000, "dashboard.today", {}],
      [
        "aging report",
        2_000,
        "dashboard.report.page",
        { id: "party.debtors", request: { filters: { as_of: "2026-12-22" } } },
      ],
      [
        "creditors report",
        2_000,
        "dashboard.report.page",
        {
          id: "party.creditors",
          request: { filters: { as_of: "2026-12-22" } },
        },
      ],
      [
        "one movement",
        100,
        "party.quickMovement",
        { account: busiest, amount: 100 },
      ],
    ];
    const slow = limits.filter(([name, limit, channel, input]) => {
      const times = [0, 1, 2].map(() => {
        const at = performance.now();
        books.call(channel, input);
        return performance.now() - at;
      });
      // The first read also fills the page cache, at the speed of a disk others use: it is printed,
      // the middle one is held to the limit.
      const middle = [...times].sort((a, b) => a - b)[1] as number;
      process.stdout.write(
        `${name}: ${times.map((time) => time.toFixed(1)).join(" / ")} ms (${String(limit)})\n`
      );
      return middle > limit;
    });
    expect(slow.map(([name]) => name)).toEqual([]);
  },
  3_600_000
);
