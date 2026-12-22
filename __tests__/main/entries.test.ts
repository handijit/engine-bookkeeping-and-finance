import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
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

it("does the nightly work every night and at every start", () => {
  const jobsOf = (options: ReturnType<typeof bookkeepingProgramOptions>) =>
    options.jobs?.({ request: vi.fn() } as never) ?? [];
  expect(jobsOf(bookkeepingProgramOptions(program))).toEqual(
    [
      "party.promise.scan",
      "billing.unbilled.scan",
      "schedules.recurring.run",
    ].map((id) => expect.objectContaining({ id, runAtStart: true }) as unknown)
  );
});

describe("the files kept beside a cari", () => {
  it("are kept by main, their records by the data process; a read-only program only opens them", async () => {
    const books = openBooks();
    const ali = books.account("Ali Demir");
    const desk = mkdtempSync(join(tmpdir(), "files-"));
    const folder = books.attachmentDirectory;
    const papers = Object.entries({
      pdf: "%PDF-1.4\n%%EOF\n",
      jpg: "\u00ff\u00d8\u00ff\u00e0 photo",
      docx: "PK\u0003\u0004 word",
      xlsx: "PK\u0003\u0004 sheet",
      txt: "note",
      xml: '<?xml version="1.0"?><fatura/>',
    }).map(([extension, content]) => {
      const path = join(desk, `belge.${extension}`);
      writeFileSync(path, content, "latin1");
      return path;
    });
    let isReadOnly = false;
    const options = bookkeepingProgramOptions(program);
    const handlers = options.extension?.handlers({
      data: {
        request: ({ channel, input }: { channel: string; input: unknown }) =>
          Promise.resolve(books.answer(channel, input)),
      },
      dialog: {
        showOpenDialog: () =>
          Promise.resolve({ canceled: false, filePaths: papers }),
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
    expect((await call(list)).value).toHaveLength(papers.length);
    // A backup carries every one of them, whatever its type, and a restore puts them back.
    const kept = () =>
      readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map(({ name, parentPath }) => [
          name,
          readFileSync(join(parentPath, name), "latin1"),
        ])
        .sort();
    const before = kept();
    expect(before.length).toBeGreaterThanOrEqual(papers.length);
    const taken = await books.backups.create("manual");
    expect(taken.missing ?? []).toEqual([]);
    rmSync(folder, { recursive: true });
    await books.backups.restore(taken.path);
    expect(kept()).toEqual(before);
    // A file gone from the folder is named as the user knows it.
    for (const [name] of before)
      if (name?.endsWith(".docx") === true) rmSync(join(folder, name));
    const short = await books.backups.create("manual");
    expect(JSON.stringify(short.missing)).toContain("belge.docx");
    isReadOnly = true;
    expect((await call(list)).value).toHaveLength(papers.length);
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
