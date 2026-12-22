import {
  ENGINE_KIT_INTERNAL_CHANNELS,
  ENGINE_KIT_OPERATIONS,
  engineChannels,
} from "@handijitcom/engine-kit";
import type { ChannelAccess } from "@handijitcom/engine-kit";

import { RECORDS, SERVICE_RECORDS } from "./records";

/** The outputs main asks the data process for, never a page. */
const BOOKKEEPING_OUTPUT_CHANNELS = Object.freeze([
  "outputs.render",
  "outputs.merge",
  "outputs.excel",
] as const);

/** The hand-written operations (engine document section 5.2), each with its access. */
const BOOKKEEPING_OPERATIONS: Readonly<Record<string, ChannelAccess>> =
  Object.freeze({
    "dashboard.report.list": "read",
    "dashboard.report.get": "read",
    "dashboard.report.page": "read",
  });

/** The engine's channels: the records', the shared operations and its own. */
const BOOKKEEPING_CHANNELS = engineChannels({
  records: [...RECORDS, ...SERVICE_RECORDS],
  operations: { ...ENGINE_KIT_OPERATIONS, ...BOOKKEEPING_OPERATIONS },
  internal: [...ENGINE_KIT_INTERNAL_CHANNELS, ...BOOKKEEPING_OUTPUT_CHANNELS],
});

export {
  BOOKKEEPING_CHANNELS,
  BOOKKEEPING_OPERATIONS,
  BOOKKEEPING_OUTPUT_CHANNELS,
};
