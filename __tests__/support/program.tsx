import type { ProgramBridge } from "@handijitcom/app-kit";
import type * as ProgramKit from "@handijitcom/app-kit/program-react";
import { useNavigation } from "@handijitcom/app-kit/react";
import type { BookkeepingProgramDefinition } from "@handijitcom/engine-bookkeeping-and-finance";
import { BookkeepingProgram } from "@handijitcom/engine-bookkeeping-and-finance/react";
import type { Route } from "@handijitcom/engine-bookkeeping-and-finance/react";
import { act, render } from "@testing-library/react";
import type { ComponentType } from "react";
import { vi } from "vitest";

import { SAMPLE } from "../../host/sample";
import { openBooks } from "./books";

const door = vi.hoisted(() => ({
  open: (() => undefined) as (route: unknown) => void,
}));
// The search stands beside the tabs, not in one: from there a test goes anywhere.
vi.mock("@handijitcom/app-kit/program-react", async (original) => {
  const kit = await original<typeof ProgramKit>();
  const Search = kit.ProgramSearch as ComponentType<object>;
  return {
    ...kit,
    ProgramSearch: (props: object) => {
      door.open = useNavigation<Route>().navigate as typeof door.open;
      return <Search {...props} />;
    },
  };
});

const ANSWERS: Readonly<Record<string, unknown>> = {
  "program:seen": ["first-run", "tour-offer", "whats-new.1.0.0"],
  "program:info": { name: "Ön Muhasebe", product: "cells", version: "1.0.0" },
  "encryption:state": { status: "off" },
  "backup:list": [],
  "transfer:read-sheet": {
    fileName: "stok.xlsx",
    sheets: [
      {
        name: "Sayfa1",
        rows: [
          ["Ad", "Stok takibi", "Kritik seviye"],
          ["Poşet", "Hayır", 5],
          ["Çay", "Evet", 5],
        ],
      },
    ],
    error: null,
  },
};

const LICENSE = {
  status: "active",
  holder: null,
  keyLast4: null,
  expiresAt: null,
  daysLeft: null,
  lastCheckedAt: null,
  isLocal: true,
  activation: { pending: false, error: null },
};
/** The window's own channels: the license is active, the others (theme, updates) stay silent. */
const everyChannel = (answerOf: (channel: string) => unknown): object =>
  new Proxy(
    {},
    {
      get: (_target, channel: string) => answerOf(channel),
      getOwnPropertyDescriptor: (_target, channel: string) => ({
        configurable: true,
        enumerable: true,
        value: answerOf(channel),
      }),
    }
  );
Object.assign(window, {
  desktop: {
    invoke: everyChannel(
      (channel) => () =>
        channel === "license:get-state"
          ? Promise.resolve(LICENSE)
          : new Promise(() => undefined)
    ),
    on: everyChannel(() => () => () => undefined),
  },
});

const settle = (ms = 60): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  });
/** The whole program in jsdom over a company with the sample in it. */
const openProgram = async (program: BookkeepingProgramDefinition) => {
  const books = openBooks({ program, sector: { sample: SAMPLE } });
  books.call("sample.load");
  const bridge: ProgramBridge = {
    invoke: async (channel, input) => {
      if (channel !== "program:invoke") return ANSWERS[channel] ?? null;
      const asked = input as { channel: string; input?: unknown };
      return books.answer(asked.channel, asked.input);
    },
  };
  render(<BookkeepingProgram program={program} bridge={bridge} />);
  await settle();
  const go = async (route: Route): Promise<void> => {
    act(() => door.open(route));
    await settle(300);
  };
  return { books, go };
};

/** What the user reads: the tabs behind the one on view stay in the page, undrawn. */
const shownText = (from: Element = document.body): string =>
  [...from.childNodes]
    .map((node) =>
      node instanceof HTMLElement
        ? node.style.display === "none"
          ? ""
          : shownText(node)
        : (node.textContent ?? "")
    )
    .join("");

export { openProgram, settle, shownText };
