import type { JsonValue } from "@handijitcom/data";
import type {
  ChannelAccess,
  RecordDefinition,
  Sector,
} from "@handijitcom/engine-kit";
import type { ReportDefinition, ReportGroup } from "@handijitcom/report";

/** A sidebar item of the sector's own; its icon and screen are given to `BookkeepingProgram`. */
type SectorMenuItem = { readonly id: string; readonly label: string };

/** A channel of the sector's own operations; the data host's `sector.operations` answers it. */
type SectorOperation = {
  /** The channel (`taksitli.sale.create`). */
  readonly id: string;
  readonly access: ChannelAccess;
};

/** A printout of the sector's own, by the code a page asks for it with. */
type SectorOutput = { readonly id: string; readonly label: string };

/** A setting the sector's own operations keep in the file (`world.settings`). */
type SectorDefault = { readonly id: string; readonly value: JsonValue };

/** A report of how things stand today: it asks for no day and is made with the company's. */
type TodayReport = {
  readonly id: string;
  readonly ofToday: (today: () => string) => ReportDefinition;
};

/**
 * The engine's registration points: what a program's sector package (`defineSector` of
 * engine-kit) adds to it. The engine itself knows nothing of what is registered.
 */
type BookkeepingPoints = {
  readonly menu: readonly SectorMenuItem[];
  readonly operations: readonly SectorOperation[];
  readonly records: readonly RecordDefinition[];
  readonly reports: readonly (ReportDefinition | TodayReport)[];
  readonly reportGroups: readonly ReportGroup[];
  readonly outputs: readonly SectorOutput[];
  readonly defaults: readonly SectorDefault[];
};

/** The sector package of a program on the engine. */
type BookkeepingSector = Sector<never, BookkeepingPoints>;

export type { BookkeepingPoints, BookkeepingSector, TodayReport };
