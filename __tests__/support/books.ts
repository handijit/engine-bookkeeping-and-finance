import { createTestWorld } from "@handijitcom/engine-bookkeeping-and-finance/testing";
import type {
  TestWorld,
  TestWorldOptions,
} from "@handijitcom/engine-bookkeeping-and-finance/testing";
import { onTestFinished } from "vitest";

const START = "2026-12-22T09:00:00Z";
const DAY_MS = 86_400_000;

/** A company's books on a clock the test moves, with the short ways a test writes them. */
const openBooks = (options: TestWorldOptions = {}) => {
  let now = Date.parse(START);
  const world: TestWorld = createTestWorld({ now: () => now, ...options });
  onTestFinished(world.close);
  type Row = Record<string, never> & { id: string; version: number };
  const save = (record: string, values: object, row?: Row): Row =>
    world.call(`${record}:save`, {
      ...values,
      ...(row === undefined ? {} : { id: row.id, version: row.version }),
    });
  const list = (record: string, query: object = {}): Row[] =>
    world.call<{ rows: Row[] }>(`${record}:list`, query).rows;
  return {
    ...world,
    save,
    list,
    account: (name: string, values: object = {}): Row =>
      save("party.account", { name, kind: "customer", ...values }),
    product: (name: string, values: object = {}): Row =>
      save("catalog.product", { name, ...values }),
    entry: (
      account: Row | string,
      amount: number,
      input: object = {}
    ): string =>
      world.call<{ id: string }>("party.quickMovement", {
        account: typeof account === "string" ? account : account.id,
        amount,
        ...input,
      }).id,
    state: (account: Row) =>
      world.call<Record<string, never>>("party.account.state", {
        account: account.id,
      }),
    get: (record: string, id: string): Row => world.call(`${record}:get`, id),
    /** Moves the company's clock on by whole days. */
    later: (days: number): void => {
      now += days * DAY_MS;
    },
    /** The refusal of an operation: its code, its field and what it says. */
    refused: (channel: string, input: unknown) => {
      const given = world.answer<{
        ok?: boolean;
        code?: string;
        message?: string;
        fields?: { field: string; message: string }[];
        details?: Record<string, unknown>;
      }>(channel, input);
      return given.ok === false ? given : null;
    },
  };
};

export { openBooks };
