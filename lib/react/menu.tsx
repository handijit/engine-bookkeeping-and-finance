import type {
  BookkeepingProgramDefinition,
  MenuItemId,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type { GuidedTour, HelpArticle } from "@handijitcom/app-kit/react";
import type { FC, ReactNode } from "react";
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

import type { Route, SectorRoute } from "./routes";

/** What a program's sector package shows (its data side is `defineBookkeepingProgram`'s `sector`). */
type SectorScreens = {
  /** Its menu items by id: the icon, and the other screens the item is current on. */
  readonly menu: Readonly<
    Record<
      string,
      { readonly icon: ReactNode; readonly screens?: readonly string[] }
    >
  >;
  /** Its screens by id; a menu item opens the screen of its own id. */
  readonly screens: Readonly<Record<string, FC<SectorRoute>>>;
  /** Bugün's one primary action, in place of the engine's; `isNew`: it opens a new record (Ctrl+N). */
  readonly primary?: {
    readonly label: string;
    readonly route: SectorRoute;
    readonly isNew?: boolean;
  };
  readonly help?: readonly HelpArticle<Route>[];
  readonly tours?: readonly GuidedTour<Route>[];
};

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
    matches: ["cheque"],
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

/** The program's sidebar: the engine's items and the sector's, in the profile's order. */
const itemsOf = (
  { menu, sector, term }: BookkeepingProgramDefinition,
  screens: SectorScreens | undefined
): readonly (MenuItem & { readonly id: string })[] => {
  const engine = menuOf(term);
  return menu.map((id) => {
    if (Object.hasOwn(engine, id))
      return { id, ...engine[id as keyof typeof engine] };
    const shown = screens?.menu[id];
    if (shown === undefined || screens?.screens[id] === undefined)
      throw new TypeError(
        `BookkeepingProgram: the menu's "${id}" has no icon or no screen in \`sector\``
      );
    return {
      id,
      label: sector?.points.menu?.find((item) => item.id === id)
        ?.label as string,
      icon: shown.icon,
      route: { view: `sector:${id}` },
      matches: (shown.screens ?? []).map(
        (screen): SectorRoute["view"] => `sector:${screen}`
      ),
    };
  });
};

/** Whether the program has the engine's part a view is of: a view under a menu item it lacks is not. */
const isInProgram =
  ({ menu, term }: BookkeepingProgramDefinition) =>
  (view: string): boolean =>
    Object.entries(menuOf(term)).every(
      ([id, { matches = [], route }]) =>
        menu.includes(id) ||
        (route.view !== view && !matches.some((other) => other === view))
    );

export type { SectorScreens };
export { isInProgram, itemsOf, SETTINGS_ITEM };
