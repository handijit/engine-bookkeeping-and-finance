// The host's data process (Electron's utility process).
import { serveDataProcess } from "@handijitcom/data/electron";
import { createBookkeepingDataHost } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";

import { PROGRAM } from "../../program";

declare const __DOCUMENT_CSS__: string;

serveDataProcess(
  process.parentPort,
  createBookkeepingDataHost({ program: PROGRAM, stylesheet: __DOCUMENT_CSS__ })
);
