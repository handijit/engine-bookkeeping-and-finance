import { ACCESS_MODULE } from "@handijitcom/access/sqlite";
import { DOC_TEMPLATE_MODULE } from "@handijitcom/doc-template/sqlite";
import { ATTACHMENT_MODULE } from "@handijitcom/domain-attachment/sqlite";
import { BILLING_SCHEDULE_MODULE } from "@handijitcom/domain-billing-schedule/sqlite";
import { COMMERCIAL_DOCUMENT_MODULE } from "@handijitcom/domain-commercial-document/sqlite";
import { CUSTOM_FIELD_MODULE } from "@handijitcom/domain-custom-field/sqlite";
import { PARTY_MODULE } from "@handijitcom/domain-party/sqlite";
import {
  dropInheritedVatRates,
  PRODUCT_MODULE,
} from "@handijitcom/domain-product/sqlite";
import { REMINDER_MODULE } from "@handijitcom/domain-reminder/sqlite";
import { STOCK_MODULE } from "@handijitcom/domain-stock/sqlite";
import { TAX_MODULE } from "@handijitcom/domain-tax/sqlite";
import { TREASURY_MODULE } from "@handijitcom/domain-treasury/sqlite";
import { MATCHING_MODULE } from "@handijitcom/matching/sqlite";
import { PRINT_MODULE } from "@handijitcom/print/sqlite";
import type { Pct2 } from "@handijitcom/decimal";
import { DEFAULT_VAT_RATE } from "@handijitcom/engine-bookkeeping-and-finance";
import { defineEngineModule } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  EngineModuleSpec,
} from "@handijitcom/engine-kit/sqlite";
import { REPORT_MODULE } from "@handijitcom/report/sqlite";

import { followFormerNames } from "./card-names";
import {
  ENGINE,
  BOOKKEEPING_SCHEMA_V1_SQL,
  BOOKKEEPING_TABLES,
  ORDER_INDEXES_SQL,
} from "./schema";

/** The packages' tables, in the engine document's order (section 3.6). */
const PACKAGE_MODULES: readonly EngineModuleSpec[] = [
  ACCESS_MODULE,
  PRINT_MODULE,
  REPORT_MODULE,
  DOC_TEMPLATE_MODULE,
  PARTY_MODULE,
  TAX_MODULE,
  CUSTOM_FIELD_MODULE,
  ATTACHMENT_MODULE,
  REMINDER_MODULE,
  PRODUCT_MODULE,
  STOCK_MODULE,
  COMMERCIAL_DOCUMENT_MODULE,
  TREASURY_MODULE,
  BILLING_SCHEDULE_MODULE,
  MATCHING_MODULE,
];

/** The engine's own module. */
const BOOKKEEPING_MODULE: EngineModule = defineEngineModule({
  name: ENGINE.name,
  layer: "engine",
  tables: BOOKKEEPING_TABLES,
  steps: [
    BOOKKEEPING_SCHEMA_V1_SQL,
    // Every card had to have a rate until now; one that is the company's is the company's to change.
    (db) => {
      dropInheritedVatRates(db, {
        companyRate: () => DEFAULT_VAT_RATE as Pct2,
      });
    },
    ORDER_INDEXES_SQL,
    followFormerNames,
  ],
});

/** The migration chain (engine document section 3.6): it only ever grows. */
const BOOKKEEPING_MIGRATION_CHAIN: readonly EngineModule[] = Object.freeze([
  ...PACKAGE_MODULES.map((module) => defineEngineModule(module)),
  BOOKKEEPING_MODULE,
]);

export { BOOKKEEPING_MIGRATION_CHAIN, BOOKKEEPING_MODULE };
