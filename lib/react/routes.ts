import type { LICENSE_SECTION } from "@handijitcom/app-kit/program-react";
import type { DocumentType } from "@handijitcom/engine-bookkeeping-and-finance";

/** Ayarlar's sections. */
type SettingsSection =
  | "company"
  | "series"
  | "devices"
  | "transfer"
  | "sample"
  | "backup"
  | typeof LICENSE_SECTION;

/** The tabs of Cariler. */
type AccountsTab =
  | "customers"
  | "suppliers"
  | "employees"
  | "debtors"
  | "all"
  | "groups"
  | "tags"
  | "rules";

/** The tabs of Faturalar. */
type DocumentsTab =
  "draft" | "unpaid" | "paid" | "dispatches" | "cancelled" | "all";

/** The tabs of Vadeler. */
type DuesTab = "week" | "overdue" | "upcoming" | "recurring" | "all";

/** The tabs of Çek ve senet. */
type ChequesTab = "portfolio" | "collection" | "issued" | "dishonoured" | "all";

/** The tabs of Kasa ve banka. */
type TreasuryTab =
  "accounts" | "movements" | "categories" | "quick-texts" | "match-rules";

/** The tabs of Ürünler. */
type ProductsTab =
  "goods" | "services" | "critical" | "all" | "groups" | "warehouses";

/** Every screen of the program: one route per screen, a record's page carries its id. */
type Route =
  | { readonly view: "today" }
  | { readonly view: "tasks" }
  | { readonly view: "accounts"; readonly tab?: AccountsTab }
  | { readonly view: "account"; readonly id: string; readonly tab?: string }
  | { readonly view: "documents"; readonly tab?: DocumentsTab }
  | { readonly view: "document"; readonly id: string }
  | {
      /** A draft being written: one kept already, or a new one of a type (for a cari). */
      readonly view: "document-edit";
      readonly id?: string;
      readonly type?: DocumentType;
      readonly account?: string;
    }
  | {
      readonly view: "dues";
      readonly tab?: DuesTab;
      /** The one day the calendar opened it for. */
      readonly day?: string;
    }
  | { readonly view: "due-calendar" }
  | { readonly view: "cheques"; readonly tab?: ChequesTab }
  | { readonly view: "cheque"; readonly id: string; readonly tab?: string }
  | { readonly view: "cheque-bordro" }
  | { readonly view: "products"; readonly tab?: ProductsTab }
  | { readonly view: "product"; readonly id: string; readonly tab?: string }
  | { readonly view: "count" }
  | { readonly view: "treasury"; readonly tab?: TreasuryTab }
  | {
      readonly view: "money-account";
      readonly id: string;
      readonly tab?: string;
    }
  | { readonly view: "statement-import"; readonly account: string }
  | {
      readonly view: "cash-movement";
      readonly id: string;
      readonly tab?: string;
    }
  | { readonly view: "day-end" }
  | { readonly view: "day-ends" }
  | { readonly view: "reports" }
  | { readonly view: "report"; readonly id: string }
  | { readonly view: "period" }
  | { readonly view: "import" }
  | { readonly view: "settings"; readonly section?: SettingsSection };

export type {
  AccountsTab,
  ChequesTab,
  DocumentsTab,
  DuesTab,
  ProductsTab,
  Route,
  SettingsSection,
  TreasuryTab,
};
