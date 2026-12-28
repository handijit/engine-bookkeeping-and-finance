import { todayIso, VAT_RATE_SETTING } from "@handijitcom/app-kit";
import { checkProfile } from "@handijitcom/engine-kit";
import type {
  RecordDefinition,
  TermWords,
  TextRef,
} from "@handijitcom/engine-kit";
import type { JsonValue } from "@handijitcom/data";
import type { ReportDefinition, ReportGroup } from "@handijitcom/report";

import { channelsOf } from "./channels";
import { SETTING_DEFAULTS } from "./messages";
import { MODULE_LIST, MODULE_NEEDS } from "./modules";
import { OUTPUT_NAMES } from "./outputs";
import { ALL_RECORDS } from "./records";
import { REPORT_GROUPS, reportsOf } from "./reports";
import type { BookkeepingSector } from "./sector";
import { ENGINE_TERMS } from "./terms";
import { createWording, sayIn } from "./wording";
import type { Say } from "./wording";

/** The sidebar's items the engine has, Bugün first and Raporlar last. */
const MENU_ITEMS = Object.freeze([
  "today",
  "accounts",
  "documents",
  "treasury",
  "dues",
  "cheques",
  "products",
  "reports",
] as const);

type MenuItemId = (typeof MENU_ITEMS)[number];

/** The figures the bottom bar can show, each of a list of the engine that opens with it. */
const BAR_FIGURES = Object.freeze([
  "receivable",
  "payable",
  "cash",
  "bank",
  "due-today",
  "overdue",
] as const);

type BarFigureId = (typeof BAR_FIGURES)[number];
type BarFigure = { readonly id: BarFigureId; readonly label: string };

const DEFAULT_BAR: readonly BarFigure[] = Object.freeze([
  { id: "receivable", label: "Alacak" },
  { id: "payable", label: "Borç" },
  { id: "cash", label: "Kasa" },
  { id: "bank", label: "Banka" },
  { id: "overdue", label: "Vadesi geçen" },
]);

/** The VAT rate a program starts with: %20, the general one. */
const DEFAULT_VAT_RATE = 2_000;

/** What a program's sector file says (engine document section 8). */
type BookkeepingProgramSpec = {
  /** The program's id at Han Dijit; it names its licence, backups and update feed. */
  readonly id: string;
  /** The name people see, ASCII. */
  readonly name: string;
  /** The logo's pictogram (`@handijitcom/program-identity`). */
  readonly glyph: string;
  /** The sidebar, in order: the engine's items and the sector's; default every item of the engine. */
  readonly menu?: readonly string[];
  /** The program's modules; default every module of the engine. */
  readonly modules?: readonly string[];
  /** The sector's words over the engine's. */
  readonly terms?: TermWords;
  /** Whether a card's prices are the consumer's, VAT in them (an instalment shop). Default false. */
  readonly pricesIncludeVat?: boolean;
  /**
   * The VAT rate (`Pct2`) of a line whose card and group have none, until Ayarlar › Firma says
   * another. Default %20.
   */
  readonly vatRate?: number;
  /**
   * Whom the program keeps an account of. A shop that writes customers alone shows no suppliers, no
   * staff and none of the documents bought with. Default everyone.
   */
  readonly accounts?: "customers" | "everyone";
  /** The bottom bar's figures, in order, by the names the program gives them. */
  readonly bar?: readonly BarFigure[];
  /** What the program adds to the engine; default nothing. */
  readonly sector?: BookkeepingSector | null;
};

/** The prices' names of a program whose prices have VAT in them. */
const INCLUSIVE_PRICES: TermWords = {
  salePrice: "Satış fiyatı (KDV dahil)",
  purchasePrice: "Alış fiyatı (KDV dahil)",
};

/** A program on the engine: the one object its three processes read. */
type BookkeepingProgramDefinition = Readonly<
  Required<BookkeepingProgramSpec>
> & {
  readonly isModuleOn: (module: string) => boolean;
  /** A word of the program; the key itself when it has none. */
  readonly term: (key: string) => string;
  /** The same for the screens: undefined when the program has none. */
  readonly lookup: (key: string) => string | undefined;
  /** A sentence of the engine in the program's words: "Cari seçin." is "Müşteri seçin." */
  readonly say: Say;
  /** A text of a definition as the user reads it: a term said in the program's words. */
  readonly text: (ref: TextRef) => string;
  /** Every record, output, setting, channel and report: the engine's, then the sector's. */
  readonly records: readonly RecordDefinition[];
  readonly outputNames: Readonly<Record<string, string>>;
  readonly settingDefaults: Readonly<Record<string, JsonValue>>;
  readonly channels: ReturnType<typeof channelsOf>;
  readonly reportGroups: readonly ReportGroup[];
  readonly reportsOf: (
    agingLimits: readonly number[],
    /** The company's day; default today in Turkey. */
    today?: () => string
  ) => readonly ReportDefinition[];
};

