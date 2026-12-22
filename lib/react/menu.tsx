import type { MenuItemId } from "@handijitcom/engine-bookkeeping-and-finance";
import type { ReactNode } from "react";
import {
  BarChart,
  BoxSeam,
  CalendarEvent,
  CreditCard2Front,
  Gear,
  House,
  People,
  Receipt,
  Wallet2,
} from "react-bootstrap-icons";

import type { Route } from "./routes";

type MenuItem = {
  readonly label: string;
  readonly route: Route;
  /** The other screens the item is current on (a record's page under its list). */
  readonly matches?: readonly Route["view"][];
  readonly icon: ReactNode;
};

/** Every item of the sidebar; the program's menu names those it has, in its order. */
const menuOf = (
  term: (key: string) => string
): Readonly<Record<MenuItemId, MenuItem>> => ({
  today: {
    label: "Bugün",
    route: { view: "today" },
    matches: ["tasks"],
    icon: <House />,
  },
  accounts: {
    label: term("account.plural"),
    route: { view: "accounts" },
    matches: ["account"],
    icon: <People />,
  },
  documents: {
    label: term("document.plural"),
    route: { view: "documents" },
    matches: ["document", "document-edit"],
    icon: <Receipt />,
  },
  treasury: {
    label: term("moneyAccount.plural"),
    route: { view: "treasury" },
    matches: ["money-account", "cash-movement", "day-end", "day-ends"],
    icon: <Wallet2 />,
  },
  dues: {
    label: term("due.plural"),
    route: { view: "dues" },
    matches: ["due-calendar"],
    icon: <CalendarEvent />,
  },
  cheques: {
    label: term("cheque.plural"),
    route: { view: "cheques" },
    matches: ["cheque", "cheque-bordro"],
    icon: <CreditCard2Front />,
  },
  products: {
    label: term("product.plural"),
    route: { view: "products" },
    matches: ["product", "count"],
    icon: <BoxSeam />,
  },
  reports: {
    label: "Raporlar",
    route: { view: "reports" },
    matches: ["report", "period"],
    icon: <BarChart />,
  },
});

const SETTINGS_ITEM = {
  id: "settings",
  route: { view: "settings" } as Route,
  matches: ["import"] as const,
  icon: <Gear />,
};

export { menuOf, SETTINGS_ITEM };
