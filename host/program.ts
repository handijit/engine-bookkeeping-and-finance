import { defineBookkeepingProgram } from "@handijitcom/engine-bookkeeping-and-finance";

/** The host's program: every module of the engine on. */
export const PROGRAM = defineBookkeepingProgram({
  id: "engine-bookkeeping-and-finance-host",
  name: "Han Dijit Bookkeeping Host",
  glyph: "program-frame",
});
