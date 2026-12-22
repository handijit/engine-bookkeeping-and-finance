/**
 * The engine's modules (engine document section 2) in their order. A program has a module or it
 * does not, fixed when it is built; nothing in the program switches one.
 */
const MODULE_LIST = [
  "core",
  "settings",
  "reminders",
  "attachments",
  "party",
  "catalog",
  "treasury",
  "billing",
  "schedules",
  "cheques",
  "reconciliation",
  "accounting-export",
  "shell",
  "sample",
  "transfer",
  "dashboard",
] as const;

type BookkeepingModule = (typeof MODULE_LIST)[number];

/** The module a module needs: a program that has the first must have the second. */
const MODULE_NEEDS: Readonly<Record<string, string>> = Object.freeze({
  settings: "core",
  reminders: "core",
  attachments: "core",
  party: "reminders",
  catalog: "core",
  treasury: "party",
  billing: "treasury",
  schedules: "billing",
  cheques: "schedules",
  reconciliation: "schedules",
  "accounting-export": "billing",
  dashboard: "core",
});

export type { BookkeepingModule };
export { MODULE_LIST, MODULE_NEEDS };
