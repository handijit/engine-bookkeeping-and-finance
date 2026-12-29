import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  createHelpScreenOf,
  EngineProvider,
  FirstStart,
  ImportPage,
  ProgramFrame,
  ProgramSearch,
} from "@handijitcom/app-kit/program-react";
import type { ProgramFrameProps } from "@handijitcom/app-kit/program-react";
import type { SearchHit } from "@handijitcom/app-kit/react";
import { createAttachmentClient } from "@handijitcom/domain-attachment";
import { PARTY_TEXTS } from "@handijitcom/domain-party";
import { TreasuryTextsProvider } from "@handijitcom/domain-treasury/react";
import {
  ATTACHMENTS_CHANNEL,
  RUNNING_LABEL,
  TREASURY_WORDS,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type { BookkeepingProgramDefinition } from "@handijitcom/engine-bookkeeping-and-finance";
import { useMemo } from "react";
import type { FC, ReactNode } from "react";
import {
  BoxSeam,
  CreditCard2Front,
  People,
  Receipt,
  Wallet2,
} from "react-bootstrap-icons";

import { barOf } from "./bar";
import { HELP } from "./help";
import { AttachmentsContext } from "./kit";
import { isInProgram, itemsOf, SETTINGS_ITEM } from "./menu";
import type { SectorScreens } from "./menu";
import { AccountPage } from "./pages/AccountPage";
import type { CardSections } from "./pages/AccountPage";
import { AccountsPage } from "./pages/AccountsPage";
import { CashMovementPage } from "./pages/CashMovementPage";
import { ChequePage } from "./pages/ChequePage";
import { ChequesPage } from "./pages/ChequesPage";
import { CountPage } from "./pages/CountPage";
import { DayEndPage, DayEndsPage } from "./pages/DayEndPage";
import { DocumentEditPage } from "./pages/DocumentEditPage";
import { DocumentPage } from "./pages/DocumentPage";
import { DocumentsPage } from "./pages/DocumentsPage";
import { DueCalendarPage } from "./pages/DueCalendarPage";
import { DuesPage } from "./pages/DuesPage";
import { MoneyAccountPage } from "./pages/MoneyAccountPage";
import { PeriodClosePage } from "./pages/PeriodClosePage";
import { PeriodPage } from "./pages/PeriodPage";
import { ProductPage } from "./pages/ProductPage";
import { ProductsPage } from "./pages/ProductsPage";
import { ReportDetailScreen, ReportsScreen } from "./pages/ReportsScreen";
import { SettingsScreen } from "./pages/SettingsScreen";
import { StatementImportPage } from "./pages/StatementImportPage";
import { TasksPage } from "./pages/TasksPage";
import { TodayPage } from "./pages/TodayPage";
import { TreasuryPage } from "./pages/TreasuryPage";
import { refFiltersOf } from "./ref-filters";
import type { Route } from "./routes";
import { articleOf, bridgeOf, tourOf } from "./said";
import { toursOf } from "./tours";

type BookkeepingProgramProps = {
  readonly program: BookkeepingProgramDefinition;
  /** The page's `window.desktop` as a client (`createClient()` of electron/renderer). */
  readonly bridge: ProgramBridge;
  /** The tabs the program adds to a cari's page. */
  readonly cardSections?: CardSections;
  /** The screens of the program's sector package. */
  readonly sector?: SectorScreens;
};

/** A route's tab, when it names one. */
const tabOf = <Tab extends string>({
  tab,
}: {
  readonly tab?: Tab;
}): { readonly tab?: Tab } => (tab === undefined ? {} : { tab });

/** The page a found record opens. */
const routeOf = ({ id: found, kind }: SearchHit): Route | null => {
  const id = String(found);
  return kind === "account"
    ? { view: "account", id }
    : kind === "product"
      ? { view: "product", id }
      : kind === "money_account"
        ? { view: "money-account", id }
        : kind === "document"
          ? { view: "document", id }
          : kind === "cheque"
            ? { view: "cheque", id }
            : null;
};

/** A whole program on the engine: app-kit's frame with the program's menu and screens. */
const BookkeepingProgram: FC<BookkeepingProgramProps> = ({
  program,
  bridge: given,
  cardSections,
  sector,
}) => {
  const bridge = useMemo(() => bridgeOf(given, program.say), [given, program]);
  const glyph = program.glyph as ProgramFrameProps<Route>["glyph"];
  const bar = useMemo(() => barOf(program), [program]);
  const items = useMemo(() => itemsOf(program, sector), [program, sector]);
  const help = useMemo(
    () => [
      ...(sector?.help ?? []),
      ...HELP.filter(
        ({ id, route }) =>
          isInProgram(program)(route?.view ?? "") &&
          !(sector?.help ?? []).some((own) => own.id === id)
      ).map((article) => articleOf(article, program.say)),
    ],
    [program, sector]
  );
  const tours = useMemo(
    () => [
      ...(sector?.tours ?? []),
      // A step on a page the program lacks is left out; a tour that is only of it, whole.
      // The sector's tour of the same id (the general one) stands in place of the engine's.
      ...toursOf(program.term)
        .filter(({ id }) => !(sector?.tours ?? []).some((own) => own.id === id))
        .flatMap((tour) => {
          const steps = tour.steps.filter(({ route }) =>
            isInProgram(program)(route?.view ?? "")
          );
          return steps.length === 0
            ? []
            : [tourOf({ ...tour, steps }, program.say)];
        }),
    ],
    [program, sector]
  );
  // The kit calls whoever owes a customer; here it may be a supplier or an employee too.
  const refFilters = useMemo(() => refFiltersOf(program.records), [program]);
  const labels = useMemo(
    () => ({
      templates: {
        account: {
          customer: program.term("account"),
          // What a supplier billed is not "Ödenen": an account that goes both ways has neutral columns.
          ...(program.accounts === "everyone"
            ? {
                typed: {
                  debit: PARTY_TEXTS.columns.debit,
                  credit: PARTY_TEXTS.columns.credit,
                  balance: RUNNING_LABEL,
                },
              }
            : {}),
        },
      },
    }),
    [program]
  );
  const files = useMemo(
    () =>
      createAttachmentClient(
        (method, args) =>
          bridge.invoke(ATTACHMENTS_CHANNEL, { method, args }) as never
      ),
    [bridge]
  );
  const helpScreenOf = useMemo(
    () => createHelpScreenOf([...items, SETTINGS_ITEM]),
    [items]
  );
  const screenOf = (route: Route): ReactNode => {
    switch (route.view) {
      case "today":
        return (
          <TodayPage
            {...(sector?.primary === undefined
              ? {}
              : { primary: sector.primary })}
          />
        );
      case "tasks":
        return (
          <TasksPage
            {...(route.only === undefined ? {} : { only: route.only })}
          />
        );
      case "accounts":
        return <AccountsPage {...tabOf(route)} />;
      case "account":
        return (
          <AccountPage
            key={route.id}
            id={route.id}
            sections={cardSections}
            {...tabOf(route)}
          />
        );
      case "documents":
        return <DocumentsPage {...tabOf(route)} />;
      case "document":
        return <DocumentPage key={route.id} id={route.id} />;
      case "document-edit":
        // Not keyed: a new draft's first save gives the route its id, on the same screen.
        return <DocumentEditPage route={route} />;
      case "dues":
        return (
          <DuesPage
            key={`${route.day ?? ""}-${route.side ?? ""}`}
            {...tabOf(route)}
            {...(route.day === undefined ? {} : { day: route.day })}
            {...(route.side === undefined ? {} : { side: route.side })}
          />
        );
      case "due-calendar":
        return <DueCalendarPage />;
      case "cheques":
        return <ChequesPage {...tabOf(route)} />;
      case "cheque":
        return <ChequePage key={route.id} id={route.id} {...tabOf(route)} />;
      case "products":
        return <ProductsPage {...tabOf(route)} />;
      case "product":
        return <ProductPage key={route.id} id={route.id} {...tabOf(route)} />;
      case "treasury":
        return (
          <TreasuryPage
            key={route.kind ?? "all"}
            {...tabOf(route)}
            {...(route.kind === undefined ? {} : { kind: route.kind })}
          />
        );
      case "money-account":
        return (
          <MoneyAccountPage key={route.id} id={route.id} {...tabOf(route)} />
        );
      case "statement-import":
        return <StatementImportPage account={route.account} />;
      case "cash-movement":
        return (
          <CashMovementPage key={route.id} id={route.id} {...tabOf(route)} />
        );
      case "day-end":
        return <DayEndPage />;
      case "day-ends":
        return <DayEndsPage />;
      case "count":
        return <CountPage />;
      case "reports":
        return <ReportsScreen />;
      case "report":
        return <ReportDetailScreen key={route.id} id={route.id} />;
      case "period":
        return <PeriodPage {...tabOf(route)} />;
      case "period-close":
        return <PeriodClosePage />;
      case "import":
        return <ImportPage />;
      case "settings":
        // Not keyed by the section: a screen drawn anew would lose its unsaved fields.
        return (
          <SettingsScreen
            bridge={bridge}
            {...(route.section === undefined ? {} : { section: route.section })}
          />
        );
      default: {
        const Screen = sector?.screens[route.view.slice("sector:".length)];
        return Screen === undefined ? null : (
          <Screen key={`${route.view}/${route.id ?? ""}`} {...route} />
        );
      }
    }
  };
  return (
    <ProgramFrame<Route>
      name={program.name}
      glyph={glyph}
      bridge={bridge}
      initial={{ view: "today" }}
      items={items}
      settings={SETTINGS_ITEM}
      tabs
      bar={bar}
      labels={labels}
      search={
        <ProgramSearch<Route>
          routeOf={routeOf}
          icons={{
            account: <People />,
            product: <BoxSeam />,
            money_account: <Wallet2 />,
            document: <Receipt />,
            cheque: <CreditCard2Front />,
          }}
          kindLabels={{
            account: program.term("account"),
            product: program.term("product"),
            money_account: program.term("moneyAccount"),
            document: program.term("document"),
            cheque: program.term("cheque"),
          }}
          placeholder={`${[
            program.term("account"),
            program.term("product").toLocaleLowerCase("tr-TR"),
            ...(program.isModuleOn("billing") ? ["belge no"] : []),
          ].join(", ")} ara`}
        />
      }
      help={help}
      helpScreenOf={helpScreenOf}
      tours={tours}
      firstRun={(done) => (
        <FirstStart
          name={program.name}
          glyph={glyph}
          objects="kayıtlar"
          done={done}
        />
      )}
    >
      {(route) => (
        <EngineProvider
          profile={program}
          terms={program.lookup}
          records={program.records}
          refFilters={refFilters}
        >
          <AttachmentsContext value={files}>
            <TreasuryTextsProvider texts={TREASURY_WORDS}>
              {screenOf(route)}
            </TreasuryTextsProvider>
          </AttachmentsContext>
        </EngineProvider>
      )}
    </ProgramFrame>
  );
};

export type { BookkeepingProgramProps };
export { BookkeepingProgram };
