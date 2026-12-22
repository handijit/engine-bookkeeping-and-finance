import {
  defineBookkeepingProgram,
  OUTPUT_NAMES,
  BOOKKEEPING_CHANNELS,
} from "@handijitcom/engine-bookkeeping-and-finance";
import { bookkeepingProgramOptions } from "@handijitcom/engine-bookkeeping-and-finance/main";
import { exposeBookkeepingProgramBridge } from "@handijitcom/engine-bookkeeping-and-finance/preload";
import { contextBridge } from "electron";
import { expect, it } from "vitest";

const program = defineBookkeepingProgram({
  id: "deneme",
  name: "Deneme",
  glyph: "program-frame",
});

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

it("exposes one bridge, window.desktop", () => {
  exposeBookkeepingProgramBridge();
  expect(contextBridge.exposeInMainWorld).toHaveBeenCalledWith(
    "desktop",
    expect.anything()
  );
});
