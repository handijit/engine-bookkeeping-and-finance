import { readFileSync } from "node:fs";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  ATTACHMENTS_CHANNEL,
  BOOKKEEPING_CHANNELS,
  defineBookkeepingProgram,
  MODULE_LIST,
  OUTPUT_NAMES,
} from "@handijitcom/engine-bookkeeping-and-finance";
import { bookkeepingProgramOptions } from "@handijitcom/engine-bookkeeping-and-finance/main";
import {
  BOOKKEEPING_PRELOAD_CHANNELS,
  exposeBookkeepingProgramBridge,
} from "@handijitcom/engine-bookkeeping-and-finance/preload";
import { contextBridge } from "electron";
import { describe, expect, it, vi } from "vitest";

import { openBooks } from "../support/books";

const identity = {
  id: "deneme",
  name: "Deneme",
  glyph: "program-frame",
} as const;
const program = defineBookkeepingProgram(identity);

it("gives startProgram the page's channels, the guarded writes and the outputs' names", () => {
  const options = bookkeepingProgramOptions(program);
  expect(options.channels).toEqual(BOOKKEEPING_CHANNELS.all);
  expect(options.writeChannels).toEqual(
    expect.arrayContaining([...BOOKKEEPING_CHANNELS.writes])
  );
  const { titleOf } = options.outputs(undefined as never);
  for (const [output, name] of Object.entries(OUTPUT_NAMES))
    expect(titleOf?.(output)).toBe(name);
  expect(titleOf?.("unknown")).toBeUndefined();
});

it("looks at the payment promises every night and at every start", () => {
  const jobsOf = (options: ReturnType<typeof bookkeepingProgramOptions>) =>
    options.jobs?.({ request: vi.fn() } as never) ?? [];
  expect(jobsOf(bookkeepingProgramOptions(program))).toEqual([
    expect.objectContaining({ id: "party.promise.scan", runAtStart: true }),
  ]);
});

describe("the files kept beside a cari", () => {
  it("are kept by main, their records by the data process; a read-only program only opens them", async () => {
    const books = openBooks();
    const ali = books.account("Ali Demir");
    const folder = mkdtempSync(join(tmpdir(), "files-"));
    const paper = join(folder, "sozlesme.pdf");
    writeFileSync(paper, "%PDF-1.4\n%%EOF\n");
    let isReadOnly = false;
    const options = bookkeepingProgramOptions(program);
    const handlers = options.extension?.handlers({
      data: {
        request: ({ channel, input }: { channel: string; input: unknown }) =>
          Promise.resolve(books.answer(channel, input)),
      },
      dialog: {
        showOpenDialog: () =>
          Promise.resolve({ canceled: false, filePaths: [paper] }),
      },
      folders: { folder, attachments: folder, backups: folder },
      guard: {
        check: (channel: string) =>
          isReadOnly && [...options.writeChannels].includes(channel)
            ? { ok: false, code: "READ_ONLY", message: "Salt okunur" }
            : null,
      },
      window: () => null,
    } as never) as unknown as Record<
      string,
      (input: object) => Promise<{ ok: boolean; value?: unknown[] }>
    >;
    const call = handlers[ATTACHMENTS_CHANNEL] as (
      input: object
    ) => Promise<{ ok: boolean; value?: unknown[]; error?: object }>;
    const entity = { type: "party.account", id: ali.id };
    expect(await call({ method: "pick", args: [{ entity }] })).toMatchObject({
      ok: true,
    });
    const list = { method: "list", args: [entity] };
    expect((await call(list)).value).toHaveLength(1);
    const [name] = books.attachments();
    expect(readFileSync(join(folder, name as string), "utf8")).toContain("PDF");
    expect(options.backupAttachments?.(folder)).toBeDefined();
    isReadOnly = true;
    expect((await call(list)).value).toHaveLength(1);
    expect(await call({ method: "pick", args: [{ entity }] })).toMatchObject({
      ok: false,
      error: { code: "READ_ONLY" },
    });
  });

  it("are not there in a program without the module", () => {
    const options = bookkeepingProgramOptions(
      defineBookkeepingProgram({
        ...identity,
        modules: MODULE_LIST.filter((module) => module !== "attachments"),
      })
    );
    expect(options.extension).toBeUndefined();
    expect(options.backupAttachments).toBeUndefined();
  });
});

it("exposes one bridge, window.desktop, with main's channel for the files", () => {
  exposeBookkeepingProgramBridge();
  expect(contextBridge.exposeInMainWorld).toHaveBeenCalledWith(
    "desktop",
    expect.anything()
  );
  expect(Object.keys(BOOKKEEPING_PRELOAD_CHANNELS.invoke)).toEqual([
    ATTACHMENTS_CHANNEL,
  ]);
});