/** Builds a program from its sector's definition; a mistake in it is a `TypeError` at start. */
const defineBookkeepingProgram = ({
  id,
  name,
  glyph,
  menu = MENU_ITEMS,
  modules = MODULE_LIST,
  terms: words = {},
  pricesIncludeVat = false,
  vatRate = DEFAULT_VAT_RATE,
  accounts = "everyone",
  bar = DEFAULT_BAR,
  sector = null,
}: BookkeepingProgramSpec): BookkeepingProgramDefinition => {
  const points = sector?.points ?? {};
  const items = points.menu ?? [];
  checkProfile(
    { menu, modules },
    {
      owner: "defineBookkeepingProgram",
      knownItems: [...MENU_ITEMS, ...items.map((item) => item.id)],
      knownModules: MODULE_LIST,
      moduleNeeds: MODULE_NEEDS,
    }
  );
  // Raporlar shows the groups whose module is on: a sector's own reports stand under its id.
  const ownReports = (
    today: () => string = () => todayIso()
  ): readonly ReportDefinition[] =>
    (points.reports ?? []).map((report) =>
      "ofToday" in report ? report.ofToday(today) : report
    );
  const astray = ownReports().find(
    ({ group }) => group !== sector?.id && !MODULE_LIST.some((m) => m === group)
  );
  if (astray !== undefined)
    throw new TypeError(
      `defineBookkeepingProgram: report "${astray.id}" is in the group "${String(astray.group)}", which is neither the sector's id nor a module`
    );
  const own = {
    ...(pricesIncludeVat ? INCLUSIVE_PRICES : {}),
    ...sector?.terms,
    ...words,
  };
  const said = ENGINE_TERMS.all(own);
  const say = createWording({
    account: said["account"] as string,
    dues: said["due.plural"] as string,
  });
  // "Cari hareketi" is "Müşteri hareketi" by the one word the program changed.
  const terms = Object.fromEntries(
    Object.entries(said).map(([key, word]) => [key, say(word)])
  );
  const term = ENGINE_TERMS.of(terms);
  return Object.freeze({
    id,
    name,
    glyph,
    menu,
    modules,
    pricesIncludeVat,
    vatRate,
    accounts,
    bar,
    sector,
    terms,
    // The sector's own operations, records and reports name the sector as their module.
    isModuleOn: (module: string) =>
      modules.includes(module) || module === sector?.id,
    term,
    lookup: ENGINE_TERMS.lookup(terms),
    say,
    text: (ref: TextRef) =>
      typeof ref === "string" ? say(ref) : term(ref.term),
    records: [...sayIn(ALL_RECORDS, say), ...(points.records ?? [])],
    outputNames: {
      ...Object.fromEntries(
        Object.entries(OUTPUT_NAMES).map(([id, label]) => [id, say(label)])
      ),
      ...Object.fromEntries(
        (points.outputs ?? []).map((output) => [output.id, output.label])
      ),
    },
    settingDefaults: {
      ...SETTING_DEFAULTS,
      [VAT_RATE_SETTING]: vatRate,
      ...Object.fromEntries(
        (points.defaults ?? []).map((setting) => [setting.id, setting.value])
      ),
    },
    channels: channelsOf({
      records: points.records ?? [],
      operations: points.operations ?? [],
    }),
    // The sector's headings first: they are what the program is bought for.
    reportGroups: [
      ...(points.reportGroups ?? []),
      ...sayIn(REPORT_GROUPS, say),
    ],
    reportsOf: (limits: readonly number[], today?: () => string) => [
      ...ownReports(today),
      ...sayIn(reportsOf(limits, vatRate, today, say), say),
    ],
  });
};

export type {
  BarFigure,
  BarFigureId,
  MenuItemId,
  BookkeepingProgramDefinition,
  BookkeepingProgramSpec,
};
export { BAR_FIGURES, DEFAULT_VAT_RATE, defineBookkeepingProgram, MENU_ITEMS };
