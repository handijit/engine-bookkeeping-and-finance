import type { SettingsSectionId } from "@handijitcom/app-kit/react";
import type { DocumentType } from "@handijitcom/engine-bookkeeping-and-finance";

/** The tabs of Cariler. */
type AccountsTab =
  | "customers"
  | "suppliers"
  | "employees"
  | "debtors"
  | "creditors"
  | "all"
  | "groups"
  | "rules";

/** The tabs of Faturalar. */
type DocumentsTab =
  "draft" | "unpaid" | "paid" | "dispatches" | "cancelled" | "all";

/** The tabs of Vadeler. */
type DuesTab = "week" | "today" | "overdue" | "upcoming" | "recurring" | "all";

/** The tabs of Çek ve senet. */
type ChequesTab = "portfolio" | "collection" | "issued" | "dishonoured" | "all";

/** The tabs of Kasa ve banka. */
type TreasuryTab =
  "accounts" | "movements" | "categories" | "quick-texts" | "match-rules";

/** The tabs of Ürünler. */
type ProductsTab =
  "goods" | "services" | "critical" | "all" | "groups" | "warehouses";

/** The tabs of Dönem kapanışı. */
type PeriodTab = "runs" | "codes";

/** Every screen of the program: one route per screen, a record's page carries its id. */
type Route =
  | { readonly view: "today" }
  /** Görevler; from Bugün, the payment promises whose day has come. */
  | { readonly view: "tasks"; readonly only?: "promises" }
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
      /** What is to be collected, or what is to be paid. */
      readonly side?: "receivable" | "payable";
    }
  | { readonly view: "due-calendar" }
  | { readonly view: "cheques"; readonly tab?: ChequesTab }
  | { readonly view: "cheque"; readonly id: string; readonly tab?: string }
  | { readonly view: "products"; readonly tab?: ProductsTab }
  | { readonly view: "product"; readonly id: string; readonly tab?: string }
  | { readonly view: "count" }
  | {
      readonly view: "treasury";
      readonly tab?: TreasuryTab;
      /** Only the accounts of one kind: the tills, or the banks. */
      readonly kind?: "cash" | "bank";
    }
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
  | { readonly view: "period"; readonly tab?: PeriodTab }
  | { readonly view: "period-close" }
  | {
      /** A screen of the program's sector package: `sector:` and the screen's id. */
      readonly view: `sector:${string}`;
      readonly id?: string;
      readonly tab?: string;
    }
  | { readonly view: "import" }
  | { readonly view: "settings"; readonly section?: SettingsSectionId };

/** A sector's screen as the program is on it. */
type SectorRoute = Extract<Route, { readonly view: `sector:${string}` }>;

export type {
  AccountsTab,
  ChequesTab,
  DocumentsTab,
  DuesTab,
  PeriodTab,
  ProductsTab,
  Route,
  SectorRoute,
  TreasuryTab,
};
