import type { LICENSE_SECTION } from "@handijitcom/app-kit/program-react";

/** Ayarlar's sections. */
type SettingsSection =
  | "company"
  | "accounts"
  | "quick-texts"
  | "cash-categories"
  | "groups"
  | "tags"
  | "product-groups"
  | "warehouses"
  | "labels"
  | "period"
  | "import"
  | "sample"
  | "backup"
  | typeof LICENSE_SECTION;

/** The tabs of Cariler. */
type AccountsTab = "customers" | "suppliers" | "employees" | "debtors" | "all";

/** The tabs of Kasa ve banka. */
type TreasuryTab = "accounts" | "movements";

/** The tabs of Ürünler. */
type ProductsTab = "goods" | "services" | "critical" | "all";

/** Every screen of the program: one route per screen, a record's page carries its id. */
type Route =
  | { readonly view: "today" }
  | { readonly view: "tasks" }
  | { readonly view: "accounts"; readonly tab?: AccountsTab }
  | { readonly view: "account"; readonly id: string; readonly tab?: string }
  | { readonly view: "products"; readonly tab?: ProductsTab }
  | { readonly view: "product"; readonly id: string; readonly tab?: string }
  | { readonly view: "count" }
  | { readonly view: "treasury"; readonly tab?: TreasuryTab }
  | {
      readonly view: "money-account";
      readonly id: string;
      readonly tab?: string;
    }
  | { readonly view: "cash-movement"; readonly id: string }
  | { readonly view: "day-end" }
  | { readonly view: "day-ends" }
  | { readonly view: "reports" }
  | { readonly view: "report"; readonly id: string }
  | { readonly view: "import" }
  | { readonly view: "settings"; readonly section?: SettingsSection };

export type { AccountsTab, ProductsTab, Route, SettingsSection, TreasuryTab };
