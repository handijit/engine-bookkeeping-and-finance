/// <reference types="vite/client" />
// Main passes on only the channels of the list; the engine's other tests call the data process
// directly and would not see one left out.
import { auditEngineChannels } from "@handijitcom/engine-kit/testing";
import {
  BOOKKEEPING_CHANNELS,
  SETTING_DEFAULTS,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { expect, it } from "vitest";

import { openBooks } from "./support/books";

it("lists every operation of the data process, and the screens call only listed ones", () => {
  let engine: BookkeepingWorld | undefined;
  const books = openBooks({
    sector: {
      operations: (world) => {
        engine = world;
        return {};
      },
    },
  });
  expect(
    auditEngineChannels({
      channels: BOOKKEEPING_CHANNELS,
      operations: (engine as BookkeepingWorld).ops,
      pages: import.meta.glob<string>("../lib/react/**/*.{ts,tsx}", {
        query: "?raw",
        import: "default",
        eager: true,
      }),
      names: [
        ...Object.keys(SETTING_DEFAULTS),
        ...books
          .call<{ reports: { id: string }[] }[]>("dashboard.report.list")
          .flatMap(({ reports }) => reports.map(({ id }) => id)),
      ],
    })
  ).toEqual([]);
});
